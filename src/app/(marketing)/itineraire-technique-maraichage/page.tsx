import type { Metadata } from "next";
import Link from "next/link";
import { BusinessLanding } from "@/components/seo/BusinessLanding";
import { LIEN, Tableau } from "@/components/seo/blocs";
import { cheminFicheVegetal } from "@/lib/referentiel/url-fiche";
import { ogBase } from "@/lib/seo/og";
import { enMots, GROUPES_CALENDRIER, NB_CULTURES, SOURCE_CALENDRIER } from "@/lib/vitrine/calendrier-cultures";

export const metadata: Metadata = {
  title: "Itinéraires techniques en maraîchage : 67 cultures",
  description: "Dates de mise en place, délai avant récolte, rangs et espacements : les repères de chaque culture et un itinéraire technique complet, celui de la tomate.",
  alternates: { canonical: "https://gleba.fr/itineraire-technique-maraichage" },
  openGraph: { ...ogBase, title: "Itinéraires techniques en maraîchage", description: "Dates, délais, rangs et espacements, culture par culture.", url: "https://gleba.fr/itineraire-technique-maraichage", type: "article" },
};

/** Rangs et espacement sur le rang (cm) du référentiel de Gleba. */
const ECARTEMENTS: [nom: string, rangs: number, espacement: number][] = [
  ["Tomate ronde", 2, 50], ["Aubergine", 2, 50], ["Poivron", 2, 45], ["Courgette", 1, 100], ["Courge", 1, 150],
  ["Haricot vert", 4, 8], ["Petit pois et pois mange-tout", 3, 5], ["Carotte primeur", 5, 5], ["Betterave primeur", 4, 12],
  ["Radis rose", 6, 3], ["Laitue", 5, 25], ["Épinard", 5, 10], ["Oignon de conservation", 5, 10], ["Poireau", 4, 12],
  ["Ail sec", 5, 12], ["Chou kale", 3, 40], ["Brocoli", 3, 45],
];

const parNom = new Map(GROUPES_CALENDRIER.flatMap((g) => g.cultures).map((c) => [c.nom, c]));
const nombre = new Intl.NumberFormat("fr-FR");

const REPERES = ECARTEMENTS.map(([nom, rangs, espacement]) => {
  const culture = parNom.get(nom)!;
  // Plein champ quand la culture s'y conduit, sinon sous abri.
  const lieu = culture.lieux[0];
  const [min, max] = lieu.attente ?? [0, 0];
  return {
    cle: nom,
    cellules: [
      <Link key="fiche" href={cheminFicheVegetal(culture.espece)} className={LIEN}>{nom}</Link>,
      `${enMots(lieu.pose)}${lieu.lieu === "Sous abri" ? " (sous abri)" : ""}`,
      min === max ? `${min} semaines` : `${min} à ${max} semaines`,
      `${rangs} ${rangs > 1 ? "rangs" : "rang"}, ${espacement} cm`,
      nombre.format(Math.floor(1000 / espacement) * rangs),
    ],
  };
});

const TOMATE = [
  ["Semis", "10 février", "En pépinière chauffée, neuf semaines avant la plantation"],
  ["Plantation", "12 avril", "Deux rangs, un plant tous les 50 cm : 40 plants pour 10 mètres"],
  ["Conduite", "D'avril à octobre", "Tuteurage, taille des gourmands et arrosage, à noter au fil des semaines"],
  ["Première récolte", "5 juillet", "Douze semaines après la plantation"],
  ["Fin de culture", "11 octobre", "Arrachage, puis la planche passe à la mâche"],
].map((cellules) => ({ cle: cellules[0], cellules }));

