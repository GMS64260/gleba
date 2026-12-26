/**
 * Écran de la source d'une écriture dérivée (Transactions, « Ouvrir la source »).
 *
 * D342 — le lien ouvrait l'atelier sur la dernière année qu'on y avait
 * choisie : la vente de 2026 cherchée depuis Transactions restait introuvable
 * tant que l'élevage affichait 2025. Les ateliers qui filtrent par année
 * reçoivent donc celle de l'écriture (`?annee=`, année civile de Paris).
 */
const LIENS: Record<string, { href: string; parAnnee?: boolean }> = {
  CampagnePlantation: { href: "/verger?tab=plantations" },
  Recolte: { href: "/maraichage/recoltes" },
  RecolteArbre: { href: "/verger?tab=productions&sub=recoltes", parAnnee: true },
  ProductionBois: { href: "/verger?tab=productions&sub=bois", parAnnee: true },
  // Sous-onglet de la source : sans `sub`, la vente ouvrait le dernier onglet
  // de Production mémorisé, et l'abattage la liste des animaux, où il n'est pas.
  VenteProduit: { href: "/elevage?tab=production&sub=ventes", parAnnee: true },
  PaieLait: { href: "/elevage?tab=production&sub=livraisons", parAnnee: true },
  Abattage: { href: "/elevage?tab=production&sub=abattages", parAnnee: true },
}

const ANNEE_PARIS = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", year: "numeric" })

export function lienSource(source: string, date?: string | Date | null): string | null {
  const lien = LIENS[source]
  if (!lien) return null
  if (!lien.parAnnee || !date) return lien.href
  const jour = new Date(date)
  if (Number.isNaN(jour.getTime())) return lien.href
  return `${lien.href}&annee=${ANNEE_PARIS.format(jour)}`
}
