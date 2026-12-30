/**
 * Calendrier d'une fiche publique : ce qu'on sait dire, avec sa source, sur le
 * moment de semer, de planter, de tailler et de récolter une espèce.
 *
 * Légumes : itinéraires INRAE résumés dans `lib/vitrine/calendrier-cultures`.
 * Arbres et arbustes : profils d'entretien de l'application. Une espèce sans
 * l'un ni l'autre n'a pas de calendrier : la fiche se tait plutôt que de
 * publier une grille devinée.
 */

import { TREE_CARE_PROFILES } from "@/lib/tree-care-calendar"
import { enMots, GROUPES_CALENDRIER, modeEnMots, segments, type LieuCulture } from "@/lib/vitrine/calendrier-cultures"
import { enClair, moisEnMots, segmentsMois } from "@/lib/vitrine/calendrier-verger"

export type Segment = { gauche: number; largeur: number }

export interface LigneCalendrier {
  /** « Sous abri », « Batavia, plein champ », « Taille »… */
  titre: string
  pistes: { couleur: "bg-paille" | "bg-sauge" | "bg-argile"; segments: Segment[] }[]
  phrase: string
}

/** Ce qu'un calendrier peut dater, dans l'ordre où on le lit. */
export type Geste = "semis" | "plantation" | "mise en place" | "taille" | "récolte"

export interface CalendrierFiche {
  type: "culture" | "arbre"
  /** Ce que ce calendrier date vraiment : les titres n'annoncent rien d'autre. */
  gestes: Geste[]
  lignes: LigneCalendrier[]
  /** Une ou deux phrases qui répondent à « quand ? » avant tout tableau. */
  resume: string
}

const ouvrir = (texte: string) => texte.charAt(0).toLocaleUpperCase("fr") + texte.slice(1)
const fermer = (texte: string) => texte.charAt(0).toLocaleLowerCase("fr") + texte.slice(1)

function phraseLieu(l: LieuCulture) {
  const recolte = l.recolte.length ? `récolte ${enMots(l.recolte)}` : "récolte les années suivantes"
  return `${modeEnMots(l.mode).toLocaleLowerCase("fr")} ${enMots(l.pose)}, ${recolte}`
}

function calendrierCulture(especeId: string, nom: string): CalendrierFiche | null {
  const cultures = GROUPES_CALENDRIER.flatMap((g) => g.cultures).filter((c) => c.espece === especeId)
  if (!cultures.length) return null
  const lignes = cultures.flatMap((c) =>
    c.lieux.map((l) => ({
      titre: cultures.length > 1 ? `${c.nom}, ${l.lieu.toLocaleLowerCase("fr")}` : l.lieu,
      pistes: [
        { couleur: "bg-paille" as const, segments: l.pose.flatMap(segments) },
        { couleur: "bg-sauge" as const, segments: l.recolte.flatMap(segments) },
      ],
      phrase: `${ouvrir(phraseLieu(l))}.`,
    })),
  )
  const modes = cultures.flatMap((c) => c.lieux.flatMap((l) => l.mode))
  const gestes: Geste[] = []
  if (modes.includes("Semis")) gestes.push("semis")
  if (modes.includes("Plantation")) gestes.push("plantation")
  // Les itinéraires de la roquette ne disent pas si elle se sème ou se plante.
  if (!modes.length) gestes.push("mise en place")
  gestes.push("récolte")
  // Le résumé suit la culture du même nom que la fiche, sinon la première.
  const principale = cultures.find((c) => c.nom === nom) ?? cultures[0]
  const resume = principale.lieux.map((l) => `${l.lieu === "Sous abri" ? "sous abri" : "en plein champ"}, ${phraseLieu(l)}`).join(" ; ")
  return { type: "culture", gestes, lignes, resume: `${principale.nom} : ${resume}.` }
}