export default function Page() {
  return (
    <BusinessLanding
      breadcrumb="Itinéraires techniques"
      currentPath="/itineraire-technique-maraichage"
      title="Itinéraires techniques en maraîchage"
      introduction={
        <>
          <p>
            Un itinéraire technique est la suite des opérations qui mènent une culture de la graine à la récolte&nbsp;: quand la mettre
            en place, à quel écartement, combien de temps elle occupe la planche.
          </p>
          <p>
            Voici un itinéraire complet, celui de la tomate, puis les repères de {REPERES.length} légumes courants. Le{" "}
            <Link href="/calendrier-semis" className={LIEN}>calendrier des semis et plantations</Link> donne les dates des{" "}
            {NB_CULTURES} cultures.
          </p>
        </>
      }
      screenshot={{ src: "/screenshots/vitrine-calendrier-itp-bureau.webp", alt: "Seize itinéraires techniques de la tomate dans Gleba, du semis à la récolte, mois par mois", caption: "Les itinéraires de la tomate dans Gleba, mois par mois : semis ou plantation, croissance, récolte.", width: 1920, height: 1200 }}
      sections={[
        {
          titre: "Un itinéraire technique complet : la tomate sous serre",
          chapeau: "Variété Cœur de bœuf, planche A1 de notre ferme de démonstration, en Vendée. Les dates sont celles de la saison 2026.",
          mise: "large",
          contenu: (
            <Tableau
              legende="Itinéraire technique de la tomate sous serre"
              colonnes={["Étape", "Date", "Comment"]}
              lignes={TOMATE}
              note="En plein champ, la Marmande de la planche B1 se plante trois semaines plus tard, le 4 mai, et se récolte à partir du 13 juillet."
            />
          ),
        },
        {
          titre: "Dates, délais et écartements par culture",
          chapeau: "Pour chaque légume : la période de mise en place, l'attente avant la première récolte et la densité sur la planche.",
          mise: "large",
          contenu: (
            <Tableau
              legende="Repères techniques des principales cultures maraîchères"
              colonnes={["Culture", "Mise en place", "Avant la première récolte", "Rangs et espacement", "Plants ou graines pour 10 m"]}
              lignes={REPERES}
              note={
                <>
                  Dates et délais&nbsp;: <a href={SOURCE_CALENDRIER.url} className={LIEN}>jeu de données Pépinière-Mesclun de l&apos;INRAE</a>,
                  pour le nord-ouest de la France. Rangs et espacements&nbsp;: référentiel de Gleba, à adapter à la largeur de vos planches.
                </>
              }
            />
          ),
        },
        {
          titre: "Ce qu'il faut écrire dans un itinéraire",
          contenu: (
            <>
              <ul>
                <li><strong>Le lieu et le mode de départ</strong>&nbsp;: plein champ ou abri, semis en place ou plant.</li>
                <li><strong>Les dates</strong>, à la semaine près. Le jour exact dépendra de la météo.</li>
                <li><strong>Le temps de pépinière</strong>, que l&apos;on oublie souvent&nbsp;: dix semaines pour une tomate, quatorze pour un poivron ou un poireau.</li>
                <li><strong>L&apos;attente avant récolte et la durée de récolte</strong>&nbsp;: c&apos;est ce qui dit quand la planche se libère.</li>
                <li><strong>L&apos;écartement</strong>, sur le rang et entre les rangs.</li>
                <li><strong>Vos remarques</strong>&nbsp;: la variété qui a tenu, la semaine où il a fallu voiler.</li>
              </ul>
              <p>
                Un itinéraire publié est un point de départ. Au bout de deux saisons, le vôtre vaut mieux&nbsp;: notez les dates réelles et
                corrigez-le.
              </p>
            </>
          ),
        },
        {
          titre: "L'adapter à votre climat",
          contenu: (
            <>
              <p>
                Les dates de mise en place données plus haut valent pour la Bretagne, la côte normande, la Loire-Atlantique et la
                Vendée. Comptez une semaine de plus dans le Bassin parisien, deux dans l&apos;Est, quatre en montagne, et une de moins
                au bord de la Méditerranée. Au-delà, regardez vos dernières gelées plutôt que la carte.
              </p>
              <p>
                Pour étaler la récolte, répétez l&apos;itinéraire. Des radis semés toutes les deux semaines, de mars à septembre, donnent
                des bottes d&apos;avril à octobre.
              </p>
            </>
          ),
        },
      ]}
      capabilitiesTitle="Les itinéraires techniques dans Gleba"
      capabilities={[
        { title: "Plus de 500 itinéraires fournis", description: "Le référentiel reprend les cycles publiés par l'INRAE, avec leur source, à côté de ceux de Gleba." },
        { title: "Le vôtre, à côté du catalogue", description: "Les fiches du catalogue ne se modifient pas. Créez votre itinéraire avec vos semaines, vos rangs et votre espacement : il reste dans votre compte, et vous pouvez le proposer à la communauté." },
        { title: "Dates calées sur votre code postal", description: "À la création d'une culture, Gleba décale les semaines selon votre zone climatique. Dans le calendrier, un curseur permet d'aller plus tôt ou plus tard." },
        { title: "Une culture créée en trois gestes", description: "Choisissez l'espèce, la planche et l'itinéraire : les dates se remplissent, et le nombre de plants se calcule dès que les rangs et l'espacement sont connus." },
        { title: "Outre-mer", description: "Antilles, Guyane, Réunion et Mayotte ont leurs propres itinéraires : igname, dachine, giraumon, gombo, manioc ou patate douce, selon la zone. Ce sont des repères, à confirmer sur place." },
        { title: "La semaine qui vient", description: <>Les cultures à lancer apparaissent dans <Link href="/planification-maraichage" className={LIEN}>le plan de culture</Link> et, si vous l&apos;activez, dans un e-mail hebdomadaire.</> },
      ]}
      workflowTitle="De l'itinéraire à la planche"
      workflow={[
        { title: "Choisir", description: "Ouvrez la fiche de l'espèce et comparez les itinéraires : printemps, automne, plein champ ou abri." },
        { title: "Poser sur une planche", description: "La culture entre au plan avec ses dates, calées sur votre code postal." },
        { title: "Ajuster", description: "Reprenez l'écartement que vous pratiquez et la semaine qui convient à votre terrain. Vous déplacez encore les dates si la saison l'impose." },
      ]}
      limits="Il ne prédit ni la levée, ni la date exacte de récolte, ni le rendement. Les écartements et les durées sont des repères, que la variété et la saison font varier."
      appel={{ titre: "Partez d'un itinéraire déjà rempli", texte: "Choisissez une culture dans le référentiel, posez-la sur une planche et ajustez les dates." }}
      faqs={[
        { question: "Qu'est-ce qu'un itinéraire technique en maraîchage ?", answer: "C'est la conduite d'une culture écrite noir sur blanc : dates de semis et de plantation, écartements, durée avant récolte et durée de récolte. On le réutilise d'une année sur l'autre en le corrigeant." },
        { question: "Que veut dire ITP ?", answer: "ITP abrège « itinéraire technique ». Dans Gleba, un ITP est une fiche réutilisable : une même espèce peut en avoir plusieurs, par exemple une laitue de printemps et une laitue d'automne." },
        { question: "Quelle différence avec un plan de culture ?", answer: "L'itinéraire décrit une culture, le plan de culture organise toute la saison : quelles cultures, sur quelles planches, à quelles dates. Le plan se construit à partir des itinéraires." },
        { question: "D'où viennent les dates de cette page ?", answer: "Du jeu de données Pépinière-Mesclun v1.1 de l'INRAE, sous Licence Ouverte Etalab 2.0. Il décrit des cycles du nord-ouest de la France." },
        { question: "Combien de temps une tomate reste-t-elle en pépinière ?", answer: "Environ dix semaines dans le référentiel de Gleba. Dans notre exemple, le semis du 10 février donne une plantation le 12 avril, soit près de neuf semaines." },
      ]}
    />
  );
}
