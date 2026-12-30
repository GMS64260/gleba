import type { Metadata } from "next";
import Link from "next/link";
import { BusinessLanding } from "@/components/seo/BusinessLanding";
import { LIEN, Tableau } from "@/components/seo/blocs";
import { ogBase } from "@/lib/seo/og";

export const metadata: Metadata = {
  title: "Logiciel de gestion d'élevage gratuit et libre",
  description: "Animaux, lots, soins, saillies, naissances, lait, œufs et registre d'élevage en PDF : un logiciel de gestion d'élevage libre, gratuit pour tenir son carnet.",
  alternates: { canonical: "https://gleba.fr/logiciel-elevage" },
  openGraph: { ...ogBase, title: "Logiciel de gestion d'élevage pour les petites fermes — Gleba", description: "Animaux, lots, soins, naissances et productions, avec le registre d'élevage en PDF.", url: "https://gleba.fr/logiciel-elevage", type: "article" },
};

const ESPECES = [
  { cle: "bovins", cellules: ["Bovins", "Lait, pesées et gain quotidien", "283 jours", "Tarissement prévu 60 jours avant le vêlage"] },
  { cle: "ovins", cellules: ["Ovins", "Lait, pesées", "147 jours", "Campagnes de lutte, fertilité et prolificité"] },
  { cle: "caprins", cellules: ["Caprins", "Lait, fromages, pesées", "150 jours", "Chaque chevreau décrit à la mise-bas"] },
  { cle: "porcins", cellules: ["Porcins", "Pesées, abattage", "115 jours", "Lot d'engraissement : achat, aliment et soins additionnés"] },
  { cle: "volailles", cellules: ["Volailles", "Œufs ramassés, cassés, calibrés ; abattage", "Couvaison : 21 jours pour la poule", "Taux de ponte calculé sur sept jours"] },
  { cle: "lapins", cellules: ["Lapins", "Pesées, abattage", "31 jours", "Portées détaillées petit par petit"] },
  { cle: "equins", cellules: ["Chevaux, poneys, ânes", "Aucune", "330 jours pour la jument", "Pedigree en PDF, ancêtres communs sur 4 générations"] },
  { cle: "compagnie", cellules: ["Chiens et chats", "Réservations et acomptes", "63 jours (chienne), 65 jours (chatte)", "Tests de santé, projets de documents de cession en PDF"] },
  { cle: "abeilles", cellules: ["Ruches", "Miel, cire, propolis, pollen, gelée royale", "Sans objet", "Récoltes et soins ; pas de suivi de colonie"] },
];

