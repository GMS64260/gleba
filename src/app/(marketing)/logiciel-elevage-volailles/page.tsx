import type { Metadata } from "next";
import Link from "next/link";
import { BusinessLanding } from "@/components/seo/BusinessLanding";
import { LIEN, Tableau } from "@/components/seo/blocs";
import { ogBase } from "@/lib/seo/og";

export const metadata: Metadata = {
  title: "Logiciel de gestion d'élevage de volailles",
  description: "Ponte, aliments, soins et abattage, lot par lot : un logiciel avicole libre pour petits ateliers, qui calcule le taux de ponte et le coût de l'œuf.",
  alternates: { canonical: "https://gleba.fr/logiciel-elevage-volailles" },
  openGraph: { ...ogBase, title: "Logiciel de gestion d'élevage de volailles — Gleba", description: "Ponte, aliments, soins et abattage, lot par lot.", url: "https://gleba.fr/logiciel-elevage-volailles", type: "article" },
};

const RAMASSAGE = [
  ["Lundi", "42", "1"],
  ["Mardi", "41", "0"],
  ["Mercredi", "43", "0"],
  ["Jeudi", "40", "2"],
  ["Vendredi", "42", "0"],
  ["Samedi", "41", "1"],
  ["Dimanche", "40", "0"],
].map(([jour, bons, casses]) => ({ cle: jour, cellules: [jour, bons, casses] }));

