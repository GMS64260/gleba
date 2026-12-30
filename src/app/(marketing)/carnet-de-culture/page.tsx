import type { Metadata } from "next";
import Link from "next/link";
import { BusinessLanding } from "@/components/seo/BusinessLanding";
import { LIEN, Tableau } from "@/components/seo/blocs";
import { ogBase } from "@/lib/seo/og";

export const metadata: Metadata = {
  title: "Logiciel de suivi des cultures et carnet de culture",
  description: "Ce qu'un carnet de culture doit contenir, un exemple rempli du semis à la récolte, et un logiciel gratuit pour noter vos travaux depuis le champ.",
  alternates: { canonical: "https://gleba.fr/carnet-de-culture" },
  openGraph: { ...ogBase, title: "Suivi des cultures et carnet de culture", description: "Un exemple de carnet rempli, et un logiciel gratuit pour tenir le vôtre depuis le champ.", url: "https://gleba.fr/carnet-de-culture", type: "article" },
};

/** Culture de tomate de la planche B1, ferme de démonstration, saison 2026. */
const EXEMPLE = [
  ["10 février", "Fumure", "150 kg de fumier de mouton composté, avant de préparer la planche"],
  ["23 février", "Semis", "Tomate Marmande, en pépinière"],
  ["4 mai", "Plantation", "132 plants sur deux rangs, un tous les 60 cm"],
  ["7 mai", "Paillage", "Paille de la ferme, deux heures à deux"],
  ["18 juin", "Traitement", "Bouillie bordelaise contre le mildiou, 3 kg/ha sur 48 m². Délai avant récolte : 14 jours"],
  ["13 juillet", "Première récolte", "Pesée et rattachée à la planche"],
  ["10 août", "Fin de culture", "La planche se libère pour l'automne"],
].map((cellules) => ({ cle: cellules[0], cellules }));

