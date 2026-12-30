import type { Metadata } from "next";
import Link from "next/link";
import { Formules } from "@/components/seo/Formules";
import { BusinessLanding } from "@/components/seo/BusinessLanding";
import { LIEN, Tableau } from "@/components/seo/blocs";
import { FORMULES, MOIS_ESSAI } from "@/lib/abonnement/catalogue";
import { ogBase } from "@/lib/seo/og";

export const metadata: Metadata = {
  title: "Logiciel micro-ferme : cultures, animaux et ventes",
  description: "Gérer une micro-ferme au même endroit, gratuitement : planches, arbres, animaux, stocks, factures et registres, avec une ferme fictive complète à visiter.",
  alternates: { canonical: "https://gleba.fr/logiciel-micro-ferme" },
  openGraph: { ...ogBase, title: "Logiciel de gestion pour micro-ferme, gratuit et libre", description: "Planches, arbres, animaux, stocks, factures et registres au même endroit.", url: "https://gleba.fr/logiciel-micro-ferme", type: "article" },
};

const FERME = [
  ["Maraîchage", "23 planches, dont sept sous serre ou tunnel, et 49 cultures dans l'année", "Plan de culture, travaux du jour, récoltes pesées"],
  ["Verger", "16 arbres : pommiers, poiriers, pruniers, cerisiers, noyers et un figuier", "Fiche par arbre, taille, cueillette"],
  ["Chèvres et fromagerie", "Alpines, traites chaque jour", "Lait, lots de fromage, cave, coût du litre"],
  ["Brebis, cochons, poules", "Solognotes, Gascons, Marans", "Soins, naissances, ponte, délais d'attente"],
  ["Ventes", "Restaurant, épicerie, cantine, particuliers", "Bons de livraison, factures, règlements, boutique en ligne"],
].map((cellules) => ({ cle: cellules[0], cellules }));

