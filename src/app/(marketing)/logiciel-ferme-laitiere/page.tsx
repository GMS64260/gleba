import type { Metadata } from "next";
import Link from "next/link";
import { BusinessLanding } from "@/components/seo/BusinessLanding";
import { Tableau } from "@/components/seo/blocs";
import { ogBase } from "@/lib/seo/og";

export const metadata: Metadata = {
  title: "Logiciel de gestion pour petite ferme laitière",
  description: "Traites, lait écarté, livraisons, lots de fromage, cave et coût du litre : un logiciel libre et gratuit pour les petites fermes laitières et fromagères.",
  alternates: { canonical: "https://gleba.fr/logiciel-ferme-laitiere" },
  openGraph: {
    ...ogBase,
    title: "Logiciel de gestion pour petite ferme laitière et fromagère — Gleba",
    description: "De la traite au fromage vendu : collectes, délais d'attente, cave et coût du litre.",
    url: "https://gleba.fr/logiciel-ferme-laitiere",
    type: "article",
  },
};

const COUT = [
  ["Lait collecté dans le mois", "3 000 L"],
  ["Lait écarté pendant un traitement", "120 L"],
  ["Lait valorisable", "2 880 L"],
  ["Aliments distribués au troupeau laitier", "864 €"],
  ["Soins et produits vétérinaires", "144 €"],
  ["Coût du litre valorisable", "(864 + 144) ÷ 2 880 = 0,35 €"],
].map(([poste, valeur]) => ({ cle: poste, cellules: [poste, valeur] }));

