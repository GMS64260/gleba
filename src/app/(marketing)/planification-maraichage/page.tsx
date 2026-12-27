import type { Metadata } from "next";
import Link from "next/link";
import { BusinessLanding } from "@/components/seo/BusinessLanding";
import { LIEN, Prose, Tableau } from "@/components/seo/blocs";
import { CLASSES_CTA } from "@/components/seo/MarketingShell";
import { PlanDeCulture } from "@/components/vitrine/PlanDeCulture";
import { ogBase } from "@/lib/seo/og";
import { CHIFFRES } from "@/lib/vitrine/ferme-demo";
import { SURFACE_PLANCHES } from "@/lib/vitrine/plan-de-culture";

export const metadata: Metadata = {
  title: "Planification maraîchère : plan de culture Excel",
  description: "Un plan de culture maraîcher complet en exemple (23 planches, un an), un tableur Excel gratuit pour faire le vôtre, et la méthode pour calculer vos plants.",
  alternates: { canonical: "https://gleba.fr/planification-maraichage" },
  openGraph: { ...ogBase, title: "Planification maraîchère : exemple de plan de culture et tableur", description: "Un plan de culture complet sur un an, et le tableur pour faire le vôtre.", url: "https://gleba.fr/planification-maraichage", type: "article" },
};

const TABLEUR = "/planification-maraichage/plan-de-culture-maraicher.xlsx";

const COMPARAISON = [
  ["Poser les cultures sur les planches", "Une ligne par culture, à la main", "Idem, ou création par lot depuis une rotation"],
  ["Repérer deux cultures au même endroit", "Oui, si les dates sont tenues à jour", "Oui, avec la largeur déjà prise et celle qui manque"],
  ["Calculer plants et semences", "Oui, en tapant votre stock à la main", "Oui, votre stock déjà déduit"],
  ["Décaler les dates à votre climat", "À la main", "À partir du code postal"],
  ["Savoir quoi faire aujourd'hui", "Non", "Liste du jour, planche par planche"],
  ["Noter la récolte depuis le champ", "Peu pratique", "Depuis le téléphone, avec le poids et la planche"],
  ["Garder les rotations d'une année sur l'autre", "En copiant le fichier", "Historique conservé pour chaque planche"],
  ["Travailler à plusieurs", "Un fichier partagé", "Un compte par personne"],
].map((cellules) => ({ cle: cellules[0], cellules }));

