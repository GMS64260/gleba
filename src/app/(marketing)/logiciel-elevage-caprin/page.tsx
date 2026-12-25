import type { Metadata } from "next";
import Link from "next/link";
import { BusinessLanding } from "@/components/seo/BusinessLanding";
import { LIEN } from "@/components/seo/blocs";
import { ogBase } from "@/lib/seo/og";

export const metadata: Metadata = {
  title: "Logiciel d'élevage caprin : chèvres, lait, fromages",
  description: "Chèvres, boucs, mises-bas, traites, délais d'attente, lots de fromage et registre d'élevage : un logiciel caprin libre et gratuit, pensé pour la ferme.",
  alternates: { canonical: "https://gleba.fr/logiciel-elevage-caprin" },
  openGraph: { ...ogBase, title: "Logiciel de gestion d'élevage caprin — Gleba", description: "Chèvres, mises-bas, traites, soins, fromages et registre d'élevage.", url: "https://gleba.fr/logiciel-elevage-caprin", type: "article" },
};

export default function Page() {
  return (
    <BusinessLanding
      breadcrumb="Élevage caprin"
      currentPath="/logiciel-elevage-caprin"
      title="Logiciel d'élevage caprin, de la chèvre au fromage"
      introduction={
        <>
          <p>
            Gleba suit chaque chèvre, chaque mise-bas et chaque traite, puis relie le lait au lot de fromage qu&apos;il a
            servi à fabriquer. Quand une chèvre est traitée, son lait reste écarté jusqu&apos;à la fin du délai
            d&apos;attente.
          </p>
          <p>La ferme de démonstration a justement une chèvrerie d&apos;Alpines avec fromagerie. Ses données sont fictives, mais l&apos;année est complète.</p>
        </>
      }
      screenshot={{ src: "/screenshots/vitrine-elevage-caprin-bureau.webp", alt: "Suivi des saillies de chèvres Alpines dans Gleba, avec la date de mise bas attendue et le tarissement", caption: "Les saillies des Alpines de la ferme de démonstration. Gleba calcule la date de mise bas et rappelle les tarissements des quatorze jours à venir.", width: 1920, height: 1200 }}
      sections={[
        {
          titre: "Une traite, trois informations",
          contenu: (
            <>
              <p>
                Matin ou soir, la quantité, le lot ou la chèvre. Le bouton <strong>Idem hier</strong> reprend la saisie de
                la veille quand rien n&apos;a changé. Les analyses (cellules, matière grasse, matière protéique) se
                rattachent à la collecte.
              </p>
              <p>
                À partir de là, Gleba tient le bilan du lait et met de côté celui qui ne doit pas partir en fromagerie.
                Les traites notées chèvre par chèvre donnent aussi la production de chacune, par lactation.
              </p>
              <p>
                La cave, l&apos;étiquette et le coût du litre sont décrits sur la page{" "}
                <Link href="/logiciel-ferme-laitiere">ferme laitière et fromagère</Link>.
              </p>
            </>
          ),
        },
        {
          titre: "De la mise à la reproduction au chevreau",
          contenu: (
            <>
              <p>
                Saillie notée, le terme s&apos;affiche à 150 jours et le tarissement 60 jours avant. Le diagnostic de
                gestation est rappelé à 35 jours. À la mise-bas, chaque chevreau est décrit&nbsp;: sexe, poids, boucle, mode
                d&apos;élevage.
              </p>
              <p>
                Si la chèvre et le bouc ont un ancêtre commun sur trois générations, l&apos;application le signale avant.
                Pensez à choisir le père sur chaque fiche&nbsp;: l&apos;alerte s&apos;appuie dessus.
              </p>
            </>
          ),
        },
      ]}
      capabilitiesTitle="Au quotidien"
      capabilities={[
        { title: "Chèvres, boucs et lots", description: "Recherche par boucle ou par nom, lots de traite, de taries, de chevrettes." },
        { title: "Traitements", description: "Chaque injection d'un protocole se coche séparément, et les délais lait et viande se recalculent à chaque fois." },
        { title: "Rations", description: "Foin, luzerne, granulés : Gleba compare la ration aux besoins de la chèvre, selon son poids, son lait et sa gestation." },
        { title: "Lots de fromage", description: "Numéro, type, lait utilisé, pièces, poids, date limite et étiquette PDF." },
        { title: "Pâturage", description: "Qui est dans quelle parcelle, depuis combien de jours, et quel repos pour les autres." },
        { title: "Registres", description: <>Registre d&apos;élevage, registre sanitaire, carnet de saillies et inventaire en PDF. Le détail est sur la page <Link href="/registre-elevage" className={LIEN}>registre d&apos;élevage</Link>.</> },
      ]}
      workflowTitle="Mettre ses chèvres dans Gleba"
      workflow={[
        { title: "Créer ou importer les chèvres", description: "Un fichier CSV reprend boucles, noms, races et naissances. Les parents se choisissent ensuite sur chaque fiche." },
        { title: "Noter les traites", description: "Par lot pour aller vite, par chèvre les jours de contrôle. Pendant un délai d'attente, sortez la chèvre du lot de traite : sinon, le lait de tout le lot est écarté." },
        { title: "Relier le lait au fromage", description: "À la fabrication, cochez les collectes utilisées : la traçabilité du lot est faite." },
      ]}
      limits="Il ne se connecte ni à une machine à traire, ni au contrôle laitier. Il ne suit pas les soins d'affinage et n'envoie aucune déclaration."
      appel={{ titre: "Regardez une année de chèvrerie", texte: "La ferme de démonstration contient les traites, les mises-bas et les fromages d'un troupeau d'Alpines. Aucun compte à créer pour la visiter." }}
      faqs={[
        { question: "Quel logiciel pour une petite chèvrerie fromagère ?", answer: "Gleba réunit le troupeau, les traites, les délais d'attente, les lots de fromage et les registres. Il vise les fermes de quelques dizaines de chèvres qui transforment et vendent elles-mêmes." },
        { question: "Combien de temps dure la gestation d'une chèvre ?", answer: "Environ cinq mois. Gleba compte 150 jours à partir de la saillie et prévoit le tarissement 60 jours avant la mise-bas." },
        { question: "Comment le lait d'une chèvre traitée est-il écarté ?", answer: "Le délai se calcule à partir des injections faites et du produit saisi. Pendant cette période, les collectes de l'animal sont marquées comme lait écarté, et Gleba refuse de les mettre dans un lot de fromage." },
        { question: "Quelles races caprines sont proposées ?", answer: "Alpine, Saanen, Poitevine, Rove et Provençale. Vous pouvez ajouter la vôtre." },
        { question: "Le logiciel est-il gratuit ?", answer: "Oui pour le carnet : troupeau, traites, fromages, soins et registres. La vente en ligne et la gestion financière font partie de la formule Complet." },
      ]}
    />
  );
}
