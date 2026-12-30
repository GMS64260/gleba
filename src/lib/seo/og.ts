/**
 * Champs Open Graph communs à toutes les pages publiques.
 *
 * Next.js remplace l'objet `openGraph` d'un layout par celui de la page au
 * lieu de les fusionner : une page qui déclare son titre perdait l'image, le
 * nom du site et la locale (constat sur gleba.fr le 2026-10-10). Chaque page
 * publique étale donc `ogBase` avant ses propres champs.
 */
// Dessinées par `scripts/vitrine/image-partage.mjs`. Les réseaux gardent une
// image à son adresse : une image refaite change de nom.
export const OG_IMAGE = {
  url: "https://gleba.fr/og-logiciel-micro-ferme.jpg",
  width: 1200,
  height: 630,
  alt: "Gleba, le logiciel de micro-ferme qui remplace le carnet de notes : la ferme de démonstration en 3D, en été",
} as const;

export const OG_PLAN_3D = {
  url: "https://gleba.fr/og-plan-3d.jpg",
  width: 1200,
  height: 630,
  alt: "Le plan de ferme en 3D de Gleba : la même ferme en hiver, au printemps, en été et en automne",
} as const;

export const ogBase = {
  siteName: "Gleba",
  locale: "fr_FR",
  images: [OG_IMAGE],
};
