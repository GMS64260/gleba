/**
 * Élevage des bâtiments du plan, lu par `GET /api/elevage/batiments`. Rien n'est
 * recalculé ici : l'effectif vient de `effectif.ts`, les soins de l'agenda, les
 * délais d'attente de `attentes-query.ts`. Ce module les range par bâtiment.
 */
import prisma from '@/lib/prisma'
import { chargerSoinsAttendus } from '@/lib/elevage/agenda.server'
import { allures, ENFANCE_MAX, type BeteLue, type NaissanceLue } from '@/lib/elevage/allures'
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

export type Suivi = { soins: SoinLot[]; attentes: AttenteLot[] }

/** Un membre du lot, et depuis quand : un traitement donné au lot avant son arrivée ne le concerne pas. */
export type Bete = { id: number; lotId: number | null; dateArrivee: Date | null; dateNaissance: Date | null }

/**
 * Soins à faire et délais d'attente en cours. `lots` : ceux du lot et de toutes ses bêtes, où
 * qu'elles soient, car leur lait part dans le même tank. `deLaBete` : les siens et ceux donnés à
 * tout son lot, comme sur sa fiche.
 */
export async function chargerSuivi(userId: string, maintenant: Date): Promise<{ lots: Map<number, Suivi>; deLaBete: (b: Bete) => Suivi }> {
  const [soins, attentes] = await Promise.all([
    chargerSoinsAttendus(userId, { horizonJours: HORIZON_SOINS_A_PLANIFIER_J, maintenant }),
    chargerAttentesConsolidees(userId, maintenant),
  ])
  const visees = new Set<number>()
  for (const s of soins) if (s.animalId != null) visees.add(s.animalId)
  for (const { cible } of attentes) if (cible.type === 'animal' && cible.id != null) visees.add(cible.id)
  const lotDe = new Map(visees.size === 0 ? [] : (await prisma.animal.findMany({
    where: { userId, id: { in: [...visees] } }, select: { id: true, lotId: true },
  })).map((a) => [a.id, a.lotId]))

  const lots = new Map<number, Suivi>(), betes = new Map<number, Suivi>(), aToutLeLot = new Map<number, Suivi>()
  const derniereInjection = new Map(attentes.map((a) => [a.key, a.derniereInjection]))
  const dans = (suivis: Map<number, Suivi>, id: number | null | undefined) => {
    if (id == null) return null
    const suivi = suivis.get(id) ?? { soins: [], attentes: [] }
    suivis.set(id, suivi)
    return suivi
  }
  /** Tous ceux que ce soin concerne : la bête et son lot, ou le lot et chacun de ses membres. */
  const concernes = (animalId: number | null, lotId: number | null) =>
    animalId != null ? [dans(betes, animalId), dans(lots, lotDe.get(animalId))] : [dans(lots, lotId), dans(aToutLeLot, lotId)]
  for (const s of [...soins].sort((a, b) => (a.echeance.joursRestants ?? 0) - (b.echeance.joursRestants ?? 0))) {
    const soin = { id: s.echeance.id, libelle: s.libelle, cible: s.animalId == null ? null : s.cible, joursRestants: s.echeance.joursRestants ?? 0 }
    for (const suivi of concernes(s.animalId, s.lotId)) suivi?.soins.push(soin)
  }
  const jour = (fin: Date | null) => remiseVente(fin)?.toISOString() ?? null
  for (const a of attentes) {
    const { type, id, nom, label } = a.cible
    const attente = {
      id: a.key, cible: type === 'lot' ? null : nom && nom !== label ? `${nom} · ${label}` : label, traitement: a.traitement,
      lait: jour(a.finAttenteLait), oeufs: jour(a.finAttenteOeufs), viande: jour(a.finAttenteViande),
    }
    for (const suivi of concernes(type === 'animal' ? id : null, type === 'lot' ? id : null)) suivi?.attentes.push(attente)
  }
  const deLaBete = ({ id, lotId, dateArrivee, dateNaissance }: Bete): Suivi => {
    const sien = betes.get(id), duLot = lotId == null ? undefined : aToutLeLot.get(lotId), depuis = dateArrivee ?? dateNaissance
    return {
      soins: [...(sien?.soins ?? []), ...(duLot?.soins ?? []).map((s) => ({ ...s, cible: 'tout le lot' }))].sort((a, b) => a.joursRestants - b.joursRestants),
      // Arrivée le jour même du traitement : elle a pu le recevoir, on le lui compte.
      attentes: [...(sien?.attentes ?? []), ...(duLot?.attentes.filter((a) => !depuis || derniereInjection.get(a.id)!.getTime() + 86_400_000 > depuis.getTime()) ?? [])],
    }
  }
  return { lots, deLaBete }
}

/** Ce qu'il faut lire d'un lot pour `resumerLot`. */
export const CHAMPS_LOT = {
  id: true, nom: true, quantiteInitiale: true, quantiteActuelle: true, batimentId: true,
  especeAnimale: { select: { id: true, nom: true, production: true, filiere: true } },
} as const

type LotLu = {
  id: number; nom: string | null; quantiteActuelle: number
  especeAnimale: { id: string; nom: string; filiere: string }
}

