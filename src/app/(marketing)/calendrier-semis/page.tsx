import type { Metadata } from "next";
import Link from "next/link";
import { BusinessLanding } from "@/components/seo/BusinessLanding";
import { LIEN, Tableau } from "@/components/seo/blocs";
import { CalendrierCultures, MoisParMois } from "@/components/vitrine/CalendrierCultures";
import { DECALAGE_ZONE } from "@/lib/calendrier-climat";
import { ogBase } from "@/lib/seo/og";
import { ZONE_CLIMAT_LABEL, type ZoneClimat } from "@/lib/terroir";
import { NB_CULTURES, SOURCE_CALENDRIER } from "@/lib/vitrine/calendrier-cultures";

export const metadata: Metadata = {
  title: "Calendrier des semis et plantations en maraîchage",
  description: "Que semer et planter chaque mois : 67 légumes et aromatiques, en plein champ et sous abri, avec leurs dates de récolte et le décalage de chaque région.",
  alternates: { canonical: "https://gleba.fr/calendrier-semis" },
  openGraph: { ...ogBase, title: "Calendrier des semis et plantations en maraîchage", description: "Mois par mois, en plein champ et sous abri, avec les dates de récolte.", url: "https://gleba.fr/calendrier-semis", type: "article" },
};

/** Gelées moyennes : mêmes repères que `calendrier-climat.ts`, en toutes lettres. */
const REGIONS: { zone: ZoneClimat; ou: string; dernieres: string; premieres: string }[] = [
  { zone: "mediterraneen", ou: "Provence, Languedoc, Roussillon, Corse, Ardèche et Drôme", dernieres: "début mars", premieres: "début décembre" },
  { zone: "oceanique", ou: "Bretagne, côte normande, Nord, Loire-Atlantique, Vendée, Gironde, Landes, Pays basque", dernieres: "fin mars", premieres: "mi-novembre" },
  { zone: "oceanique_altere", ou: "Bassin parisien, Eure, Orne, Maine, Anjou, Centre, Poitou, Limousin, plaine toulousaine", dernieres: "mi-avril", premieres: "début novembre" },
  { zone: "semi_continental", ou: "Champagne, Lorraine, Alsace, Bourgogne, Franche-Comté, Lyonnais", dernieres: "fin avril", premieres: "mi-octobre" },
  { zone: "montagnard", ou: "Alpes, Massif central, Pyrénées, Vosges", dernieres: "début juin", premieres: "fin septembre" },
];

/** Écart avec le climat des dates publiées (océanique). */
function decalage(zone: ZoneClimat) {
  const n = DECALAGE_ZONE[zone] - DECALAGE_ZONE.oceanique;
  if (n === 0) return "Dates du calendrier";
  const semaines = ["", "une semaine", "deux semaines", "trois semaines", "quatre semaines"][Math.abs(n)];
  return `${semaines[0].toUpperCase()}${semaines.slice(1)} plus ${n < 0 ? "tôt" : "tard"}`;
}

const PEPINIERE = [
  ["Poivron, aubergine", "14 semaines", "Semis début février pour planter mi-mai"],
  ["Poireau", "14 semaines", "Semis mi-février pour planter fin mai"],
  ["Tomate", "10 semaines", "Semis mi-février pour planter fin avril"],
  ["Oignon", "8 semaines", "Semis mi-février pour planter mi-avril"],
  ["Laitue", "4 à 6 semaines", "Quatre semaines l'été, six en fin d'hiver"],
  ["Chou kale", "6 semaines", "Semis mi-avril pour planter fin mai"],
  ["Courge", "5 semaines", "Semis mi-avril pour planter fin mai"],
  ["Courgette", "4 semaines", "Semis mi-avril pour planter mi-mai"],
].map((cellules) => ({ cle: cellules[0], cellules }));

