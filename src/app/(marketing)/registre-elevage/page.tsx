import type { Metadata } from "next";
import Link from "next/link";
import { GuideArticle } from "@/components/seo/GuideArticle";
import { Ecran, Tableau, Telechargements } from "@/components/seo/blocs";
import { ogBase } from "@/lib/seo/og";

export const metadata: Metadata = {
  title: "Registre d'élevage : contenu et modèle gratuit",
  description: "Ce que l'arrêté du 5 juin 2000 demande, combien de temps garder le registre d'élevage, et un modèle à remplir en Excel ou PDF, chevaux et volailles compris.",
  alternates: { canonical: "https://gleba.fr/registre-elevage" },
  openGraph: {
    ...ogBase,
    title: "Registre d'élevage : contenu obligatoire et modèle gratuit",
    description: "Les pièces demandées par l'arrêté du 5 juin 2000, et un modèle à remplir en Excel ou PDF.",
    url: "https://gleba.fr/registre-elevage",
    type: "article",
  },
};

const PARTIES = [
  {
    cle: "exploitation",
    cellules: [
      "L'exploitation",
      "Numéro d'exploitation, nom et adresse, détenteur, personne chargée du registre, propriétaire des animaux s'il est différent, espèces détenues.",
      "Les lieux où vivent les animaux, par exemple sur un plan des bâtiments et des parcelles.",
    ],
  },
  {
    cle: "encadrement",
    cellules: [
      "L'encadrement, une fiche par espèce",
      "Type de production, lieux et durée de détention, vétérinaire de suivi et vétérinaire sanitaire. Si vous y adhérez : organisation de production, programme sanitaire d'élevage, groupement sanitaire.",
      "Rien d'obligatoire à classer ici : les noms et les adresses suffisent.",
    ],
  },
  {
    cle: "mouvements",
    cellules: [
      "Les mouvements",
      "Naissances, entrées, sorties et morts : date, type d'animaux, identification de l'animal, ou du lot avec son effectif, provenance ou destination, cause de la sortie.",
      "Bons de livraison ou d'enlèvement, certificats sanitaires, bons d'équarrissage.",
    ],
  },
  {
    cle: "soins",
    cellules: [
      "L'entretien et les soins",
      "Médicament, animaux traités, voie, dose par jour, date de début et de fin. Pour un aliment avec anticoccidien : son nom, les animaux, les dates de début et de fin.",
      "Ordonnances, analyses, comptes rendus de visite, étiquettes des aliments, factures des médicaments sans ordonnance.",
    ],
  },
  {
    cle: "visites",
    cellules: [
      "Les visites du vétérinaire",
      "Le vétérinaire note lui-même la date, son nom, ses observations, son diagnostic, les traitements prescrits et les temps d'attente.",
      "Ordonnances et comptes rendus de la visite. Ces pages sont numérotées.",
    ],
  },
];

const MODELES = [
  { href: "/registre-elevage/registre-elevage-modele.xlsx", libelle: "Modèle Excel", detail: "Neuf onglets, à remplir au fil de l'année puis à imprimer. S'ouvre aussi dans LibreOffice et Google Sheets." },
  { href: "/registre-elevage/registre-elevage-modele.pdf", libelle: "Modèle PDF à imprimer", detail: "Les mêmes tableaux vides, en A4 paysage. Imprimez seulement les pages de vos espèces." },
];

