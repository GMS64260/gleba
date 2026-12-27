import { nomCulture } from "@/components/garden/garden3d/detail"
import type { Culture3D, Planche3D } from "@/components/garden/garden3d/types"
import { jourCivilStocke } from "@/lib/jour-civil"
import { finCulture } from "@/lib/plan-croissance"

export type TypeEvenement = "semis" | "plantation" | "debut-recolte" | "fauche" | "fin-recolte" | "fin-culture" | "contact"

export interface EvenementPlan {
  /** Jour civil, AAAA-MM-JJ. */
  jour: string
  type: TypeEvenement
  plancheId: string
  plancheNom: string
  cultureId: number
  nom: string
  /** « fait » : étape cochée et jour passé ; « estime » : date calculée, ou qu'aucune récolte ne confirme. */
  etat: "fait" | "prevu" | "estime"
  /** Semis suivi d'une plantation : la planche n'est pas encore occupée. */
  pepiniere?: boolean
}

/** Tout ce qui se passe un même jour. */
export interface JourPlan {
  jour: string
  evenements: EvenementPlan[]
  plancheIds: string[]
}

/** Dans l'ordre où la phrase et les listes les donnent. */
const TYPES: TypeEvenement[] = ["semis", "plantation", "debut-recolte", "fauche", "fin-recolte", "fin-culture", "contact"]
const ETATS: EvenementPlan["etat"][] = ["fait", "prevu", "estime"]

const { compare } = new Intl.Collator("fr", { numeric: true })

/** Étapes d'une culture, jusqu'à son dernier jour sur le plan. */
function etapes(planche: Planche3D, c: Culture3D, aujourdhui: string): EvenementPlan[] {
  const semis = jourCivilStocke(c.dateSemis)
  const plantation = jourCivilStocke(c.datePlantation)
  const recolte = jourCivilStocke(c.dateRecolte)
  // Même fin que le dessin (`null` : le plan garde la culture) ; close, elle s'arrête à sa sortie, connue ou non.
  const dessin = finCulture(c)
  const fin = c.terminee ? c.sortie ?? null : jourCivilStocke(dessin?.date)
  const engraisVert = c.espece?.type === "engrais_vert"

  const evenement = (jour: string, type: TypeEvenement, etat: EvenementPlan["etat"]): EvenementPlan => ({
    jour, type, etat, plancheId: planche.id, plancheNom: planche.nom || "Planche", cultureId: c.id, nom: nomCulture(c),
  })
  const etape = (jour: string, type: TypeEvenement, faite: boolean | undefined) =>
    evenement(jour, type, faite && jour <= aujourdhui ? "fait" : "prevu")

  const resultat: EvenementPlan[] = []
  if (semis) resultat.push({ ...etape(semis, "semis", c.semisFait), pepiniere: !!plantation && plantation > semis })
  if (plantation) resultat.push(etape(plantation, "plantation", c.plantationFaite))
  if (recolte) resultat.push(etape(recolte, engraisVert ? "fauche" : "debut-recolte", c.recolteFaite))
  if (fin && dessin && !c.vivaceContinue) {
    const estimee = c.terminee ? c.sortieEstimee : dessin.estimee
    // Close sans récolte cochée ni pesée : rien ne dit qu'on l'ait récoltée.
    const type = engraisVert || (c.terminee && estimee && !c.recolteFaite) ? "fin-culture" : "fin-recolte"
    resultat.push(evenement(fin, type, estimee ? "estime" : c.terminee ? "fait" : "prevu"))
  }
  return resultat.filter(e => fin ? e.jour <= fin : !c.terminee || e.jour < aujourdhui)
}

/**
 * Premier contact des feuillages d'une planche (`premierContact`), en événement.
 * Pour la planche choisie seulement : le calcul de toute une parcelle se sent (40 ms pour 66 planches).
 */
export function evenementContact(
  planche: Pick<Planche3D, "id" | "nom">, contact: { date: string; id: number; noms: string },
): EvenementPlan {
  return {
    jour: contact.date, type: "contact", etat: "estime",
    plancheId: planche.id, plancheNom: planche.nom || "Planche", cultureId: contact.id, nom: contact.noms,
  }
}

