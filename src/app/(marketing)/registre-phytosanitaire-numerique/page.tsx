import type { Metadata } from "next";
import Link from "next/link";
import { GuideArticle } from "@/components/seo/GuideArticle";
import { Tableau } from "@/components/seo/blocs";
import { ogBase } from "@/lib/seo/og";

export const metadata: Metadata = {
  title: "Registre phytosanitaire numérique : les échéances",
  description: "Obligatoire pour les traitements de 2027, fichier prêt avant le 31 janvier 2028 : mentions à noter, formats acceptés, contrôles et conservation de cinq ans.",
  alternates: { canonical: "https://gleba.fr/registre-phytosanitaire-numerique" },
  openGraph: {
    ...ogBase,
    title: "Registre phytosanitaire numérique : ce qui change, et quand",
    description: "Obligations, informations à enregistrer et calendrier de conversion électronique du registre phyto, sources officielles à l'appui.",
    url: "https://gleba.fr/registre-phytosanitaire-numerique",
    type: "article",
  },
};

const CALENDRIER: [string, string][] = [
  ["Traitements réalisés en 2026", "Dispense de conversion électronique : le registre papier ou l'outil actuel restent admis."],
  ["Traitements de 2027 à 2029", "Papier ou outil actuel admis, à condition de convertir le registre au format électronique avant le 31 janvier de l'année suivante."],
  ["Traitements à partir du 1er janvier 2030", "Conversion au format électronique dans un délai maximal de trente jours."],
];

