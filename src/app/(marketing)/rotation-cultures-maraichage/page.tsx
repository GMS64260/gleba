import type { Metadata } from "next";
import Link from "next/link";
import { BusinessLanding } from "@/components/seo/BusinessLanding";
import { LIEN, Prose, Tableau } from "@/components/seo/blocs";
import { ogBase } from "@/lib/seo/og";

export const metadata: Metadata = {
  title: "Rotation des cultures : tableau par famille",
  description: "Combien d'années avant de remettre des tomates, des choux ou des carottes sur une planche : le tableau par famille et un exemple de rotation sur quatre ans.",
  alternates: { canonical: "https://gleba.fr/rotation-cultures-maraichage" },
  openGraph: { ...ogBase, title: "Rotation des cultures en maraîchage : délais par famille", description: "Le délai de retour de chaque famille et un exemple sur quatre ans.", url: "https://gleba.fr/rotation-cultures-maraichage", type: "article" },
};

const DRIAAF = "https://driaaf.ile-de-france.agriculture.gouv.fr/IMG/pdf/bsv_maraichage2026-03.pdf";
const AGROBIO = "https://www.agrobio-bretagne.org/wp-content/uploads/2017/07/FICHE_ROTATION_MARAICHAGE_BD.pdf";

/** Délais : table des familles du référentiel de Gleba. Dernière colonne : bulletin de la DRIAAF Île-de-France, n° 3 de 2026. */
const FAMILLES = [
  ["Solanacées", "Tomate, pomme de terre, poivron, aubergine, piment", "4 ans", "4 à 5 ans pour la pomme de terre"],
  ["Alliacées", "Ail, oignon, échalote, poireau, ciboulette", "4 ans", "5 ans pour l'oignon et le poireau"],
  ["Apiacées", "Carotte, céleri, fenouil, panais, persil", "4 ans", ""],
  ["Brassicacées", "Choux, navet, radis, roquette, rutabaga", "3 ans", "3 ans au moins pour le chou, 10 ans après une hernie"],
  ["Cucurbitacées", "Courge, courgette, concombre, melon", "3 ans", ""],
  ["Fabacées", "Haricot, pois, fève", "3 ans", ""],
  ["Astéracées", "Laitue, chicorée, artichaut, topinambour", "3 ans", "3 ans pour la salade"],
  ["Amaranthacées", "Betterave, épinard, blette", "3 ans", ""],
  ["Valérianacées", "Mâche", "3 ans", ""],
  ["Poacées", "Maïs doux, avoine et seigle en engrais vert", "4 ans", ""],
].map(([famille, legumes, gleba, publie]) => ({ cle: famille, cellules: [famille, legumes, gleba, publie || "Non précisé"] }));

const GOURMANDS = "Courges, poireaux, choux, avec fumure";
const RACINES = "Pomme de terre, carotte, betterave, épinard, salade";
const SOBRES = "Radis, navet, ail, oignon, pois, haricot";
const REPOS = "Engrais vert toute l'année";
const QUATRE_ANS = [
  ["Année 1", GOURMANDS, RACINES, SOBRES, REPOS],
  ["Année 2", RACINES, SOBRES, REPOS, GOURMANDS],
  ["Année 3", SOBRES, REPOS, GOURMANDS, RACINES],
  ["Année 4", REPOS, GOURMANDS, RACINES, SOBRES],
].map((cellules) => ({ cle: cellules[0], cellules }));

