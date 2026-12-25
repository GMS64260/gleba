import type { Metadata } from "next";
import Link from "next/link";
import { BusinessLanding } from "@/components/seo/BusinessLanding";
import { LIEN, Prose, Tableau } from "@/components/seo/blocs";
import { CalendrierVerger } from "@/components/vitrine/CalendrierVerger";
import { ogBase } from "@/lib/seo/og";
import { ARBRES_CALENDRIER } from "@/lib/vitrine/calendrier-verger";

export const metadata: Metadata = {
  title: "Logiciel de verger et calendrier de taille",
  description: "Quand tailler et récolter 18 fruitiers, quels pommiers se pollinisent, et un logiciel gratuit pour suivre votre verger arbre par arbre.",
  alternates: { canonical: "https://gleba.fr/logiciel-verger" },
  openGraph: { ...ogBase, title: "Logiciel de verger gratuit et calendrier de taille", description: "Le suivi du verger arbre par arbre, et le calendrier de taille et de récolte de 18 fruitiers.", url: "https://gleba.fr/logiciel-verger", type: "article" },
};

/** Verger de la ferme de démonstration (`prisma/demo/verger.ts`), regroupé par variété. */
const VERGER = [
  ["Reine des Reinettes", "2", "MM106", "Gobelet", "Semaines 35 et 37"],
  ["Golden Delicious", "1", "MM106", "Axe central", "Semaines 39 et 41"],
  ["Belle de Boskoop", "2", "MM106", "Gobelet", "Semaines 41 et 43"],
  ["Poire Williams", "2", "Cognassier BA29", "Axe central", "Semaines 33 et 34"],
  ["Poire Conférence", "1", "Cognassier BA29", "Axe central", "Semaines 39 et 41"],
  ["Mirabelle de Nancy", "2", "Saint-Julien A", "Gobelet", "Semaines 33 et 34"],
  ["Reine-Claude dorée", "1", "Saint-Julien A", "Gobelet", "Semaines 31 et 32"],
  ["Cerise Burlat", "1", "Sainte-Lucie 64", "Gobelet", "Semaines 22 et 23"],
  ["Cerise Napoléon", "1", "Sainte-Lucie 64", "Gobelet", "Semaine 25"],
  ["Figue Brown Turkey", "1", "Non noté", "Libre", "Semaines 30, 33 et 36"],
  ["Noix Franquette", "2", "Non noté", "Libre", "Semaines 40 et 41"],
].map((cellules) => ({ cle: cellules[0], cellules }));