export default function Page() {
  return (
    <BusinessLanding
      breadcrumb="Planification maraîchère"
      currentPath="/planification-maraichage"
      title="Planification maraîchère : construire son plan de culture"
      introduction={
        <>
          <p>
            Un plan de culture répond à quatre questions, dans cet ordre&nbsp;: que récolter et quand, à quelle date mettre en place,
            sur quelle planche, avec combien de plants.
          </p>
          <p>
            Voici un plan complet de {CHIFFRES.planches} planches, un tableur gratuit pour établir le vôtre, et ce que Gleba prend en
            charge quand le tableur ne suffit plus.
          </p>
        </>
      }
      sections={[
        {
          titre: "Exemple de plan de culture sur un an",
          chapeau: `${CHIFFRES.planches} planches, ${CHIFFRES.cultures} mises en culture et ${SURFACE_PLANCHES} m² de planches : c'est le plan de la Ferme du Bois Joli, notre ferme de démonstration.`,
          mise: "large",
          contenu: <PlanDeCulture legende="Plan de culture de la ferme de démonstration, de janvier à décembre." />,
        },
        {
          titre: "La méthode, de l'assiette à la planche",
          contenu: (
            <>
              <h3>Partir de ce que l&apos;on veut récolter</h3>
              <p>
                Trente paniers par semaine demandent trente salades par semaine. Notez pour chaque légume la quantité et les semaines
                de vente&nbsp;: le reste du plan en découle.
              </p>
              <h3>Remonter jusqu&apos;à la date de mise en place</h3>
              <p>
                Une laitue de plein champ se récolte cinq à neuf semaines après sa plantation, une carotte quinze semaines après son
                semis. Le <Link href="/calendrier-semis">calendrier des semis et plantations</Link> donne ces dates pour 67 cultures.
              </p>
              <h3>Compter les plants</h3>
              <p>
                Divisez la longueur de la planche par l&apos;espacement sur le rang, arrondissez à l&apos;entier inférieur et multipliez par le
                nombre de rangs. Pour 40 mètres de tomates en deux rangs, un plant tous les 60 cm&nbsp;: 4 000 ÷ 60 = 66 plants par rang, soit
                132 plants. Avec une marge de 10&nbsp;% pour les pertes en pépinière, semez-en 146.
              </p>
              <h3>Attribuer les planches</h3>
              <p>
                Placez d&apos;abord les cultures longues (poireaux, choux d&apos;hiver, tomates), puis glissez les courtes dans les trous. Sur
                l&apos;exemple ci-dessus, l&apos;oignon de la planche B4 laisse sa place à un engrais vert, et la tomate de la planche B1 à de la mâche.
              </p>
              <h3>Vérifier la rotation</h3>
              <p>
                Deux cultures de la même famille ne devraient pas se suivre sur la même planche. Les{" "}
                <Link href="/rotation-cultures-maraichage">délais de retour par famille</Link> tiennent dans un tableau.
              </p>
            </>
          ),
        },
        {
          titre: "Le tableur : un plan de culture à remplir",
          chapeau: "Un fichier Excel déjà rempli avec l'exemple. Gardez la structure, effacez nos cultures, tapez les vôtres.",
          mise: "large",
          contenu: (
            <>
              <Prose>
                <ul>
                  <li><strong>Planches</strong>&nbsp;: nom, zone, longueur, largeur, surface calculée.</li>
                  <li><strong>Cultures</strong>&nbsp;: planche, espèce, date de mise en place, jours avant récolte. Les dates de récolte, de fin et le nombre de plants se calculent, et une colonne signale deux cultures au même endroit.</li>
                  <li><strong>Occupation</strong>&nbsp;: la grille des 52 semaines, planche par planche, qui se remplit toute seule.</li>
                  <li><strong>Semences et plants</strong>&nbsp;: le total à semer ou à commander par variété, marge comprise.</li>
                  <li><strong>Légumes</strong>&nbsp;: la famille de chaque légume, le délai avant de revenir sur la planche et, pour 67 cultures, les dates de l&apos;INRAE.</li>
                </ul>
                <p>
                  <a href={TABLEUR} download className={`${CLASSES_CTA} mt-2 min-h-12 px-6 text-[15px] !text-craie !no-underline`}>
                    Télécharger le tableur Excel
                  </a>
                </p>
                <p className="text-[15px] text-ardoise">
                  Fichier .xlsx, sans macro et sans inscription. Il s&apos;ouvre aussi dans LibreOffice et Google Sheets.
                </p>
              </Prose>
              <div className="mt-10">
                <Tableau
                  legende="Ce que font le tableur et Gleba pour un plan de culture"
                  colonnes={["Ce que vous faites", "Tableur", "Gleba"]}
                  lignes={COMPARAISON}
                  note="Pour une dizaine de planches et une seule personne, le tableur fait le travail. Il se complique avec les séries, les stocks de semences et le suivi au champ."
                />
              </div>
            </>
          ),
        },
      ]}
      capabilitiesTitle="Le plan de culture dans Gleba"
      capabilities={[
        { title: "Un itinéraire par culture", description: <>Les dates viennent d&apos;un <Link href="/itineraire-technique-maraichage" className={LIEN}>itinéraire technique</Link> du référentiel. Rangs et espacement suivent quand l&apos;itinéraire les donne&nbsp;; sinon, vous les saisissez.</> },
        { title: "Besoins en semences et en plants", description: "Le total par variété, votre stock déduit, avec ou sans marge de sécurité pour les graines, et la liste de ce qui reste à commander, exportable en CSV." },
        { title: "Récoltes prévues", description: "Les kilos attendus, mois par mois et semaine par semaine, à partir des surfaces et d'un rendement par espèce, que vous pouvez corriger." },
        { title: "Place restante sur la planche", description: "Deux cultures peuvent partager une planche. Quand l'écart entre les rangs est connu, Gleba vérifie que la largeur suffit et prévient si ça ne rentre pas." },
        { title: "Voisinages", description: "Les associations connues, bonnes ou mauvaises, s'affichent entre cultures présentes en même temps sur des planches proches." },
        { title: "Le plan en 3D", description: <>Avancez la date et regardez la ferme pousser sur le <Link href="/plan-3d" className={LIEN}>plan en 3D</Link>&nbsp;: les planches vides sautent aux yeux.</> },
      ]}
      workflowTitle="Une saison dans Gleba"
      workflow={[
        { title: "En hiver, dessiner et remplir", description: "Les planches d'abord, puis les cultures de l'année, une par une ou par lot à partir des rotations." },
        { title: "Au printemps, suivre la semaine", description: "L'écran Aujourd'hui sort les semis, les plantations et les récoltes prévus. Vous cochez ce qui est fait, ou vous décalez." },
        { title: "En fin de saison, comparer", description: "Les récoltes pesées prennent la place des prévisions au fil de la saison, et le total se compare à celui de l'an dernier. À vous de voir quelles séries refaire." },
      ]}
      limits="Il ne choisit pas vos cultures et ne crée pas tout seul les séries échelonnées. Il n'importe pas encore un plan de culture fait dans un tableur."
      appel={{ titre: "Posez votre première culture", texte: "Une planche, une espèce, une date : le reste du plan se construit autour." }}
      faqs={[
        { question: "Comment faire un plan de culture maraîcher ?", answer: "Listez ce que vous voulez récolter et quand, remontez aux dates de semis et de plantation, calculez le nombre de plants, puis attribuez les planches en commençant par les cultures les plus longues. Terminez par la vérification des rotations." },
        { question: "Existe-t-il un modèle Excel gratuit ?", answer: "Oui, sur cette page. Le fichier contient les planches, les cultures, l'occupation semaine par semaine, les besoins en semences et les dates de 67 cultures, avec un exemple complet déjà rempli. Il se télécharge sans inscription." },
        { question: "Comment calculer le nombre de plants par planche ?", answer: "Longueur en centimètres divisée par l'espacement sur le rang, arrondie à l'entier inférieur, multipliée par le nombre de rangs. Exemple : 40 m, 60 cm, deux rangs, soit 66 × 2 = 132 plants." },
        { question: "Combien de planches pour une micro-ferme ?", answer: `Cela dépend des légumes et du débouché. Notre ferme de démonstration en compte ${CHIFFRES.planches}, soit ${SURFACE_PLANCHES} m² de planches, dont trois en serre et quatre sous tunnel.` },
        { question: "Gleba adapte-t-il les dates à ma région ?", answer: "Oui. La zone climatique est déduite du code postal et décale les dates du référentiel. Vous pouvez ensuite avancer ou retarder chaque culture." },
        { question: "Peut-on importer mon plan de culture existant ?", answer: "Pas encore depuis un tableur. Les cultures se créent une par une ou par lot, à partir des itinéraires et des rotations. Dans l'autre sens, les cultures prévues sortent en CSV, par îlot ou par planche." },
      ]}
    />
  );
}