export default function Page() {
  return (
    <BusinessLanding
      breadcrumb="Logiciel pour micro-ferme"
      currentPath="/logiciel-micro-ferme"
      title="Logiciel de gestion pour micro-ferme"
      introduction={
        <>
          <p>
            Une micro-ferme, c&apos;est quarante cultures, quelques bêtes, un verger et un étal, tenus par une ou deux personnes. Gleba
            est un logiciel de gestion de ferme gratuit qui réunit tout cela au même endroit, au lieu d&apos;un cahier, trois
            tableurs et un classeur.
          </p>
          <p>Vous n&apos;ouvrez que les ateliers que vous avez. Le reste ne vous encombre pas.</p>
        </>
      }
      screenshot={{ src: "/screenshots/vitrine-comptabilite-bureau.webp", alt: "Comptabilité de la ferme de démonstration dans Gleba : revenus, dépenses, bénéfice et créances de l'année", caption: "Les comptes de la ferme de démonstration en juillet : recettes, dépenses, factures en attente et commandes de la boutique. La gestion fait partie de la formule Complet.", width: 1920, height: 1200 }}
      sections={[
        {
          titre: "Une micro-ferme complète, à visiter",
          chapeau: "La Ferme du Bois Joli est fictive, mais ses comptes tombent juste. Entrez-y sans vous inscrire et essayez les saisies. Elle est partagée : n'y mettez rien de personnel.",
          mise: "large",
          contenu: (
            <Tableau
              legende="Les ateliers de la ferme de démonstration"
              colonnes={["Atelier", "Sur la ferme", "Ce que vous y verrez"]}
              lignes={FERME}
              note={<>Commencez par la <Link href="/plan-3d" className={LIEN}>ferme en 3D</Link>, puis ouvrez les ateliers.</>}
            />
          ),
        },
        {
          titre: "Combien coûte un logiciel de micro-ferme ?",
          chapeau: `Chez nous, la formule gratuite n'a pas de limite de durée. La formule Complet, à ${FORMULES.complet.prix} € HT par mois, ajoute l'assistant IA, la météo, la boutique et la gestion : dépenses, banque, TVA et coûts de production. Vous l'essayez ${MOIS_ESSAI} mois ; ensuite, sans abonnement, le compte revient à la formule gratuite et garde ses données.`,
          mise: "large",
          contenu: <Formules />,
        },
      ]}
      capabilitiesTitle="Ce qui change au quotidien"
      capabilities={[
        { title: "Une seule liste le matin", description: "Récolte à faire, soin du jour, mise bas qui approche, facture à envoyer : planches, animaux et factures se rangent dans la même liste, du plus urgent au moins urgent." },
        { title: "Rien à saisir deux fois", description: "Une récolte entre en stock. Un bon de livraison l'en sort. La facture reprend le bon." },
        { title: "Un plan pour tout le monde", description: <>Planches, arbres et serres sont à l&apos;échelle sur <Link href="/plan-de-ferme" className={LIEN}>le même plan</Link>, avec la photo aérienne en fond. Le contour de la parcelle se reprend du cadastre.</> },
        { title: "Les registres se remplissent", description: <>Traitements, soins et mouvements d&apos;animaux nourrissent le <Link href="/registre-phytosanitaire" className={LIEN}>registre phytosanitaire</Link> et le <Link href="/registre-elevage" className={LIEN}>registre d&apos;élevage</Link>.</> },
        { title: "Le coût réel d'un produit", description: "Le coût du litre de lait, aliments et soins compris, est dans la formule gratuite. Avec la formule Complet, vous rapportez dépenses et heures de travail à chaque culture." },
        { title: "Votre comptable s'y retrouve", description: "Les factures numérotées sont dans la formule gratuite. La formule Complet y ajoute les dépenses, la banque et le suivi de la TVA. Les écritures s'exportent au format FEC." },
      ]}
      workflowTitle="Démarrer sans tout saisir"
      workflow={[
        { title: "Un atelier d'abord", description: "Choisissez celui qui vous prend le plus de temps à suivre. Les planches, le plus souvent." },
        { title: "Le quotidien pendant deux semaines", description: "Notez semis, récoltes et soins au fil des jours. Le suivi prend forme sans soirée de saisie." },
        { title: "Les autres quand vous êtes prêt", description: "Ajoutez le verger, les animaux ou les ventes. Ils se branchent sur ce qui existe déjà." },
      ]}
      limits="Il ne produit pas de liasse fiscale, ne fait pas de déclaration à votre place et ne remplace pas votre comptable. Il n'est pas fait pour deux cents hectares de céréales."
      appel={{ titre: "Toute la ferme au même endroit", texte: "Créez votre compte gratuit, commencez par une planche ou un animal, et exportez vos données quand vous voulez." }}
      faqs={[
        { question: "Gleba convient-il à un projet d'installation ?", answer: "Oui. Vous pouvez dessiner la ferme, choisir les cultures et chiffrer les besoins en plants avant d'avoir le terrain, puis continuer dans le même dossier une fois installé." },
        { question: "Peut-on n'utiliser que le maraîchage, ou que l'élevage ?", answer: "Oui. Chaque atelier fonctionne seul. Les écrans que vous n'utilisez pas restent à l'écart." },
        { question: "Existe-t-il un logiciel de gestion de ferme gratuit ?", answer: "Oui, Gleba en est un : culture, verger, élevage, stocks, factures et registres sont dans la formule gratuite. Notre page sur les logiciels agricoles gratuits compare les autres offres." },
        { question: "Gleba remplace-t-il un comptable ?", answer: "Non. Il garde vos ventes et, avec la formule Complet, vos dépenses et votre TVA. Il exporte les écritures pour votre comptable ; la liasse fiscale et le conseil restent son métier." },
        { question: "Peut-on l'installer sur son propre serveur ?", answer: "Oui. Le code est public sous licence AGPL-3.0, avec une configuration Docker Compose. L'assistant IA et la boutique en ligne n'en font pas partie." },
      ]}
    />
  );
}
