/**
 * « Préparer la saison » : le calendrier d'entretien d'une année pour un rang,
 * une parcelle ou tout le verger, avec un aperçu avant d'écrire.
 *
 * Un arbre à la fois, chacun dans sa transaction : une interruption ne laisse
 * rien à moitié fait, et relancer ne crée aucun doublon.
 */
import prisma from '@/lib/prisma'
import { findTreeCareProfile } from '@/lib/tree-care-calendar'
import { libelleCourtOperation } from '@/lib/operation-arbre-statut'
import { filtreArbresVivants } from './arbres-vivants'
import { estArchive, recalculerCalendrierArbre } from './calendrier-arbre'
import { jourDePlantation } from './creation-arbre'

/** Au-delà, la demande se fait parcelle par parcelle. */
export const MAX_ARBRES_SAISON = 500

export interface PerimetreSaison { arbreIds?: number[]; parcelleGeoId?: string | null }
export interface GesteSaison { type: string; libelle: string; arbres: number; aConfirmer: boolean }
export interface BilanSaison {
  annee: number
  /** Arbres dont le calendrier est préparé. */
  couverts: number
  /** Demandés mais laissés de côté, avec le motif. */
  sansCalendrier: { espece: string; arbres: number }[]
  sansEspece: number
  plantesPlusTard: number
  morts: number
  ajoutees: number
  reconduites: number
  retirees: number
  gestes: GesteSaison[]
}

export async function preparerSaison(userId: string, perimetre: PerimetreSaison, annee: number, { simuler }: { simuler: boolean }): Promise<BilanSaison | { trop: number }> {
  const parIds = perimetre.arbreIds !== undefined
  const arbres = await prisma.arbre.findMany({
    where: {
      userId,
      // Cochés, les arbres morts sont nommés dans le bilan ; sinon ils n'entrent pas.
      ...(parIds ? { id: { in: perimetre.arbreIds } } : { AND: [filtreArbresVivants(userId)] }),
      ...(perimetre.parcelleGeoId ? { parcelleGeoId: perimetre.parcelleGeoId } : {}),
    },
    select: { id: true, espece: true, type: true, variete: true, datePlantation: true, productif: true, etat: true, dateSuppression: true, lotOrigineId: true },
    orderBy: { id: 'asc' },
  })
  if (arbres.length > MAX_ARBRES_SAISON) return { trop: arbres.length }

  const bilan: BilanSaison = { annee, couverts: 0, sansCalendrier: [], sansEspece: 0, plantesPlusTard: 0, morts: 0, ajoutees: 0, reconduites: 0, retirees: 0, gestes: [] }
  const sans = new Map<string, number>()
  const gestes = new Map<string, GesteSaison>()
  const finAnnee = new Date(annee, 11, 31)
  for (const arbre of arbres) {
    if (estArchive(arbre)) { bilan.morts++; continue }
    if (!arbre.espece?.trim()) { bilan.sansEspece++; continue }
    const profil = findTreeCareProfile(arbre.espece, arbre.type)
    if (!profil) { sans.set(arbre.espece, (sans.get(arbre.espece) ?? 0) + 1); continue }
    const plantation = jourDePlantation(arbre.datePlantation)
    if (plantation && plantation > finAnnee) { bilan.plantesPlusTard++; continue }

    // `garder` : rien de ce qui a été saisi ne disparaît sans avoir été montré.
    const demande = { annee, saisiesPerdues: 'garder' as const, simuler }
    const r = simuler
      ? await recalculerCalendrierArbre(prisma, userId, arbre, profil, demande)
      : await prisma.$transaction((tx) => recalculerCalendrierArbre(tx, userId, arbre, profil, demande), { timeout: 30_000 })
    bilan.couverts++
    bilan.ajoutees += r.ajoutees.length
    bilan.reconduites += r.reconduites
    bilan.retirees += r.retirees
    for (const op of r.ajoutees) {
      const libelle = libelleCourtOperation(op.description)
      const cle = `${op.type}|${libelle}`
      const geste = gestes.get(cle) ?? { type: op.type, libelle, arbres: 0, aConfirmer: op.aConfirmer }
      geste.arbres++
      gestes.set(cle, geste)
    }
  }
  bilan.sansCalendrier = [...sans].map(([espece, n]) => ({ espece, arbres: n })).sort((a, b) => b.arbres - a.arbres)
  bilan.gestes = [...gestes.values()].sort((a, b) => Number(a.aConfirmer) - Number(b.aConfirmer) || b.arbres - a.arbres || a.libelle.localeCompare(b.libelle, 'fr'))
  return bilan
}
