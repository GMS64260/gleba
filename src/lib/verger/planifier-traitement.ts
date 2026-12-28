import { formatNombre } from "@/lib/format-utils"
import { methodeAvecProduit } from "@/lib/tracabilite/champs-observation"
import { METHODES_TRAITEMENT } from "@/lib/phyto/methodes"
import { notesAvecOperateur, notesSansOperateur, operateurDansNotes } from "@/lib/tracabilite/projection-phyto"
import { estMethodeProduitPhytopharmaceutique } from "@/lib/tracabilite/conformite-observation-phyto"
import type { OperationPrevue, TraitementRegistre } from "@/lib/verger/noter-sur-lot"

interface TraitementAPlanifier {
  arbreId: string; date: string; type?: string; diagnostic: string; symptome: string; methodeTraitement: string; traitement: string; notes: string
  produit: string; numAMM: string; doseAppliquee: string; uniteDose: string; dar: string; surfaceTraiteeHa?: string
  zntDistanceM?: string; zntRespectee?: boolean | null; operateurNom?: string; certiphytoNum?: string; volumeBouillieLHa?: string; volumeBouillieLTotal?: string
}

/**
 * Un traitement daté de l'avenir n'est pas un traitement fait : la saisie part
 * dans Interventions, planifiée, au lieu d'entrer au registre.
 */
export function lienPlanificationTraitement(t: TraitementAPlanifier): string {
  const produit = methodeAvecProduit(t.methodeTraitement)
  const ppp = estMethodeProduitPhytopharmaceutique(t.methodeTraitement)
  const surfaceHa = Number(t.surfaceTraiteeHa?.replace(",", "."))
  // Sans champ propre dans Interventions : gardés en notes, au format relu par le registre pour l'opérateur.
  const litres = (saisi: string | undefined, unite: string) => {
    const n = Number(saisi?.replace(",", "."))
    return n > 0 ? `${formatNombre(n, 2)} ${unite}` : null
  }
  const bouillie = [litres(t.volumeBouillieLHa, "L/ha"), litres(t.volumeBouillieLTotal, "L au total")].filter(Boolean).join(", ")
  const notes = notesAvecOperateur([t.notes.trim(), ppp && bouillie && `Volume de bouillie prévu : ${bouillie}`, ppp && t.certiphytoNum?.trim() && `Certiphyto : ${t.certiphytoNum.trim()}`]
    .filter(Boolean).join("\n") || null, (ppp && t.operateurNom?.trim()) || null)
  const champs: Record<string, string | undefined> = {
    type: produit ? "traitement_phyto" : "autre",
    planifie: "1",
    date: t.date,
    arbreId: t.arbreId,
    cible: t.diagnostic || t.symptome,
    description: t.traitement,
    notes: notes ?? undefined,
    ...(produit ? {
      produit: t.produit, dose: t.doseAppliquee, unite: t.uniteDose, dar: t.dar,
      amm: ppp ? t.numAMM : undefined, nature: ppp ? "amm" : undefined,
      surface: ppp && surfaceHa > 0 ? String(Math.round(surfaceHa * 10_000 * 100) / 100) : undefined,
      znt: ppp ? t.zntDistanceM : undefined,
      zntRespectee: ppp && t.zntRespectee != null ? (t.zntRespectee ? "1" : "0") : undefined,
    } : {}),
  }
  const params = new URLSearchParams()
  for (const [cle, valeur] of Object.entries(champs)) if (valeur?.trim()) params.set(cle, valeur.trim())
  return `/interventions?prefill=${encodeURIComponent(params.toString())}`
}

/**
 * Mentions sans champ dans Opérations : gardées en notes, une par ligne, le
 * temps que le traitement reste prévu, puis relues pour remplir le registre
 * quand il est fait. Le respect de la ZNT n'en est pas : il s'atteste le jour
 * du traitement, pas à l'avance.
 */
const MENTIONS: readonly { champ: keyof TraitementRegistre; libelle: string; unite?: string }[] = [
  { champ: "type", libelle: "Type de cible" },
  { champ: "traitement", libelle: "Action prévue" },
  { champ: "methodeTraitement", libelle: "Méthode" },
  { champ: "numAMM", libelle: "N° AMM" },
  { champ: "surfaceTraiteeHa", libelle: "Surface prévue", unite: "ha" },
  { champ: "volumeBouillieLHa", libelle: "Volume de bouillie prévu", unite: "L/ha" },
  { champ: "volumeBouillieLTotal", libelle: "Volume de bouillie total", unite: "L" },
  { champ: "zntDistanceM", libelle: "Zone non traitée", unite: "m" },
  { champ: "certiphytoNum", libelle: "Certiphyto" },
]
const nombre = (saisi: string | undefined) => Number(saisi?.replace(/\s/g, "").replace(",", "."))

/**
 * Même saisie sur un lot d'arbres : Interventions ne connaît que des arbres, le
 * traitement prévu part dans Verger > Opérations.
 */
