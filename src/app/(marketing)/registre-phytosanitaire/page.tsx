import type { Metadata } from "next";
import Link from "next/link";
import { BusinessLanding } from "@/components/seo/BusinessLanding";
import { LIEN, Tableau, Telechargements } from "@/components/seo/blocs";
import { ogBase } from "@/lib/seo/og";

export const metadata: Metadata = {
  title: "Registre phytosanitaire : modèle gratuit Excel, PDF",
  description: "Un modèle gratuit qui suit l'arrêté du 24 décembre 2025, les informations à noter à chaque traitement, et les règles par défaut : récolte, rentrée, ZNT.",
  alternates: { canonical: "https://gleba.fr/registre-phytosanitaire" },
  openGraph: { ...ogBase, title: "Registre phytosanitaire : modèle gratuit en Excel et PDF", description: "Les colonnes de l'arrêté du 24 décembre 2025, prêtes à remplir.", url: "https://gleba.fr/registre-phytosanitaire", type: "article" },
};

const ARRETE_REGISTRE = "https://aida.ineris.fr/reglementation/arrete-241225-relatif-a-tenue-registres-dutilisation-produits-phytopharmaceutiques";
const ARRETE_USAGE = "https://aida.ineris.fr/reglementation/arrete-040517-relatif-a-mise-marche-a-lutilisation-produits-phytopharmaceutiques";
const PAGE_MINISTERE = "https://agriculture.gouv.fr/le-registre-dutilisation-des-produits-phytopharmaceutiques-au-format-electronique";

const MODELES = [
  { href: "/registre-phytosanitaire/registre-phytosanitaire-modele.xlsx", libelle: "Modèle Excel", detail: "Une ligne par traitement, un onglet par type d'utilisation. Une colonne signale ce qui manque, une autre calcule la date de récolte possible. S'ouvre aussi dans LibreOffice et Google Sheets." },
  { href: "/registre-phytosanitaire/registre-phytosanitaire-modele.pdf", libelle: "Modèle PDF à imprimer", detail: "Trois pages A4 en paysage, pour noter les traitements au local phyto avant de les reporter." },
];

const MENTIONS = [
  ["Produit et numéro d'autorisation", "Nom commercial complet, et numéro d'AMM à 7 chiffres.", "Toujours"],
  ["Date", "JJ/MM/AAAA.", "Toujours"],
  ["Dose", "Quantité par hectare, avec l'unité.", "Toujours"],
  ["Surface traitée", "Un nombre et son unité : hectare, are ou mètre carré.", "Toujours"],
  ["Culture", "Son nom, ou son code OEPP (LYPES pour la tomate).", "Toujours"],
  ["Lieu", "Îlot, parcelle et code Insee de la commune si la parcelle est déclarée à la PAC ; sinon des coordonnées GPS.", "Toujours"],
  ["Conduite biologique", "Oui ou non.", "Toujours"],
  ["SIRET", "Le vôtre, et celui du client en cas de prestation.", "Toujours"],
  ["Horaires de début et de fin", "HH:MM.", "Si l'autorisation du produit ou la réglementation l'exige"],
  ["Stade de la culture", "Code BBCH à deux chiffres.", "Si l'usage est limité à certains stades"],
  ["Rentrée anticipée", "Moment, lieu, motif et protection des personnes.", "Si vous rentrez avant la fin du délai"],
  ["Numéro de lot", "Celui des semences ou des plants.", "Semences traitées"],
  ["Cible et mode d'application", "Le ravageur ou la maladie, et la manière de traiter.", "Facultatif"],
].map((cellules) => ({ cle: cellules[0], cellules }));

const DELAIS = [
  ["Délai avant récolte (DAR)", "3 jours", "Aucun traitement pendant les trois jours qui précèdent la récolte."],
  ["Délai de rentrée, plein champ", "6 heures", "24 heures pour un produit portant H315, H318 ou H319. 48 heures pour H317, H334 et les mentions les plus graves."],
  ["Délai de rentrée, serre fermée", "8 heures", "24 ou 48 heures dans les mêmes cas."],
  ["Distance aux points d'eau (ZNT)", "5 mètres", "L'autorisation peut fixer 20, 50 ou 100 mètres."],
].map((cellules) => ({ cle: cellules[0], cellules }));

