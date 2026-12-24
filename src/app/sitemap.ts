import { MetadataRoute } from "next";
import { filmMatin } from "@/lib/seo/video-matin";
import prisma from "@/lib/prisma";
import { cheminFicheVegetal } from "@/lib/referentiel/url-fiche";
import { boutiquesIndexables } from "@/lib/boutique/indexable";

// Le sitemap dépend de la base (boutiques publiques) : on le génère au runtime
// et non au build (où la DB est inaccessible), avec un cache d'une heure.
export const dynamic = "force-dynamic";
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = "https://gleba.fr";
  // Dates éditoriales réelles : ne pas annoncer artificiellement une mise à
  // jour à chaque génération du sitemap.
  const marketingUpdatedAt = new Date("2026-08-01");
  // Refonte de la vitrine dans la charte « carnet de ferme » et écran
  // Aujourd'hui : accueil et pages métier réécrits le 2026-10-10.
  const vitrineUpdatedAt = new Date("2026-11-08");
  const seoPriorityByPath: Record<string, number> = {
    "/logiciel-micro-ferme": 1.0,
    "/logiciel-maraichage": 0.95,
    "/logiciel-verger": 0.95,
    "/planification-maraichage": 0.9,
    "/logiciel-arboriculture": 0.85,
    "/rotation-cultures-maraichage": 0.8,
    "/itineraire-technique-maraichage": 0.8,
    "/registre-phytosanitaire": 0.8,
    "/logiciel-elevage": 0.8,
    "/assistant-ia-agricole": 0.75,
    "/logiciel-permaculture": 0.7,
    "/logiciel-potager": 0.65,
    "/plan-de-ferme": 0.8,
    "/carnet-de-culture": 0.75,
    "/registre-phytosanitaire-numerique": 0.8,
    "/comparatif-logiciels-maraichage": 0.8,
  };

  // Pages principales
  const corePages: MetadataRoute.Sitemap = [
    {
      url: baseUrl,
      lastModified: filmMatin.publication,
      changeFrequency: "weekly",
      priority: 1.0,
    },
    {
      url: filmMatin.canonical,
      lastModified: filmMatin.publication,
      videos: [{
        title: filmMatin.titre,
        description: filmMatin.description,
        thumbnail_loc: filmMatin.imageUrl,
        content_loc: filmMatin.contentUrl,
        player_loc: filmMatin.lecteurYouTube,
        duration: filmMatin.secondes,
        publication_date: filmMatin.publication,
      }],
    },
    // /login retiré du sitemap : formulaire pur, noindex. La home "/" est désormais la landing publique.
    {
      url: `${baseUrl}/communaute`,
      lastModified: marketingUpdatedAt,
      changeFrequency: "weekly",
      priority: 0.6,
    },
    {
      url: `${baseUrl}/referentiel`,
      lastModified: marketingUpdatedAt,
      changeFrequency: "weekly",
      priority: 0.9,
    },
  ];

  // Pages cibles SEO (longue traîne — priorité élevée)
  const seoTargetPages: MetadataRoute.Sitemap = [
    "/tarifs",
    "/logiciel-maraichage",
    "/planification-maraichage",
    "/rotation-cultures-maraichage",
    "/itineraire-technique-maraichage",
    "/logiciel-micro-ferme",
    "/logiciel-permaculture",
    "/logiciel-potager",
    "/logiciel-verger",
    "/logiciel-arboriculture",
    "/logiciel-elevage",
    "/logiciel-elevage-volailles",
    "/logiciel-elevage-ovin",
    "/logiciel-elevage-caprin",
    "/logiciel-elevage-canin-felin",
    "/logiciel-elevage-equin",
    "/logiciel-elevage-nac",
    "/registre-phytosanitaire",
    "/calendrier-semis",
    "/assistant-ia-agricole",
    "/plan-de-ferme",
    "/carnet-de-culture",
    "/registre-phytosanitaire-numerique",
    "/comparatif-logiciels-maraichage",
  ].map((path) => ({
    url: `${baseUrl}${path}`,
    lastModified: vitrineUpdatedAt,
    changeFrequency: "monthly" as const,
    priority: seoPriorityByPath[path] ?? 0.7,
  }));

  // Pages légales
  const legalPages: MetadataRoute.Sitemap = [
    "/cgv",
    "/mentions-legales",
    "/confidentialite",
  ].map((path) => ({
    url: `${baseUrl}${path}`,
    lastModified: marketingUpdatedAt,
    changeFrequency: "yearly" as const,
    priority: 0.3,
  }));

  // Boutiques publiques actives + leurs produits (vitrines indexables).
  let boutiquePages: MetadataRoute.Sitemap = [];
  try {
    // Sans la démonstration, les essais d'administrateur, les vitrines sans
    // droit à la vente en ligne ni les produits retirés par un délai avant récolte.
    const boutiques = await boutiquesIndexables();

    boutiquePages = boutiques.flatMap((b) => [
      {
        url: `${baseUrl}/boutique/${b.slug}`,
        lastModified: b.updatedAt,
        changeFrequency: "daily" as const,
        priority: 0.7,
      },
      ...b.produits.map((p) => ({
        url: `${baseUrl}/boutique/${b.slug}/produit/${p.id}`,
        lastModified: p.updatedAt,
        changeFrequency: "weekly" as const,
        priority: 0.5,
      })),
    ]);
  } catch {
    // Base indisponible au build : on sert le sitemap statique sans bloquer.
    boutiquePages = [];
  }

  // Fiches publiques du référentiel : uniquement catalogue officiel et
  // contributions explicitement partagées, jamais les entrées personnelles.
  let referentielPages: MetadataRoute.Sitemap = [];
  try {
    const especes = await prisma.espece.findMany({
      where: {
        OR: [
          { userId: null },
          { userId: { not: null }, partageCommunaute: true },
        ],
      },
      select: { id: true },
    });
    // Une adresse par slug : deux identifiants de même slug ne donnent qu'une fiche.
    const chemins = [...new Set(especes.map((espece) => cheminFicheVegetal(espece.id)))];
    referentielPages = chemins.map((chemin) => ({
      url: `${baseUrl}${chemin}`,
      lastModified: marketingUpdatedAt,
      changeFrequency: "monthly" as const,
      priority: 0.6,
    }));
  } catch {
    referentielPages = [];
  }

  return [...corePages, ...seoTargetPages, ...legalPages, ...referentielPages, ...boutiquePages];
}
