import type { Metadata } from "next";
import Link from "next/link";
import { BusinessLanding } from "@/components/seo/BusinessLanding";
import { LIEN, Tableau } from "@/components/seo/blocs";
import { ogBase } from "@/lib/seo/og";

export const metadata: Metadata = {
  title: "Logiciel de permaculture : plan, associations, suivi",
  description: "Dessiner une ferme en permaculture, voir pousser ses arbres en 3D, suivre associations et rotations : ce qu'un logiciel gratuit fait, et ce qu'il ne fait pas.",
  alternates: { canonical: "https://gleba.fr/logiciel-permaculture" },
  openGraph: { ...ogBase, title: "Un logiciel pour dessiner et suivre une ferme en permaculture", description: "Plan, vue 3D dans le temps, associations, rotations et observations.", url: "https://gleba.fr/logiciel-permaculture", type: "article" },
};

const QUESTIONS = [
  ["À quoi ressemblera le lieu dans dix ans ?", "La vue 3D avance dans le temps : les arbres prennent leur taille d'adulte, saison après saison."],
  ["Qu'est-ce qui pousse bien ensemble ?", "Un référentiel d'associations, et une alerte quand deux cultures gênantes se retrouvent voisines sur le plan."],
  ["Comment ne pas épuiser une planche ?", "L'historique des cultures, les familles à éviter cette année, l'état estimé en azote, phosphore et potasse."],
  ["Où passent mes heures ?", "Chaque travail peut porter sa durée. Avec la formule Complet, vous voyez en fin d'année ce que coûte vraiment une culture."],
  ["Où va l'eau quand il pleut ?", "Gleba ne le sait pas. Il n'a ni courbes de niveau ni calcul de ruissellement : relevez-les autrement, puis dessinez mares et fossés."],
  ["Quelles zones, quels secteurs ?", "C'est votre travail. Aucun moteur ne propose un design."],
].map((cellules) => ({ cle: cellules[0], cellules }));

export default function Page() {
  return (
    <BusinessLanding
      breadcrumb="Ferme en permaculture"
      currentPath="/logiciel-permaculture"
      title="Logiciel pour une ferme en permaculture"
      introduction={
        <>
          <p>
            Un design de permaculture se fait en regardant le terrain, pas un écran. Un logiciel devient utile après&nbsp;: pour garder
            le plan à l&apos;échelle, voir ce que les arbres deviendront et se souvenir de ce qui a marché.
          </p>
          <p>
            C&apos;est ce que fait Gleba, gratuitement et sous licence libre&nbsp;: planches, arbres, haies et mares sur un même plan, bêtes
            sur la carte des parcelles, avec leur histoire.
          </p>
        </>
      }
      screenshot={{ src: "/screenshots/vitrine-associations-bureau.webp", alt: "Associations de cultures dans Gleba : pour chaque planche, les cultures voisines et le bilan de l'association", caption: "Les voisinages de la ferme de démonstration : chaque culture, celles qui poussent à moins de deux mètres, et le bilan de l'association.", width: 1920, height: 1200 }}
      sections={[
        {
          titre: "Six questions de concepteur, et ce que l'outil y répond",
          mise: "large",
          contenu: <Tableau legende="Ce qu'un logiciel apporte à une ferme en permaculture" colonnes={["Votre question", "Dans Gleba"]} lignes={QUESTIONS} />,
        },
        {
          titre: "Associations de plantes : prudence",
          contenu: (
            <>
              <p>
                Le référentiel classe les associations en trois groupes&nbsp;: favorables, neutres, incompatibles. Beaucoup viennent de la
                tradition jardinière et peu ont été mesurées au champ. Prenez-les comme des pistes à essayer chez vous.
              </p>
              <p>
                Le plus sûr reste le plus simple&nbsp;: mêler des plantes de hauteurs et de durées différentes, ne pas remettre la même
                famille au même endroit, et noter ce que vous observez. Le <Link href="/rotation-cultures-maraichage">tableau des
                rotations par famille</Link> donne les délais.
              </p>
            </>
          ),
        },
      ]}
      capabilitiesTitle="Ce que vous pouvez y suivre"
      capabilities={[
        { title: "Tout le lieu sur un plan", description: <>Planches, arbres, haies, serres, mares, chemins et bâtiments, <Link href="/plan-de-ferme" className={LIEN}>à l&apos;échelle</Link>, sur la photo aérienne.</> },
        { title: "Le lieu en 3D, à toute date", description: <>Printemps, automne, ou l&apos;année suivante&nbsp;: <Link href="/plan-3d" className={LIEN}>la vue 3D</Link> montre les cultures et les arbres au stade où ils en seront.</> },
        { title: "Arbres et petits fruits", description: <>Une fiche par arbre, sa taille, ses récoltes, ses pollinisateurs. Le <Link href="/logiciel-verger" className={LIEN}>calendrier de taille</Link> couvre dix-huit espèces.</> },
        { title: "Animaux", description: "Poules, brebis ou cochons, avec leurs soins, leurs naissances et les parcelles où ils passent." },
        { title: "Observations et travaux", description: "Les observations se rattachent à un arbre, les travaux à une culture, une planche ou un arbre. Tout est daté et se relit avant de décider." },
        { title: "Une première idée du sol", description: "Depuis la fiche d'une planche, la base mondiale SoilGrids estime la texture, le pH et le carbone organique à l'emplacement de la parcelle, par mailles de 250 mètres. Vous corrigez ensuite le type de sol à la main." },
      ]}
      workflowTitle="Du croquis au suivi"
      workflow={[
        { title: "Dessiner l'existant", description: "Le terrain, les arbres déjà là, l'eau et les accès, sur la photo aérienne." },
        { title: "Ajouter ce que vous avez décidé", description: "Planches, haies, verger. Sur le plan, un cercle en pointillés montre la largeur adulte des jeunes arbres ; en 3D, avancez la date pour vérifier l'espace entre eux." },
        { title: "Noter ce qui se passe", description: "Une levée ratée, une planche trop humide, une récolte qui surprend. C'est la matière du prochain dessin." },
      ]}
      limits="Il ne conçoit pas le lieu à votre place : ni zones, ni secteurs, ni courbes de niveau, ni guildes placées automatiquement. Pour la topographie, un logiciel de cartographie comme QGIS est mieux armé."
      appel={{ titre: "Dessinez ce que vous avez déjà", texte: "Le plan est gratuit, et vous pouvez récupérer vos données à tout moment." }}
      faqs={[
        { question: "Gleba fait-il un design de permaculture automatiquement ?", answer: "Non. Vous dessinez vos décisions et vous suivez ce qu'elles donnent. Aucun moteur ne conçoit le site." },
        { question: "Peut-on voir la croissance des arbres dans le temps ?", answer: "Oui, dans la vue 3D : la barre de temps parcourt les saisons, et l'on peut avancer d'une année sur l'autre." },
        { question: "Les associations de cultures sont-elles fiables ?", answer: "Ce sont des repères, souvent issus de la tradition. Gleba les affiche et signale les voisinages réputés gênants, sans rien imposer." },
        { question: "Gleba est-il libre ?", answer: "Oui, sous licence AGPL-3.0. Vous pouvez lire le code, le modifier et l'installer sur votre propre machine." },
      ]}
    />
  );
}
