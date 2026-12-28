/** Tout ce qui a fait bouger des lots, avec sa date : la matière de `effectif-au-jour.ts`. */
import type { Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { todayLocalISO } from '@/lib/format-utils'
import { jourCivilStocke } from '@/lib/jour-civil'
import { nomAnimal, nomLot } from './cible'
import { estAjoutee, type FaitsLot } from './effectif-au-jour'
import { effectifsDuCompteur } from './effectif-compteur'

type Db = Prisma.TransactionClient
const jourDe = (d: Date | null | undefined) => jourCivilStocke(d ?? null)
const RAISONS: Record<string, string> = { mort: 'mort', vendu: 'vente', abattu: 'abattage' }
const groupes = <T>(liste: T[], cle: (x: T) => number | null) => {
  const par = new Map<number, T[]>()
  for (const x of liste) { const k = cle(x); if (k !== null) par.set(k, [...(par.get(k) ?? []), x]) }
  return (k: number): T[] => par.get(k) ?? []
}

export type LotDate = { id: number; nom: string; espece: string; statut: string; faits: FaitsLot }

export async function chargerFaitsLots(userId: string, db: Db = prisma, ids?: number[]): Promise<{ lots: LotDate[]; lotDeLaFiche: (animalId: number, jour: string) => number | null }> {
  const lots = await db.lotAnimaux.findMany({
    where: { userId, ...(ids && { id: { in: ids } }) },
    orderBy: [{ especeAnimaleId: 'asc' }, { nom: 'asc' }, { id: 'asc' }],
    select: { id: true, nom: true, statut: true, dateArrivee: true, dateReforme: true, createdAt: true, quantiteInitiale: true, quantiteActuelle: true, especeAnimale: { select: { nom: true } } },
  })
  const lotIds = lots.map((l) => l.id)
  const dansLots = { userId, lotId: { in: lotIds } }
  const [effectifs, naissances, abattages, mouvements, affectations, rattachees] = await Promise.all([
    effectifsDuCompteur(userId, lots, db),
    db.naissanceAnimale.findMany({ where: dansLots, select: { lotId: true, date: true, nombreVivants: true, createdAt: true } }),
    db.abattage.findMany({ where: { ...dansLots, annule: false }, select: { lotId: true, animalId: true, date: true, quantite: true, createdAt: true } }),
    db.mouvementEffectifLot.findMany({ where: { ...dansLots, annuleLe: null }, orderBy: [{ date: 'asc' }, { createdAt: 'asc' }], select: { id: true, lotId: true, date: true, nature: true, quantite: true, motif: true, dejaRetiree: true, compte: true, sansDate: true, avantComptage: true, createdAt: true } }),
    db.historiqueLotAnimal.findMany({ where: dansLots, orderBy: { dateDebut: 'asc' }, select: { id: true, lotId: true, animalId: true, dateDebut: true, dateFin: true, enPlus: true, sortieComptee: true, createdAt: true } }),
    db.animal.findMany({ where: dansLots, select: { id: true } }),
  ])
  const fiches = new Map((await db.animal.findMany({
    where: { userId, id: { in: [...new Set([...affectations.map((a) => a.animalId), ...rattachees.map((a) => a.id)])] } },
    select: { id: true, nom: true, identifiant: true, statut: true, lotId: true, dateSortie: true, dateArrivee: true, dateNaissance: true, createdAt: true },
  })).map((a) => [a.id, a]))
  const lotDe = (x: { lotId: number | null }) => x.lotId
  const [passagesDe, tuesDe, nesDe, mouvementsDe, membresDe] = [groupes(affectations, lotDe), groupes(abattages, lotDe), groupes(naissances, lotDe), groupes(mouvements, lotDe), groupes([...fiches.values()], lotDe)]
  const resultat = lots.map((l): LotDate => {
    const siens = passagesDe(l.id), tues = tuesDe(l.id), passagesDeLaFiche = groupes(siens, (a) => a.animalId), tuees = new Map(tues.map((a) => [a.animalId, a]))
    // Déjà noté quand on a compté ce jour-là : compris dans le comptage.
    const comptages = new Map(mouvementsDe(l.id).flatMap((m) => (m.compte !== null ? [[jourDe(m.date)!, m.createdAt] as const] : [])))
    const avantComptage = (jour: string, note: Date | undefined) => note !== undefined && note <= (comptages.get(jour) ?? 0)
    const animaux = [...new Set([...siens.map((a) => a.animalId), ...membresDe(l.id).map((f) => f.id)])]
    // Clos sans date : ce qu'il lui restait est parti on ne sait quand.
    const clotureInconnue = l.statut !== 'actif' && l.dateReforme === null
    return {
      id: l.id, nom: nomLot(l), espece: l.especeAnimale.nom, statut: l.statut,
      faits: {
        arrivee: jourDe(l.dateArrivee ?? l.createdAt)!, arriveeConnue: l.dateArrivee !== null,
        fermeture: l.statut === 'actif' ? null : jourDe(l.dateReforme) ?? todayLocalISO(), clotureInconnue,
        initiale: l.quantiteInitiale,
        presentes: effectifs.get(l.id)?.effectifCalcule ?? l.quantiteActuelle,
        naissances: nesDe(l.id).map((n) => { const jour = jourDe(n.date)!; return { jour, tetes: n.nombreVivants, avantComptage: avantComptage(jour, n.createdAt) } }),
        abattages: tues.map((a) => { const jour = jourDe(a.date)!; return { jour, tetes: a.quantite, avantComptage: avantComptage(jour, a.createdAt) } }),
        mouvements: mouvementsDe(l.id).map((m) => ({ id: m.id, jour: jourDe(m.date)!, nature: m.nature, quantite: m.quantite, motif: m.motif, dejaRetiree: m.dejaRetiree, compte: m.compte, sansDate: m.sansDate, avantComptage: m.avantComptage })),
        // Une fiche effacée ne compte plus, comme dans l'effectif du jour.
        fiches: animaux.flatMap((id) => {
          const f = fiches.get(id)
          if (!f) return []
          const passages = passagesDeLaFiche(id), ici = f.lotId === l.id, dernier = passages.at(-1)
          const presente = ici && f.statut === 'actif', depart = ici ? null : jourDe(dernier?.dateFin)
          // Morte puis détachée du lot : elle l'a quitté le jour de sa mort.
          const fin = f.statut === 'actif' ? null : jourDe(f.dateSortie)
          const parSortie = ici || (fin !== null && (depart === null || fin < depart))
          const quitte = 'a quitté le lot', commun = { animalId: id, nom: nomAnimal(f) }
          const entree = jourDe(dernier?.dateDebut ?? f.dateArrivee ?? f.dateNaissance ?? f.createdAt)!, sortie = presente ? null : parSortie ? fin : depart, tuee = tuees.get(id)
          const bornes = (p: (typeof passages)[number], jourSortie: string | null) => ({ entreeAvantComptage: avantComptage(jourDe(p.dateDebut)!, p.createdAt), sortieAvantComptage: jourSortie !== null && jourDe(p.sortieComptee) === jourSortie })
          return [
            ...passages.slice(0, -1).map((p, rang) => ({ ...commun, ...bornes(p, jourDe(p.dateFin)), passageId: p.id, entree: jourDe(p.dateDebut)!, ajoutee: estAjoutee(p, rang), presente: false, sortie: jourDe(p.dateFin), comptee: true, raison: quitte })),
            {
              ...commun, ...(dernier && bornes(dernier, sortie)), ...(tuee && sortie !== null && { sortieAvantComptage: avantComptage(sortie, tuee.createdAt) }), passageId: dernier?.id, entree, ajoutee: !!dernier && estAjoutee(dernier, passages.length - 1),
              presente, sortie, comptee: !tuee, raison: parSortie ? RAISONS[f.statut] ?? 'sortie' : quitte,
            },
          ]
        }),
      },
    }
  })
  const lotsDeLaFiche = groupes(affectations, (a) => a.animalId)
  return {
    lots: resultat,
    lotDeLaFiche: (animalId, jour) => lotsDeLaFiche(animalId).findLast((a) => jourDe(a.dateDebut)! <= jour && (a.dateFin === null || jourDe(a.dateFin)! > jour))?.lotId
      // Rattachée avant que l'historique existe : son lot du moment est le seul connu.
      ?? (lotsDeLaFiche(animalId).length ? null : fiches.get(animalId)?.lotId ?? null),
  }
}
