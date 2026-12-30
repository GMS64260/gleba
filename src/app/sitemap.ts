import { MetadataRoute } from "next";
import { filmMatin } from "@/lib/seo/video-matin";
import prisma from "@/lib/prisma";
import { cheminFicheVegetal } from "@/lib/referentiel/url-fiche";
import { PAGES } from "@/lib/seo/pages";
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
  const accueilUpdatedAt = new Date("2026-12-30");
  // Fiches refaites avec leur calendrier et leur planche de stades.
  const referentielUpdatedAt = new Date("2026-12-25");
  // Pages principales
  const corePages: MetadataRoute.Sitemap = [
    {
      url: baseUrl,
      lastModified: accueilUpdatedAt,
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
      lastModified: referentielUpdatedAt,
      changeFrequency: "weekly",
      priority: 0.9,
    },
  ];

  // Pages de la vitrine : adresses, priorités et dates viennent de la liste unique.
  const seoTargetPages: MetadataRoute.Sitemap = [
    ...PAGES.map((page) => ({
      url: `${baseUrl}${page.href}`,
      lastModified: new Date(page.maj),
      changeFrequency: "monthly" as const,
      priority: page.priorite,
    })),
    { url: `${baseUrl}/tarifs`, lastModified: new Date("2026-11-08"), changeFrequency: "monthly", priority: 0.7 },
    { url: `${baseUrl}/glossaire`, lastModified: new Date("2026-12-30"), changeFrequency: "monthly", priority: 0.5 },
    { url: `${baseUrl}/licence`, lastModified: new Date("2026-11-09"), changeFrequency: "yearly", priority: 0.3 },
  ];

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
      lastModified: referentielUpdatedAt,
      changeFrequency: "monthly" as const,
      priority: 0.6,
    }));
  } catch {
    referentielPages = [];
  }

  return [...corePages, ...seoTargetPages, ...legalPages, ...referentielPages, ...boutiquePages];
}
