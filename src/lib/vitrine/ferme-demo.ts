/**
 * La Ferme du Bois Joli racontée sur une année, pour la vitrine.
 *
 * Les données viennent d'un instantané du compte de démonstration
 * (`ferme-demo.json`, produit par `scripts/vitrine/instantane-ferme.ts`). La
 * taille des plants, l'ordre des bandes et les saisons du verger passent par
 * les mêmes fonctions que le plan 3D de l'application : la page publique ne
 * montre rien que l'application ne sache dessiner.
 *
 * Module pur : aucun import de three.js, utilisable au rendu serveur.
 */

import { getISOWeek } from "date-fns"

import { projeterPlanche } from "@/components/garden/garden3d/projection"
import type { Arbre3D, Garden3DData, Objet3D, Planche3D } from "@/components/garden/garden3d/types"
import { estOuvrable, visiteDePlanche } from "@/components/garden/garden3d/visite"
import { rangJourAnnee } from "@/lib/dates/jours-civils"
import { labelTypeObjet } from "@/lib/jardin/objets-plan"
import { nomDuFruit } from "@/lib/verger/nom-fruit"

import instantane from "./ferme-demo.json"

export const NOM_FERME = "Ferme du Bois Joli"
export const ANNEE_FERME = instantane.annee
/** Nombre de jours de l'année montrée, bornes du curseur : 0 à JOURS - 1. */
export const JOURS = rangJourAnnee(new Date(ANNEE_FERME, 11, 31, 12)) + 1

export type CultureFerme = (typeof instantane.cultures)[number]
export type Zone = "Serre" | "Tunnel" | "Plein champ"

const especes = instantane.especes as Record<string, { couleur: string | null; etalement: number | null; famille: string | null }>

/** Midi local du jour demandé : jamais à cheval sur un changement d'heure. */
export function dateDuJour(jour: number): Date {
  return new Date(ANNEE_FERME, 0, 1 + jour, 12)
}

export function jourDeDate(mois: number, quantieme: number): number {
  return rangJourAnnee(new Date(ANNEE_FERME, mois - 1, quantieme, 12))
}

const versPlan = new Map<string, Planche3D>(
  instantane.planches.map((p) => [
    p.nom,
    {
      id: p.nom,
      nom: `Planche ${p.nom}`,
      largeur: p.largeur,
      longueur: p.longueur,
      posX: p.x,
      posY: p.y,
      rotation2D: 0,
      type: p.type,
      cultures: instantane.cultures.flatMap((c, i) =>
        c.planche !== p.nom
          ? []
          : [
              {
                id: i + 1,
                nbRangs: c.rangs,
                espacement: c.espacement,
                croissance: 0,
                dateSemis: c.semis,
                datePlantation: c.plantation,
                dateRecolte: c.recolte,
                finRecolte: c.fin,
                varieteId: c.variete,
                itp: {
                  espacementRangs: c.espacementRangs,
                  espacement: c.espacement,
                  dureeCulture: c.dureeCulture,
                  dureeRecolte: c.dureeRecolte,
                },
                espece: {
                  id: c.espece,
                  nom: c.espece,
                  couleur: especes[c.espece]?.couleur ?? null,
                  etalement: especes[c.espece]?.etalement ?? null,
                  vivace: false,
                  famille: especes[c.espece]?.famille ? { id: especes[c.espece].famille, couleur: null } : null,
                },
              },
            ],
      ),
    },
  ]),
)

const objets: Objet3D[] = instantane.objets.map((o, i) => ({
  id: i + 1,
  nom: o.nom,
  type: o.type,
  largeur: o.largeur,
  longueur: o.longueur,
  posX: o.x,
  posY: o.y,
  rotation2D: 0,
  couleur: o.couleur,
}))

const nombre = (n: number) => n.toLocaleString("fr-FR", { maximumFractionDigits: 1 })

/** Serres et bâtiments où la visite fait entrer. */
export const OUVRAGES = objets.filter(estOuvrable).map((o) => ({
  id: o.id,
  type: o.type,
  nom: o.nom || labelTypeObjet(o.type),
  axe: o.posX + o.largeur / 2,
  dimensions: `${nombre(o.largeur)} × ${nombre(o.longueur)} m`,
}))

/** Ce qu'il faut ouvrir pour voir une planche ; null en plein champ. */
export function abriDePlanche(nom: string) {
  const planche = versPlan.get(nom)
  return planche ? visiteDePlanche(planche, objets) : null
}

const arbres: Arbre3D[] = instantane.arbres.map((a, i) => ({
  id: i + 1,
  nom: a.nom,
  type: "fruitier",
  especeId: a.espece,
  espece: a.espece,
  variete: a.variete,
  posX: a.x,
  posY: a.y,
  envergure: a.envergure,
  couleur: a.couleur,
  productif: true,
  periodeRecolteVariete: { nom: a.variete, semaineRecolte: a.recolte[0], dureeRecolte: a.recolte[1] },
}))

/** Données de la scène 3D au jour demandé (0 = 1er janvier). */
export function fermeAuJour(jour: number): Garden3DData {
  const date = dateDuJour(jour)
  return {
    jourAnnee: rangJourAnnee(date) + 1,
    semaine: getISOWeek(date),
    planches: [...versPlan.values()].map((p) => projeterPlanche(p, date)),
    objets,
    arbres,
  }
}

const jourMois = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long" })