export default function Page() {
  return (
    <BusinessLanding
      breadcrumb="Registre phytosanitaire"
      currentPath="/registre-phytosanitaire"
      title="Registre phytosanitaire : le modèle à remplir"
      introduction={
        <>
          <p>
            Le registre phytosanitaire garde la trace de chaque traitement&nbsp;: le produit, la date, la dose, la culture et la parcelle.
            Tout professionnel qui traite doit le tenir, en bio aussi&nbsp;: le cuivre et le soufre sont concernés.
          </p>
          <p>
            Voici un modèle gratuit, sans inscription&nbsp;: un fichier Excel avec les colonnes de l&apos;arrêté du 24 décembre 2025, et
            des feuilles PDF à imprimer.
          </p>
        </>
      }
      sections={[
        {
          titre: "Le modèle à télécharger",
          contenu: (
            <>
              <Telechargements fichiers={MODELES} />
              <p>
                Dans le fichier Excel, la première ligne porte les intitulés et chaque ligne suivante est un traitement&nbsp;: un programme
                peut donc le lire, comme le demande l&apos;arrêté.
              </p>
              <p>
                Ce n&apos;est pas le fichier officiel&nbsp;: le ministère de l&apos;Agriculture publie le sien, avec les listes de produits et
                de codes de culture, sur <a href={PAGE_MINISTERE}>sa page consacrée au registre électronique</a>. Le nôtre est plus
                léger. Ses colonnes portent les mots de l&apos;arrêté&nbsp;; pour les parcelles, un onglet donne aussi les intitulés fixés par
                le ministère.
              </p>
              <p>
                Papier ou fichier&nbsp;? Pour les traitements de 2026, le papier suffit. Ceux de 2027 devront être dans un tableur, ou un
                autre fichier lisible par un programme, avant le 31 janvier 2028&nbsp;: un PDF ne suffira pas. Le détail est dans le guide
                du <Link href="/registre-phytosanitaire-numerique">registre phytosanitaire numérique</Link>.
              </p>
            </>
          ),
        },
        {
          titre: "Ce qu'il faut noter pour chaque traitement",
          mise: "large",
          contenu: (
            <Tableau
              legende="Informations du registre phytosanitaire"
              colonnes={["Information", "Comment l'écrire", "Quand"]}
              lignes={MENTIONS}
              note={<><a href={ARRETE_REGISTRE} className={LIEN}>Arrêté du 24 décembre 2025</a>, annexes I et II, pour le traitement d&apos;une parcelle. Le registre se garde au moins cinq ans.</>}
            />
          ),
        },
        {
          titre: "DAR, délai de rentrée, ZNT : les règles par défaut",
          chapeau: "L'étiquette du produit passe avant ces valeurs. Une exception : les 24 et 48 heures de rentrée s'imposent dès que la mention de danger figure sur l'étiquette.",
          mise: "large",
          contenu: (
            <Tableau
              legende="Délais et distances par défaut pour les produits phytosanitaires"
              colonnes={["Règle", "Par défaut", "À savoir"]}
              lignes={DELAIS}
              note={<><a href={ARRETE_USAGE} className={LIEN}>Arrêté du 4 mai 2017 modifié</a>, articles 3 et 12. Près des habitations, d&apos;autres distances s&apos;ajoutent.</>}
            />
          ),
        },
      ]}
      capabilitiesTitle="Le registre phytosanitaire dans Gleba"
      capabilities={[
        { title: "Un traitement, une saisie", description: <>Vous le notez sur la culture, la planche ou l&apos;arbre. Il paraît dans le registre et, s&apos;il vise une culture ou la planche où elle pousse, dans <Link href="/carnet-de-culture" className={LIEN}>le carnet de culture</Link>.</> },
        { title: "Champs manquants signalés", description: "Une ligne est marquée quand il lui manque le produit, le numéro d'autorisation, la dose, la surface ou le délai avant récolte. Le SIRET et les coordonnées GPS restent à vérifier par vous." },
        { title: "Délai avant récolte surveillé", description: "Une récolte notée trop tôt porte un avertissement et ne peut pas être mise en vente, même une fois le délai passé." },
        { title: "Légumes et fruits ensemble", description: "Les traitements du maraîchage et du verger rejoignent le même registre. Pour un traitement chimique au verger, cuivre compris, vous notez aussi l'opérateur et son numéro de Certiphyto." },
        { title: "Compteur de cuivre", description: "Gleba additionne les apports de cuivre par parcelle, sur l'année et sur sept ans, et les compare au plafond européen : 28 kg par hectare en sept ans, en bio comme en conventionnel. L'autorisation du produit peut demander moins." },
        { title: "Export CSV et PDF", description: "Une ligne par traitement, dates au format demandé. Les corrections restent visibles, avec la valeur d'origine." },
      ]}
      screenshot={{ src: "/screenshots/vitrine-tracabilite-bureau.webp", alt: "Registre phytosanitaire de la ferme de démonstration dans Gleba : date, culture, lieu, cible, produit, numéro d'autorisation, dose et surface", caption: "Le registre de la ferme de démonstration : une ligne par traitement, avec le produit, son numéro d'autorisation, la dose et la surface.", width: 1920, height: 1200 }}
      workflowTitle="Du pulvérisateur au registre"
      workflow={[
        { title: "Choisir où vous traitez", description: "La planche, la culture ou l'arbre. Le nom de la culture, le lieu et la conduite en bio viennent du plan, et restent figés à la date du traitement." },
        { title: "Recopier l'étiquette", description: "Produit, numéro d'autorisation, dose, surface traitée et délai avant récolte." },
        { title: "Compléter plus tard si besoin", description: "Le registre liste ce qui manque. Vous le remplissez le soir, au calme." },
        { title: "Exporter", description: "Choisissez l'année, puis CSV pour un fichier lisible par un programme ou PDF pour le classeur." },
      ]}
      limits="Il ne vérifie pas qu'un produit est autorisé pour votre culture et n'est pas relié à la base officielle E-Phy. Il n'a pas de case pour le code OEPP : la culture sort avec son nom, ce que l'arrêté accepte. Pour une parcelle déclarée à la PAC, notez à part le numéro d'îlot et de parcelle. Une saisie juste reste de votre responsabilité."
      appel={{ titre: "Notez le prochain traitement dans Gleba", texte: "Le registre est compris dans la formule gratuite. Vos traitements restent exportables à tout moment." }}
      faqs={[
        { question: "Le registre phytosanitaire est-il obligatoire en bio ?", answer: "Oui, dès que vous utilisez un produit qui a une autorisation de mise sur le marché, comme une bouillie à base de cuivre ou un soufre. L'arrêté demande d'ailleurs d'indiquer si la culture est conduite en bio. Un purin d'ortie ou une décoction de prêle, en revanche, n'a pas de numéro d'autorisation. Vous pouvez les noter quand même : Gleba ne réclame pas ce numéro." },
        { question: "Que veut dire DAR ?", answer: "DAR veut dire délai avant récolte : le nombre de jours entre le dernier traitement et la récolte. Il figure sur l'étiquette. Sans indication, il est de trois jours." },
        { question: "Combien de temps garder le registre ?", answer: "Au moins cinq ans après l'enregistrement, selon l'arrêté du 24 décembre 2025." },
        { question: "Peut-on tenir son registre phytosanitaire sur Excel ?", answer: "Oui. Aucun logiciel n'est imposé, et le ministère de l'Agriculture publie lui-même un tableur. Un fichier avec une ligne par traitement et une colonne par information est lisible par un programme, ce que demande l'arrêté." },
        { question: "Un jardinier amateur doit-il tenir un registre ?", answer: "Non. L'arrêté vise les utilisateurs professionnels." },
        { question: "Gleba garantit-il la conformité du registre ?", answer: "Non. Gleba structure les informations et signale les principaux oublis. Le choix du produit, son usage et l'exactitude des saisies vous appartiennent." },
      ]}
    />
  );
}
