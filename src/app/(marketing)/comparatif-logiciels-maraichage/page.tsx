import type { Metadata } from "next";
import Link from "next/link";
import { GuideArticle } from "@/components/seo/GuideArticle";
import { Tableau } from "@/components/seo/blocs";
import { FORMULES, MOIS_ESSAI } from "@/lib/abonnement/catalogue";
import { ogBase } from "@/lib/seo/og";

export const metadata: Metadata = {
  title: "Logiciel de maraîchage gratuit ou libre : comparatif",
  description: "Huit logiciels de maraîchage comparés, sources à l'appui : ce qui est gratuit, ce qui est libre, les prix et les limites de chacun, vérifiés en décembre 2026.",
  alternates: { canonical: "https://gleba.fr/comparatif-logiciels-maraichage" },
  openGraph: {
    ...ogBase,
    title: "Logiciels de maraîchage gratuits ou libres : le comparatif",
    description: "Ce qui est gratuit, ce qui est libre, les prix et les limites de huit logiciels, sources des éditeurs à l'appui.",
    url: "https://gleba.fr/comparatif-logiciels-maraichage",
    type: "article",
  },
};

const LIGNES = [
  ["Ouvretaferme", "L'offre Essentiel : ventes, factures, boutiques, caisse, stocks, plan de culture", "120 € HT par an pour la comptabilité et la banque, 300 € pour l'offre la plus complète", "Oui, depuis décembre 2026 (AGPL-3.0). Son éditeur en exclut la comptabilité, la banque, la caisse et la facturation électronique"],
  ["Gleba", "Le carnet : plan, cultures, verger, élevage, registres, stocks, factures", `${FORMULES.complet.prix} € HT par mois pour l'assistant IA, la météo, la boutique et la gestion ; ${MOIS_ESSAI} mois d'essai`, "Oui (AGPL-3.0), sans l'assistant IA ni la boutique en ligne. S'installe avec Docker Compose"],
  ["PermaTechnics", "Tout, jusqu'à 50 ares cultivés et planifiés", "19,95 € HT par mois jusqu'à 1,5 hectare, 34,95 € au-delà, avec engagement d'un an ; un peu moins au paiement annuel", "Non"],
  ["CropMaker", "Tout, sans compte. À vous d'enregistrer un fichier à chaque séance : le serveur efface tout chaque nuit", "Aucun prix", "Non précisé, pas de code public trouvé"],
  ["LiteFarm", "Tout", "Aucun prix", "Oui (GPL-3.0)"],
  ["farmOS", "Le logiciel, à installer soi-même", "Hébergement par Farmier : à partir de 75 $ par an", "Oui (GPL-2.0)"],
  ["Brinjel", "Un essai de 30 jours, sans carte", "5, 10 ou 30 € par mois hors taxes, selon le nombre de membres et le stockage de photos", "Oui (AGPL-3.0). Installation possible, à configurer"],
  ["Elzeard", "Un essai de 30 jours", "30, 60 ou 90 € HT par mois selon la surface, 3 mois minimum ; 20 € jusqu'à 1 hectare ou pour un jeune installé", "Non"],
].map((cellules) => ({ cle: cellules[0], cellules }));

const ATELIERS = [
  ["Ouvretaferme", "Oui", "Non trouvé", "Non trouvé", "Oui, c'est son point fort"],
  ["Gleba", "Oui", "Oui, arbre par arbre", "Oui, de la volaille au cheval", "Oui, boutique en ligne en formule Complet"],
  ["PermaTechnics", "Oui", "Non trouvé", "Non trouvé", "Annoncée pour l'automne 2026, encore notée « prévue » le 25 décembre"],
  ["CropMaker", "Oui, avec temps de travail et chiffre d'affaires visés", "Non trouvé", "Non trouvé", "Non trouvé"],
  ["LiteFarm", "Oui", "Non trouvé", "Oui, fiches et lots d'animaux", "Suivi des dépenses et des recettes"],
  ["farmOS", "Journaux d'activité par culture", "Non trouvé", "Oui, fiches et groupes d'animaux", "Non trouvé"],
  ["Brinjel", "Oui, c'est son point fort", "Non trouvé", "Non trouvé", "Non trouvé"],
  ["Elzeard", "Oui", "Oui", "Non trouvé", "Stocks et traçabilité"],
].map((cellules) => ({ cle: cellules[0], cellules }));

