import { PAGES } from "@/lib/seo/pages"

const PAGES_MESUREES = [
  "/login", "/register", "/mot-de-passe-oublie",
  "/communaute", "/referentiel", "/glossaire", "/licence",
  "/cgv", "/mentions-legales", "/confidentialite", "/tarifs", "/conditions-service",
  "/suppression-compte",
  // Pages de la vitrine : la liste unique, pour qu'une nouvelle page soit mesurée d'office.
  ...PAGES.map((page) => page.href),
  "/videos/un-matin-a-la-ferme",
]

export function estPageMesuree(chemin: string): boolean {
  if (chemin === "/") return true
  // Le suivi d'une commande porte un numéro privé : seules les vitrines et
  // les fiches produit sont publiques et mesurées.
  if (/^\/boutique\/[^/]+(?:\/produit\/\d+)?\/?$/.test(chemin)) return true
  return PAGES_MESUREES.some((page) => chemin === page || chemin.startsWith(page + "/"))
}

