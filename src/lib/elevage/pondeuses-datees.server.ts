/**
 * Pondeuses présentes un jour donné, lots partis depuis compris.
 *
 * Tickets du 2026-12-28 : un lot arrivé en 2026 faisait passer le taux de ponte
 * de décembre 2025 de 14,7 à 9,1 % et l'ancien compte lisait le cheptel
 * d'aujourd'hui pour toutes les périodes. Le taux rapporte désormais les œufs
 * aux pondeuses présentes chaque jour de la période.
 */
import type { Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { todayLocalISO } from '@/lib/format-utils'
import { jourCivilStocke } from '@/lib/jour-civil'
import { lireCheptelDate, type CheptelAuJour } from './effectif-au-jour.server'
import { ageEntreePonteJours, nominatifPondeur, tetesNonPondeusesNaissance, WHERE_ESPECE_PONDEUSE } from './pondeuses'
import { tauxPonteJour } from './taux-ponte'

export type PondeusesDuJour = { jour: string; total: number; especes: { id: string; nom: string; pondeuses: number }[] }

const ESPECE = { select: { id: true, nom: true, dureeElevage: true } } as const

export async function pondeusesParJour(
  userId: string,
  jours: string[],
  cheptel?: (jour: string) => CheptelAuJour,
  db: Prisma.TransactionClient = prisma,
): Promise<PondeusesDuJour[]> {
  const [auJour, lots, fiches, naissances] = await Promise.all([
    cheptel ?? lireCheptelDate(userId, db),
    db.lotAnimaux.findMany({ where: { userId, especeAnimale: WHERE_ESPECE_PONDEUSE }, select: { id: true, especeAnimale: ESPECE } }),
    db.animal.findMany({ where: { userId, especeAnimale: WHERE_ESPECE_PONDEUSE }, select: { id: true, sexe: true, dateNaissance: true, especeAnimale: ESPECE } }),
    db.naissanceAnimale.findMany({
      where: { userId, lot: { especeAnimale: WHERE_ESPECE_PONDEUSE } },
      select: { lotId: true, date: true, nombreVivants: true, _count: { select: { petits: { where: { animalId: { not: null } } } } } },
    }),
  ])
  const especeDuLot = new Map(lots.map((l) => [l.id, l.especeAnimale])), fichesParId = new Map(fiches.map((f) => [f.id, f]))
  const nes = naissances.map((n) => ({ lotId: n.lotId, jour: jourCivilStocke(n.date)!, nombreVivants: n.nombreVivants, fichesCreees: n._count.petits }))
  return jours.map((jour) => {
    const reference = new Date(jour), present = jour >= todayLocalISO(), { lots: presents, animaux } = auJour(jour)
    const especes = new Map<string, PondeusesDuJour['especes'][number]>()
    const ajouter = (e: { id: string; nom: string }, pondeuses: number) => {
      const ligne = especes.get(e.id) ?? { id: e.id, nom: e.nom, pondeuses: 0 }
      ligne.pondeuses += pondeuses
      especes.set(e.id, ligne)
    }
    for (const lot of presents) {
      const espece = especeDuLot.get(lot.id)
      if (!espece) continue
      // L'effectif d'aujourd'hui comprend une naissance notée d'avance, pas celui d'un jour passé.
      const jeunes = nes.filter((n) => n.lotId === lot.id && (present || n.jour <= jour))
        .reduce((s, n) => s + tetesNonPondeusesNaissance({ ...n, date: new Date(n.jour) }, ageEntreePonteJours(espece), reference), 0)
      ajouter(espece, Math.max(0, lot.collectif - jeunes))
    }
    for (const { id } of animaux) {
      const fiche = fichesParId.get(id)
      if (fiche) ajouter(fiche.especeAnimale, nominatifPondeur(fiche, ageEntreePonteJours(fiche.especeAnimale), reference) ? 1 : 0)
    }
    const liste = [...especes.values()]
    return { jour, total: liste.reduce((s, e) => s + e.pondeuses, 0), especes: liste }
  })
}

const auDixieme = (n: number) => Math.round(n * 10) / 10

/** Taux observé et attendu, chaque pondeuse comptant pour ses seuls jours de présence. `null` sans pondeuse. */
export function tauxPontePeriode(jours: PondeusesDuJour[], oeufs: number): { observe: number; attendu: number; moyenne: number } | null {
  const presences = jours.reduce((s, j) => s + j.total, 0)
  if (presences === 0) return null
  const attendus = jours.reduce((s, j) => s + j.especes.reduce((t, e) => t + e.pondeuses * tauxPonteJour(e.nom, new Date(`${j.jour}T12:00:00`)), 0), 0)
  return { observe: auDixieme((oeufs / presences) * 100), attendu: auDixieme(attendus / presences), moyenne: auDixieme(presences / jours.length) }
}