export default function Page() {
  return (
    <BusinessLanding
      breadcrumb="Logiciel de verger"
      currentPath="/logiciel-verger"
      title="Logiciel de verger, arbre par arbre"
      introduction={
        <>
          <p>
            Un logiciel de verger garde la fiche de chaque arbre&nbsp;: variété, porte-greffe, année de plantation, tailles, traitements et
            récoltes. Vous savez ce qui reste à faire, et quels arbres donnent vraiment.
          </p>
          <p>
            Gleba le fait gratuitement, sur le plan de votre terrain. Et si vous cherchez seulement quand tailler, le calendrier de{" "}
            {ARBRES_CALENDRIER.length} fruitiers est juste en dessous.
          </p>
        </>
      }
      screenshot={{ src: "/screenshots/vitrine-arbres-bureau.webp", alt: "Inventaire des arbres du verger de démonstration dans Gleba : espèce, variété, porte-greffe, date de plantation et état", caption: "L'inventaire du verger de démonstration : seize arbres, leur porte-greffe, leur date de plantation et leur état.", width: 1920, height: 1200 }}
      sections={[
        {
          titre: "Quand tailler et récolter ses arbres fruitiers",
          chapeau: "Des périodes indicatives pour un climat tempéré. Une variété précoce peut devancer la barre : Burlat se cueille dès la fin mai, Reine des Reinettes dès la fin août. Avancez ces dates dans le Midi, retardez-les en altitude, et ne taillez jamais par temps de gel.",
          mise: "large",
          contenu: (
            <>
              <CalendrierVerger />
              <Prose className="mt-8">
                <p>
                  Les arbres à noyau (cerisier, prunier, pêcher, abricotier, amandier) se taillent après la récolte. En hiver, leurs
                  plaies cicatrisent mal et ouvrent la porte à la gommose et au chancre. Si vous notez une taille de cerisier ou de
                  prunier entre décembre et mars, Gleba vous avertit de ce risque.
                </p>
                <p>
                  Dans Gleba, le calendrier de vos espèces sort en PDF, au format A4, à accrocher au hangar. En métropole, avec la{" "}
                  <Link href="/tarifs">formule Complet</Link>, la page Météo donne aussi la date habituelle de la dernière gelée sur
                  votre parcelle, d&apos;après trente ans de données de Météo-France.
                </p>
              </Prose>
            </>
          ),
        },
        {
          titre: "Pourquoi un pommier seul donne peu de fruits",
          contenu: (
            <>
              <p>
                La plupart des pommiers ont besoin du pollen d&apos;une <strong>autre variété</strong> de pommier, qui fleurit{" "}
                <strong>en même temps</strong>. Deux arbres de la même variété ne comptent pas&nbsp;: ce sont des clones.
              </p>
              <p>
                Certaines variétés, dites triploïdes, ont en plus un pollen stérile&nbsp;: Belle de Boskoop, Jonagold, Reinette du Canada,
                Mutsu, Bramley. Elles donnent des pommes si on les aide, mais n&apos;aident aucun voisin.
              </p>
              <p>
                Dans notre verger de démonstration, la Reine des Reinettes et la Golden se pollinisent l&apos;une l&apos;autre, et
                s&apos;occupent des deux Boskoop. Retirez la Golden&nbsp;: la Reine des Reinettes se retrouve sans partenaire.
              </p>
            </>
          ),
        },
        {
          titre: "Exemple : l'inventaire d'un verger de seize arbres",
          chapeau: "Ce que contient la fiche de chaque arbre, résumé par variété.",
          mise: "large",
          contenu: (
            <Tableau
              legende="Inventaire du verger de démonstration"
              colonnes={["Variété", "Arbres", "Porte-greffe", "Conduite", "Cueillette"]}
              lignes={VERGER}
              note={<>Ferme fictive. Ces arbres se voient, en fleurs ou chargés de fruits, dans la <Link href="/plan-3d" className={LIEN}>ferme en 3D</Link>.</>}
            />
          ),
        },
      ]}
      capabilitiesTitle="Le suivi du verger dans Gleba"
      capabilities={[
        { title: "Une fiche par arbre", description: "Variété, porte-greffe, date de plantation, conduite, état, et ses récoltes avec leur total. Un bouton ouvre ses tailles et ses traitements." },
        { title: "Les arbres sur le plan", description: "Placez-les à la souris, ou marchez d'arbre en arbre : le téléphone relève leur position. Pour qu'ils se rangent seuls sur le plan, capturez d'abord la photo aérienne de la parcelle." },
        { title: "Un calendrier d'entretien", description: "Vingt-neuf espèces ont leur calendrier : tailles, apports, traitements préventifs et récoltes, selon le cas. À la création d'un arbre, Gleba inscrit ses travaux jusqu'à la fin de l'année. Vous supprimez ceux qui ne vous servent pas." },
        { title: "Pollinisation", description: "Pour chaque arbre, les partenaires compatibles déjà présents, selon la floraison et la ploïdie. Ceux qui n'en ont pas sont signalés." },
        { title: "Récoltes et transformation", description: "Kilos par arbre, mise en stock, puis jus, compotes ou confitures, jusqu'à la vente." },
        { title: "Santé et traitements", description: <>Observations datées sur l&apos;arbre. Les traitements rejoignent le <Link href="/registre-phytosanitaire" className={LIEN}>registre phytosanitaire</Link>.</> },
      ]}
      workflowTitle="Mettre son verger en ordre"
      workflow={[
        { title: "Relever les arbres", description: "Une tournée avec le téléphone suffit : nom, espèce, date de plantation même approximative, variété si vous la connaissez, position." },
        { title: "Laisser venir le calendrier", description: "Les tailles et les récoltes qui restent à faire dans l'année apparaissent, groupées quand le geste est le même pour plusieurs arbres. Chaque année, un bouton les recalcule, arbre par arbre." },
        { title: "Noter en passant", description: "Une taille faite, une branche cassée, vingt kilos cueillis. L'année suivante, tout est là." },
      ]}
      limits="Il ne mesure pas la distance entre un arbre et son pollinisateur, ne prédit pas la récolte et ne reconnaît pas une variété à votre place. Il ne gère ni palox ni station de conditionnement."
      appel={{ titre: "Commencez par vos trois plus vieux arbres", texte: "Donnez-leur un nom, une espèce, une date de plantation même approximative et une place sur le plan, puis notez la prochaine taille." }}
      faqs={[
        { question: "Quand tailler un pommier ?", answer: "De janvier à mars, hors période de gel, puis une taille en vert en juin et juillet pour aérer et éclaircir les fruits." },
        { question: "Pourquoi ne pas tailler un cerisier en hiver ?", answer: "Parce que ses plaies cicatrisent mal au froid. Une taille légère juste après la récolte, en juillet ou en août, limite la gommose et le chancre bactérien." },
        { question: "Combien d'années avant les premiers fruits ?", answer: "Dans le référentiel de Gleba : environ deux ans pour un figuier, trois pour un pommier, un prunier ou un pêcher, quatre pour un poirier ou un cerisier, six pour un noyer. Le porte-greffe et la taille du plant changent beaucoup ces durées." },
        { question: "Peut-on suivre chaque arbre séparément ?", answer: "Oui. Chaque arbre a sa fiche, avec ses caractéristiques, sa position, ses récoltes et un accès à ses opérations. Ses observations se lisent dans l'onglet Santé & Phyto." },
        { question: "Gleba convient-il à un verger professionnel ?", answer: "Oui pour un verger diversifié ou de petite surface. La page sur l'arboriculture détaille les travaux de l'année, les traitements, les lots et la vente." },
      ]}
    />
  );
}