/** Dates connues, regroupées par jour et triées : du 1er janvier au 31 décembre, ou toutes sans `annee`. */
export function evenementsDeLaCampagne(
  planches: readonly Planche3D[], annee: number | null, aujourdhui: string, contacts: readonly EvenementPlan[] = [],
): JourPlan[] {
  const evenements = [...planches.flatMap(p => p.cultures.flatMap(c => etapes(p, c, aujourdhui))), ...contacts]
    .filter(e => annee === null || e.jour.startsWith(`${annee}-`))
    .sort((a, b) => (a.jour < b.jour ? -1 : a.jour > b.jour ? 1 : 0) || compare(a.plancheNom, b.plancheNom)
      || TYPES.indexOf(a.type) - TYPES.indexOf(b.type) || compare(a.nom, b.nom) || a.cultureId - b.cultureId)
  const jours: JourPlan[] = []
  for (const e of evenements) {
    let jour = jours[jours.length - 1]
    if (jour?.jour !== e.jour) jours.push(jour = { jour: e.jour, evenements: [], plancheIds: [] })
    jour.evenements.push(e)
    if (!jour.plancheIds.includes(e.plancheId)) jour.plancheIds.push(e.plancheId)
  }
  return jours
}

/** Premier jour après `apres`, exclu, où une date est connue : dans cette planche, sinon dans tout le plan. */
export function prochainJour(jours: readonly JourPlan[], apres: string, plancheId?: string | null): JourPlan | null {
  const trouve = jours.find(j => j.jour > apres && (!plancheId || j.plancheIds.includes(plancheId)))
  if (!trouve || !plancheId) return trouve ?? null
  return { jour: trouve.jour, evenements: trouve.evenements.filter(e => e.plancheId === plancheId), plancheIds: [plancheId] }
}

const NOMS: Record<TypeEvenement, { un: string; plusieurs: string; feminin?: boolean; faits?: [string, string] }> = {
  semis: { un: "semis", plusieurs: "semis" },
  plantation: { un: "plantation", plusieurs: "plantations", feminin: true },
  "debut-recolte": { un: "début de récolte", plusieurs: "débuts de récolte", faits: ["récolte commencée", "récoltes commencées"] },
  fauche: { un: "fauche", plusieurs: "fauches", feminin: true },
  "fin-recolte": { un: "fin de récolte", plusieurs: "fins de récolte", feminin: true, faits: ["récolte terminée", "récoltes terminées"] },
  "fin-culture": { un: "fin de culture", plusieurs: "fins de culture", feminin: true, faits: ["culture terminée", "cultures terminées"] },
  contact: { un: "contact de feuillages", plusieurs: "contacts de feuillages" },
}
const ACCORDS = { fait: "fait", prevu: "prévu", estime: "estimé" }

/** « plantation prévue », ou « plantations prévues » pour plusieurs. */
export function libelleEvenement({ type, etat, pepiniere }: EvenementPlan, nombre = 1): string {
  const { un, plusieurs, feminin, faits } = NOMS[type]
  const pluriel = nombre > 1
  if (etat === "fait" && faits) return faits[pluriel ? 1 : 0]
  return `${pluriel ? plusieurs : un}${pepiniere ? " en pépinière" : ""} ${ACCORDS[etat]}${feminin ? "e" : ""}${pluriel ? "s" : ""}`
}

/** Dans une liste : « Récolte commencée · Concombre ». */
export function ligneEvenement(evenement: EvenementPlan): string {
  const libelle = libelleEvenement(evenement)
  return `${libelle[0].toUpperCase()}${libelle.slice(1)} · ${evenement.nom}`
}

/** Une ligne et demie dans la carte de la frise, sur un écran de 360 px. */
const LONGUEUR_PHRASE = 56
export const enumeration = new Intl.ListFormat("fr")

/** « 3 plantations prévues et 1 fin de récolte prévue » : trois sortes au plus, moins si la place manque, puis « et 2 autres étapes ». */
export function phraseDuJour({ evenements }: JourPlan): string {
  const sortes = new Map<string, EvenementPlan[]>()
  for (const e of evenements) {
    const cle = `${TYPES.indexOf(e.type)}${e.pepiniere ? 1 : 0}${ETATS.indexOf(e.etat)}`
    sortes.set(cle, [...sortes.get(cle) ?? [], e])
  }
  const groupes = [...sortes].sort(([a], [b]) => a < b ? -1 : 1).map(([, groupe]) => groupe)
  const phrase = (dites: number) => {
    const reste = groupes.slice(dites).flat().length
    return enumeration.format([
      ...groupes.slice(0, dites).map(groupe => `${groupe.length} ${libelleEvenement(groupe[0], groupe.length)}`),
      ...(reste ? [`${reste} autre${reste > 1 ? "s" : ""} étape${reste > 1 ? "s" : ""}`] : []),
    ])
  }
  let dites = Math.min(3, groupes.length)
  while (dites > 1 && phrase(dites).length > LONGUEUR_PHRASE) dites--
  return phrase(dites)
}
