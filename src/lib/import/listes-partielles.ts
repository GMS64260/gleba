/**
 * Listes du compte que l'export JSON emporte et que l'import relit, sous leur
 * nom à l'écran. L'écran annonçait « le potager » alors que les arbres du verger
 * et leur position GPS partaient aussi (FB-IYNLL0). Sans dépendance serveur.
 */
import { formatNombre } from "@/lib/format-utils"

export const LISTES_PARTIELLES = {
  planches: ["planche", "planches"],
  cultures: ["culture", "cultures"],
  recoltes: ["récolte", "récoltes"],
  fertilisations: ["fertilisation", "fertilisations"],
  analyses: ["analyse de sol", "analyses de sol"],
  objetsJardin: ["objet du plan", "objets du plan"],
  arbres: ["arbre du verger", "arbres du verger"],
} as const satisfies Record<string, readonly [string, string]>

export type ListePartielle = keyof typeof LISTES_PARTIELLES

/** « 1 planche », « 1 200 arbres du verger ». */
export function compter(nombre: number, [un, plusieurs]: readonly [string, string]): string {
  return `${formatNombre(nombre)} ${nombre > 1 ? plusieurs : un}`
}

/** Ce que contient le fichier, liste par liste, positions GPS comprises. */
export function contenuDuFichier(data: Partial<Record<ListePartielle, unknown>>): string[] {
  return (Object.keys(LISTES_PARTIELLES) as ListePartielle[]).flatMap((cle) => {
    const lignes: unknown = data[cle]
    if (!Array.isArray(lignes) || lignes.length === 0) return []
    const situes = cle === "arbres" ? lignes.filter((arbre) => arbre?.gpsLat != null && arbre?.gpsLng != null).length : 0
    return [compter(lignes.length, LISTES_PARTIELLES[cle]) + (situes > 0 ? `, dont ${formatNombre(situes)} avec position GPS` : "")]
  })
}

/** Le fichier n'est pas un export partiel : le dire, au lieu d'annoncer un import réussi de zéro ligne. */
export function refusFichierPartiel(data: unknown, listesReferentiel: readonly string[] = []): string | null {
  const contenu = data && typeof data === "object" && !Array.isArray(data) ? data as Record<string, unknown> : null
  if (contenu && typeof contenu.format === "string" && contenu.data && typeof contenu.data === "object") {
    return "Ce fichier est une sauvegarde complète. Utilisez le bouton « Restaurer une sauvegarde » de cette page. Rien n’a été importé."
  }
  if (!contenu || ![...Object.keys(LISTES_PARTIELLES), ...listesReferentiel].some((cle) => Array.isArray(contenu[cle]))) {
    return "Ce fichier ne contient aucune donnée que Gleba sache relire. Choisissez un fichier exporté par le bouton « JSON » de cette page. Rien n’a été importé."
  }
  return null
}

/** Ce que l'import change ou n'a pas pu reprendre, compté au fil des lignes. */
export interface EcartsImport {
  planchesRemplacees: number
  analysesRemplacees: number
  sansParcelle: number
  sansZone: number
  sansPorteGreffe: number
  sansOrigine: number
  sansRotation: number
  suivisEnLot: number
  gps: number
  vendues: number
  partielles: number
  depenses: number
  traitements: number
  illisibles: number
}

export const aucunEcart = (): EcartsImport => ({
  planchesRemplacees: 0, analysesRemplacees: 0, sansParcelle: 0, sansZone: 0, sansPorteGreffe: 0, sansOrigine: 0, sansRotation: 0,
  suivisEnLot: 0, gps: 0, vendues: 0, partielles: 0, depenses: 0, traitements: 0, illisibles: 0,
})

/** Les mêmes phrases avant l'import (aperçu) et après : au présent, une par sujet. */
export function pointsASavoir(e: EcartsImport): string[] {
  const phrase = (nombre: number, un: string, plusieurs: string) => (nombre > 0 ? [`${formatNombre(nombre)} ${nombre > 1 ? plusieurs : un}`] : [])
  return [
    ...phrase(e.planchesRemplacees, "planche de ce compte porte le même nom : les valeurs du fichier remplacent les siennes.",
      "planches de ce compte portent le même nom : les valeurs du fichier remplacent les leurs."),
    ...phrase(e.analysesRemplacees, "analyse de sol de ce compte porte le même nom : les valeurs du fichier remplacent les siennes.",
      "analyses de sol de ce compte portent le même nom : les valeurs du fichier remplacent les leurs."),
    ...phrase(e.vendues, "récolte vendue revient hors du stock, sans son prix : la vente est dans la comptabilité, que ce fichier ne contient pas.",
      "récoltes vendues reviennent hors du stock, sans leur prix : les ventes sont dans la comptabilité, que ce fichier ne contient pas."),
    ...phrase(e.partielles, "récolte en partie livrée ou publiée dans la boutique revient entière en stock : vérifiez sa quantité.",
      "récoltes en partie livrées ou publiées dans la boutique reviennent entières en stock : vérifiez leur quantité."),
    ...phrase(e.traitements, "traitement déjà fait n’est plus relié à sa culture, à sa planche ou à son arbre : rattachez-le dans Interventions, sinon son délai avant récolte n’est pas contrôlé.",
      "traitements déjà faits ne sont plus reliés à leur culture, à leur planche ou à leur arbre : rattachez-les dans Interventions, sinon leur délai avant récolte n’est pas contrôlé."),
    ...phrase(e.depenses, "dépense d’achat d’arbre s’ajoute à la comptabilité, à la date de l’achat.",
      "dépenses d’achat d’arbres s’ajoutent à la comptabilité, à la date de chaque achat."),
    ...phrase(e.sansParcelle, "ligne revient sans parcelle : aucune parcelle de ce compte ne porte ce nom. Rattachez-la depuis le plan.",
      "lignes reviennent sans parcelle : aucune parcelle de ce compte ne porte ce nom. Rattachez-les depuis le plan."),
    ...phrase(e.suivisEnLot, "arbre revient sans parcelle : son espèce y est déjà suivie en lot.",
      "arbres reviennent sans parcelle : leur espèce y est déjà suivie en lot."),
    ...phrase(e.sansZone, "arbre revient sans zone du verger : aucune zone de ce compte ne porte ce nom.",
      "arbres reviennent sans zone du verger : aucune zone de ce compte ne porte ce nom."),
    ...phrase(e.sansPorteGreffe, "porte-greffe n’est pas au catalogue de ce compte : seul le nom écrit sur l’arbre est gardé.",
      "porte-greffes ne sont pas au catalogue de ce compte : seul le nom écrit sur l’arbre est gardé."),
    ...phrase(e.sansOrigine, "arbre revient sans le lien avec le lot, la plantation ou le matériel dont il est issu : ce compte ne l’a pas.",
      "arbres reviennent sans le lien avec le lot, la plantation ou le matériel dont ils sont issus : ce compte ne les a pas."),
    ...phrase(e.sansRotation, "planche revient sans sa rotation, absente de ce compte.", "planches reviennent sans leur rotation, absente de ce compte."),
    ...phrase(e.gps, "position GPS incomplète ou hors limites n’est pas reprise.", "positions GPS incomplètes ou hors limites ne sont pas reprises."),
    ...phrase(e.illisibles, "valeur illisible n’est pas reprise.", "valeurs illisibles ne sont pas reprises."),
  ]
}
