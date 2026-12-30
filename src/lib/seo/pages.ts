/**
 * Les pages publiques de la vitrine, une seule fois.
 *
 * Le menu, le pied de page, les liens « à lire ensuite », le plan du site et
 * les routes ouvertes sans connexion lisent cette liste : ajouter une page ici
 * suffit. `proches` se choisit à la main, du sujet le plus voisin au plus
 * large ; trois à six liens utiles valent mieux que la liste complète.
 *
 * Module pur, lu aussi par le middleware (Edge) : aucun import.
 */

export type Theme = "ferme" | "maraichage" | "verger" | "elevage" | "registres"

export interface PagePublique {
  href: `/${string}`
  titre: string
  /** Une ligne : ce que le visiteur y trouve. */
  resume: string
  theme: Theme
  /** Importance relative dans le plan du site. */
  priorite: number
  /** Dernière mise à jour réelle du contenu, AAAA-MM-JJ. */
  maj: string
  proches: `/${string}`[]
}

const MAJ = "2026-12-25"

export const PAGES: readonly PagePublique[] = [
  {
    href: "/plan-3d",
    titre: "Plan de ferme en 3D",
    resume: "Une ferme fictive à parcourir, du semis à la récolte.",
    theme: "ferme",
    priorite: 0.95,
    maj: "2026-12-30",
    proches: ["/plan-de-ferme", "/planification-maraichage", "/logiciel-potager", "/logiciel-verger"],
  },
  {
    href: "/logiciel-micro-ferme",
    titre: "Logiciel pour micro-ferme",
    resume: "Planches, arbres, animaux et ventes dans un seul carnet.",
    theme: "ferme",
    priorite: 1,
    maj: MAJ,
    proches: ["/plan-3d", "/logiciel-maraichage", "/logiciel-elevage", "/logiciel-comptabilite-agricole", "/logiciel-agricole-gratuit", "/logiciel-permaculture", "/assistant-ia-agricole"],
  },
  {
    href: "/logiciel-comptabilite-agricole",
    titre: "Comptabilité de la ferme",
    resume: "Devis, factures, dépenses, banque et TVA, à partir de ce que vous notez.",
    theme: "ferme",
    priorite: 0.9,
    maj: "2026-12-30",
    proches: ["/logiciel-micro-ferme", "/logiciel-agricole-gratuit", "/logiciel-maraichage", "/logiciel-elevage"],
  },
  {
    href: "/logiciel-agricole-gratuit",
    titre: "Logiciels agricoles gratuits",
    resume: "Ce que chaque outil offre vraiment sans payer, vérifié et daté.",
    theme: "ferme",
    priorite: 0.9,
    maj: MAJ,
    proches: ["/comparatif-logiciels-maraichage", "/logiciel-micro-ferme", "/logiciel-comptabilite-agricole", "/planification-maraichage", "/logiciel-elevage"],
  },
  {
    href: "/plan-de-ferme",
    titre: "Plan de ferme et parcelles",
    resume: "Le cadastre, la photo aérienne et vos planches à l'échelle.",
    theme: "ferme",
    priorite: 0.85,
    maj: MAJ,
    proches: ["/plan-3d", "/logiciel-potager", "/rotation-cultures-maraichage", "/logiciel-micro-ferme"],
  },
  {
    href: "/logiciel-permaculture",
    titre: "Ferme en permaculture",
    resume: "Ce qu'un logiciel apporte à un design, et ce qu'il laisse à l'œil.",
    theme: "ferme",
    priorite: 0.7,
    maj: MAJ,
    proches: ["/plan-3d", "/rotation-cultures-maraichage", "/logiciel-verger", "/logiciel-potager"],
  },
  {
    href: "/assistant-ia-agricole",
    titre: "Assistant IA agricole",
    resume: "Dictez une récolte, posez une question sur vos propres données.",
    theme: "ferme",
    priorite: 0.75,
    maj: MAJ,
    proches: ["/carnet-de-culture", "/logiciel-micro-ferme", "/logiciel-elevage", "/registre-phytosanitaire"],
  },
  {
    href: "/logiciel-maraichage",
    titre: "Logiciel de maraîchage",
    resume: "Le plan de culture, les travaux du jour et les récoltes.",
    theme: "maraichage",
    priorite: 0.95,
    maj: MAJ,
    proches: ["/planification-maraichage", "/calendrier-semis", "/rotation-cultures-maraichage", "/comparatif-logiciels-maraichage", "/plan-3d"],
  },
  {
    href: "/planification-maraichage",
    titre: "Planification maraîchère",
    resume: "Un plan de culture complet en exemple, avec son tableur.",
    theme: "maraichage",
    priorite: 0.9,
    maj: MAJ,
    proches: ["/calendrier-semis", "/itineraire-technique-maraichage", "/rotation-cultures-maraichage", "/plan-3d"],
  },
  {
    href: "/calendrier-semis",
    titre: "Calendrier des semis et plantations",
    resume: "Mois par mois, plein champ et sous abri.",
    theme: "maraichage",
    priorite: 0.85,
    maj: MAJ,
    proches: ["/itineraire-technique-maraichage", "/planification-maraichage", "/logiciel-potager", "/rotation-cultures-maraichage"],
  },
  {
    href: "/itineraire-technique-maraichage",
    titre: "Itinéraires techniques",
    resume: "Dates, durées et espacements, légume par légume.",
    theme: "maraichage",
    priorite: 0.85,
    maj: MAJ,
    proches: ["/calendrier-semis", "/planification-maraichage", "/logiciel-maraichage", "/carnet-de-culture"],
  },
  {
    href: "/rotation-cultures-maraichage",
    titre: "Rotation des cultures",
    resume: "Le délai de retour de chaque famille, en un tableau.",
    theme: "maraichage",
    priorite: 0.8,
    maj: MAJ,
    proches: ["/planification-maraichage", "/plan-de-ferme", "/logiciel-permaculture", "/calendrier-semis"],
  },
  {
    href: "/carnet-de-culture",
    titre: "Suivi des cultures et carnet",
    resume: "Un carnet rempli en exemple, du semis à la récolte.",
    theme: "maraichage",
    priorite: 0.75,
    maj: MAJ,
    proches: ["/registre-phytosanitaire", "/logiciel-maraichage", "/assistant-ia-agricole", "/planification-maraichage"],
  },
  {
    href: "/logiciel-potager",
    titre: "Logiciel de potager",
    resume: "Un plan de départ sur quatre planches, avec les quantités.",
    theme: "maraichage",
    priorite: 0.7,
    maj: MAJ,
    proches: ["/plan-3d", "/calendrier-semis", "/logiciel-permaculture", "/plan-de-ferme"],
  },
  {
    href: "/comparatif-logiciels-maraichage",
    titre: "Comparatif des logiciels de maraîchage",
    resume: "Huit outils, leurs prix et leurs limites, sources à l'appui.",
    theme: "maraichage",
    priorite: 0.85,
    maj: MAJ,
    proches: ["/logiciel-agricole-gratuit", "/logiciel-maraichage", "/planification-maraichage"],
  },
  {
    href: "/logiciel-verger",
    titre: "Logiciel de verger",
    resume: "Le suivi arbre par arbre, et le calendrier de taille de 18 fruitiers.",
    theme: "verger",
    priorite: 0.9,
    maj: MAJ,
    proches: ["/logiciel-arboriculture", "/plan-3d", "/registre-phytosanitaire", "/logiciel-micro-ferme"],
  },
  {
    href: "/logiciel-arboriculture",
    titre: "Logiciel d'arboriculture",
    resume: "Campagne, traitements, lots de fruits et ventes.",
    theme: "verger",
    priorite: 0.85,
    maj: MAJ,
    proches: ["/logiciel-verger", "/registre-phytosanitaire", "/plan-de-ferme", "/registre-phytosanitaire-numerique"],
  },
  {
    href: "/logiciel-elevage",
    titre: "Logiciel de gestion d'élevage",
    resume: "Lots, soins, naissances et productions, espèce par espèce.",
    theme: "elevage",
    priorite: 0.9,
    maj: MAJ,
    proches: ["/registre-elevage", "/logiciel-elevage-volailles", "/logiciel-elevage-ovin", "/logiciel-elevage-caprin", "/logiciel-ferme-laitiere", "/logiciel-elevage-equin"],
  },
  {
    href: "/logiciel-ferme-laitiere",
    titre: "Logiciel pour ferme laitière et fromagère",
    resume: "De la traite au fromage : collectes, lots, cave et coût du litre.",
    theme: "elevage",
    priorite: 0.85,
    maj: MAJ,
    proches: ["/logiciel-elevage-caprin", "/logiciel-elevage-ovin", "/registre-elevage", "/logiciel-elevage"],
  },
  {
    href: "/logiciel-elevage-volailles",
    titre: "Élevage de volailles",
    resume: "Lots, ponte, aliment et abattage.",
    theme: "elevage",
    priorite: 0.8,
    maj: MAJ,
    proches: ["/registre-elevage", "/logiciel-elevage", "/logiciel-elevage-nac", "/logiciel-micro-ferme"],
  },
  {
    href: "/logiciel-elevage-ovin",
    titre: "Élevage ovin",
    resume: "Lutte, agnelage, pesées et pâturage.",
    theme: "elevage",
    priorite: 0.75,
    maj: MAJ,
    proches: ["/registre-elevage", "/logiciel-ferme-laitiere", "/logiciel-elevage-caprin", "/logiciel-elevage"],
  },
  {
    href: "/logiciel-elevage-caprin",
    titre: "Élevage caprin",
    resume: "Mise-bas, traite, soins et fromages.",
    theme: "elevage",
    priorite: 0.75,
    maj: MAJ,
    proches: ["/logiciel-ferme-laitiere", "/registre-elevage", "/logiciel-elevage-ovin", "/logiciel-elevage"],
  },
  {
    href: "/logiciel-elevage-equin",
    titre: "Élevage équin",
    resume: "Saillies, poulinages, soins et pedigree.",
    theme: "elevage",
    priorite: 0.8,
    maj: MAJ,
    proches: ["/registre-elevage", "/logiciel-elevage", "/plan-de-ferme", "/logiciel-elevage-canin-felin"],
  },
  {
    href: "/logiciel-elevage-canin-felin",
    titre: "Élevage canin et félin",
    resume: "Pedigree, ancêtres communs, portées et réservations.",
    theme: "elevage",
    priorite: 0.75,
    maj: MAJ,
    proches: ["/logiciel-elevage", "/logiciel-elevage-nac", "/registre-elevage"],
  },
  {
    href: "/logiciel-elevage-nac",
    titre: "Élevage de NAC",
    resume: "Reproducteurs, portées et soins des petites espèces.",
    theme: "elevage",
    priorite: 0.6,
    maj: MAJ,
    proches: ["/logiciel-elevage", "/logiciel-elevage-canin-felin", "/logiciel-elevage-volailles"],
  },
  {
    href: "/registre-elevage",
    titre: "Registre d'élevage",
    resume: "Ce que l'arrêté demande, et un modèle Excel ou PDF à remplir.",
    theme: "registres",
    priorite: 0.85,
    maj: MAJ,
    proches: ["/logiciel-elevage", "/logiciel-elevage-equin", "/logiciel-elevage-volailles", "/logiciel-ferme-laitiere"],
  },
  {
    href: "/registre-phytosanitaire",
    titre: "Registre phytosanitaire",
    resume: "Les mentions obligatoires, et un modèle Excel ou PDF gratuit.",
    theme: "registres",
    priorite: 0.8,
    maj: MAJ,
    proches: ["/registre-phytosanitaire-numerique", "/carnet-de-culture", "/logiciel-verger", "/logiciel-arboriculture"],
  },
  {
    href: "/registre-phytosanitaire-numerique",
    titre: "Registre phyto numérique : l'échéance de 2027",
    resume: "Ce qui change, pour qui, et le format demandé.",
    theme: "registres",
    priorite: 0.8,
    maj: MAJ,
    proches: ["/registre-phytosanitaire", "/carnet-de-culture", "/registre-elevage"],
  },
]

const parAdresse = new Map(PAGES.map((p) => [p.href as string, p]))

export function pagePublique(href: string): PagePublique | undefined {
  return parAdresse.get(href)
}

/** Pages voisines d'une page, dans l'ordre choisi. */
export function pagesProches(href: string): PagePublique[] {
  return (parAdresse.get(href)?.proches ?? ["/plan-3d", "/logiciel-micro-ferme", "/logiciel-agricole-gratuit"])
    .map((h) => parAdresse.get(h))
    .filter((p): p is PagePublique => p !== undefined)
}

export const NOMS_THEMES: Record<Theme, string> = {
  ferme: "La ferme",
  maraichage: "Maraîchage",
  verger: "Verger",
  elevage: "Élevage",
  registres: "Registres",
}

export function pagesDuTheme(theme: Theme): PagePublique[] {
  return PAGES.filter((p) => p.theme === theme)
}
