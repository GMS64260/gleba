import type { Metadata } from "next";
import Link from "next/link";
import { BusinessLanding } from "@/components/seo/BusinessLanding";
import { LIEN, Tableau } from "@/components/seo/blocs";
import { ogBase } from "@/lib/seo/og";

export const metadata: Metadata = {
  title: "Plan de ferme et gestion des parcelles agricoles",
  description: "Faire le plan de sa ferme à partir du cadastre et de la photo aérienne, puis suivre chaque planche : surface, sol, cultures, apports et historique.",
  alternates: { canonical: "https://gleba.fr/plan-de-ferme" },
  openGraph: { ...ogBase, title: "Plan de ferme et gestion parcellaire, gratuits", description: "Le cadastre, la photo aérienne, vos planches et vos arbres à l'échelle, et l'histoire de chaque planche.", url: "https://gleba.fr/plan-de-ferme", type: "article" },
};

const FONDS = [
  ["Photo aérienne de l'IGN", "Bâtiments, haies, arbres, traces de passage", "Dessiner planches, serres et verger à leur vraie place"],
  ["Cadastre", "Contours et numéros des parcelles", "Retrouver une parcelle, calculer sa surface"],
  ["Plan de l'IGN", "Chemins, cours d'eau, noms de lieux", "Se repérer et situer les accès"],
  ["OpenStreetMap", "Routes et bâtiments, dans le monde entier", "Travailler hors de France"],
  ["Votre propre photo", "Ce que vous avez photographié", "Un jardin sous les arbres, une photo de drone récente"],
].map((cellules) => ({ cle: cellules[0], cellules }));

