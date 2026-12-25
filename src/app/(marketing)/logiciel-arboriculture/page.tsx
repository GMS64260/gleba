import type { Metadata } from "next";
import Link from "next/link";
import { BusinessLanding } from "@/components/seo/BusinessLanding";
import { LIEN, Tableau } from "@/components/seo/blocs";
import { ogBase } from "@/lib/seo/og";

export const metadata: Metadata = {
  title: "Logiciel d'arboriculture : verger, lots, traitements",
  description: "Inventaire des arbres, travaux de l'année, traitements avec délai avant récolte, lots de fruits et ventes : un logiciel d'arboriculture libre et gratuit.",
  alternates: { canonical: "https://gleba.fr/logiciel-arboriculture" },
  openGraph: { ...ogBase, title: "Logiciel d'arboriculture libre et gratuit", description: "Inventaire des arbres, travaux, traitements, lots de fruits et ventes.", url: "https://gleba.fr/logiciel-arboriculture", type: "article" },
};

const CAMPAGNE = [
  ["Décembre à mars", "Plantation, puis taille d'hiver des arbres à pépins de janvier à mars", "Opérations groupées par geste, temps passé"],
  ["Mars à mai", "Floraison, surveillance de la tavelure, apports", "Observations par arbre, traitements avec numéro d'autorisation"],
  ["Juin et juillet", "Éclaircissage, taille en vert, premières cerises", "Lots de récolte, délai avant récolte contrôlé"],
  ["Août à octobre", "Cueillette, tri, mise en stock", "Kilos par arbre, lots numérotés, stock, bons de livraison"],
  ["Novembre", "Bilan de campagne, fumure", "Kilos comparés à l'année d'avant ; revenus et dépenses du verger avec la formule Complet"],
].map((cellules) => ({ cle: cellules[0], cellules }));