export default function Page() {
  return (
    <GuideArticle
      breadcrumb="Comparatif des logiciels de maraîchage"
      currentPath="/comparatif-logiciels-maraichage"
      title="Logiciels de maraîchage gratuits ou libres : le comparatif"
      chapeau="Quatre logiciels de maraîchage ont une offre gratuite en ligne et en français, qui ne s'arrête pas après un essai : Ouvretaferme, Gleba, LiteFarm et CropMaker. PermaTechnics est gratuit lui aussi, jusqu'à 50 ares. Ce comparatif est publié par Gleba, l'un des logiciels comparés : chaque prix renvoie à la page de son éditeur."
      miseAJour="2026-12-25"
      aRetenir={[
        "Pour vendre en direct, Ouvretaferme offre le plus sans payer : factures, boutiques, caisse et plan de culture.",
        "Pour une ferme qui a aussi des arbres ou des animaux, Gleba réunit les trois ateliers dans l'offre gratuite.",
        "Pour ne faire que de la planification maraîchère fine, regardez Brinjel, libre mais payant après l'essai, et PermaTechnics.",
        "Libre ne veut pas dire gratuit : Brinjel est libre et payant, CropMaker est gratuit sans être annoncé comme libre.",
      ]}
      sections={[
        {
          titre: "Gratuit, payant, libre : le tableau",
          large: true,
          contenu: (
            <Tableau
              legende="Offre gratuite, prix et licence de huit logiciels de maraîchage"
              colonnes={["Logiciel", "Ce qui est gratuit", "Ce qui se paie", "Code libre ?"]}
              lignes={LIGNES}
              note="Prix lus sur les pages des éditeurs le 25 décembre 2026. Ils peuvent avoir changé depuis : vérifiez avant de vous engager."
            />
          ),
        },
        {
          titre: "Au-delà du potager : verger, élevage, vente",
          large: true,
          contenu: (
            <Tableau
              legende="Ateliers couverts par chaque logiciel"
              colonnes={["Logiciel", "Plan de culture", "Verger", "Élevage", "Vente"]}
              lignes={ATELIERS}
              note="« Non trouvé » : la fonction n'apparaît pas sur les pages publiques consultées. L'éditeur peut la proposer sans l'écrire, demandez-lui."
            />
          ),
        },
        {
          titre: "Lequel pour quelle ferme ?",
          contenu: (
            <ul>
              <li><strong>Vous vendez en AMAP, au marché, en boutique en ligne.</strong> Ouvretaferme est construit autour de la vente et son offre gratuite est large.</li>
              <li><strong>Vous ne faites que du maraîchage et vous planifiez finement.</strong> Comparez Brinjel, PermaTechnics et Elzeard sur votre surface réelle.</li>
              <li><strong>Vous avez aussi un verger, des poules, des brebis.</strong> Gleba, farmOS et LiteFarm sortent du seul potager. Elzeard couvre l&apos;arboriculture.</li>
              <li><strong>Vous voulez pouvoir partir avec vos données.</strong> Demandez l&apos;export complet avant de commencer. Brinjel promet toutes vos données en un clic, Ouvretaferme en exporte la plupart en CSV, Gleba donne une archive de fichiers CSV, sans la boutique en ligne. Le fichier de CropMaker ne s&apos;ouvre que dans CropMaker, mais ses tableaux se copient dans un tableur. Un logiciel libre ajoute une garantie&nbsp;: si l&apos;éditeur s&apos;arrête, le code reste.</li>
              <li><strong>Vous préparez votre installation.</strong> Testez pendant l&apos;hiver, quand on fait le plan de culture. Elzeard vend un forfait de 20&nbsp;€ aux porteurs de projet&nbsp;; les outils gratuits suffisent souvent à ce stade.</li>
            </ul>
          ),
        },
        {
          titre: "Outil par outil",
          contenu: (
            <>
              <h3>Ouvretaferme</h3>
              <p>
                Né en 2019 dans une petite ferme maraîchère du Puy-de-Dôme. L&apos;offre Essentiel comprend les ventes, les factures, les
                boutiques, la caisse, les stocks et le plan de culture. Depuis le 16 novembre 2026, la comptabilité, la banque et la TVA
                passent par une offre payante. Le code a été publié sous licence libre en décembre 2026&nbsp;; ses instructions
                d&apos;installation visent un environnement de test, pas un usage réel.
              </p>
              <h3>Brinjel</h3>
              <p>
                Développé par un ancien maraîcher, il prend la suite de Qrop. Les trois formules portent un nom de surface, mais toutes les
                fonctions sont dans chacune&nbsp;: ce qui change, c&apos;est le nombre de membres et la place pour les photos.
              </p>
              <h3>PermaTechnics et Elzeard</h3>
              <p>
                Deux logiciels hébergés par leur éditeur, dont le code n&apos;est pas public. Le premier est gratuit jusqu&apos;à 50 ares et produit
                un registre réglementaire en PDF. Le second couvre aussi le plein champ, l&apos;arboriculture et les fleurs.
              </p>
              <h3>CropMaker</h3>
              <p>
                Un planificateur en ligne écrit par des maraîchers anciens développeurs, proche d&apos;un tableur&nbsp;: emblavement, récoltes,
                temps de travail et chiffre d&apos;affaires par semaine. Ses auteurs le présentent eux-mêmes comme une modélisation
                imparfaite.
              </p>
              <h3>farmOS et LiteFarm</h3>
              <p>
                Deux logiciels libres venus d&apos;Amérique du Nord. LiteFarm, porté par l&apos;Université de Colombie-Britannique, est
                traduit en français. farmOS demande de savoir installer un serveur, ou de payer un hébergeur. Vérifiez que leurs
                registres conviennent aux obligations françaises.
              </p>
              <h3>Gleba</h3>
              <p>
                C&apos;est le nôtre. Il relie maraîchage, verger et élevage, avec les registres, les stocks et les factures. Ses
                limites&nbsp;: il ne crée pas les séries échelonnées tout seul, n&apos;importe pas la déclaration PAC et a besoin du réseau
                pour enregistrer. Deux exceptions&nbsp;: les tâches de la tournée d&apos;élevage se cochent sans réseau, et un
                changement fait sur le plan part au retour de la connexion si la page est restée ouverte.
              </p>
            </>
          ),
        },
        {
          titre: "Libre, gratuit, chez soi : trois questions différentes",
          contenu: (
            <>
              <p>
                Un <strong>logiciel libre</strong> autorise chacun à l&apos;utiliser, à lire son code, à le modifier et à le
                redistribuer. Son éditeur peut faire payer l&apos;hébergement.
              </p>
              <p>
                Un <strong>logiciel gratuit</strong> ne coûte rien aujourd&apos;hui, sans rien dire du code ni de l&apos;avenir de
                l&apos;offre. Un <strong>logiciel que l&apos;on héberge soi-même</strong> garde les données chez vous&nbsp;; en échange, les
                sauvegardes et les mises à jour sont votre travail.
              </p>
            </>
          ),
        },
        {
          titre: "Ce qui a changé récemment",
          contenu: (
            <ul>
              <li><strong>Ouvretaferme</strong>&nbsp;: offres payantes depuis le 16 novembre 2026, code sous licence libre depuis décembre 2026.</li>
              <li><strong>Qrop</strong>&nbsp;: remplacé par Brinjel, présenté comme son successeur.</li>
              <li><strong>La Pépinière</strong> (projet Mesclun)&nbsp;: outils arrêtés le 1er juillet 2026. Sa base de légumes reste publiée en données ouvertes&nbsp;; c&apos;est elle que nous utilisons pour notre <Link href="/calendrier-semis">calendrier des semis</Link>.</li>
              <li><strong>Tania</strong>&nbsp;: projet archivé.</li>
            </ul>
          ),
        },
      ]}
      appel={{
        titre: "Jugez Gleba sur pièces",
        texte: "Une ferme complète et fictive est ouverte à tous : plan en 3D, cultures, verger, élevage et registres, sans inscription.",
        href: "/login?demo=1",
        libelle: "Visiter la ferme de démonstration",
      }}
      sources={[
        { titre: "Offres d'Ouvretaferme, grille du 16 novembre 2026", url: "https://www.ouvretaferme.org/presentation/offres", editeur: "Ouvretaferme" },
        { titre: "Conditions d'utilisation et licence du code d'Ouvretaferme", url: "https://www.ouvretaferme.org/presentation/service", editeur: "Ouvretaferme" },
        { titre: "Foire aux questions d'Ouvretaferme", url: "https://www.ouvretaferme.org/presentation/faq", editeur: "Ouvretaferme" },
        { titre: "Dépôt public d'Ouvretaferme", url: "https://github.com/ouvretaferme/ouvretaferme-public", editeur: "GitHub" },
        { titre: "Offre de PermaTechnics", url: "https://www.permatechnics.com/notre-offre/", editeur: "PermaTechnics" },
        { titre: "Tarifs de Brinjel", url: "https://brinjel.com/fr/tarifs", editeur: "Brinjel" },
        { titre: "À propos de Brinjel et de son auteur", url: "https://brinjel.com/fr/a-propos/", editeur: "Brinjel" },
        { titre: "Dépôt du code de Brinjel", url: "https://framagit.org/brinjel/brinjel", editeur: "Framagit" },
        { titre: "Qrop, successeur annoncé : Brinjel", url: "https://qrop.frama.io/", editeur: "Qrop" },
        { titre: "Tarifs d'Elzeard", url: "https://www.elzeard.co/tarifs/", editeur: "Elzeard" },
        { titre: "Présentation de CropMaker", url: "https://roquette-labs.fr/cropmaker/", editeur: "Roquette Labs" },
        { titre: "Accueil de PermaTechnics, modules et sorties prévues", url: "https://www.permatechnics.com/", editeur: "PermaTechnics" },
        { titre: "Accueil d'Elzeard, métiers couverts", url: "https://www.elzeard.co/", editeur: "Elzeard" },
        { titre: "Types d'objets suivis par farmOS", url: "https://farmos.org/model/type/asset/", editeur: "farmOS" },
        { titre: "LiteFarm", url: "https://www.litefarm.org/", editeur: "Université de Colombie-Britannique" },
        { titre: "Suivi des animaux dans LiteFarm (en anglais)", url: "https://www.litefarm.org/fr/post/start-2025-right-manage-crops-and-animals-seamlessly-with-litefarm", editeur: "LiteFarm" },
        { titre: "Dépôt du code de LiteFarm", url: "https://github.com/LiteFarmOrg/LiteFarm", editeur: "GitHub" },
        { titre: "Dépôt du code de farmOS", url: "https://github.com/farmOS/farmOS", editeur: "GitHub" },
        { titre: "Tarifs de l'hébergement Farmier", url: "https://farmier.com/pricing", editeur: "Farmier" },
        // Le site des outils a fermé avec eux (lien mort, équipe debug D54) : la
        // source est désormais la base publiée en données ouvertes.
        { titre: "Base du projet Mesclun (La Pépinière) en données ouvertes", url: "https://doi.org/10.57745/IQVM2I", editeur: "Recherche Data Gouv (INRAE)" },
        { titre: "Tania, collectif archivé", url: "https://opencollective.com/tania", editeur: "Open Collective" },
        { titre: "Code de Gleba", url: "https://github.com/GMS64260/gleba", editeur: "GitHub" },
      ]}
      faqs={[
        { question: "Quel logiciel de maraîchage est gratuit ?", answer: "Au 25 décembre 2026 : l'offre Essentiel d'Ouvretaferme, le carnet de Gleba, LiteFarm et CropMaker, sans limite de durée annoncée ; PermaTechnics jusqu'à 50 ares ; farmOS si vous l'installez vous-même. Brinjel propose un essai de trente jours, puis une formule payante." },
        { question: "Quel logiciel de maraîchage est open source ?", answer: "Brinjel (AGPL-3.0), Gleba (AGPL-3.0, hors assistant IA et boutique en ligne), farmOS (GPL-2.0), LiteFarm (GPL-3.0) et, depuis décembre 2026, Ouvretaferme (AGPL-3.0, hors comptabilité, caisse, banque et facturation électronique selon son éditeur)." },
        { question: "Qrop existe-t-il encore ?", answer: "Qrop n'évolue plus : son site présente Brinjel comme son successeur." },
        { question: "Quel logiciel pour une ferme avec maraîchage, verger et élevage ?", answer: "Peu d'outils de maraîchage couvrent aussi le verger et l'élevage. Gleba relie les trois ; farmOS et LiteFarm suivent cultures et animaux ; Elzeard couvre l'arboriculture, sans élevage affiché." },
        { question: "Ce comparatif est-il neutre ?", answer: "Il est publié par Gleba, l'un des logiciels comparés. Les prix et les licences ont été relevés le 25 décembre 2026 sur les pages citées. Signalez une erreur à contact@gleba.fr, elle sera corrigée." },
      ]}
    />
  );
}