export default function Page() {
  return (
    <BusinessLanding
      breadcrumb="Logiciel d'élevage"
      currentPath="/logiciel-elevage"
      title="Logiciel de gestion d'élevage pour les petites fermes"
      introduction={
        <>
          <p>
            Gleba est un logiciel de gestion d&apos;élevage qui tient le carnet d&apos;un troupeau ou d&apos;une
            basse-cour&nbsp;: animaux et lots, soins, saillies, naissances, lait, œufs, aliments. Les chiens et chats, les
            équidés et les NAC ont leur propre atelier, et le registre d&apos;élevage sort en PDF avec ce que vous avez
            saisi.
          </p>
          <p>Il partage le même dossier que vos planches et vos arbres, si vous en avez.</p>
        </>
      }
      screenshot={{ src: "/screenshots/vitrine-elevage-bureau.webp", alt: "Tableau de bord d'élevage de la ferme de démonstration dans Gleba : 99 animaux, œufs, lait, ventes et taux de ponte", caption: "L'élevage de la ferme de démonstration en juillet : effectifs, œufs, lait, ventes et soins à faire sur un seul écran.", width: 1920, height: 1200 }}
      sections={[
        {
          titre: "Ce que Gleba suit, espèce par espèce",
          chapeau: "Voici ce qui se note pour chaque espèce. Les ateliers Chiens et chats, Équins et NAC s'activent dans les paramètres : quand vous en choisissez un, les écrans de lait, de ponte et d'abattage disparaissent.",
          mise: "large",
          contenu: (
            <Tableau
              legende="Suivi disponible par espèce dans Gleba"
              colonnes={["Espèce", "Productions", "Gestation prise en compte", "En plus"]}
              lignes={ESPECES}
              note={<>Ces durées servent à calculer la date de mise-bas ou d&apos;éclosion attendue. Celles du catalogue sont fixes&nbsp;; pour une autre durée, créez votre propre profil d&apos;élevage.</>}
            />
          ),
        },
        {
          titre: "Suivre la reproduction sans tableur",
          contenu: (
            <>
              <p>
                Vous notez la monte naturelle, l&apos;insémination ou le transfert d&apos;embryon. Gleba calcule la date
                de mise-bas, inscrit le diagnostic de gestation à 35 jours dans l&apos;agenda et relie la naissance à la
                mère et à la saillie. Le père se choisit ensuite sur la fiche de chaque petit.
              </p>
              <p>
                Avant une monte naturelle, l&apos;application cherche les ancêtres communs sur trois générations et vous
                prévient. À la mise-bas, chaque petit a sa ligne&nbsp;: sexe, poids, vivant ou non, boucle. Un petit vivant
                devient une fiche animal en un geste.
              </p>
              <p>
                Le bilan donne la fertilité, la prolificité, la mortalité à la naissance et l&apos;intervalle entre
                mises-bas, à partir des saillies et des naissances enregistrées.
              </p>
            </>
          ),
        },
        {
          titre: "Des lots, des animaux, ou les deux",
          contenu: (
            <>
              <p>
                Un lot de poulets se suit en bloc, une chèvre laitière se suit une par une. Gleba accepte les deux dans
                la même ferme. Vous composez un lot, vous en sortez un animal, vous clôturez le lot quand il est parti. Son
                économie se lit d&apos;un bloc&nbsp;: achat, aliments, soins, abattages vendus.
              </p>
              <p>
                Pour retrouver un animal, tapez son numéro de boucle ou son nom. En tournée, une douchette le retrouve
                aussi. Un téléphone Android peut lire une étiquette NFC, si ce numéro y est écrit.
              </p>
              <p>
                Vous vendez du lait ou des fromages&nbsp;? La page{" "}
                <Link href="/logiciel-ferme-laitiere">ferme laitière et fromagère</Link> détaille la traite, la cave et le
                coût du litre.
              </p>
            </>
          ),
        },
      ]}
      capabilitiesTitle="Au quotidien, dans le bâtiment ou au pré"
      capabilities={[
        { title: "Soins et délais d'attente", description: "Vaccins, vermifuges et traitements, prévus ou réalisés, avec produit, dose, voie, vétérinaire. Jusqu'à la fin du délai, Gleba refuse le lait en fromagerie et l'animal à l'abattage. Pour une vente de lait cru, il alerte sans bloquer." },
        { title: "Tournée du jour au téléphone", description: "Soins, mises-bas et tâches de la semaine sur un seul écran. Sans réseau, les tâches de terrain que vous avez créées se cochent quand même et s'envoient au retour de la connexion ; les soins se valident en ligne." },
        { title: "Aliments et stock", description: "Chaque distribution diminue le stock. Pour les bovins, les ovins et les caprins, Gleba compare la ration aux besoins et en donne le coût." },
        { title: "Pâturage", description: "Têtes et chargement par hectare, jours d'occupation et de repos, eau et clôtures de chaque parcelle." },
        { title: "Pesées", description: "Un poids par animal et par date, le gain quotidien se calcule entre deux passages." },
        { title: "Registre d'élevage en PDF", description: <>Les mouvements, les soins et les ordonnances sortent par année civile, l&apos;inventaire à la date voulue. Le détail des pièces demandées est sur la page <Link href="/registre-elevage" className={LIEN}>registre d&apos;élevage</Link>.</> },
      ]}
      workflowTitle="Mettre son troupeau dans Gleba"
      workflow={[
        { title: "Importer ou créer les animaux", description: "Un fichier CSV reprend la liste existante : boucle, nom, espèce, race, sexe, naissance, arrivée, poids. Les parents s'ajoutent ensuite sur chaque fiche. Pour quelques bêtes, la saisie à la main suffit." },
        { title: "Noter pendant la tournée", description: "Soin fait, œufs ramassés, brebis vue boiteuse : une ligne, avec la date et l'animal ou le lot. Un soin prévu ou une saillie ajoute ses rappels à l'agenda." },
        { title: "Sortir les papiers", description: "Registre complet, registre sanitaire, inventaire ou carnet de saillies : le PDF reprend vos saisies, à relire puis à imprimer." },
      ]}
      limits="Il ne transmet rien aux bases nationales : pour les bovins, les ovins et les caprins, il prépare les éléments d'une déclaration que vous faites vous-même. Il ne se connecte ni aux robots de traite, ni aux automates de bâtiment, et ne suit pas les chaleurs."
      appel={{ titre: "Commencez par dix animaux", texte: "Entrez un lot ou quelques bêtes, notez une semaine de soins, puis regardez le registre qui en sort. C'est compris dans la formule gratuite." }}
      faqs={[
        { question: "Existe-t-il un logiciel de gestion d'élevage gratuit ?", answer: "Oui. Le carnet d'élevage de Gleba est gratuit, sans période d'essai : animaux, lots, soins, reproduction, productions et registres. Le code est libre (AGPL-3.0). La formule Complet, payante, ajoute l'assistant IA, la météo, la boutique en ligne et la gestion financière." },
        { question: "Quelles espèces peut-on gérer ?", answer: "Bovins, ovins, caprins, porcins, volailles, lapins, équidés, chiens, chats, abeilles et de nombreux NAC. Choisir l'atelier Chiens et chats, Équins ou NAC masque les écrans de production et de pâturage. Le pedigree se trouve dans les ateliers Chiens et chats et Équins." },
        { question: "Peut-on importer un troupeau depuis Excel ?", answer: "Oui, en enregistrant la feuille au format CSV. Le modèle de fichier comporte treize colonnes, dont l'espèce, le numéro de boucle, la race, le sexe, la date de naissance et le poids. Les parents ne s'importent pas : ils se choisissent ensuite sur la fiche." },
        { question: "Gleba fait-il les déclarations de mouvement ?", answer: "Non. Il prépare les informations pour les bovins, les ovins et les caprins, mais la déclaration se fait dans l'outil officiel de votre filière." },
        { question: "L'application fonctionne-t-elle sur téléphone ?", answer: "Oui, dans le navigateur du téléphone, et elle s'installe sur l'écran d'accueil. Les tâches de terrain de la tournée se cochent même sans réseau ; les soins et les autres saisies demandent une connexion." },
        { question: "Le registre d'élevage de Gleba suffit-il pour un contrôle ?", answer: "Il rassemble vos saisies dans l'ordre des rubriques de l'arrêté du 5 juin 2000 et signale ce qui manque. Deux cas se tiennent à part : le registre des équidés et la fiche par bande des volailles. Vous restez responsable du contenu, et la réglementation demande une version papier à jour." },
      ]}
    />
  );
}
