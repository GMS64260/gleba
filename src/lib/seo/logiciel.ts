import { FORMULES } from "@/lib/abonnement/catalogue"
import { OG_IMAGE } from "@/lib/seo/og"

export const jsonLdSoftware = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "Gleba",
  applicationCategory: "BusinessApplication",
  applicationSubCategory: "Farm Management Software",
  operatingSystem: "Web, Linux (Docker)",
  description: "Logiciel libre de gestion pour micro-fermes professionnelles ou en installation : planification maraîchère, verger, élevage, traçabilité et gestion. L'écran Aujourd'hui rassemble chaque matin ce qu'il y a à faire, classé par urgence.",
  url: "https://gleba.fr",
  author: {
    "@type": "Person",
    name: "Guillaume Gomes",
  },
  license: "https://www.gnu.org/licenses/agpl-3.0.html",
  image: OG_IMAGE.url,
  screenshot: "https://gleba.fr/screenshots/vitrine-plan-bureau.webp",
  inLanguage: "fr-FR",
  isAccessibleForFree: true,
  offers: [
    {
      "@type": "Offer",
      name: "Gleba Gratuit",
      price: 0,
      priceCurrency: "EUR",
      url: "https://gleba.fr/tarifs",
      description: "Formule gratuite, sans période d'essai : jardin et maraîchage, verger, élevage, plan du terrain, stocks, traçabilité et facturation.",
    },
    {
      "@type": "Offer",
      name: `Gleba ${FORMULES.complet.nom}`,
      price: FORMULES.complet.prix,
      priceCurrency: "EUR",
      url: "https://gleba.fr/tarifs",
      description: "12 € HT par mois et par exploitation : assistant IA, météo, boutique en ligne et gestion en plus de la formule gratuite. Trois mois d’essai sans carte bancaire.",
      priceSpecification: { "@type": "UnitPriceSpecification", price: FORMULES.complet.prix, priceCurrency: "EUR", billingDuration: "P1M", valueAddedTaxIncluded: false },
    },
  ],
  featureList: [
    "Écran Aujourd'hui : tâches du jour classées par urgence",
    "Planification maraîchère, calendrier de semis et rotation des cultures",
    "Plan 2D et vue 3D de la ferme sur photo aérienne, contours des parcelles repris du cadastre",
    "Météo à la parcelle, conseils d'irrigation et planches en manque d'eau signalées sur le plan et en 3D",
    "Suivi du verger arbre par arbre",
    "Ateliers d'élevage : lots, soins, naissances, productions",
    "Registre phytosanitaire (AMM, dose, DAR, ZNT)",
    "Stocks, boutique de vente directe, factures et TVA",
    "Assistant IA connecté aux données de l'exploitation",
    "Auto-hébergement Docker Compose et export des données de ferme en CSV",
  ],
};