export default function Page() {
  return (
    <GuideArticle
      breadcrumb="Registre phytosanitaire numérique"
      currentPath="/registre-phytosanitaire-numerique"
      title="Registre phytosanitaire numérique : ce qui change, et quand"
      chapeau="Le registre phytosanitaire numérique devient obligatoire pour les traitements faits à partir du 1er janvier 2027 : le premier fichier est à produire avant le 31 janvier 2028. Le règlement européen 2023/564 en pose le principe ; l'arrêté français du 24 décembre 2025 fixe les informations à enregistrer et un calendrier progressif jusqu'en 2030."
      miseAJour="2026-12-25"
      aRetenir={[
        "Les informations obligatoires s'appliquent depuis le 1er janvier 2026 ; c'est la conversion au format électronique qui est progressive.",
        "Traitements de 2027 : registre électronique à produire avant le 31 janvier 2028. À partir de 2030 : sous trente jours.",
        "Le registre se conserve au moins cinq ans après l'enregistrement.",
        "Aucun logiciel n'est imposé, mais le fichier doit permettre l'extraction automatique des données : tableur, CSV, JSON ou XML. Le ministère écarte le PDF.",
      ]}
      sections={[
        {
          titre: "D'où vient l'obligation",
          contenu: (
            <>
              <p>
                Le registre n&apos;est pas nouveau : l&apos;article 67 du règlement (CE) n° 1107/2009 impose déjà aux utilisateurs professionnels de tenir un registre des produits utilisés (nom du produit, moment, dose, zone et culture) pendant trois ans au moins. En France, il était déjà obligatoire, sur papier ou sur logiciel au choix, et conservé cinq ans.
              </p>
              <p>
                Le <strong>règlement d&apos;exécution (UE) 2023/564</strong> du 10 mars 2023, applicable à partir du 1er janvier 2026, change la forme : le registre est tenu sous forme électronique, dans un format lisible par machine. Chaque utilisation est enregistrée sans délai ; un registre qui n&apos;est pas créé directement sous forme électronique doit être converti au plus tard trente jours après l&apos;utilisation, sauf délai national différent. Il est remis sans délai à l&apos;autorité qui le demande.
              </p>
              <p>
                Le <strong>règlement d&apos;exécution (UE) 2025/2203</strong> du 31 octobre 2025 a ensuite permis aux États membres de dispenser de conversion électronique les registres des utilisations faites avant le 1er janvier 2027. Ce n&apos;est donc pas un report de tout le règlement : c&apos;est la conversion des traitements de 2026 qui peut être évitée.
              </p>
            </>
          ),
        },
        {
          titre: "Le calendrier en France",
          contenu: (
            <>
              <p>
                L&apos;<strong>arrêté du 24 décembre 2025</strong> relatif à la tenue des registres d&apos;utilisation des produits phytopharmaceutiques et de leurs adjuvants, en vigueur au 1er janvier 2026, prévoit un registre par établissement (SIRET) et le calendrier suivant :
              </p>
              <Tableau
                legende="Calendrier du registre phytosanitaire numérique"
                colonnes={["Traitements", "Obligation"]}
                lignes={CALENDRIER.map(([periode, regle]) => ({ cle: periode, cellules: [periode, regle] }))}
              />
              <p>
                En cas de contrôle, vous montrez votre registre sans attendre, tel qu&apos;il est. L&apos;administration peut aussi le demander au format électronique avant ces échéances : vous avez alors dix jours ouvrables au plus.
              </p>
              <p>Le registre se conserve au moins cinq ans après l&apos;enregistrement, en garantissant sa pérennité et son intégrité.</p>
            </>
          ),
        },
        {
          titre: "Les informations à enregistrer",
          contenu: (
            <>
              <p>Pour chaque utilisation, culture par culture, y compris le semis de semences traitées, l&apos;arrêté demande :</p>
              <ul>
                <li>le numéro SIRET de l&apos;établissement, et celui du bénéficiaire en cas de prestation ;</li>
                <li>le nom commercial du produit et son numéro d&apos;autorisation de mise sur le marché (AMM, sept chiffres) ;</li>
                <li>la substance active, pour les semences traitées ;</li>
                <li>la date, la dose, et la surface, le volume ou la quantité traités ;</li>
                <li>la culture ou l&apos;affectation de la zone, et sa localisation ;</li>
                <li>la mention agriculture biologique ;</li>
                <li>le numéro de lot des semences ou plants traités.</li>
              </ul>
              <p>
                Selon le cas s&apos;y ajoutent les heures de début et de fin (quand l&apos;autorisation ou la réglementation l&apos;exige), la rentrée anticipée sur la parcelle et le stade phénologique ; la cible et le mode d&apos;application sont facultatifs. L&apos;arrêté précise aussi les formats : dates au format JJ/MM/AAAA, culture par son nom ou son code OEPP, stade BBCH sur deux chiffres, localisation par le registre parcellaire graphique (îlot, parcelle, code INSEE de la commune) ou par coordonnées GPS.
              </p>
            </>
          ),
        },
        {
          titre: "Quel format de fichier ?",
          contenu: (
            <>
              <p>
                L&apos;exigence est un format lisible par machine, dont les données peuvent être extraites automatiquement. Aucun logiciel n&apos;est imposé et plusieurs formats conviennent : le ministère de l&apos;Agriculture accepte le CSV, le JSON, le XML et le tableur, avec une seule information par colonne et des intitulés qu&apos;il précise dans sa notice du 22 septembre 2026.
              </p>
              <p>
                Le PDF ne suffira pas. La même notice ne le considère pas comme facilement lisible par une machine.
              </p>
              <p>
                Le ministère publie son propre tableur, avec un guide d&apos;utilisation, sur <a href="https://agriculture.gouv.fr/le-registre-dutilisation-des-produits-phytopharmaceutiques-au-format-electronique">sa page consacrée au registre électronique</a>. Nous en proposons un plus léger, gratuit et sans inscription : le <Link href="/registre-phytosanitaire">modèle de registre phytosanitaire en Excel</Link>. Il reprend une à une les colonnes de l&apos;annexe II, avec les mots de l&apos;arrêté, et signale ce qui manque. Pour les parcelles, un onglet donne aussi les intitulés de la notice.
              </p>
            </>
          ),
        },
        {
          titre: "Ce que Gleba exporte aujourd'hui",
          contenu: (
            <>
              <p>
                Le registre phytosanitaire de Gleba s&apos;exporte en CSV, une ligne par traitement, et en PDF. Le CSV reprend les informations de l&apos;annexe I : SIRET de l&apos;exploitation et du client, produit, numéro d&apos;autorisation, date au format JJ/MM/AAAA, dose et unité, surface, culture, localisation, conduite biologique et, s&apos;il y a lieu, horaires, stade BBCH, rentrée anticipée et numéro de lot. Les semences traitées ont leurs propres colonnes.
              </p>
              <p>
                Gleba y ajoute ce qui sert au quotidien : cible, délai avant récolte, zone non traitée et opérateur. Si le délai avant récolte vient du catalogue et non de votre saisie, une colonne le dit : vérifiez-le sur l&apos;étiquette. Pour un traitement chimique au verger, cuivre compris, la météo et le numéro de Certiphyto y sont aussi. Une correction faite après coup reste visible, avec la valeur d&apos;origine.
              </p>
              <p>Trois points restent à votre charge. Ils se règlent dans le CSV, avec un tableur :</p>
              <ul>
                <li><strong>La culture.</strong> Gleba inscrit son nom, ce que l&apos;arrêté accepte. Le ministère préfère le code OEPP, que vous ajoutez vous-même.</li>
                <li><strong>Le lieu.</strong> Planche, parcelle, commune et coordonnées GPS tiennent dans une seule colonne, alors que la notice veut une information par colonne. Gardez les coordonnées. Si la parcelle est déclarée à la PAC, remplacez-les par trois colonnes : l&apos;îlot, le numéro de parcelle et le code Insee de la commune.</li>
                <li><strong>Les intitulés.</strong> Ce sont les nôtres, pas ceux de la notice. Mettez aussi de côté les lignes de titre, au-dessus du tableau, et les corrections listées en dessous.</li>
              </ul>
            </>
          ),
        },
        {
          titre: "Les points à vérifier sur votre exploitation",
          contenu: (
            <>
              <ul>
                <li>Le numéro d&apos;AMM de chaque produit, sur sept chiffres.</li>
                <li>La localisation de chaque traitement, rapprochée de votre déclaration PAC (îlot et parcelle) ou en coordonnées GPS.</li>
                <li>Les traitements réalisés par un prestataire (entreprise de travaux, Cuma) : leur registre doit vous être remis ou rendu accessible.</li>
                <li>Une copie de sauvegarde de vos fichiers, qui doivent rester lisibles et intacts pendant toute la durée de conservation.</li>
              </ul>
              <p>
                Le registre fait partie des points contrôlés pour les aides de la PAC, au titre de la conditionnalité. Traiter sans tenir un registre conforme expose aussi à une amende de troisième classe, jusqu&apos;à 450 €.
              </p>
            </>
          ),
        },
      ]}
      appel={{
        titre: "Tenir son registre phyto au fil des traitements",
        texte: "Dans Gleba, un traitement noté sur une culture entre dans le registre phytosanitaire et dans son carnet de culture. Les principaux oublis sont signalés, et le registre s'exporte en CSV.",
        href: "/registre-phytosanitaire",
        libelle: "Télécharger le modèle de registre",
      }}
      sources={[
        { titre: "Règlement d'exécution (UE) 2023/564 du 10 mars 2023", url: "https://eur-lex.europa.eu/legal-content/FR/TXT/?uri=CELEX:32023R0564", editeur: "EUR-Lex" },
        { titre: "Règlement d'exécution (UE) 2025/2203 du 31 octobre 2025", url: "https://eur-lex.europa.eu/legal-content/FR/TXT/?uri=CELEX:32025R2203", editeur: "EUR-Lex" },
        { titre: "Règlement (CE) n° 1107/2009, article 67", url: "https://eur-lex.europa.eu/legal-content/FR/TXT/?uri=CELEX:32009R1107", editeur: "EUR-Lex" },
        { titre: "Arrêté du 24 décembre 2025 relatif à la tenue des registres d'utilisation des produits phytopharmaceutiques", url: "https://aida.ineris.fr/reglementation/arrete-241225-relatif-a-tenue-registres-dutilisation-produits-phytopharmaceutiques", editeur: "AIDA (Ineris)" },
        { titre: "Le registre d'utilisation des produits phytopharmaceutiques au format électronique", url: "https://agriculture.gouv.fr/le-registre-dutilisation-des-produits-phytopharmaceutiques-au-format-electronique", editeur: "ministère de l'Agriculture" },
        { titre: "Notice du registre électronique, 22 septembre 2026", url: "https://agriculture.gouv.fr/telecharger/156242", editeur: "ministère de l'Agriculture" },
        { titre: "Guide phyto national, édition octobre 2026", url: "https://meuse.chambres-agriculture.fr/fileadmin/user_upload/275_chambre_dagriculture_de_meuse/Grandes_Cultures/Guide_Phytosanitaire_National_Edition_octobre_2026.pdf", editeur: "Chambres d'agriculture" },
        { titre: "Registre phytosanitaire numérique : Annie Genevard fixe les règles pour 2027", url: "https://www.reussir.fr/grandes-cultures/registre-phytosanitaire-numerique-annie-genevard-fixe-les-regles-pour-2027", editeur: "Réussir, 6 janvier 2026" },
        { titre: "L'application du registre phytosanitaire numérique reportée au 1er janvier 2027", url: "https://www.pleinchamp.com/actualite/l-application-du-registre-phytosanitaire-numerique-reportee-au-1er-janvier-2027", editeur: "Pleinchamp, 16 octobre 2025" },
        { titre: "Registre phyto numérique : ce que change vraiment le report", url: "https://www.corteva.com/fr/cultures/toutes-cultures/registre-phyto-numerique-ce-que-change-vraiment-le-report.html", editeur: "Corteva, 14 janvier 2026" },
      ]}
      faqs={[
        { question: "Le registre phytosanitaire numérique est-il obligatoire en 2026 ?", answer: "Les informations à enregistrer s'appliquent depuis le 1er janvier 2026, mais les traitements réalisés en 2026 sont dispensés de conversion au format électronique. Pour les traitements de 2027 à 2029, la conversion doit être faite avant le 31 janvier de l'année suivante ; à partir de 2030, sous trente jours." },
        { question: "Combien de temps conserver le registre phytosanitaire ?", answer: "Au moins cinq ans après l'enregistrement, selon l'arrêté du 24 décembre 2025, en garantissant la pérennité et l'intégrité des données." },
        { question: "Un PDF suffit-il pour le registre numérique ?", answer: "Non. Le ministère ne considère pas le PDF comme facilement lisible par une machine. Il accepte le CSV, le JSON, le XML et le tableur. Gardez le PDF pour relire ou imprimer le registre." },
        { question: "Faut-il un logiciel payant ?", answer: "Non. Le ministère propose un tableur gratuit et annonce une application gratuite pour le début de 2027. Un logiciel de ferme évite surtout de ressaisir ce que vous notez déjà." },
        { question: "Gleba produit-il un registre conforme à l'arrêté ?", answer: "Gleba exporte en CSV les informations demandées par l'arrêté, sauf le numéro d'îlot et de parcelle de la PAC, et signale les principaux oublis : produit, numéro d'autorisation, dose, surface. Les intitulés des colonnes sont à reprendre pour suivre la notice du ministère. Aucun logiciel ne peut garantir la conformité à votre place : elle dépend de vos saisies et du choix du produit." },
      ]}
    />
  );
}
