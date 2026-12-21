/**
 * Les avis communautaires sont réservés aux comptes personnels : l'API répond
 * 403 `COMPTE_DEMO` au compte de démonstration (`membreEncyclopedie`). Ce refus
 * est attendu, l'écran doit l'expliquer au lieu d'afficher une panne.
 */
export const MESSAGE_AVIS_RESERVES =
  "Les avis de la communauté sont réservés aux comptes personnels. Créez votre compte gratuit pour les lire et partager votre expérience."

/** Message à afficher si la réponse est le refus du compte de démonstration, sinon `null`. */
export function refusCompteDemo(status: number, corps: unknown): string | null {
  if (status !== 403 || !corps || typeof corps !== "object") return null
  return (corps as { code?: unknown }).code === "COMPTE_DEMO" ? MESSAGE_AVIS_RESERVES : null
}