export function traitementPrevuSurLot(t: Omit<TraitementAPlanifier, "arbreId"> & { effectifConcerne: string | null }): OperationPrevue {
  const ppp = estMethodeProduitPhytopharmaceutique(t.methodeTraitement)
  const avecProduit = methodeAvecProduit(t.methodeTraitement)
  const cible = t.diagnostic.trim() || t.symptome.trim()
  const valeurs: Partial<Record<keyof TraitementRegistre, string | undefined>> = {
    // « Maladie » est le choix par défaut du formulaire : seul l'autre se dit.
    type: t.type === "ravageur" ? "Ravageur" : "",
    traitement: t.traitement,
    methodeTraitement: METHODES_TRAITEMENT.find((m) => m.slug === t.methodeTraitement)?.label,
    ...(ppp ? {
      numAMM: t.numAMM, surfaceTraiteeHa: t.surfaceTraiteeHa, volumeBouillieLHa: t.volumeBouillieLHa, volumeBouillieLTotal: t.volumeBouillieLTotal,
      zntDistanceM: t.zntDistanceM, certiphytoNum: t.certiphytoNum,
    } : {}),
  }
  const mentions = MENTIONS.flatMap(({ champ, libelle, unite }) => {
    const valeur = valeurs[champ]?.trim()
    if (!valeur) return []
    if (!unite) return [`${libelle} : ${valeur}`]
    return nombre(valeur) > 0 ? [`${libelle} : ${formatNombre(nombre(valeur), 4)} ${unite}`] : []
  })
  return {
    datePrevue: t.date, type: "traitement", description: cible || t.traitement.trim(),
    notes: notesAvecOperateur([t.notes.trim(), ...mentions].filter(Boolean).join("\n") || null, (ppp && t.operateurNom?.trim()) || null) ?? "",
    effectifConcerne: t.effectifConcerne ?? "",
    ...(avecProduit ? { produit: t.produit.trim(), dar: t.dar.trim(), quantite: t.doseAppliquee.trim(), unite: t.uniteDose, natureProduit: ppp ? "amm" : "" } : {}),
  }
}

/** Unités de dose du formulaire du registre ; une quantité absolue (« 3 kg ») n'y est pas une dose. */
export const UNITES_DOSE = ["L/ha", "kg/ha", "g/L", "mL/L"] as const

/** Traitement d'un lot fait ce jour-là : ce qu'Opérations en sait, prêt pour le formulaire du registre. */
export function traitementPourRegistre(
  op: { id?: number; description: string | null; produit: string | null; quantite: number | string | null; unite: string | null; dar?: number | string | null; notes: string | null; effectifConcerne?: number | string | null; operateur?: string | { name: string | null } | null },
  date: string,
): TraitementRegistre {
  const lues: TraitementRegistre = {}
  const restantes = notesSansOperateur(op.notes).split("\n").filter((ligne) => {
    for (const { champ, libelle, unite } of MENTIONS) {
      if (!ligne.startsWith(`${libelle} : `)) continue
      const texte = ligne.slice(libelle.length + 3).trim()
      const valeur = unite ? nombre(texte.slice(0, -unite.length)) : texte
      if (unite && !(texte.endsWith(` ${unite}`) && Number(valeur) > 0)) continue
      // Une note libre qui commence pareil (« Méthode : au pistolet ») reste une note.
      if (champ === "methodeTraitement" && !METHODES_TRAITEMENT.some((m) => m.label === texte)) continue
      if (champ === "type" && texte !== "Ravageur") continue
      lues[champ] = String(valeur)
      return false
    }
    return true
  })
  const methode = METHODES_TRAITEMENT.find((m) => m.label === lues.methodeTraitement)?.slug
  const dose = (UNITES_DOSE as readonly string[]).includes(op.unite ?? "")
  const quantite = op.quantite == null || op.quantite === "" ? "" : String(op.quantite)
  return {
    ...lues, ...(lues.type ? { type: "ravageur" } : {}), methodeTraitement: methode ?? "", date,
    // Sans cible nommée, la tâche porte le nom de l'action : ce n'est pas un diagnostic.
    diagnostic: op.description && op.description !== lues.traitement ? op.description : "", produit: op.produit ?? "",
    doseAppliquee: dose ? quantite : "", uniteDose: dose ? op.unite! : "", dar: op.dar == null ? "" : String(op.dar),
    operateurNom: (typeof op.operateur === "string" ? op.operateur : op.operateur?.name)?.trim() || operateurDansNotes(op.notes) || "", effectifConcerne: op.effectifConcerne == null ? "" : String(op.effectifConcerne),
    // Hors dose, la quantité reste dite : elle ne disparaît pas du registre.
    notes: [...restantes, !dose && quantite && `Quantité : ${quantite.replace(".", ",")} ${op.unite ?? ""}`.trim()].filter(Boolean).join("\n").trim(),
    operationPrevueId: op.id ? String(op.id) : "",
  }
}
