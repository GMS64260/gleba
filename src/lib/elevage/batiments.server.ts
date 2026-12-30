/**
 * Élevage des bâtiments du plan, lu par `GET /api/elevage/batiments`. Rien n'est
 * recalculé ici : l'effectif vient de `effectif.ts`, les soins de l'agenda, les
 * délais d'attente de `attentes-query.ts`. Ce module les range par bâtiment.
 */
import prisma from '@/lib/prisma'
import { chargerSoinsAttendus } from '@/lib/elevage/agenda.server'
import { remiseVente } from '@/lib/elevage/attentes'
import { chargerAttentesConsolidees } from '@/lib/elevage/attentes-query'
import type { AttenteLot, ElevageDesBatiments, SoinLot } from '@/lib/elevage/batiments'
import { nomLot } from '@/lib/elevage/cible'
import { HORIZON_SOINS_A_PLANIFIER_J } from '@/lib/elevage/echeances-soins'
import { reconstituerEffectifsLots } from '@/lib/elevage/effectif'
import { familleEspece, libelleEspeceAnimale } from '@/lib/elevage/espece-base'
import { coerceFiliere } from '@/lib/elevage/filiere'
import { capacites } from '@/lib/elevage/filiere-ui'
import { estLotApicole } from '@/lib/elevage/produits-ruche'
import { STATUT_ACTIF } from '@/lib/elevage/sortie-animal'
import { estBatiment, estOuvrable, nommerOuvrage, typeOuvrage } from '@/lib/jardin/ouvrages-plan'

type Suivi = { soins: SoinLot[]; attentes: AttenteLot[] }

/** Soins à faire et délais d'attente en cours, par lot : ceux du lot et ceux de ses bêtes. */
async function chargerSuivi(userId: string, maintenant: Date): Promise<Map<number, Suivi>> {
  const [soins, attentes] = await Promise.all([
    chargerSoinsAttendus(userId, { horizonJours: HORIZON_SOINS_A_PLANIFIER_J, maintenant }),
    chargerAttentesConsolidees(userId, maintenant),
  ])
  const betes = new Set<number>()
  for (const s of soins) if (s.animalId != null) betes.add(s.animalId)
  for (const { cible } of attentes) if (cible.type === 'animal' && cible.id != null) betes.add(cible.id)
  const lotDe = new Map(betes.size === 0 ? [] : (await prisma.animal.findMany({
    where: { userId, id: { in: [...betes] } }, select: { id: true, lotId: true },
  })).map((a) => [a.id, a.lotId]))

  const suivis = new Map<number, Suivi>()
  const duLot = (lotId: number | null | undefined) => {
    if (lotId == null) return null
    const suivi = suivis.get(lotId) ?? { soins: [], attentes: [] }
    suivis.set(lotId, suivi)
    return suivi
  }
  for (const s of [...soins].sort((a, b) => (a.echeance.joursRestants ?? 0) - (b.echeance.joursRestants ?? 0))) {
    duLot(s.animalId == null ? s.lotId : lotDe.get(s.animalId))?.soins.push({
      id: s.echeance.id, libelle: s.libelle, cible: s.animalId == null ? null : s.cible, joursRestants: s.echeance.joursRestants ?? 0,
    })
  }
  const jour = (fin: Date | null) => remiseVente(fin)?.toISOString() ?? null
  for (const a of attentes) {
    const { type, id, nom, label } = a.cible
    duLot(type === 'lot' ? id : type === 'animal' && id != null ? lotDe.get(id) : null)?.attentes.push({
      id: a.key, cible: type === 'lot' ? null : nom && nom !== label ? `${nom} · ${label}` : label, traitement: a.traitement,
      lait: jour(a.finAttenteLait), oeufs: jour(a.finAttenteOeufs), viande: jour(a.finAttenteViande),
    })
  }
  return suivis
}

export async function chargerElevageDesBatiments(userId: string, maintenant = new Date()): Promise<ElevageDesBatiments> {
  const [objets, lotsLus, animauxHorsLot] = await Promise.all([
    prisma.objetJardin.findMany({ where: { userId }, select: { id: true, nom: true, type: true, largeur: true, longueur: true } }),
    prisma.lotAnimaux.findMany({
      where: { userId, statut: 'actif' },
      select: {
        id: true, nom: true, quantiteInitiale: true, quantiteActuelle: true, batimentId: true,
        especeAnimale: { select: { id: true, nom: true, production: true, filiere: true } },
      },
      orderBy: { id: 'asc' },
    }),
    // Comme le stock de cheptel : une bête restée active dans un lot terminé n'est dans aucun lot présent.
    prisma.animal.count({ where: { userId, statut: STATUT_ACTIF, OR: [{ lotId: null }, { lot: { statut: { not: 'actif' } } }] } }),
  ])
  // Des ruches se posent sur une parcelle (Pâturage), pas dans un bâtiment.
  const lots = lotsLus.filter((l) => !estLotApicole(l))
  const [effectifs, suivis] = await Promise.all([
    reconstituerEffectifsLots(userId, lots),
    lots.some((l) => l.batimentId != null) ? chargerSuivi(userId, maintenant) : new Map<number, Suivi>(),
  ])
  const resumer = (l: (typeof lots)[number]) => ({
    id: l.id,
    nom: nomLot(l),
    espece: libelleEspeceAnimale(l.especeAnimale),
    famille: familleEspece(l.especeAnimale.id),
    tetes: effectifs.get(l.id)?.effectifCalcule ?? l.quantiteActuelle,
  })
  const loges = (batimentId: number) => lots.filter((l) => l.batimentId === batimentId).map((l) => {
    const { soins = [], attentes = [] } = suivis.get(l.id) ?? {}
    return { ...resumer(l), soins, attentes: capacites(coerceFiliere(l.especeAnimale.filiere)).delaisAttente ? attentes : null }
  })
  return {
    batiments: objets
      .map((o) => ({ id: o.id, nom: nommerOuvrage(o), type: typeOuvrage(o), largeur: o.largeur, longueur: o.longueur, ouvrable: estOuvrable(o), lots: loges(o.id) }))
      // Un bâtiment devenu autre chose sur le plan reste listé tant qu'un lot y est noté.
      .filter((b) => b.lots.length > 0 || estBatiment(b))
      .sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { numeric: true })),
    sansBatiment: lots.filter((l) => l.batimentId == null).map(resumer).filter((l) => l.tetes > 0),
    animauxHorsLot,
  }
}

/** Note le bâtiment d'un lot, ou le retire (`null`). Rend le motif d'un refus. */
export async function logerLot(userId: string, lotId: number, batimentId: number | null): Promise<{ statut: number; error: string } | null> {
  const lot = await prisma.lotAnimaux.findFirst({ where: { id: lotId, userId }, select: { id: true } })
  if (!lot) return { statut: 404, error: 'Lot introuvable' }
  if (batimentId !== null) {
    const objet = await prisma.objetJardin.findFirst({ where: { id: batimentId, userId }, select: { type: true, nom: true } })
    if (!objet || !estBatiment(objet)) return { statut: 400, error: 'Ce bâtiment n’est plus sur votre plan. Choisissez-en un autre.' }
  }
  // Pas de version de fiche ici : le formulaire du lot n'écrit jamais ce champ.
  await prisma.lotAnimaux.updateMany({ where: { id: lotId, userId }, data: { batimentId } })
  return null
}