export default function Page() {
  return (
    <GuideArticle
      breadcrumb="Registre d'élevage"
      currentPath="/registre-elevage"
      title="Registre d'élevage : contenu obligatoire et modèle gratuit"
      chapeau="Le registre d'élevage réunit cinq choses : la fiche de l'exploitation, l'encadrement sanitaire, les mouvements d'animaux, les soins et les visites du vétérinaire. Il est obligatoire dès que des animaux, leur viande, leur lait ou leurs œufs peuvent être cédés pour la consommation, quel que soit leur nombre."
      miseAJour="2026-12-25"
      aRetenir={[
        "Aucun seuil : un seul cheval, trois brebis ou vingt poules dont vous vendez les œufs suffisent.",
        "Le support est en papier. Vous pouvez tenir les mouvements et les soins sur ordinateur, à condition de les imprimer au moins chaque trimestre et à chaque visite vétérinaire.",
        "Le registre se garde au moins cinq ans après l'année de la dernière information notée ; trois ans pour les volailles, sauf les ordonnances.",
        "L'arrêté fixe le contenu, pas la présentation : aucun modèle n'est imposé.",
      ]}
      sections={[
        {
          titre: "Qui doit tenir un registre d'élevage ?",
          contenu: (
            <>
              <p>
                Tout détenteur, c&apos;est-à-dire toute personne qui a la garde des animaux, même pour quelques jours et
                même sans en être propriétaire. L&apos;arrêté du 5 juin 2000 cite les bovins, ovins, caprins, porcins,
                équidés, volailles, lapins, gibiers, poissons et abeilles.
              </p>
              <p>
                Une exception&nbsp;: les animaux élevés seulement pour votre propre table. Quelques poules dont vous mangez les
                œufs ne demandent pas de registre&nbsp;; les mêmes poules dont vous vendez les œufs, si. Dans les deux cas, vous
                les enfermez ou les protégez par un filet quand le risque de grippe aviaire est élevé.
              </p>
            </>
          ),
        },
        {
          titre: "Ce que le registre doit contenir",
          large: true,
          contenu: (
            <Tableau
              legende="Contenu obligatoire du registre d'élevage selon l'arrêté du 5 juin 2000"
              colonnes={["Partie", "Ce que vous écrivez", "Ce que vous classez avec"]}
              lignes={PARTIES}
              note={<>Articles 3 à 10 de l&apos;arrêté du 5 juin 2000. Les données se notent dans l&apos;ordre des dates, par type.</>}
            />
          ),
        },
        {
          titre: "Un modèle à télécharger",
          contenu: (
            <>
              <p>
                Ce modèle reprend les rubriques de l&apos;arrêté, avec un onglet pour les bandes de volailles et deux pour
                les équidés. Il est gratuit et ne demande aucune inscription.
              </p>
              <Telechargements fichiers={MODELES} />
              <p>
                Ce n&apos;est pas un document officiel. Vérifiez auprès de votre EDE, de votre GDS ou de votre vétérinaire
                ce que votre filière demande en plus&nbsp;: les bovins, les ovins et les caprins ont aussi des règles propres
                d&apos;identification et de notification des mouvements.
              </p>
            </>
          ),
        },
        {
          titre: "Papier ou informatique ?",
          contenu: (
            <>
              <p>
                Les deux ensemble. Le texte demande un support en papier, avec des pages numérotées pour les visites du
                vétérinaire et des contrôleurs. Il autorise l&apos;ordinateur pour les mouvements et pour
                l&apos;administration des médicaments, si la version papier est mise à jour&nbsp;:
              </p>
              <ul>
                <li>au moins une fois par trimestre&nbsp;;</li>
                <li>à chaque visite d&apos;un vétérinaire sur les animaux concernés&nbsp;;</li>
                <li>à chaque demande d&apos;un agent de contrôle.</li>
              </ul>
              <p>
                Un tableur ou un logiciel fait gagner du temps, surtout pour retrouver un soin ou sortir un inventaire. Il
                ne dispense pas d&apos;un classeur.
              </p>
            </>
          ),
        },
        {
          titre: "Combien de temps le garder ?",
          contenu: (
            <>
              <p>
                Cinq ans au moins, à compter de l&apos;année de la dernière information enregistrée, et sur
                l&apos;exploitation. Pour les volailles, la durée descend à trois ans, sauf pour les ordonnances, qui
                restent à cinq.
              </p>
            </>
          ),
        },
        {
          titre: "Chevaux, poneys et ânes",
          contenu: (
            <>
              <p>
                Tout détenteur d&apos;équidés est concerné, particulier compris, même pour un seul cheval et même si
                l&apos;animal est exclu de la chaîne alimentaire&nbsp;: c&apos;est la lecture de l&apos;IFCE. Le registre
                comporte alors, en plus du reste&nbsp;:
              </p>
              <ul>
                <li>
                  la liste des équidés présents, avec leur nom, leurs numéros SIRE et de transpondeur, ainsi que le nom et
                  les coordonnées de leur propriétaire&nbsp;;
                </li>
                <li>les arrivées et les départs, avec le motif et l&apos;adresse d&apos;origine ou de destination&nbsp;;</li>
                <li>les déplacements temporaires, comme un concours, un stage ou une randonnée.</li>
              </ul>
              <p>
                Deux autres démarches s&apos;y ajoutent&nbsp;: déclarer le lieu de détention à l&apos;IFCE avant l&apos;arrivée
                du premier équidé, et désigner un vétérinaire sanitaire à partir de trois équidés au même endroit.
                L&apos;IFCE propose aussi un service gratuit pour tenir les mouvements en ligne.
              </p>
              <p>
                Pour suivre la reproduction elle-même, voyez le{" "}
                <Link href="/logiciel-elevage-equin">logiciel d&apos;élevage équin</Link>.
              </p>
            </>
          ),
        },
        {
          titre: "Poules, poulets, canards : une fiche par bande",
          contenu: (
            <>
              <p>
                Les volailles, sauf les pigeons et les autruches, suivent une annexe particulière&nbsp;: un document unique par
                bande, du poussin au départ. On y note la date et l&apos;effectif de mise en place, la provenance, une mesure
                de croissance ou de ponte par semaine, la mortalité de la semaine et cumulée, les quantités
                d&apos;aliment, les traitements, puis chaque enlèvement avec sa destination.
              </p>
              <p>
                Le{" "}
                <Link href="/logiciel-elevage-volailles">logiciel d&apos;élevage de volailles</Link> suit une partie de ces
                points&nbsp;: effectif, ponte, aliment, soins et abattages. La croissance et la mortalité de la semaine restent à
                noter sur la fiche papier.
              </p>
            </>
          ),
        },
        {
          titre: "Abeilles",
          contenu: (
            <p>
              Pour un rucher, l&apos;arrêté se contente du classement des déclarations de ruches et des certificats, de la
              liste des traitements avec le médicament, les ruchers et la quantité par ruche, et des analyses, visites et
              ordonnances.
            </p>
          ),
        },
        {
          titre: "Tenir son registre avec Gleba",
          contenu: (
            <>
              <Ecran
                bureau={{ src: "/screenshots/vitrine-registre-elevage-bureau.webp", width: 1920, height: 1200 }}
                alt="Registre d'élevage de la ferme de démonstration dans Gleba : naissances, soins et sorties dans l'ordre des dates"
                legende="Le registre d'élevage de la ferme de démonstration : naissances, soins et sorties dans l'ordre des dates."
                tailles="(min-width: 800px) 720px, 100vw"
              />
              <p>
                Dans Gleba, vous notez une fois une naissance, une vente ou un soin, et le registre se remplit. À la fin du
                trimestre, vous sortez le registre complet en PDF&nbsp;: exploitation, encadrement, inventaire, mouvements,
                soins, références des ordonnances. Sa dernière rubrique, lisible à l&apos;écran avant d&apos;imprimer,
                liste ce qui manque&nbsp;: numéro EDE, dose ou voie d&apos;un traitement, ordonnance, destination d&apos;une
                sortie. Vous pouvez aussi archiver le dossier de l&apos;année en ZIP, avec les justificatifs que vous avez
                déposés, comme les étiquettes d&apos;aliments et les bons d&apos;équarrissage.
              </p>
              <p>
                Quatre limites à connaître. Les visites restent à faire viser sur papier par le vétérinaire, et les
                ordonnances à classer à côté&nbsp;: Gleba n&apos;en garde que le lien. Le registre propre aux équidés n&apos;est
                pas proposé. La fiche par bande des volailles se remplit à la main, avec le modèle ci-dessus. Et Gleba
                n&apos;envoie aucune notification aux bases officielles.
              </p>
            </>
          ),
        },
      ]}
      appel={{
        titre: "Notez vos soins une seule fois",
        texte: "Le carnet d'élevage de Gleba est gratuit. Il garde les mouvements, les soins et le lien vers chaque ordonnance, puis en tire le registre en PDF.",
        href: "/logiciel-elevage",
        libelle: "Voir le logiciel d'élevage",
      }}
      sources={[
        { titre: "Arrêté du 5 juin 2000 relatif au registre d'élevage", url: "https://aida.ineris.fr/reglementation/arrete-050600-relatif-registre-delevage", editeur: "AIDA (Ineris)" },
        { titre: "Arrêté du 5 juin 2000, version en vigueur", url: "https://www.legifrance.gouv.fr/loda/id/LEGITEXT000005629556", editeur: "Légifrance" },
        { titre: "Guide pour l'élaboration du registre d'élevage, à l'attention des détenteurs d'équidés", url: "https://equiup.chevaux-normandie.com/uploads/Ressources/SanitaireEquin/3%20Registre%20d'Elevage/SIRE-notice-registre-elevage-V1.pdf", editeur: "IFCE, diffusé par le Conseil des chevaux de Normandie" },
        { titre: "Créez votre registre des mouvements", url: "https://www.ifce.fr/wp-content/uploads/2018/06/SIRE-fiche_aide_registre_des_mouvements.pdf", editeur: "IFCE" },
        { titre: "Détention d'un équidé : démarches et obligations", url: "https://www.service-public.gouv.fr/particuliers/vosdroits/F34986", editeur: "Service-Public" },
        { titre: "Arrêté du 25 septembre 2023 sur l'influenza aviaire, article 16 : moins de 50 volailles", url: "https://www.legifrance.gouv.fr/loda/article_lc/LEGIARTI000048112574", editeur: "Légifrance" },
        { titre: "Le registre d'élevage est un véritable outil sanitaire", url: "https://www.reussir.fr/chevre/le-registre-delevage-est-un-veritable-outil-sanitaire", editeur: "Réussir La Chèvre" },
      ]}
      faqs={[
        { question: "Le registre d'élevage est-il obligatoire pour un seul cheval ?", answer: "Oui, selon l'IFCE : tout détenteur d'équidés tient un registre, quel que soit le nombre d'animaux et leur utilisation. Le détenteur est la personne qui héberge le cheval, pas forcément son propriétaire." },
        { question: "Faut-il un registre d'élevage pour quelques poules ?", answer: "Non si vous mangez vous-même les œufs et les volailles. Oui dès que vous en vendez ou en donnez pour la consommation, sans seuil d'effectif." },
        { question: "Existe-t-il un modèle officiel de registre d'élevage ?", answer: "L'arrêté du 5 juin 2000 fixe le contenu mais pas la forme. Un cahier, un classeur ou un modèle imprimé conviennent si toutes les rubriques y sont et si les pages des visites sont numérotées." },
        { question: "Peut-on tenir le registre d'élevage sur Excel ?", answer: "Oui pour les mouvements et les traitements, à condition d'imprimer la mise à jour au moins chaque trimestre, à chaque visite vétérinaire et à chaque contrôle. Le reste du registre est en papier." },
        { question: "Que risque-t-on sans registre d'élevage ?", answer: "Le guide de l'IFCE cite une contravention de quatrième classe, soit 750 € au maximum. Le registre fait partie des documents demandés lors d'un contrôle sanitaire." },
      ]}
    />
  );
}
