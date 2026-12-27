import { formatNombre } from "@/lib/format-utils"
import { methodeAvecProduit } from "@/lib/tracabilite/champs-observation"
import { notesAvecOperateur } from "@/lib/tracabilite/projection-phyto"
import { estMethodeProduitPhytopharmaceutique } from "@/lib/tracabilite/conformite-observation-phyto"

/**
 * Un traitement daté de l'avenir n'est pas un traitement fait : la saisie part
 * dans Interventions, planifiée, au lieu d'entrer au registre.
 */
export function lienPlanificationTraitement(t: {
  arbreId: string; date: string; diagnostic: string; symptome: string; methodeTraitement: string; traitement: string; notes: string
  produit: string; numAMM: string; doseAppliquee: string; uniteDose: string; dar: string; surfaceTraiteeHa?: string
  zntDistanceM?: string; zntRespectee?: boolean | null; operateurNom?: string; certiphytoNum?: string; volumeBouillieLHa?: string; volumeBouillieLTotal?: string
}): string {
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
