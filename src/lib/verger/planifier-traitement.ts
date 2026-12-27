import { formatNombre } from "@/lib/format-utils"
import { methodeAvecProduit } from "@/lib/tracabilite/champs-observation"
import { notesAvecOperateur } from "@/lib/tracabilite/projection-phyto"
import { estMethodeProduitPhytopharmaceutique } from "@/lib/tracabilite/conformite-observation-phyto"
import type { OperationPrevue } from "@/lib/verger/noter-sur-lot"

interface TraitementAPlanifier {
  arbreId: string; date: string; diagnostic: string; symptome: string; methodeTraitement: string; traitement: string; notes: string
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
 * Même saisie sur un lot d'arbres : Interventions ne connaît que des arbres, le
 * traitement prévu part dans Verger > Opérations. Ce qui n'y a pas de champ
 * (n° AMM, surface, opérateur) reste lisible dans les notes.
 */
export function traitementPrevuSurLot(t: Omit<TraitementAPlanifier, "arbreId"> & { effectifConcerne: string | null }): OperationPrevue {
  const ppp = estMethodeProduitPhytopharmaceutique(t.methodeTraitement)
  const avecProduit = methodeAvecProduit(t.methodeTraitement)
  const cible = t.diagnostic.trim() || t.symptome.trim()
  const surfaceHa = Number(t.surfaceTraiteeHa?.replace(",", "."))
  const notes = notesAvecOperateur([
    t.notes.trim(), ppp && t.numAMM.trim() && `N° AMM : ${t.numAMM.trim()}`, ppp && surfaceHa > 0 && `Surface prévue : ${formatNombre(surfaceHa, 4)} ha`,
  ].filter(Boolean).join("\n") || null, (ppp && t.operateurNom?.trim()) || null)
  return {
    datePrevue: t.date, type: "traitement", description: [cible, t.traitement.trim()].filter(Boolean).join(", "),
    notes: notes ?? "", effectifConcerne: t.effectifConcerne ?? "",
    ...(avecProduit ? { produit: t.produit.trim(), dar: t.dar.trim(), quantite: t.doseAppliquee.trim(), unite: t.uniteDose, natureProduit: ppp ? "amm" : "" } : {}),
  }
}