export default function Page() {
  return (
    <BusinessLanding
      breadcrumb="Rotation des cultures"
      currentPath="/rotation-cultures-maraichage"
      title="Rotation des cultures en maraîchage"
      introduction={
        <>
          <p>
            La rotation des cultures, c&apos;est attendre trois à cinq ans avant de remettre la même famille de légumes sur une
            planche. On compte par famille, pas par légume&nbsp;: après des tomates, les pommes de terre et les poivrons attendent aussi.
          </p>
          <p>Voici le délai de chaque famille, un exemple complet sur quatre ans et la façon de le tenir sans se perdre.</p>
        </>
      }
      sections={[
        {
          titre: "Combien d'années attendre, famille par famille",
          mise: "large",
          contenu: (
            <Tableau
              legende="Délai de retour des familles de légumes sur une même planche"
              colonnes={["Famille", "Légumes", "Délai dans Gleba", "Délai conseillé par la DRIAAF"]}
              lignes={FAMILLES}
              note={
                <>
                  Troisième colonne&nbsp;: valeurs par défaut du référentiel de Gleba. Quatrième colonne&nbsp;:{" "}
                  <a href={DRIAAF} className={LIEN}>bulletin maraîchage de la DRIAAF Île-de-France, mars 2026</a>. En cas de maladie du sol
                  avérée, suivez toujours le délai le plus long.
                </>
              }
            />
          ),
        },
        {
          titre: "Un exemple de rotation sur quatre ans",
          chapeau: "Le jardin est coupé en quatre parts à peu près égales. Chaque année, chaque groupe de légumes passe dans la part voisine.",
          mise: "large",
          contenu: (
            <>
              <Tableau
                legende="Exemple de rotation sur quatre ans et quatre parcelles"
                colonnes={["Année", "Part 1", "Part 2", "Part 3", "Part 4"]}
                lignes={QUATRE_ANS}
                note={
                  <>
                    D&apos;après la <a href={AGROBIO} className={LIEN}>fiche «&nbsp;La rotation des cultures en maraîchage&nbsp;» d&apos;Agrobio Bretagne</a>,
                    liste de légumes abrégée.
                  </>
                }
              />
              <Prose className="mt-9">
                <p>
                  Ce découpage suit d&apos;abord la fumure&nbsp;: les légumes gourmands reçoivent le compost, les suivants profitent de ce qui
                  reste, et l&apos;engrais vert remet le sol en état. Il a une faiblesse. Le poireau et l&apos;oignon sont de la même
                  famille, le chou et le navet aussi, et ils se retrouvent à deux ans d&apos;écart.
                </p>
                <p>
                  Si votre terrain a connu la hernie du chou, ne remettez ni chou, ni navet, ni radis au même endroit avant dix ans&nbsp;:
                  une cinquième part n&apos;y suffit pas. Après une pourriture blanche de l&apos;ail, gardez ail, oignons et poireaux
                  hors de la part touchée et demandez un avis technique.
                </p>
              </Prose>
            </>
          ),
        },
        {
          titre: "Quand la place manque",
          contenu: (
            <>
              <p>
                Sous un tunnel, l&apos;été se partage entre tomates, poivrons et aubergines d&apos;un côté, concombres, courgettes et
                melons de l&apos;autre. Deux familles seulement&nbsp;: alternez-les d&apos;une année à l&apos;autre, et placez entre elles une
                salade, de la mâche ou un engrais vert d&apos;hiver.
              </p>
              <p>
                Sur un petit jardin, déplacez au moins les Solanacées et les choux. Changer de planche ne suffit pas si l&apos;eau
                ruisselle de l&apos;une à l&apos;autre ou si la terre voyage avec les outils&nbsp;: nettoyez-les en cas de maladie.
              </p>
              <p>
                Les engrais verts comptent aussi. Une moutarde est une Brassicacée&nbsp;: ne la semez pas juste avant ou juste après des choux. La phacélie
                n&apos;est parente d&apos;aucun légume courant&nbsp;: elle se glisse partout.
              </p>
            </>
          ),
        },
      ]}
      capabilitiesTitle="Les rotations dans Gleba"
      capabilities={[
        { title: "La mémoire de chaque planche", description: "Toutes les cultures passées restent attachées à leur planche, avec leurs dates et leur famille. Vous n'avez rien à recopier d'une année sur l'autre : Gleba relit les dix dernières années pour vous conseiller." },
        { title: "Familles à éviter cette année", description: "La fiche d'une planche liste les familles encore bloquées et l'année de leur retour possible." },
        { title: "Familles conseillées", description: "La même fiche propose les familles qui conviennent, selon les cultures précédentes et l'azote estimé dans le sol." },
        { title: "Un modèle de rotation à appliquer", description: "Choisissez un des cycles fournis, de trois ou quatre ans, avec un itinéraire par année, et rattachez-le à autant de planches que vous voulez. Un autre cycle s'ajoute au catalogue commun sur demande." },
        { title: "Un avertissement au bon moment", description: "Si une nouvelle culture ne suit pas la rotation de la planche, Gleba le dit avant d'enregistrer. Vous confirmez ou vous changez." },
        { title: "Les cultures de l'année en une fois", description: <>À partir des rotations, créez les cultures de la saison par lot dans le <Link href="/planification-maraichage" className={LIEN}>plan de culture</Link>.</> },
      ]}
      screenshot={{ src: "/screenshots/vitrine-rotations-bureau.webp", alt: "Liste des rotations du catalogue dans Gleba, avec leur durée et leurs cultures", caption: "Les rotations du catalogue, et le nombre de planches de la ferme de démonstration qui suivent chacune.", width: 1920, height: 1200 }}
      workflowTitle="Mettre une rotation en place"
      workflow={[
        { title: "Noter ce qui a poussé", description: "Saisissez les cultures des trois dernières années, même de mémoire. Sans ce passé, Gleba ne signale aucune famille à éviter." },
        { title: "Regrouper les planches", description: "Faites des groupes de surface proche. Les abris forment un groupe à part." },
        { title: "Choisir le cycle", description: "Donnez à chaque groupe de planches un cycle du catalogue. Apportez le compost l'année des légumes gourmands." },
        { title: "Suivre ou corriger", description: "Chaque saison, Gleba compare ce que vous plantez à ce qui était prévu." },
      ]}
      limits="Il ne choisit pas la rotation à votre place et ne connaît pas les maladies de votre sol. Les délais sont des repères : une parcelle atteinte de hernie ou de fusariose demande un avis technique."
      appel={{ titre: "Retrouvez ce qui poussait là il y a trois ans", texte: "Entrez vos planches et vos dernières cultures : Gleba vous dit quelles familles peuvent revenir." }}
      faqs={[
        { question: "Combien d'années faut-il attendre avant de replanter des tomates au même endroit ?", answer: "Quatre ans dans le référentiel de Gleba, pour toute la famille des Solanacées : tomate, pomme de terre, poivron, aubergine et piment." },
        { question: "Que planter après des tomates ?", answer: "Un légume d'une autre famille : mâche ou épinard pour l'hiver, puis haricots, carottes ou salades l'année suivante. Évitez pommes de terre, poivrons et aubergines." },
        { question: "Que planter après des pommes de terre ?", answer: "Des poireaux, des choux d'automne ou un engrais vert la même année ; des haricots, des carottes ou des salades la suivante. La pomme de terre elle-même revient au bout de quatre à cinq ans." },
        { question: "Peut-on faire une rotation sur trois ans ?", answer: "Oui pour les courges, les choux, les légumineuses et les salades. Pour les Solanacées, les Alliacées et les Apiacées, quatre ans sont préférables." },
        { question: "La rotation est-elle obligatoire en agriculture biologique ?", answer: "Oui en plein champ : le règlement européen demande une rotation sur plusieurs années, avec des légumineuses. Sous serre, il demande des engrais verts et de la diversité végétale ; sa révision, adoptée en décembre 2026, y ajoute la rotation. Votre organisme certificateur vous dira ce qu'il contrôle." },
        { question: "Peut-on appliquer la même rotation à plusieurs planches ?", answer: "Oui. Dans Gleba, vous choisissez une rotation du catalogue et vous la rattachez à toutes les planches qui la suivent." },
      ]}
    />
  );
}
