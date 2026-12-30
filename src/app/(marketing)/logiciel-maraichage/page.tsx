import type { Metadata } from "next";
import Link from "next/link";
import { Formules } from "@/components/seo/Formules";
import { BusinessLanding } from "@/components/seo/BusinessLanding";
import { LIEN, Tableau } from "@/components/seo/blocs";
import { ogBase } from "@/lib/seo/og";

export const metadata: Metadata = {
  title: "Logiciel de maraîchage gratuit, du semis à la vente",
  description: "Plan de culture, rotations, travaux du jour, récoltes et factures : le logiciel de maraîchage libre et gratuit des petites fermes, avec une ferme à visiter.",
  alternates: { canonical: "https://gleba.fr/logiciel-maraichage" },
  openGraph: { ...ogBase, title: "Logiciel de maraîchage libre et gratuit", description: "Plan de culture, rotations, travaux du jour, récoltes et ventes pour les petites fermes.", url: "https://gleba.fr/logiciel-maraichage", type: "article" },
};

const SAISONS = [
  ["De novembre à février", "Poser les cultures sur les planches, vérifier les rotations, commander les semences", <Link key="p" href="/planification-maraichage" className={LIEN}>Plan de culture</Link>],
  ["De février à mai", "Lancer la pépinière, semer et planter dans l'ordre, décaler ce que la météo retarde", <Link key="c" href="/calendrier-semis" className={LIEN}>Calendrier des semis</Link>],
  ["De mai à octobre", "Arroser, désherber, récolter, peser, remplir les étals", <Link key="s" href="/carnet-de-culture" className={LIEN}>Suivi des cultures</Link>],
  ["À l'automne", "Libérer les planches, semer les engrais verts, comparer les récoltes à celles de l'an dernier", <Link key="r" href="/rotation-cultures-maraichage" className={LIEN}>Rotations</Link>],
].map((cellules) => ({ cle: String(cellules[0]), cellules }));

export default function Page() {
  return (
    <BusinessLanding
      breadcrumb="Logiciel de maraîchage"
      currentPath="/logiciel-maraichage"
      title="Logiciel de maraîchage, du plan de culture à la récolte"
      introduction={
        <>
          <p>
            Gleba est un logiciel de maraîchage gratuit et libre, pensé pour les petites fermes. Vous préparez l&apos;année
            planche par planche, vous notez semis et récoltes sur votre téléphone, et la liste du matin dit ce qui est à semer, à
            planter et à récolter.
          </p>
          <p>
            Si vous avez aussi des arbres ou des bêtes, ils se suivent au même endroit. Les ventes et les factures aussi.
          </p>
        </>
      }
      screenshot={{ src: "/screenshots/vitrine-planification-bureau.webp", alt: "Plan de culture de la ferme de démonstration dans Gleba, planche par planche sur l'année", caption: "Le plan de culture de la ferme de démonstration : 23 planches, 49 cultures dans l'année.", width: 1920, height: 1200 }}
      sections={[
        {
          titre: "Ce que vous y faites au fil de l'année",
          mise: "large",
          contenu: (
            <Tableau legende="Usage d'un logiciel de maraîchage au fil des saisons" colonnes={["Quand", "Votre travail", "Dans Gleba"]} lignes={SAISONS} />
          ),
        },
        {
          titre: "Gratuit, et ce qui ne l'est pas",
          chapeau: "Le suivi maraîcher est dans le carnet gratuit, sans limite de planches ni de durée. La météo et le conseil d'arrosage, affiché jusque sur le plan, demandent la formule Complet.",
          mise: "large",
          contenu: <Formules />,
        },
      ]}
      capabilitiesTitle="Ce que fait le logiciel"
      capabilities={[
        { title: "Un plan à l'échelle", description: <>Planches, tunnels et arbres se dessinent aux vraies dimensions. La <Link href="/plan-3d" className={LIEN}>vue en 3D</Link> montre la ferme à n&apos;importe quelle date.</> },
        { title: "Plus de 500 itinéraires techniques", description: <>Les dates de mise en place et de récolte viennent de l&apos;INRAE. Les <Link href="/itineraire-technique-maraichage" className={LIEN}>itinéraires</Link> propres à Gleba ajoutent rangs et espacement. Vous ajustez le tout culture par culture.</> },
        { title: "Plants et semences calculés", description: "D'après la longueur, les rangs et l'espacement, moins ce qu'il vous reste en stock. La liste s'exporte pour la commande." },
        { title: "Travaux du jour", description: "Une liste triée par urgence, à cocher depuis le téléphone entre deux rangs." },
        { title: "Récoltes et stocks", description: "Une pesée entre en stock, puis en sort sur un bon de livraison, une facture ou une vente au marché." },
        { title: "Registre phytosanitaire", description: <>Il se remplit avec vos traitements et s&apos;exporte. Un <Link href="/registre-phytosanitaire" className={LIEN}>modèle gratuit</Link> existe aussi en Excel.</> },
      ]}
      workflowTitle="Commencer en une soirée"
      workflow={[
        { title: "Dessiner vos planches", description: "Sur la photo aérienne, ou en indiquant seulement leur longueur et leur largeur. Une planche se duplique." },
        { title: "Poser les premières cultures", description: "Choisissez l'espèce, la planche, l'itinéraire. Les dates se calent sur votre code postal." },
        { title: "Installer Gleba sur le téléphone", description: "Le lendemain matin, la liste du jour vous attend." },
      ]}
      limits="Il ne pilote pas de tracteur, n'importe pas la déclaration PAC et ne garantit pas vos rendements : les récoltes prévues partent d'un rendement par espèce, que vous pouvez corriger. Les séries échelonnées se créent une par une."
      appel={{ titre: "Préparez la saison qui vient", texte: "Le carnet est gratuit, sans carte bancaire. Vous pouvez exporter vos données et partir quand vous voulez." }}
      faqs={[
        { question: "Quel est le meilleur logiciel de maraîchage gratuit ?", answer: "Cela dépend de votre ferme. Gleba convient si vous avez plusieurs ateliers et voulez un outil libre. D'autres sont plus poussés sur la planification seule. Notre comparatif donne les prix et les limites de chacun, sources à l'appui." },
        { question: "Gleba convient-il à une installation en maraîchage ?", answer: "Oui. Vous pouvez dessiner la ferme et bâtir le plan de culture avant d'avoir planté quoi que ce soit, puis garder le même dossier une fois installé." },
        { question: "Fonctionne-t-il sur téléphone ?", answer: "Oui. Gleba s'ouvre dans le navigateur et s'installe sur l'écran d'accueil, sur Android comme sur iPhone. Il faut du réseau pour enregistrer." },
        { question: "Peut-on travailler à plusieurs ?", answer: "Oui. Le propriétaire de la ferme invite d'autres personnes par e-mail, choisit leur rôle (saisie, ou consultation en lecture seule) et, s'il le veut, les seuls modules qui leur sont ouverts." },
        { question: "Mes données m'appartiennent-elles ?", answer: "Oui. Vous pouvez les exporter à tout moment et supprimer votre compte. Le code de Gleba est public, sous licence AGPL-3.0." },
      ]}
    />
  );
}