export default function Page() {
  return (
    <BusinessLanding
      breadcrumb="Calendrier des semis et plantations"
      currentPath="/calendrier-semis"
      title="Calendrier des semis et plantations en maraîchage"
      introduction={
        <>
          <p>
            En plein champ, dans l&apos;ouest de la France, on sème les carottes de début avril à début juillet, les haricots
            verts de mi-avril à fin juillet, et on plante les poireaux de mi-mars à mi-juillet. Sous abri, les tomates se
            plantent de mi-mars à mi-juin.
          </p>
          <p>
            Ce calendrier donne ces périodes pour {NB_CULTURES} légumes et aromatiques, avec la récolte qui suit. Les dates viennent des
            itinéraires publiés par l&apos;INRAE&nbsp;; un tableau indique de combien les décaler chez vous.
          </p>
        </>
      }
      sections={[
        {
          titre: "Le calendrier, légume par légume",
          chapeau: (
            <>
              Dates pour le nord-ouest de la France. En jaune, la mise en place au jardin&nbsp;; en vert, la récolte. Une plantation
              suppose un semis en pépinière quelques semaines plus tôt.
            </>
          ),
          mise: "large",
          contenu: (
            <>
              <CalendrierCultures />
              <p className="mt-6 max-w-3xl text-[15px] leading-relaxed text-ardoise">
                Source&nbsp;: {SOURCE_CALENDRIER.publisher}, jeu de données{" "}
                <a href={SOURCE_CALENDRIER.url} rel="noopener" className={LIEN}>
                  {SOURCE_CALENDRIER.title}
                </a>{" "}
                version {SOURCE_CALENDRIER.version}, Licence Ouverte Etalab 2.0. Gleba a regroupé les cycles de chaque culture.
              </p>
            </>
          ),
        },
        {
          titre: "Que semer et planter, mois par mois",
          mise: "large",
          contenu: <MoisParMois />,
        },
        {
          titre: "Décaler les dates selon votre région",
          chapeau: "Le même légume se plante cinq semaines plus tard en montagne qu'au bord de la Méditerranée. Ce sont les repères que Gleba applique à partir de votre code postal.",
          mise: "large",
          contenu: (
            <Tableau
              legende="Décalage du calendrier et gelées moyennes par région"
              colonnes={["Climat", "Où", "Par rapport au calendrier", "Dernières gelées", "Premières gelées"]}
              lignes={REGIONS.map((r) => ({
                cle: r.zone,
                cellules: [ZONE_CLIMAT_LABEL[r.zone], r.ou, decalage(r.zone), r.dernieres, r.premieres],
              }))}
              note="Moyennes à prendre pour ce qu'elles sont : un fond de vallée gèle bien après le coteau voisin. Aux Antilles, en Guyane, à La Réunion et à Mayotte, les saisons sont autres et ce calendrier ne s'applique pas : Gleba y propose des itinéraires à part."
            />
          ),
        },
        {
          titre: "Combien de temps en pépinière avant de planter",
          chapeau: "Pour connaître la date de semis, partez de la plantation et remontez du nombre de semaines indiqué.",
          mise: "large",
          contenu: (
            <Tableau
              legende="Durée d'élevage du plant avant la plantation"
              colonnes={["Culture", "Durée en pépinière", "Exemple"]}
              lignes={PEPINIERE}
              note="Repères du référentiel de Gleba, à raccourcir de quelques jours avec une nappe chauffante et à rallonger dans une serre froide."
            />
          ),
        },
      ]}
      capabilitiesTitle="Le même calendrier, avec vos cultures dedans"
      capabilities={[
        { title: "Des semaines décalées selon votre région", description: "À la création d'une culture, les dates se calent sur la zone climatique de votre code postal. Dans le calendrier, un curseur avance ou retarde l'ensemble si votre terrain est précoce ou tardif." },
        { title: "De la date à la planche", description: <>Une culture créée depuis un <Link href="/itineraire-technique-maraichage" className={LIEN}>itinéraire technique</Link> reprend ses dates de semis, de plantation et de récolte. Vous les corrigez à la main quand il le faut. Un filtre du calendrier ne garde que les cultures compatibles avec vos planches.</> },
        { title: "Les travaux du jour", description: "Chaque matin, l'écran Aujourd'hui liste ce qu'il y a à semer, à planter et à récolter, planche par planche." },
        { title: "Un rappel si vous le voulez", description: "Les travaux prévus de la semaine peuvent arriver par e-mail, et en notification si votre navigateur l'autorise. Rien ne part tant que vous ne l'avez pas activé." },
        { title: "Risque de gel", description: "Avec la formule Complet, la météo de la parcelle signale une nuit à risque avant que vous sortiez les plants." },
        { title: "Calendrier lunaire", description: "Les prochains jours racine, feuille, fleur et fruit s'affichent au-dessus du calendrier de l'application, avec les semis du moment. Le mois complet est dans la page Météo, avec la formule Complet." },
      ]}
      workflowTitle="Du calendrier au plan de la saison"
      workflow={[
        { title: "Choisir les cultures", description: "Partez de ce que vous vendez ou mangez, semaine par semaine, et remontez jusqu'à la date de mise en place." },
        { title: "Étaler", description: "Une laitue occupe la planche cinq à neuf semaines : pour en récolter tout l'été, plantez-en une petite série tous les dix à quinze jours." },
        { title: "Placer sur les planches", description: "La place libérée par une récolte accueille la culture suivante. C'est là que le plan de culture prend le relais du calendrier." },
      ]}
      limits="Il ne connaît ni votre sol, ni la météo du mois prochain. Une date de calendrier se vérifie dehors : température du sol, portance et prévision de gel passent avant."
      appel={{ titre: "Mettez vos semis à la bonne date", texte: "Entrez votre code postal, choisissez trois légumes : Gleba propose les dates, et chaque semis entre dans la liste du jour le moment venu." }}
      faqs={[
        { question: "Quand semer les tomates ?", answer: "Environ dix semaines avant de les planter. Pour une plantation sous abri entre mi-mars et mi-juin, le semis se fait au chaud entre début janvier et début avril. Dehors, attendez que les gelées soient passées." },
        { question: "Que semer ou planter en février ?", answer: "En plein champ dans l'ouest, on plante fèves et échalotes dès le début du mois, topinambours à la mi-février, petits pois et oignons dans les derniers jours. Sous abri, on sème radis et carottes primeurs, on plante navets, épinards, laitues et pommes de terre primeurs. Comptez deux semaines de plus dans l'Est." },
        { question: "Que semer ou planter en août et en septembre ?", answer: "En août, semez navets de conservation et radis d'hiver, plantez mâche, épinards et chicorées, et mettez la roquette en place. En septembre, sous abri, plantez mâche, épinards, laitues d'hiver, persil et oignons à botteler." },
        { question: "Ce calendrier convient-il à un potager familial ?", answer: "Oui. Les périodes sont celles de maraîchers, mais le légume ne fait pas la différence. Sans serre, suivez les lignes « plein champ »." },
        { question: "D'où viennent les dates ?", answer: "Du jeu de données Pépinière-Mesclun de l'INRAE, version 1.1, publié sous Licence Ouverte : 525 cycles de culture documentés pour le nord-ouest de la France." },
        { question: "Gleba envoie-t-il des rappels de semis ?", answer: "Oui, à la demande. Dans les paramètres, activez « Tâches ITP de la semaine » : un rappel part chaque semaine par e-mail, et en notification dans le navigateur si vous l'autorisez. « Résumé quotidien » arrive chaque matin, par e-mail seulement. Tout est désactivé au départ." },
      ]}
    />
  );
}