export default function Page() {
  return (
    <BusinessLanding
      breadcrumb="Élevage de volailles"
      currentPath="/logiciel-elevage-volailles"
      title="Logiciel de gestion d'élevage de volailles"
      introduction={
        <>
          <p>
            Gleba suit un élevage de volailles lot par lot, de la basse-cour au petit atelier avicole&nbsp;: œufs ramassés,
            aliment distribué, soins, abattage. À partir de vos saisies, il calcule le taux de ponte sur sept jours et le
            coût de l&apos;œuf, et il additionne les dépenses de chaque lot.
          </p>
          <p>
            Pondeuses, poulets, canards, oies, dindes ou pintades&nbsp;: la fiche du lot garde le profil d&apos;élevage et
            l&apos;effectif du jour. Pour des cailles, vous créez votre propre profil.
          </p>
        </>
      }
      screenshot={{ src: "/screenshots/vitrine-elevage-volailles-bureau.webp", alt: "Production d'œufs dans Gleba : stock vendable, œufs cassés ou souillés et taux de ponte sur sept jours", caption: "Les pondeuses de la ferme de démonstration : œufs vendables, casse, taux de ponte de la semaine et date limite de vente de chaque ramassage.", width: 1920, height: 1200 }}
      sections={[
        {
          titre: "Calculer le taux de ponte d'un lot",
          chapeau: "Taux de ponte = œufs ramassés ÷ (nombre de poules × nombre de jours). Voici une semaine d'exemple pour un lot de 48 pondeuses.",
          mise: "large",
          contenu: (
            <Tableau
              legende="Exemple de ramassage sur sept jours pour 48 poules"
              serre
              colonnes={["Jour", "Œufs ramassés", "Dont cassés"]}
              lignes={RAMASSAGE}
              note={
                <>
                  Total&nbsp;: 289 œufs pour 336 journées de poule (48 × 7), soit un taux de ponte de <strong>86&nbsp;%</strong>.
                  Dans Gleba, vous saisissez les œufs du jour, lot par lot. Le taux des sept derniers jours se met à
                  jour seul, pour l&apos;ensemble de vos pondeuses, et se compare à ce que l&apos;on attend d&apos;elles
                  en cette saison.
                </>
              }
            />
          ),
        },
        {
          titre: "Savoir ce que coûte un œuf, ou un lot",
          contenu: (
            <>
              <p>
                Un lot commence par un achat de poussins ou de poulettes et finit, le plus souvent, à l&apos;abattage. Dans
                la fiche du lot, Gleba additionne l&apos;achat, l&apos;aliment distribué et les soins, et met en face les
                abattages vendus. La page Économie donne ensuite, par espèce et par année, le coût par œuf ou par kilo de
                carcasse.
              </p>
              <p>
                Notez chaque distribution pour le lot qui la mange&nbsp;: son coût s&apos;ajoute aux dépenses du lot. Le stock
                d&apos;aliment baisse d&apos;autant, et Gleba estime la date de rupture au rythme des trente derniers jours.
              </p>
            </>
          ),
        },
      ]}
      capabilitiesTitle="Ce que vous notez, ce que Gleba en fait"
      capabilities={[
        { title: "Ramassage des œufs", description: "Ramassés, cassés, souillés et calibre, par lot et par jour. Le stock d'œufs vendables suit : les plus anciens sortent d'abord, et ceux de plus de 21 jours ou sous délai d'attente ne se vendent pas." },
        { title: "Lots et effectifs", description: "L'effectif du jour suit les naissances et les abattages. Pour les animaux qui ont leur fiche, une mort ou une vente compte aussi." },
        { title: "Soins", description: "Vermifuge, vaccin ou traitement appliqué au lot entier, avec le délai d'attente pour les œufs et la viande. La date de remise en vente des œufs s'affiche sur le tableau de bord." },
        { title: "Abattage", description: "Date, nombre, poids vif, poids carcasse et prix de vente. La recette s'ajoute à la fiche du lot." },
        { title: "Reproduction maison", description: "Une éclosion se note avec la poule et le lot des poussins, si vous faites naître chez vous." },
        { title: "Registre d'élevage", description: <>Mouvements, soins et inventaire sortent en PDF. La fiche par bande demandée pour les volailles se remplit à la main, sur un modèle à télécharger depuis la page <Link href="/registre-elevage" className={LIEN}>registre d&apos;élevage</Link>.</> },
      ]}
      workflowTitle="Un lot de volailles, du départ à la sortie"
      workflow={[
        { title: "Ouvrir le lot", description: "Profil d'élevage, date d'arrivée, effectif, provenance et prix d'achat." },
        { title: "Noter chaque jour en deux lignes", description: "Aliment distribué et œufs ramassés, et les soins s'il y en a. Depuis le téléphone, l'écran est le même." },
        { title: "Clôturer", description: "Quand la bande est partie, le lot se clôture. S'il reste des têtes au compteur, des pertes par exemple, Gleba vous le dit et, si vous confirmez, les sort du registre à la date du jour. Sa fiche garde l'achat, les dépenses et les recettes d'abattage." },
      ]}
      limits="Il ne pilote ni couveuse, ni bâtiment, ni pesage automatique, et ne suit pas le mirage. Dans un lot suivi en bloc, les pertes ne se décomptent pas : notez-les sur la fiche de bande. Il ne remplit aucune déclaration à votre place."
      appel={{ titre: "Ouvrez un lot de poules", texte: "Un profil, un effectif, le ramassage d'aujourd'hui : au bout d'une semaine, le taux de ponte est là. La ferme de démonstration suit une trentaine de poules Marans et se visite sans compte." }}
      faqs={[
        { question: "Quel logiciel pour un petit élevage de volailles ?", answer: "Gleba convient aux basses-cours et aux petits ateliers suivis par lot : ponte, aliment, soins, abattage et registre d'élevage. Il ne remplace pas les logiciels de pilotage des bâtiments industriels." },
        { question: "Comment calculer le taux de ponte ?", answer: "Divisez le nombre d'œufs ramassés par le nombre de poules multiplié par le nombre de jours. Avec 48 poules et 289 œufs en sept jours : 289 ÷ 336 = 86 %." },
        { question: "Le suivi se fait-il par lot ou par animal ?", answer: "Par lot en général, et par animal pour les reproducteurs que vous voulez identifier. Les deux existent dans la même ferme." },
        { question: "Peut-on suivre les stocks d'aliments ?", answer: "Oui. Vous entrez la quantité en stock après une livraison, chaque distribution la diminue, et Gleba estime la date de rupture à partir de la consommation des trente derniers jours." },
        { question: "Le logiciel est-il gratuit ?", answer: "Oui, le carnet d'élevage est gratuit, sans période d'essai. La vente en ligne et la gestion financière font partie de la formule Complet." },
      ]}
    />
  );
}