export default function Page() {
  return (
    <BusinessLanding
      breadcrumb="Ferme laitière et fromagère"
      currentPath="/logiciel-ferme-laitiere"
      title="Logiciel de gestion pour petite ferme laitière"
      introduction={
        <>
          <p>
            Dans une petite ferme laitière, Gleba suit le lait de la traite au fromage vendu&nbsp;: collectes matin et soir,
            lait écarté pendant un traitement, livraisons à la laiterie, lots de fabrication, cave d&apos;affinage et coût
            du litre. Vaches, chèvres ou brebis.
          </p>
          <p>
            Il s&apos;adresse aux fermes qui traient de quelques bêtes à quelques dizaines et transforment tout ou partie
            de leur lait. Le carnet est gratuit. La ferme de démonstration montre une année de traites et de fromages&nbsp;;
            elle se visite sans compte.
          </p>
        </>
      }
      screenshot={{ src: "/screenshots/vitrine-elevage-lait-bureau.webp", alt: "Registre de fabrication de fromages dans Gleba : numéro de lot, litres de lait, nombre de pièces et date limite", caption: "La fromagerie de la ferme de démonstration : chaque lot garde ses litres de lait, son nombre de pièces et sa date limite.", width: 1920, height: 1200 }}
      sections={[
        {
          titre: "La traite, notée en quelques secondes",
          contenu: (
            <>
              <p>
                Un écran de sept jours, une case le matin, une case le soir. Vous saisissez la quantité pour un lot, ou
                pour chaque animal les jours de contrôle. Quand rien n&apos;a changé, le bouton{" "}
                <strong>Idem hier</strong> recopie la veille.
              </p>
              <p>
                Les analyses de la laiterie ou du laboratoire se rangent avec le lait&nbsp;: cellules, matière grasse, matière
                protéique, germes. À partir des traites notées par animal, Gleba donne la production de chaque bête, sa
                moyenne par jour et son total de lactation à 305 jours.
              </p>
            </>
          ),
        },
        {
          titre: "Le lait d'un animal traité ne passe pas en fromagerie",
          contenu: (
            <>
              <p>
                Vous enregistrez un antibiotique ou un vermifuge avec son délai d&apos;attente. Jusqu&apos;à la fin de ce
                délai, les traites de l&apos;animal sont marquées comme écartées, et l&apos;application refuse de les mettre
                dans un lot de fromage. Si vous notez la traite par lot, sortez l&apos;animal du lot pendant ce temps&nbsp;:
                sinon, le lait de tout le lot est écarté.
              </p>
              <p>
                Le soin est saisi après coup&nbsp;? Gleba cherche les fromages déjà fabriqués avec ce lait et vous les
                signale, avec ce qui en est déjà sorti.
              </p>
            </>
          ),
        },
        {
          titre: "Combien coûte votre litre de lait ?",
          chapeau: "Gleba additionne l'aliment et les soins du troupeau laitier, puis divise par le lait que vous pouvez vraiment vendre ou transformer. Un exemple chiffré :",
          mise: "large",
          contenu: (
            <Tableau
              legende="Exemple de calcul du coût du litre de lait"
              serre
              colonnes={["Poste du mois", "Valeur"]}
              lignes={COUT}
              note={
                <>
                  Exemple inventé, sur un mois, pour montrer le calcul. Gleba, lui, compte par année civile. Le lait écarté
                  ne compte pas dans le diviseur&nbsp;: il a coûté, mais ne rapporte rien. Ce coût ne comprend ni votre travail,
                  ni les bâtiments, ni le matériel. Gleba affiche aussi la marge sur coût alimentaire, le rendement
                  fromager et le coût du kilo de fromage.
                </>
              }
            />
          ),
        },
        {
          titre: "La cave et l'étiquette",
          contenu: (
            <>
              <p>
                Un lot de fabrication reprend les collectes utilisées. Vous notez le type, le nombre de pièces, le poids,
                les ingrédients et la date limite. L&apos;étiquette du lot sort en PDF, avec le lait écrit en majuscules.
                Les autres allergènes s&apos;impriment tels que vous les saisissez.
              </p>
              <p>
                La cave montre ce qui reste, ce qui arrive à échéance et ce qui est sorti&nbsp;: vendu, donné, perdu. Si vous
                vendez en ligne avec la formule Complet, la boutique puise dans ce même stock.
              </p>
              <p>
                Pour le troupeau lui-même (mises-bas, tarissement, rations), voyez les pages{" "}
                <Link href="/logiciel-elevage-caprin">élevage caprin</Link> et{" "}
                <Link href="/logiciel-elevage-ovin">élevage ovin</Link>.
              </p>
            </>
          ),
        },
      ]}
      capabilitiesTitle="Les écrans du lait"
      capabilities={[
        { title: "Collectes", description: "Matin et soir, par lot ou par animal, avec le lait écarté à part." },
        { title: "Livraisons", description: "Litres enlevés, taux, cellules et germes de chaque tournée du camion." },
        { title: "Paie du lait", description: "Prix de base, primes et pénalités, pour rapprocher la paie de vos litres livrés." },
        { title: "Tarissement", description: "La date se calcule 60 jours avant la mise-bas. Elle entre dans l'agenda quand la gestation est confirmée." },
        { title: "Rations", description: "La ration d'une bête comparée à ses besoins, selon son poids, son lait et sa gestation, avec son coût par jour." },
        { title: "Traçabilité", description: "D'un fromage, retrouver les traites. D'une traite, retrouver le lot de fromage." },
      ]}
      workflowTitle="Commencer en une matinée"
      workflow={[
        { title: "Créer les animaux et le lot de traite", description: "Les animaux, à la main ou par un fichier CSV : numéro, nom, race, date de naissance. Cochez ensuite ceux que vous trayez ensemble pour composer le lot." },
        { title: "Noter les traites d'aujourd'hui", description: "Une quantité le matin, une le soir. Demain, le bouton Idem hier recopiera ces chiffres." },
        { title: "Ouvrir un premier lot de fromage", description: "Cochez les collectes utilisées : le lien entre le lait et le fromage est fait." },
      ]}
      limits="Il ne se connecte ni à un robot de traite, ni à la laiterie, ni au contrôle laitier. Il ne suit pas les soins d'affinage (retournements, température) et n'imprime pas de code-barres. Pour un grand troupeau avec robot, un logiciel d'équipementier sera plus adapté."
      appel={{ titre: "Notez une semaine de traites", texte: "Au bout de sept jours, vous aurez le lait disponible pour vos fromages, et la production de chaque bête si vous notez les traites animal par animal." }}
      faqs={[
        { question: "Existe-t-il un logiciel de gestion laitière gratuit ?", answer: "Oui. Le carnet d'élevage de Gleba est gratuit, sans période d'essai. Il comprend les traites, les lots de fromage, les soins et les registres. La formule Complet ajoute la vente en ligne et la gestion financière." },
        { question: "Gleba convient-il à un troupeau de vaches laitières ?", answer: "Oui pour un petit troupeau suivi à la main : traites, soins, vêlages, tarissement, livraisons et coût du litre. Il ne se connecte pas aux robots, aux colliers ni au contrôle laitier." },
        { question: "Comment calculer le coût du litre de lait ?", answer: "Additionnez l'aliment et les soins du troupeau laitier sur la période, puis divisez par les litres valorisables, c'est-à-dire la collecte moins le lait écarté. Avec 1 008 € et 2 880 litres, le coût est de 0,35 € par litre, hors travail et bâtiments." },
        { question: "Peut-on suivre les cellules et les taux ?", answer: "Oui, à la main : les analyses se rattachent aux collectes et aux livraisons. Par bête ou par lot, Gleba affiche les derniers taux, ainsi que la dernière numération cellulaire, sa moyenne et sa tendance." },
        { question: "Le logiciel édite-t-il les étiquettes des fromages ?", answer: "Il produit une étiquette PDF par lot, avec les ingrédients, les allergènes et la date limite que vous avez saisis. À vous de vérifier qu'elle convient à votre circuit de vente." },
      ]}
    />
  );
}