export default function Page() {
  return (
    <BusinessLanding
      breadcrumb="Carnet de culture"
      currentPath="/carnet-de-culture"
      title="Suivi des cultures et carnet de culture"
      introduction={
        <>
          <p>
            Suivre une culture, c&apos;est garder au même endroit ce qui a été semé, sur quelle planche, à quelle date, ce qui a été
            fait ensuite et ce qui a été récolté. Le carnet de culture réunit ces notes, culture par culture.
          </p>
          <p>
            Gleba est un logiciel de suivi des cultures gratuit&nbsp;: vous notez le geste depuis le téléphone, il se range dans le
            carnet, et le registre s&apos;imprime en fin de saison.
          </p>
        </>
      }
      sections={[
        {
          titre: "Un carnet de culture rempli, du semis à la récolte",
          chapeau: "Des tomates de plein champ, planche B1 de notre ferme de démonstration.",
          mise: "large",
          contenu: (
            <Tableau
              legende="Exemple de carnet de culture pour des tomates de plein champ"
              colonnes={["Date", "Travail", "Ce qui est noté"]}
              lignes={EXEMPLE}
              note={<>Ferme fictive, en Vendée. Vous pouvez ouvrir cette planche dans la <Link href="/login?demo=1" className={LIEN}>ferme de démonstration</Link>.</>}
            />
          ),
        },
        {
          titre: "Que doit contenir un carnet de culture ?",
          contenu: (
            <>
              <p>Huit informations suffisent pour relire une saison et répondre à une question deux ans plus tard&nbsp;:</p>
              <ul>
                <li>la parcelle ou la planche, et sa surface&nbsp;;</li>
                <li>l&apos;espèce, la variété et l&apos;origine de la semence ou du plant&nbsp;;</li>
                <li>les dates de semis, de plantation et de fin de culture&nbsp;;</li>
                <li>les travaux&nbsp;: désherbage, paillage, tuteurage, avec le temps passé si vous calculez vos coûts&nbsp;;</li>
                <li>les apports&nbsp;: compost, fumier, engrais, avec la quantité&nbsp;;</li>
                <li>les arrosages, au moins les principaux&nbsp;;</li>
                <li>les traitements, avec tout ce que demande le <Link href="/registre-phytosanitaire">registre phytosanitaire</Link>&nbsp;;</li>
                <li>les récoltes, en poids ou en nombre.</li>
              </ul>
              <p>
                En agriculture biologique, votre organisme certificateur vous donnera la liste exacte des documents qu&apos;il contrôle.
                Demandez-la avant la saison.
              </p>
            </>
          ),
        },
        {
          titre: "Cahier, tableur ou logiciel ?",
          contenu: (
            <>
              <p>
                Le <strong>cahier</strong> ne tombe jamais en panne. Il devient pénible quand il faut retrouver tout ce qui s&apos;est
                passé sur une planche en trois ans. Le <strong>tableur</strong> trie et additionne, mais personne ne l&apos;ouvre les
                mains pleines de terre&nbsp;: on le remplit le dimanche, de mémoire.
              </p>
              <p>
                Un <strong>logiciel de suivi</strong> sert à noter sur place et à retrouver ensuite. Il vaut la peine dès que vous
                dépassez une dizaine de planches ou que vous êtes plusieurs à travailler.
              </p>
            </>
          ),
        },
      ]}
      screenshot={{ src: "/screenshots/vitrine-carnet-culture-bureau.webp", alt: "Registre de culture de la ferme de démonstration dans Gleba, espèce par espèce", caption: "Le registre de culture de la ferme de démonstration : une ligne par culture, avec sa planche, sa surface, ses dates et ses kilos récoltés.", width: 1920, height: 1200 }}
      capabilitiesTitle="Le suivi des cultures dans Gleba"
      capabilities={[
        { title: "La liste du jour", description: "Ce qui est à semer, à planter ou à récolter aujourd'hui. Un appui note le semis ou la plantation ; la récolte demande juste sa quantité. La formule Complet ajoute les planches à arroser." },
        { title: "Une chronologie par culture", description: "Semis, plantation, travaux, apports et récoltes se rangent dans l'ordre, culture par culture, dans le registre de la page Traçabilité." },
        { title: "La mémoire de la planche", description: "Toutes les cultures qui s'y sont succédé, et l'état estimé du sol en azote, phosphore et potasse." },
        { title: "Des récoltes pesées", description: "Kilos, bottes ou pièces, rattachés à la culture. À la saisie, vous voyez l'estimation et ce qui est déjà récolté. Le total de l'année se compare à celui de l'an dernier, à la même date." },
        { title: "Un traitement, deux registres", description: <>Un traitement noté paraît dans le carnet et dans <Link href="/registre-phytosanitaire" className={LIEN}>le registre phytosanitaire</Link>.</> },
        { title: "À plusieurs", description: "Invitez votre associé ou votre saisonnier avec le rôle qui convient. Chacun note depuis son téléphone, dans le même carnet." },
      ]}
      workflowTitle="Un carnet qui se remplit en travaillant"
      workflow={[
        { title: "Poser les cultures", description: "Une culture placée sur une planche apporte déjà sa variété et ses dates prévues, et l'espacement quand l'itinéraire le donne." },
        { title: "Noter au champ", description: "Gleba s'installe sur le téléphone. Vous validez une tâche ou vous ajoutez un travail en quelques secondes." },
        { title: "Relire et imprimer", description: "En fin de saison, le registre de culture rassemble l'année et s'imprime, ou s'enregistre en PDF depuis le navigateur. Il note aussi ce qui n'est pas vendu : pertes, dons et consommation de la maison." },
      ]}
      limits="Il ne vaut ni certification ni contrôle. Il a besoin du réseau pour enregistrer une culture ou une récolte : sans réseau, notez sur papier et reportez au retour."
      appel={{ titre: "Notez votre prochain semis", texte: "Créez une planche, posez une culture : son carnet est ouvert." }}
      faqs={[
        { question: "Qu'est-ce qu'un carnet de culture ?", answer: "C'est le document qui retrace chaque culture d'une ferme : ce qui a été semé ou planté, où et quand, les travaux et les apports, puis les récoltes. Il sert à relire la saison, à préparer les rotations et à répondre aux demandes de traçabilité." },
        { question: "Quelle différence avec le registre phytosanitaire ?", answer: "Le registre phytosanitaire ne note que les traitements : produit, numéro d'autorisation, dose, surface. Le carnet de culture couvre toute la vie de la culture." },
        { question: "Existe-t-il un logiciel de suivi de culture gratuit ?", answer: "Oui. Dans Gleba, le suivi des cultures, des planches, des récoltes et des traitements fait partie de la formule gratuite, sans limite de durée et sans carte bancaire." },
        { question: "Puis-je imprimer mon carnet de culture ?", answer: "Oui. Le registre de culture s'imprime depuis la page Traçabilité ou s'enregistre en PDF. Le registre phytosanitaire a en plus ses propres exports PDF et CSV." },
        { question: "Gleba suffit-il pour la certification bio ?", answer: "Gleba garde les informations de culture, il ne délivre aucune certification. Vérifiez auprès de votre organisme certificateur ce qu'il exige." },
      ]}
    />
  );
}
