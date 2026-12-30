import type { Metadata } from "next";
import Link from "next/link";
import { BusinessLanding } from "@/components/seo/BusinessLanding";
import { LIEN, Tableau } from "@/components/seo/blocs";
import { FORMULES, MOIS_ESSAI } from "@/lib/abonnement/catalogue";
import { ogBase } from "@/lib/seo/og";

// Gleba prépare les comptes et ne les certifie pas : aucune promesse de conformité à un régime
// ici, et ce qui relève de Complet est dit dans le tableau (droits : `src/lib/abonnement/requetes.ts`).
const DESCRIPTION = "Devis, factures, dépenses, banque et TVA d'une micro-ferme, à partir des récoltes déjà notées. Les écritures s'exportent en FEC pour votre comptable.";

export const metadata: Metadata = {
  title: "Logiciel de comptabilité agricole pour micro-ferme",
  description: DESCRIPTION,
  alternates: { canonical: "https://gleba.fr/logiciel-comptabilite-agricole" },
  openGraph: { ...ogBase, title: "Logiciel de comptabilité agricole pour micro-ferme", description: DESCRIPTION, url: "https://gleba.fr/logiciel-comptabilite-agricole", type: "article" },
};

const ANNEE = [
  ["À la livraison", "Le devis, le bon de livraison et la facture se suivent, depuis votre stock", "Gratuit"],
  ["Quand le client paie", "Règlement noté, même partiel ; les impayés restent en vue", "Gratuit"],
  ["Quand une facture arrive", "Dépense rangée dans son atelier : plants, aliments, matériel", "Complet"],
  ["Chaque mois", "Relevé de banque importé, puis rapproché des ventes et des dépenses", "Complet"],
  ["À la déclaration de TVA", "Montants de la CA3 préparés, à contrôler et à recopier", "Complet"],
  ["En fin d'année", "Inventaire des stocks, amortissements, résultat et bilan", "Complet"],
].map((cellules) => ({ cle: cellules[0], cellules }));

export default function Page() {
  return (
    <BusinessLanding
      breadcrumb="Comptabilité de la ferme"
      currentPath="/logiciel-comptabilite-agricole"
      title="Logiciel de comptabilité pour micro-ferme"
      introduction={
        <>
          <p>
            Dans Gleba, les comptes partent du travail déjà noté. La récolte pesée entre en stock, le bon de livraison l&apos;en
            sort, la facture reprend le bon. Le soir, il n&apos;y a pas de carnet à recopier.
          </p>
          <p>Les factures sont gratuites. Les dépenses, la banque et la TVA font partie de la formule Complet.</p>
        </>
      }
      screenshot={{ src: "/screenshots/vitrine-comptabilite-bureau.webp", alt: "Comptabilité de la ferme de démonstration dans Gleba : revenus, dépenses, bénéfice et créances de l'année", caption: "Les comptes de la ferme de démonstration en juillet : recettes, dépenses, factures en attente et commandes de la boutique.", width: 1920, height: 1200 }}
      sections={[
        {
          titre: "Les comptes de la ferme, au fil de l'année",
          chapeau: `La formule Complet coûte ${FORMULES.complet.prix} € HT par mois. Vous l'essayez ${MOIS_ESSAI} mois sans carte bancaire.`,
          mise: "large",
          contenu: (
            <Tableau
              legende="La comptabilité d'une micro-ferme dans Gleba, étape par étape"
              colonnes={["Quand", "Dans Gleba", "Formule"]}
              lignes={ANNEE}
              note={<>Le détail des deux formules est sur la page <Link href="/tarifs" className={LIEN}>Tarifs</Link>.</>}
            />
          ),
        },
      ]}
      capabilitiesTitle="Ce que vous y voyez"
      capabilities={[
        { title: "La marge de chaque atelier", description: "Ventes, dépenses et heures de travail se rangent par atelier. Vous savez ce que rapportent les légumes, le verger et les bêtes, chacun de son côté." },
        { title: "Qui vous doit de l'argent", description: "Les factures impayées et les versements partiels sont réunis dans une liste, avec ce qui reste à recevoir." },
        { title: "La banque en face des pièces", description: "Vous importez le relevé de votre banque en CSV. Chaque mouvement se rapproche d'une facture, d'une vente ou d'une dépense." },
        { title: "La trésorerie à venir", description: "Factures à encaisser, échéances d'emprunt, achats prévus : le solde s'affiche semaine après semaine, et le premier découvert avec lui." },
        { title: "Le matériel, année par année", description: "Un motoculteur pèse un peu sur chaque année où il sert, et non en entier l'année de l'achat. Les durées se valident avec votre comptable." },
        { title: "Un fichier pour le comptable", description: "Les écritures de l'année s'exportent au format FEC. Les factures existent en PDF, en Factur-X et en UBL." },
      ]}
      workflowTitle="Commencer en cours d'année"
      workflow={[
        { title: "Facturez votre prochaine livraison", description: "Vous choisissez les produits dans votre stock. La facture prend son numéro et se télécharge en PDF." },
        { title: "Ajoutez les dépenses du mois", description: "Plants, aliments, gazole : une ligne et un atelier. Les animaux achetés y sont déjà, au prix noté sur leur fiche." },
        { title: "Passez l'année à votre comptable", description: "Vous exportez les écritures. Il les contrôle, les complète et déclare." },
      ]}
      limits="Il ne produit pas de liasse fiscale, n'envoie aucune déclaration et ne remplace pas votre comptable. Il n'est relié à aucune plateforme de facturation électronique : la facture s'exporte, puis se dépose sur celle que vous avez choisie."
      appel={{ titre: "Commencez par votre prochaine facture", texte: "Elle est gratuite et part du stock que vous avez déjà noté. Les dépenses, la banque et la TVA s'essaient trois mois, sans carte bancaire." }}
      faqs={[
        { question: "Quel logiciel de comptabilité pour une petite ferme ?", answer: "Cela dépend de ce que vous en attendez. Pour facturer, suivre les dépenses et préparer la TVA, Gleba tient l'année et transmet les écritures à votre comptable. Pour produire la liasse fiscale, il faut un cabinet ou un logiciel de comptabilité complet." },
        { question: "La facturation est-elle gratuite ?", answer: `Oui : clients, devis, bons de livraison, factures, règlements et impayés sont gratuits. Les dépenses, la banque, la TVA, le bilan et les coûts de production font partie de Complet, à ${FORMULES.complet.prix} € HT par mois.` },
        { question: "Gleba fait-il la déclaration de TVA ?", answer: "Non. Il prépare les montants de la CA3 à partir de vos ventes et de vos dépenses. Vous les contrôlez, puis vous les recopiez dans votre déclaration." },
        { question: "Et la facturation électronique ?", answer: "Gleba exporte vos factures en Factur-X et en UBL. Il ne les transmet pas : l'envoi passe par la plateforme agréée que vous avez choisie." },
        { question: "Mon comptable peut-il reprendre les données ?", answer: "Oui. Les écritures de l'année s'exportent au format FEC, à faire contrôler et compléter par votre comptable. Les factures se téléchargent en PDF." },
      ]}
    />
  );
}
