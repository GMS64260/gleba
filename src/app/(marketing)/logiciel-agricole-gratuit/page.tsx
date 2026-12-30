import type { Metadata } from "next";
import Link from "next/link";
import { GuideArticle } from "@/components/seo/GuideArticle";
import { Tableau } from "@/components/seo/blocs";
import { FORMULES, MOIS_ESSAI } from "@/lib/abonnement/catalogue";
import { ogBase } from "@/lib/seo/og";

export const metadata: Metadata = {
  title: "Logiciel agricole gratuit : 10 outils vérifiés",
  description: "Dix logiciels de gestion de ferme gratuits, avec ce qui est vraiment offert, la limite de chacun et le premier prix payant. Vérifié en décembre 2026.",
  alternates: { canonical: "https://gleba.fr/logiciel-agricole-gratuit" },
  openGraph: {
    ...ogBase,
    title: "Quel logiciel agricole est vraiment gratuit ?",
    description: "Dix logiciels de gestion de ferme : ce qui est offert, où ça s'arrête, et pour quelle ferme.",
    url: "https://gleba.fr/logiciel-agricole-gratuit",
    type: "article",
  },
};

const LIGNES = [
  ["Gleba", "Plan de la ferme, cultures, verger, élevage, registres, stocks, devis et factures", `Assistant IA, météo, boutique et gestion (dépenses, banque, TVA) : ${FORMULES.complet.prix} € HT par mois. Pas d'import de la PAC`, "Petite ferme diversifiée, vente directe"],
  ["iPlantia", "Parcelles, assolement, registres, plan de fumure, marges, élevage, jusqu'à 50 hectares", "Au-delà de 50 hectares ou pour plusieurs fermes : 29,90 € par mois", "Grandes cultures et polyculture-élevage avec dossier PAC"],
  ["xFarm", "La formule Démarrage : traitements, fertilisation, irrigation, rotation, machines, sans limite de surface", "Modules à partir de 30 € HT par an, forfaits à partir de 99 € HT", "Exploitation équipée de machines et de capteurs"],
  ["Ouvretaferme", "Ventes, factures, boutiques, caisse, stocks et plan de culture", "Comptabilité, TVA et banque : 120 € HT par an", "Maraîchage et vente directe"],
  ["FermeGestion", "Devis, bons de livraison et factures, jusqu'à 20 clients ; journal limité à 10 écritures par mois", "Au-delà : 9,90 € par mois si vous vous abonnez avant le 1er janvier 2027, 19,90 € ensuite", "Toute ferme qui cherche d'abord à facturer"],
  ["PermaTechnics", "Planification, tâches, semences et récoltes, jusqu'à 50 ares", "Ensuite 19,95 € HT par mois, avec engagement d'un an", "Maraîchage sur petite surface"],
  ["LiteFarm", "Tout le logiciel, en français", "Aucun prix affiché. Conçu au Canada : vérifiez les registres français", "Ferme diversifiée ou en bio"],
  ["farmOS", "Tout le logiciel, à installer sur son serveur", "Hébergement chez Farmier : à partir de 75 $ par an", "Ferme à l'aise avec l'informatique"],
  ["Ekylibre", "Le code, libre et public", "L'éditeur vend la mise en place, pas d'abonnement en ligne", "Grandes cultures, élevage, vigne"],
  ["CropMaker", "Planification des cultures, des récoltes et du temps de travail, sans compte", "Aucun prix affiché. À vous d'enregistrer un fichier à chaque séance : le serveur efface tout chaque nuit", "Maraîchage, pour bâtir le plan de l'année"],
].map((cellules) => ({ cle: cellules[0], cellules }));