export default function Page() {
  return (
    <BusinessLanding
      breadcrumb="Plan de ferme et parcelles"
      currentPath="/plan-de-ferme"
      title="Plan de ferme et gestion parcellaire"
      introduction={
        <>
          <p>
            Un plan de ferme montre vos parcelles, vos planches, vos serres et vos arbres à leur place et à leur taille. Gleba le
            dessine à partir du cadastre et de la photo aérienne, gratuitement et sans logiciel de cartographie.
          </p>
          <p>
            Le plan sert ensuite de carnet&nbsp;: chaque planche garde ses cultures, ses récoltes et ses apports, année après année, et
            chaque arbre ses travaux.
          </p>
        </>
      }
      screenshot={{ src: "/screenshots/vitrine-plan-bureau.webp", alt: "Plan de la ferme de démonstration dans Gleba : verger, serre, tunnel, mare, bâtiments et seize planches de plein champ", caption: "La ferme de démonstration sur un seul plan, à l'échelle : verger, serre, tunnel, mare, bâtiments, et ce qui pousse sur chaque planche.", width: 1920, height: 1200 }}
      sections={[
        {
          titre: "Sur quel fond dessiner le plan de sa ferme ?",
          chapeau: "Cinq fonds sont possibles. Les quatre premiers du tableau s'affichent sur la carte des parcelles. Sous les planches, le plan porte une image : la photo aérienne de la parcelle, déjà à l'échelle, ou la vôtre, calée sur deux repères dont vous connaissez la distance.",
          mise: "large",
          contenu: <Tableau legende="Fonds de carte disponibles pour un plan de ferme" colonnes={["Fond", "Ce qu'il montre", "À quoi il sert"]} lignes={FONDS} />,
        },
        {
          titre: "Gérer ses parcelles, pas seulement les dessiner",
          contenu: (
            <>
              <p>
                Une fois la parcelle posée, sa fiche donne la surface calculée sur le contour, l&apos;usage, le type de sol, vos
                notes, la liste des planches et les animaux qui y pâturent. Le reste se lit sur la fiche de chaque planche&nbsp;:
              </p>
              <ul>
                <li>les cultures de l&apos;année et celles des années passées&nbsp;;</li>
                <li>les récoltes et les fertilisations&nbsp;;</li>
                <li>une estimation du sol d&apos;après la position de la parcelle&nbsp;: texture, pH, carbone organique.</li>
              </ul>
              <p>
                C&apos;est aussi du plan que vient la localisation écrite au{" "}
                <Link href="/registre-phytosanitaire">registre phytosanitaire</Link>&nbsp;: planche, parcelle, commune et position GPS.
                La surface traitée se saisit. Le délai de retour des familles se calcule planche par planche, dans les{" "}
                <Link href="/rotation-cultures-maraichage">rotations</Link>.
              </p>
            </>
          ),
        },
        {
          titre: "Et la déclaration PAC ?",
          contenu: (
            <p>
              Elle se fait sur Télépac, et Gleba ne s&apos;y connecte pas. Il n&apos;importe pas non plus le registre parcellaire
              graphique. Si vous cherchez un outil de grandes cultures avec import des îlots et plan de fumure, un logiciel de
              coopérative ou de chambre d&apos;agriculture vous conviendra mieux. Gleba est à son aise sur les petites fermes, où la
              parcelle se découpe en planches.
            </p>
          ),
        },
      ]}
      capabilitiesTitle="Le plan dans Gleba"
      capabilities={[
        { title: "Recherche au cadastre", description: "Commune, section, numéro : la parcelle s'ajoute à la carte avec son contour." },
        { title: "Dessin au centimètre", description: "Longueur, largeur et angle se saisissent au clavier. Les déplacements suivent un pas de dix centimètres, et les copies s'alignent sur l'original." },
        { title: "Tous les ateliers", description: "Planches, arbres, serres, mares, haies, clôtures et bâtiments partagent le même plan." },
        { title: "Vue en 3D", description: <>Le plan se lève&nbsp;: les cultures et les arbres prennent leur volume, <Link href="/plan-3d" className={LIEN}>à la date que vous choisissez</Link>.</> },
        { title: "L'état du jour", description: "Sous le plan, l'accueil compte les planches à récolter du jour. Avec la formule Complet, le plan marque d'une goutte celles qui manquent d'eau et donne les litres à apporter, d'après le sol, la pluie et vos derniers arrosages. Touchez la planche pour noter l'arrosage." },
        { title: "Export en image", description: "Pour l'imprimer, l'afficher à la grange ou le joindre à un dossier d'installation." },
      ]}
      workflowTitle="Faire le plan de sa ferme"
      workflow={[
        { title: "Retrouver ses parcelles", description: "Cherchez-les au cadastre par commune, section et numéro, ou tracez leur contour vous-même." },
        { title: "Poser ce qui ne bouge pas", description: "Bâtiments, serres, point d'eau, chemins, grands arbres." },
        { title: "Dessiner les planches et les rangs", description: "Une planche, puis ses copies à intervalle régulier. Même chose pour les arbres." },
        { title: "S'en servir", description: "Posez une culture sur une planche : la surface, les plants et l'historique suivent." },
      ]}
      limits="Il ne lit ni le registre parcellaire graphique, ni les fichiers KML, GeoJSON ou Shapefile. Il ne gère pas les baux. Le cadastre est indicatif et ne remplace pas un bornage. Une planche mesure au plus 10 m sur 100 m, et celles d'un même plan se placent dans un carré de 200 m de côté. Le plan s'exporte en image, pas en PDF."
      appel={{ titre: "Retrouvez votre première parcelle", texte: "Commune, section et numéro suffisent pour la voir apparaître sur la carte." }}
      faqs={[
        { question: "Comment faire un plan de ferme gratuitement ?", answer: "Avec Gleba : créez un compte, cherchez vos parcelles au cadastre, puis dessinez planches, serres et arbres sur la photo aérienne. Sur la carte, ouvrez la parcelle et choisissez « Capturer le fond satellite » : la photo se place sous le plan, déjà à l'échelle. Le plan fait partie de la formule gratuite." },
        { question: "Le plan est-il à l'échelle ?", answer: "Oui. Les dimensions se saisissent en mètres et le fond aérien est géoréférencé. Les surfaces et le nombre de plants en découlent." },
        { question: "Où trouver le numéro cadastral de ma parcelle ?", answer: "Sur votre relevé de propriété, votre bail ou l'acte d'achat : commune, section (une ou deux lettres, souvent un nombre en Alsace et en Moselle) et numéro. Dans Gleba, recopiez-les comme ils sont écrits, par exemple A et 123 : les zéros s'ajoutent seuls. Si plusieurs communes portent le même nom, vous choisissez la vôtre. Le site cadastre.gouv.fr permet aussi de le chercher par adresse." },
        { question: "Gleba est-il un logiciel de gestion parcellaire ?", answer: "Oui pour une petite ferme : surfaces par parcelle, cultures, apports et historique par planche, travaux et traitements notés sur la planche ou sur l'arbre. Non pour les grandes cultures : pas d'import PAC, pas de plan de fumure réglementaire." },
        { question: "Peut-on voir la ferme en 3D ?", answer: "Oui. La vue 3D reprend le plan et montre cultures et arbres à la date choisie. Une ferme de démonstration est ouverte à tous." },
      ]}
    />
  );
}