export default function Page() {
  return (
    <BusinessLanding
      breadcrumb="Logiciel d'arboriculture"
      currentPath="/logiciel-arboriculture"
      title="Logiciel d'arboriculture pour verger diversifié"
      introduction={
        <>
          <p>
            Gleba est un logiciel d&apos;arboriculture gratuit et libre. Il tient l&apos;inventaire de vos arbres, planifie les travaux
            de l&apos;année, enregistre les traitements et suit les fruits de la cueillette à la facture.
          </p>
          <p>
            Il vise les vergers diversifiés et la vente directe&nbsp;: dix variétés sur un hectare plutôt qu&apos;une seule sur quarante.
          </p>
        </>
      }
      screenshot={{ src: "/screenshots/vitrine-verger-bureau.webp", alt: "Calendrier d'entretien du verger dans Gleba : taille, traitement, fertilisation, récolte et greffe, mois par mois pour six espèces", caption: "Le calendrier d'entretien du verger de démonstration. Il s'ouvre sur les espèces que vous avez plantées ; un bouton montre les vingt-neuf du référentiel.", width: 1920, height: 1200 }}
      sections={[
        {
          titre: "Une campagne d'arboriculture, mois par mois",
          mise: "large",
          contenu: (
            <Tableau
              legende="Travaux d'une campagne d'arboriculture et suivi correspondant"
              colonnes={["Période", "Au verger", "Ce que Gleba garde"]}
              lignes={CAMPAGNE}
              note={<>Les périodes de taille et de récolte de 18 espèces sont sur la page <Link href="/logiciel-verger" className={LIEN}>logiciel de verger</Link>.</>}
            />
          ),
        },
        {
          titre: "Traitements : ce que le verger doit tracer",
          contenu: (
            <>
              <p>
                Un verger reçoit plus de traitements que la plupart des cultures, y compris en bio avec le cuivre et le soufre. Chaque
                passage se note avec sa date, le produit, son numéro d&apos;autorisation, la dose et la surface. Gleba y joint la
                culture, le lieu et la conduite en bio ou non, d&apos;après la fiche de l&apos;arbre et celle de sa parcelle.
              </p>
              <p>
                Gleba retient aussi le délai avant récolte. Si vous notez une cueillette trop tôt, il vous prévient et bloque la mise en
                vente du lot. Un compteur additionne le cuivre par parcelle, sur l&apos;année et sur sept ans.
              </p>
              <p>
                Pour les seules obligations, voyez le <Link href="/registre-phytosanitaire">modèle de registre phytosanitaire</Link>.
              </p>
            </>
          ),
        },
      ]}
      capabilitiesTitle="Ce que fait le logiciel"
      capabilities={[
        { title: "Inventaire des arbres", description: "Espèce, variété, porte-greffe, année, conduite, parcelle et position. Un filtre retrouve les fiches incomplètes : sans porte-greffe, sans position, sans parcelle. Un grand rang peut aussi s'inscrire par effectif, sans une fiche par arbre ; il n'a alors ni calendrier ni récoltes." },
        { title: "Travaux en lot", description: "La même taille sur quarante pommiers tient en une ligne et se valide en une fois. Elle reste inscrite sur chaque arbre." },
        { title: "Lots de fruits", description: "Chaque récolte se saisit pour un arbre et devient un lot numéroté, avec son poids, sa date et sa parcelle. Vous le retrouvez jusqu'à la vente." },
        { title: "Produits transformés", description: "Jus, compotes, confitures : la transformation retire les fruits du stock et y ajoute les bouteilles et les pots." },
        { title: "Projet de plantation", description: "L'assistant Plantation, un formulaire en cinq étapes sans IA, pose les questions utiles : projet, terrain, essences et densité, calendrier, budget. Un catalogue recense des aides à la plantation." },
        { title: "Comptes du verger", description: <>Revenus, dépenses, marge et kilos du verger sur l&apos;année, à côté du maraîchage et de l&apos;élevage, avec la <Link href="/tarifs" className={LIEN}>formule Complet</Link>.</> },
      ]}
      workflowTitle="De l'arbre à la facture"
      workflow={[
        { title: "Décrire le verger", description: "Créez un arbre et dupliquez-le, jusqu'à dix copies à la fois. Les positions GPS se relèvent en marchant. Des étiquettes à QR code s'impriment sur une planche A4, six par page : au pied de l'arbre, le téléphone ouvre sa fiche." },
        { title: "Conduire la campagne", description: "Tailles, éclaircissage, traitements et observations s'inscrivent au fil des semaines." },
        { title: "Cueillir et vendre", description: "Le lot pesé entre en stock, puis en sort sur un bon de livraison ou une facture. Avec la formule Complet, vos fruits se vendent aussi dans votre boutique en ligne : une commande livrée les sort du stock, les plus anciens d'abord." },
      ]}
      limits="Il ne gère ni palox, ni calibrage, ni station de conditionnement, ni paie des saisonniers. La récolte se saisit arbre par arbre, pas au rang. Il ne modélise pas les risques de tavelure ou de carpocapse."
      appel={{ titre: "Mettez votre verger au clair avant l'hiver", texte: "Créez un arbre, dupliquez-le : chaque copie reçoit ses travaux jusqu'à la fin de l'année. En janvier, un bouton les recalcule, arbre par arbre." }}
      faqs={[
        { question: "Gleba peut-il faire l'inventaire des arbres d'un verger ?", answer: "Oui. Chaque arbre a sa fiche et sa position. Pour aller vite, dupliquez un arbre, puis situez les copies en marchant, avec le relevé GPS en série." },
        { question: "Le logiciel gère-t-il les délais avant récolte ?", answer: "Oui. Le délai saisi sur un traitement est comparé à la date de cueillette. Trop tôt, le lot est signalé et ne peut pas être mis en vente." },
        { question: "Peut-on suivre les porte-greffes ?", answer: "Oui. Un référentiel est fourni, vous le complétez, et chaque arbre indique le sien." },
        { question: "Convient-il à une station fruitière ?", answer: "Non. Il ne gère ni palox, ni calibrage, ni expéditions en volume." },
      ]}
    />
  );
}