export default function Page() {
  return (
    <GuideArticle
      breadcrumb="Logiciels agricoles gratuits"
      currentPath="/logiciel-agricole-gratuit"
      title="Quel logiciel agricole est vraiment gratuit ?"
      chapeau="Dix logiciels de gestion agricole ont une offre gratuite qui ne s'arrête pas après un mois. Aucun ne convient à toutes les fermes : iPlantia va bien aux grandes cultures de moins de 50 hectares, Ouvretaferme à la vente directe, Gleba aux petites fermes qui mêlent légumes, arbres et animaux. Cette page est publiée par Gleba ; les prix des autres logiciels sont ceux de leurs sites, cités en bas de page."
      miseAJour="2026-12-25"
      aRetenir={[
        "Un essai gratuit n'est pas un logiciel gratuit : regardez ce qui reste après le trentième jour.",
        "La limite se cache souvent dans la surface, le nombre de clients ou l'historique des campagnes.",
        "Avant de saisir quoi que ce soit, vérifiez que vous pourrez exporter toutes vos données, même sans payer.",
      ]}
      sections={[
        {
          titre: "Les dix logiciels, et où s'arrête la gratuité",
          large: true,
          contenu: (
            <Tableau
              legende="Logiciels agricoles gratuits : ce qui est offert, la limite, la ferme visée"
              colonnes={["Logiciel", "Ce qui est gratuit", "Où ça s'arrête", "Pour quelle ferme"]}
              lignes={LIGNES}
              note="Relevé le 25 décembre 2026 sur les pages des éditeurs, citées en bas de page. La colonne « Pour quelle ferme » est notre lecture de ces pages."
            />
          ),
        },
        {
          titre: "Lequel choisir selon votre ferme",
          contenu: (
            <>
              <h3>Vous cultivez des céréales et vous déclarez la PAC</h3>
              <p>
                iPlantia lit le dossier Télépac, crée vos parcelles et prépare le plan de fumure. Il est gratuit jusqu&apos;à 50 hectares.
                Gleba ne sait pas faire cela, ne le prenez pas pour cet usage.
              </p>
              <h3>Vous faites du maraîchage</h3>
              <p>
                Ouvretaferme et Gleba ont tous deux un plan de culture gratuit. Le premier est plus riche pour vendre, le second pour
                dessiner la ferme, suivre l&apos;état des planches et ajouter d&apos;autres ateliers. Notre{" "}
                <Link href="/comparatif-logiciels-maraichage">comparatif des logiciels de maraîchage</Link> entre dans le détail.
              </p>
              <h3>Vous avez des animaux</h3>
              <p>
                Dans Gleba, soins, naissances, délais d&apos;attente, lait et ponte sont gratuits, et vous pouvez aussi télécharger un{" "}
                <Link href="/registre-elevage">registre d&apos;élevage en Excel ou en PDF</Link>. Pour des bovins, il ne remplace pas la
                notification des mouvements auprès de votre établissement de l&apos;élevage.
              </p>
              <h3>Vous avez un peu de tout</h3>
              <p>
                C&apos;est pour ces fermes que Gleba existe&nbsp;: quelques planches, un verger, des poules ou des brebis, des paniers à livrer.
                La page <Link href="/logiciel-micro-ferme">logiciel de micro-ferme</Link> présente une ferme complète, atelier par
                atelier.
              </p>
              <h3>Vous voulez seulement facturer</h3>
              <p>
                FermeGestion suffit jusqu&apos;à vingt clients. Ouvretaferme et Gleba facturent aussi gratuitement, avec le plan de
                culture et les stocks dans le même outil.
              </p>
              <p>
                À partir du 1er septembre 2027, les petites entreprises devront émettre leurs factures entre professionnels au format
                électronique, par une plateforme agréée. Gleba prépare la facture au format Factur-X, mais ne l&apos;envoie pas.
                Ouvretaferme l&apos;envoie dès son offre gratuite, FermeGestion avec sa formule payante.
              </p>
            </>
          ),
        },
        {
          titre: "Cinq questions à poser à un logiciel gratuit",
          contenu: (
            <ol>
              <li><strong>Que se passe-t-il quand je grandis&nbsp;?</strong> Une limite de surface ou de clients peut vous rattraper en pleine saison.</li>
              <li><strong>Puis-je tout exporter&nbsp;?</strong> Demandez un fichier lisible ailleurs, pas seulement une impression.</li>
              <li><strong>Les registres sont-ils compris&nbsp;?</strong> Un carnet de champ sans numéro d&apos;autorisation, sans dose ni surface traitée ne fait pas un <Link href="/registre-phytosanitaire">registre phytosanitaire</Link>.</li>
              <li><strong>Comment l&apos;éditeur gagne-t-il sa vie&nbsp;?</strong> Une formule payante claire vaut mieux qu&apos;un silence.</li>
              <li><strong>Et s&apos;il ferme&nbsp;?</strong> En 2026, les outils de La Pépinière se sont arrêtés. Un code libre peut être repris par d&apos;autres.</li>
            </ol>
          ),
        },
        {
          titre: "Pourquoi Gleba est gratuit",
          contenu: (
            <>
              <p>
                La formule gratuite est ouverte à toutes les fermes, sans publicité et sans vente de données. La formule Complet, à{" "}
                {FORMULES.complet.prix}&nbsp;€ HT par mois, ajoute l&apos;assistant IA, la météo à la parcelle, la boutique en ligne et la
                gestion&nbsp;: dépenses, banque, TVA et coûts de production. C&apos;est ainsi que le projet se finance.
              </p>
              <p>
                À la première connexion, Complet est ouvert {MOIS_ESSAI} mois, sans carte bancaire. Ensuite, la formule gratuite
                continue si vous ne souscrivez pas.
              </p>
              <p>
                Le code est public, sous <Link href="/licence">licence AGPL-3.0</Link>. Vous pouvez installer Gleba sur votre propre
                serveur, sans nous, et y reprendre votre ferme&nbsp;: une sauvegarde se télécharge depuis les paramètres et se restaure sur
                un compte vierge. L&apos;assistant IA et la boutique en ligne ne font partie ni de cette version, ni de la sauvegarde.
              </p>
            </>
          ),
        },
        {
          titre: "Ceux qu'on dit gratuits et qui sont des essais",
          contenu: (
            <ul>
              <li><strong>Brinjel</strong>&nbsp;: 30 jours sans carte, puis de 5 à 30&nbsp;€ HT par mois. Son code est libre.</li>
              <li><strong>Elzeard</strong>&nbsp;: 30 jours, puis à partir de 20&nbsp;€ HT par mois.</li>
              <li><strong>MaraîchPro</strong>&nbsp;: 14 jours avec carte bancaire, puis 15&nbsp;€ HT par mois.</li>
              <li><strong>MesParcelles</strong>, le logiciel des chambres d&apos;agriculture, se prend par abonnement annuel.</li>
            </ul>
          ),
        },
      ]}
      appel={{
        titre: "Regardez Gleba avant de vous inscrire",
        texte: "La ferme de démonstration est complète et fictive. Entrez-y sans donner d'adresse et essayez les saisies ; elle est partagée, n'y mettez rien de personnel.",
        href: "/login?demo=1",
        libelle: "Visiter la ferme de démonstration",
      }}
      sources={[
        { titre: "Tarifs d'iPlantia", url: "https://iplantia.fr/tarifs/", editeur: "iPlantia" },
        { titre: "Versions et prix de xFarm", url: "https://xfarm.ag/fr/versions-et-prix", editeur: "xFarm Technologies" },
        { titre: "Offres d'Ouvretaferme", url: "https://www.ouvretaferme.org/presentation/offres", editeur: "Ouvretaferme" },
        { titre: "Tarifs de FermeGestion", url: "https://fermegestion.fr/", editeur: "FermeGestion" },
        { titre: "Offre de PermaTechnics", url: "https://www.permatechnics.com/notre-offre/", editeur: "PermaTechnics" },
        { titre: "LiteFarm", url: "https://www.litefarm.org/", editeur: "Université de Colombie-Britannique" },
        { titre: "farmOS", url: "https://farmos.org/", editeur: "farmOS" },
        { titre: "Tarifs de l'hébergement Farmier", url: "https://farmier.com/pricing", editeur: "Farmier" },
        { titre: "Ekylibre", url: "https://ekylibre.com/", editeur: "Ekylibre SAS" },
        { titre: "Présentation de CropMaker", url: "https://roquette-labs.fr/cropmaker/", editeur: "Roquette Labs" },
        { titre: "Tarifs de Brinjel", url: "https://brinjel.com/fr/tarifs", editeur: "Brinjel" },
        { titre: "Tarifs d'Elzeard", url: "https://www.elzeard.co/tarifs/", editeur: "Elzeard" },
        { titre: "MaraîchPro", url: "https://www.maraichpro.com/", editeur: "MaraîchPro" },
        { titre: "Formules d'abonnement de MesParcelles", url: "https://mesparcelles.fr/nos-formules-dabonnement", editeur: "Chambres d'agriculture" },
        { titre: "Facturation électronique : calendrier et plateformes agréées", url: "https://entreprendre.service-public.gouv.fr/actualites/A15683", editeur: "Service Public Entreprendre" },
      ]}
      faqs={[
        { question: "Existe-t-il un logiciel de gestion de ferme gratuit ?", answer: "Oui. Gleba, iPlantia (jusqu'à 50 hectares), Ouvretaferme, xFarm, LiteFarm et farmOS ont une offre gratuite sans limite de durée annoncée. Les fonctions offertes varient beaucoup d'un outil à l'autre." },
        { question: "Quel logiciel agricole gratuit pour le registre phytosanitaire ?", answer: "Gleba, iPlantia et xFarm enregistrent les traitements dans leur offre gratuite. Vérifiez que l'export contient les mentions exigées pour chaque traitement : produit et numéro d'autorisation, date, dose, surface, culture, lieu, conduite en bio et SIRET. Un modèle Excel gratuit existe aussi sur gleba.fr." },
        { question: "Un logiciel gratuit peut-il faire la déclaration PAC ?", answer: "La déclaration se fait sur Télépac, le site du ministère. iPlantia importe le dossier Télépac pour créer vos parcelles. Gleba ne l'importe pas." },
        { question: "Quel est le meilleur logiciel agricole gratuit ?", answer: "Celui qui couvre vos ateliers. Grandes cultures : iPlantia. Vente directe de légumes : Ouvretaferme. Petite ferme avec cultures, arbres et animaux : Gleba. Essayez-en deux avec une vraie parcelle avant de tout saisir." },
        { question: "Mes données sont-elles en sécurité dans un logiciel gratuit ?", answer: "Lisez la politique de confidentialité, et vérifiez l'export et la suppression du compte. Dans Gleba, vous exportez et supprimez vos données vous-même depuis les paramètres." },
      ]}
    />
  );
}
