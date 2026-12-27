import { methodeAvecProduit } from "@/lib/tracabilite/champs-observation"
import { estMethodeProduitPhytopharmaceutique } from "@/lib/tracabilite/conformite-observation-phyto"

/**
 * Un traitement daté de l'avenir n'est pas un traitement fait : la saisie part
 * dans Interventions, planifiée, au lieu d'entrer au registre.
 */
export function lienPlanificationTraitement(t: {
  arbreId: string; date: string; diagnostic: string; symptome: string; methodeTraitement: string; traitement: string; notes: string
  produit: string; numAMM: string; doseAppliquee: string; uniteDose: string; dar: string; surfaceTraiteeHa?: string
}): string {
  const produit = methodeAvecProduit(t.methodeTraitement)
  const ppp = estMethodeProduitPhytopharmaceutique(t.methodeTraitement)
  const surfaceHa = Number(t.surfaceTraiteeHa?.replace(",", "."))
  const champs: Record<string, string | undefined> = {
    type: produit ? "traitement_phyto" : "autre",
    planifie: "1",
    date: t.date,
    arbreId: t.arbreId,
    cible: t.diagnostic || t.symptome,
    description: t.traitement,
    notes: t.notes,
    ...(produit ? {
      produit: t.produit, dose: t.doseAppliquee, unite: t.uniteDose, dar: t.dar,
      amm: ppp ? t.numAMM : undefined, nature: ppp ? "amm" : undefined,
      surface: ppp && surfaceHa > 0 ? String(Math.round(surfaceHa * 10_000 * 100) / 100) : undefined,
    } : {}),
  }
  const params = new URLSearchParams()
  for (const [cle, valeur] of Object.entries(champs)) if (valeur?.trim()) params.set(cle, valeur.trim())
  return `/interventions?prefill=${encodeURIComponent(params.toString())}`
}