export const resumerLot = (l: LotLu, effectifs: Awaited<ReturnType<typeof reconstituerEffectifsLots>>) => ({
  id: l.id,
  nom: nomLot(l),
  espece: libelleEspeceAnimale(l.especeAnimale),
  famille: familleEspece(l.especeAnimale.id),
  tetes: effectifs.get(l.id)?.effectifCalcule ?? l.quantiteActuelle,
})

/** Le suivi tel qu'on l'affiche : un chien n'a pas de délai d'attente, ce qui ne se lit pas « aucun ». */
export const suiviSelonFiliere = (suivi: Suivi | undefined, filiere: string) => ({
  soins: suivi?.soins ?? [],
  attentes: capacites(coerceFiliere(filiere)).delaisAttente ? suivi?.attentes ?? [] : null,
})

export const decrireBatiment = (o: { id: number; nom: string | null; type: string; largeur: number; longueur: number }) =>
  ({ id: o.id, nom: nommerOuvrage(o), type: typeOuvrage(o), largeur: o.largeur, longueur: o.longueur, ouvrable: estOuvrable(o) })

interface Habitants { betes: BeteLue[]; naissances: NaissanceLue[] }

/** De quoi dessiner les bêtes de ces lots, sans rien qui les nomme. */
async function chargerHabitants(userId: string, lots: readonly { id: number }[], maintenant: Date): Promise<Map<number, Habitants>> {
  const parLot = new Map(lots.map((l): [number, Habitants] => [l.id, { betes: [], naissances: [] }]))
  if (parLot.size === 0) return parLot
  const deCesLots = { userId, lotId: { in: [...parLot.keys()] } }
  const [betes, naissances] = await Promise.all([
    prisma.animal.findMany({
      where: { ...deCesLots, statut: STATUT_ACTIF },
      select: { lotId: true, especeAnimaleId: true, race: true, raceAnimale: { select: { nom: true } }, sexe: true, dateNaissance: true, couleur: true },
      orderBy: { id: 'asc' },
    }),
    // Comme pour les pondeuses : les petits d'une naissance qui n'ont pas encore leur fiche.
    prisma.naissanceAnimale.findMany({
      where: { ...deCesLots, date: { gte: new Date(maintenant.getTime() - ENFANCE_MAX) } },
      select: { lotId: true, date: true, nombreVivants: true, _count: { select: { petits: { where: { animalId: { not: null } } } } } },
      orderBy: { date: 'desc' },
    }),
  ])
  for (const { lotId, ...bete } of betes) if (lotId != null) parLot.get(lotId)?.betes.push(bete)
  for (const { lotId, date, nombreVivants, _count } of naissances) if (lotId != null) parLot.get(lotId)?.naissances.push({ date, nombre: nombreVivants - _count.petits })
  return parLot
}

export async function chargerElevageDesBatiments(userId: string, maintenant = new Date()): Promise<ElevageDesBatiments> {
  const [objets, lotsLus, animauxHorsLot, parcelles] = await Promise.all([
    prisma.objetJardin.findMany({ where: { userId }, select: { id: true, nom: true, type: true, largeur: true, longueur: true } }),
    prisma.lotAnimaux.findMany({
      where: { userId, statut: 'actif' },
      select: CHAMPS_LOT,
      orderBy: { id: 'asc' },
    }),
    // Comme le stock de cheptel : une bête restée active dans un lot terminé n'est dans aucun lot présent.
    prisma.animal.count({ where: { userId, statut: STATUT_ACTIF, OR: [{ lotId: null }, { lot: { statut: { not: 'actif' } } }] } }),
    prisma.parcelleGeo.findMany({ where: { userId }, select: { id: true, nom: true }, orderBy: { nom: 'asc' } }),
  ])
  // Des ruches se posent sur une parcelle (Pâturage), pas dans un bâtiment.
  const lots = lotsLus.filter((l) => !estLotApicole(l))
  const auBatiment = lots.filter((l) => l.batimentId != null)
  const [effectifs, suivis, habitants] = await Promise.all([
    reconstituerEffectifsLots(userId, lots),
    auBatiment.length > 0 ? chargerSuivi(userId, maintenant).then((s) => s.lots) : new Map<number, Suivi>(),
    chargerHabitants(userId, auBatiment, maintenant),
  ])
  const loges = (batimentId: number) => auBatiment.filter((l) => l.batimentId === batimentId).map((l) => {
    const resume = resumerLot(l, effectifs), { betes = [], naissances } = habitants.get(l.id) ?? {}
    return {
      ...resume, ...suiviSelonFiliere(suivis.get(l.id), l.especeAnimale.filiere),
      allures: allures({ espece: l.especeAnimale, tetes: resume.tetes, arrivees: l.quantiteInitiale, naissances }, betes, maintenant),
    }
  })
  return {
    batiments: objets
      .map((o) => ({ ...decrireBatiment(o), lots: loges(o.id) }))
      // Un bâtiment devenu autre chose sur le plan reste listé tant qu'un lot y est noté.
      .filter((b) => b.lots.length > 0 || estBatiment(b))
      .sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { numeric: true })),
    sansBatiment: lots.filter((l) => l.batimentId == null).map((l) => resumerLot(l, effectifs)).filter((l) => l.tetes > 0),
    animauxHorsLot,
    parcelles,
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
