/**
 * Le plan de culture de la Ferme du Bois Joli, planche par planche.
 *
 * Même instantané que la vue 3D (`ferme-demo.json`). Une culture occupe sa
 * planche de sa plantation (ou de son semis en place) à la fin de sa récolte ;
 * le semis en pépinière n'occupe rien et n'est donc pas tracé.
 */

import { rangJourAnnee } from "@/lib/dates/jours-civils"

import instantane from "./ferme-demo.json"
import { ANNEE_FERME, JOURS, libelleDate } from "./ferme-demo"

export interface BarreCulture {
  espece: string
  variete: string | null
  /** Positions en pourcentage de l'année, bornées à l'année montrée. */
  debut: number
  recolte: number
  fin: number
  /** Couloir dans la planche, quand deux cultures la partagent. */
  couloir: number
  phrase: string
}

export interface LignePlanche {
  nom: string
  dimensions: string
  couloirs: number
  barres: BarreCulture[]
}

export interface ZonePlan {
  zone: string
  planches: LignePlanche[]
}

/** Rang dans l'année, négatif ou au-delà de l'année pour les cultures d'hiver. */
function rang(iso: string): number {
  const [a, m, j] = iso.split("-").map(Number)
  return rangJourAnnee(new Date(a, m - 1, j, 12)) + (a - ANNEE_FERME) * 365
}

const borner = (r: number) => (Math.min(JOURS, Math.max(0, r)) / JOURS) * 100

function phrase(c: (typeof instantane.cultures)[number]): string {
  const etapes = [
    c.semis && `${c.plantation ? "semis en pépinière" : "semis en place"} le ${libelleDate(c.semis)}`,
    c.plantation && `plantation le ${libelleDate(c.plantation)}`,
    // La phacélie est un engrais vert : elle se fauche, elle ne se récolte pas.
    c.recolte && (c.espece === "Phacélie" ? `fauche à partir du ${libelleDate(c.recolte)}` : `récolte du ${libelleDate(c.recolte)} au ${libelleDate(c.fin)}`),
  ].filter(Boolean)
  return `${c.espece}${c.variete ? ` (${c.variete})` : ""} : ${etapes.join(", ")}`
}

function ligne(planche: (typeof instantane.planches)[number]): LignePlanche {
  const cultures = instantane.cultures
    .filter((c) => c.planche === planche.nom && (c.plantation ?? c.semis) && c.fin)
    .map((c) => ({ c, debut: rang((c.plantation ?? c.semis)!), recolte: rang(c.recolte ?? c.fin!), fin: rang(c.fin!) }))
    .filter(({ debut, fin }) => fin >= 0 && debut < JOURS)
    .sort((a, b) => a.debut - b.debut)
  const fins: number[] = []
  const barres = cultures.map(({ c, debut, recolte, fin }) => {
    let couloir = fins.findIndex((f) => f <= debut)
    if (couloir < 0) couloir = fins.length
    fins[couloir] = fin
    return { espece: c.espece, variete: c.variete, debut: borner(debut), recolte: borner(recolte), fin: borner(fin), couloir, phrase: phrase(c) }
  })
  const nombre = (n: number) => n.toLocaleString("fr-FR", { maximumFractionDigits: 1 })
  return { nom: planche.nom, dimensions: `${nombre(planche.longueur)} × ${nombre(planche.largeur)} m`, couloirs: Math.max(1, fins.length), barres }
}

const ZONES: [prefixe: string, zone: string][] = [
  ["A", "Serre"],
  ["C", "Tunnel"],
  ["B", "Plein champ"],
]

export const PLAN_DE_CULTURE: ZonePlan[] = ZONES.map(([prefixe, zone]) => ({
  zone,
  planches: instantane.planches
    .filter((p) => p.zone === prefixe)
    .sort((a, b) => a.nom.localeCompare(b.nom, "fr", { numeric: true }))
    .map(ligne),
}))

/** Surface cultivée totale, en mètres carrés. */
export const SURFACE_PLANCHES = Math.round(instantane.planches.reduce((s, p) => s + p.largeur * p.longueur, 0))