function calendrierArbre(especeId: string, nom: string): CalendrierFiche | null {
  const operations = TREE_CARE_PROFILES.find((p) => p.espece === especeId)?.operations ?? []
  const tailles = operations.filter((o) => o.type === "taille")
  const recoltes = operations.filter((o) => o.type === "recolte")
  if (!tailles.length && !recoltes.length) return null
  const lignes: LigneCalendrier[] = [
    ...tailles.map((o) => ({
      titre: enClair(o.label, especeId),
      pistes: [{ couleur: "bg-argile" as const, segments: segmentsMois([o.moisDebut, o.moisFin]) }],
      phrase: `${ouvrir(moisEnMots([o.moisDebut, o.moisFin]))}.`,
    })),
    ...recoltes.map((o) => ({
      titre: enClair(o.label, especeId),
      pistes: [{ couleur: "bg-sauge" as const, segments: segmentsMois([o.moisDebut, o.moisFin]) }],
      phrase: `${ouvrir(moisEnMots([o.moisDebut, o.moisFin]))}.`,
    })),
  ]
  const gestes: Geste[] = []
  if (tailles.length) gestes.push("taille")
  if (recoltes.length) gestes.push("récolte")
  const dire = (o: (typeof operations)[number]) => `${fermer(enClair(o.label, especeId))} ${moisEnMots([o.moisDebut, o.moisFin])}`
  return { type: "arbre", gestes, lignes, resume: `${nom} : ${[...tailles, ...recoltes].map(dire).join(", ")}.` }
}

export function calendrierFiche(especeId: string, nom: string): CalendrierFiche | null {
  return calendrierCulture(especeId, nom) ?? calendrierArbre(especeId, nom)
}

const enumerer = (mots: string[]) => (mots.length > 1 ? `${mots.slice(0, -1).join(", ")} et ${mots[mots.length - 1]}` : mots.join(""))

const VERBES: Record<Geste, string> = {
  semis: "semer",
  plantation: "planter",
  "mise en place": "installer",
  taille: "tailler",
  récolte: "récolter",
}

/** Titre du calendrier dans la page : « Quand planter et récolter », sans semer s'il n'en dit rien. */
export const titreCalendrier = (calendrier: CalendrierFiche) => `Quand ${enumerer(calendrier.gestes.map((g) => VERBES[g]))}`

/**
 * Titre d'onglet : ce que la fiche contient vraiment, dans les mots de la
 * recherche. `semisDate` : un itinéraire de la fiche donne la semaine de semis,
 * même quand le calendrier ne connaît que la plantation (tomate, poireau).
 * Avec « | Gleba », Google coupe au-delà de 60 signes : un nom long se passe des variétés.
 */
export function titreFiche(nom: string, calendrier: CalendrierFiche | null, varietes: number, semisDate = false) {
  if (!calendrier && varietes === 0) return `${nom} : fiche de culture`
  const contenu: string[] = calendrier ? [...calendrier.gestes] : ["culture", "besoins"]
  if (calendrier?.type === "culture" && semisDate && !contenu.includes("semis")) contenu.unshift("semis")
  const titre = `${nom} : ${enumerer(contenu)}`
  if (varietes === 0) return titre
  const complet = `${nom} : ${enumerer([...contenu, "variétés"])}`
  return complet.length > 52 ? titre : complet
}

/** Sans calendrier, la fiche se présente par son nom latin et sa famille botanique, ce que l'on cherche alors. */
function presentation(nom: string, latin?: string | null, famille?: string | null) {
  // « Annonacées (corossols) » perd sa parenthèse ; « Couverts végétaux » n'est pas une famille.
  const botanique = famille?.replace(/\s*\(.*\)$/, "")
  return `${nom}${latin ? ` (${latin})` : ""}${botanique?.endsWith("acées") ? `, famille des ${botanique}` : ""} : fiche de culture.`
}

/** Description des résultats de recherche : la réponse d'abord, coupée entre deux phrases. */
export function descriptionFiche(nom: string, calendrier: CalendrierFiche | null, complements: string[], botanique: { latin?: string | null; famille?: string | null } = {}) {
  const morceaux = [calendrier?.resume ?? presentation(nom, botanique.latin, botanique.famille), ...complements]
  let texte = ""
  for (const m of morceaux) {
    const suite = texte ? `${texte} ${m}` : m
    if (suite.length > 158) break
    texte = suite
  }
  if (texte) return texte
  // Un résumé trop long se coupe entre deux lieux ou entre deux gestes, jamais au milieu.
  const separateur = calendrier?.type === "arbre" ? ", " : " ; "
  const parties = morceaux[0].replace(/\.$/, "").split(separateur)
  while (parties.length > 1 && parties.join(separateur).length > 157) parties.pop()
  const court = `${parties.join(separateur)}.`
  return court.length <= 158 ? court : `${nom} : calendrier de culture, besoins, variétés et itinéraires techniques.`
}