export function libelleJour(jour: number): string {
  return jourMois.format(dateDuJour(jour)).replace(/^1 /, "1er ")
}

/** « 2026-07-14 » → « 14 juillet » : l'année de l'instantané n'est pas montrée. */
export function libelleDate(iso: string | null): string | null {
  if (!iso) return null
  const [a, m, j] = iso.split("-").map(Number)
  return jourMois.format(new Date(a, m - 1, j, 12)).replace(/^1 /, "1er ")
}

const SAISONS = ["Hiver", "Printemps", "Été", "Automne"] as const
export type Saison = (typeof SAISONS)[number]

export function saisonDuJour(jour: number): Saison {
  return SAISONS[Math.floor(((dateDuJour(jour).getMonth() + 1) % 12) / 3)]
}

/**
 * Rang d'une date sur le curseur : 0 le 1er janvier de l'année montrée, -1 avant.
 * L'année suivante continue à partir de JOURS : ramenée au 31 décembre, une
 * récolte de juillet prochain s'annonçait dans la dernière semaine de l'année.
 */
function rang(iso: string | null): number | null {
  if (!iso) return null
  const [a, m, j] = iso.split("-").map(Number)
  if (a < ANNEE_FERME) return -1
  const jour = rangJourAnnee(new Date(a, m - 1, j, 12))
  return a > ANNEE_FERME ? JOURS + jour : jour
}

export interface Travaux {
  semis: string[]
  plantations: string[]
  recoltes: string[]
}

const unique = (noms: string[]) => [...new Set(noms)].sort((a, b) => a.localeCompare(b, "fr"))

/** Ce qui se fait à la ferme dans les sept jours qui suivent le jour affiché. */
export function travauxDeLaSemaine(jour: number): Travaux {
  const dans = (iso: string | null) => {
    const r = rang(iso)
    return r !== null && r >= jour && r < jour + 7
  }
  const recoltesVerger = instantane.arbres.filter((a) => {
    const semaine = getISOWeek(dateDuJour(jour))
    return semaine >= a.recolte[0] && semaine < a.recolte[0] + a.recolte[1]
  })
  const enRecolte = instantane.cultures.filter((c) => {
    const debut = rang(c.recolte)
    const fin = rang(c.fin)
    // La phacélie est un engrais vert : elle se fauche, elle ne se récolte pas.
    return c.espece !== "Phacélie" && debut !== null && fin !== null && debut < jour + 7 && fin >= jour
  })
  return {
    semis: unique(instantane.cultures.filter((c) => dans(c.semis)).map((c) => c.espece)),
    plantations: unique(instantane.cultures.filter((c) => dans(c.plantation)).map((c) => c.espece)),
    recoltes: unique([...enRecolte.map((c) => c.espece), ...recoltesVerger.map((a) => nomDuFruit(a.espece))]),
  }
}

export interface FichePlanche {
  nom: string
  zone: string
  dimensions: string
  cultures: Array<{
    espece: string
    variete: string | null
    croissance: number
    implantation: string
    dates: Array<[etape: string, date: string]>
  }>
  suivante: { espece: string; date: string } | null
}

/** Fiche lisible d'une planche au jour affiché, avec la culture qui suivra. */
export function fichePlanche(nom: string, jour: number): FichePlanche | null {
  const plan = versPlan.get(nom)
  const source = instantane.planches.find((p) => p.nom === nom)
  if (!plan || !source) return null
  const projetee = projeterPlanche(plan, dateDuJour(jour))
  const aVenir = instantane.cultures
    .filter((c) => c.planche === nom)
    .map((c) => ({ c, debut: rang(c.plantation ?? c.semis) }))
    .filter(({ debut }) => debut !== null && debut > jour)
    .sort((a, b) => a.debut! - b.debut!)[0]
  return {
    nom,
    zone: source.type,
    dimensions: `${nombre(source.longueur)} × ${nombre(source.largeur)} m`,
    cultures: projetee.cultures.map((c) => {
      const origine = instantane.cultures[c.id - 1]
      const etapes: Array<[string, string | null]> = [
        ["Semis", libelleDate(origine.semis)],
        ["Plantation", libelleDate(origine.plantation)],
        [origine.espece === "Phacélie" ? "Fauche" : "Récolte", libelleDate(origine.recolte)],
      ]
      const rangs = origine.rangs ? `${origine.rangs} ${origine.rangs > 1 ? "rangs" : "rang"}` : null
      const pied = origine.espacement ? `un plant tous les ${origine.espacement} cm` : null
      return {
        espece: origine.espece,
        variete: origine.variete,
        croissance: Math.round(c.croissance * 100),
        implantation: [rangs, pied].filter(Boolean).join(", "),
        dates: etapes.filter((e): e is [string, string] => e[1] !== null),
      }
    }),
    suivante: aVenir ? { espece: aVenir.c.espece, date: libelleDate(aVenir.c.plantation ?? aVenir.c.semis)! } : null,
  }
}

/** Chiffres de la ferme, pour les textes : jamais recopiés à la main. */
export const CHIFFRES = {
  planches: instantane.planches.length,
  arbres: instantane.arbres.length,
  /** Cultures mises en place dans l'année, hors reports de l'hiver précédent. */
  cultures: instantane.cultures.filter((c) => (c.plantation ?? c.semis ?? "").startsWith(String(ANNEE_FERME))).length,
  especes: new Set(instantane.cultures.map((c) => c.espece)).size,
}
