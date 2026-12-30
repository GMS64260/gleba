import type { Metadata } from "next";
import { BusinessLanding } from "@/components/seo/BusinessLanding";
import { Tableau } from "@/components/seo/blocs";
import { ogBase } from "@/lib/seo/og";

export const metadata: Metadata = {
  title: "Logiciel d'élevage NAC : rongeurs, oiseaux, reptiles",
  description: "Rongeurs, lapins nains, furets, oiseaux, reptiles et axolotls : couples, portées, éclosions, soins et ascendance dans un logiciel d'élevage libre et gratuit.",
  alternates: { canonical: "https://gleba.fr/logiciel-elevage-nac" },
  openGraph: {
    ...ogBase,
    title: "Logiciel d'élevage pour NAC",
    description: "Rongeurs, oiseaux, reptiles et amphibiens : couples, portées, soins et ascendance.",
    url: "https://gleba.fr/logiciel-elevage-nac",
    type: "article",
  },
};

const DUREES = [
  ["Hamster", "Gestation", "18 jours"],
  ["Souris", "Gestation", "20 jours"],
  ["Rat domestique", "Gestation", "22 jours"],
  ["Gerbille", "Gestation", "25 jours"],
  ["Lapin nain", "Gestation", "31 jours"],
  ["Furet", "Gestation", "42 jours"],
  ["Cochon d'Inde", "Gestation", "68 jours"],
  ["Octodon", "Gestation", "90 jours"],
  ["Chinchilla", "Gestation", "111 jours"],
  ["Canari, diamant mandarin", "Couvaison", "14 jours"],
  ["Perruche", "Couvaison", "18 jours"],
  ["Calopsitte", "Couvaison", "19 jours"],
  ["Gecko léopard", "Incubation", "50 jours"],
  ["Python royal", "Incubation", "55 jours"],
  ["Pogona, serpent des blés", "Incubation", "60 jours"],
].map(([espece, nature, duree]) => ({ cle: espece, cellules: [espece, nature, duree] }));

export default function Page() {
  return (
    <BusinessLanding
      breadcrumb="Élevage de NAC"
      currentPath="/logiciel-elevage-nac"
      title="Logiciel d'élevage pour NAC : rongeurs, oiseaux, reptiles"
      introduction={
        <>
          <p>
            Gleba suit un élevage de NAC (nouveaux animaux de compagnie)&nbsp;: portées ou éclosions, soins et ascendance des
            rongeurs, lapins nains, furets, oiseaux de volière, tortues, geckos, serpents et axolotls.
          </p>
          <p>Le mode NAC retire les écrans qui ne vous servent pas&nbsp;: traite, abattage, délais d&apos;attente.</p>
        </>
      }
      sections={[
        {
          titre: "Durées de gestation, de couvaison et d'incubation du catalogue",
          chapeau: "Pour les mammifères, la date de naissance attendue se calcule à partir de la mise en couple. Pour les oiseaux et les reptiles, la durée sert de repère : Gleba ne calcule pas la date d'éclosion.",
          mise: "large",
          contenu: (
            <Tableau
              legende="Durées de gestation, de couvaison ou d'incubation par espèce dans Gleba"
              serre
              colonnes={["Espèce", "Type", "Durée"]}
              lignes={DUREES}
              note={<>Ce sont des moyennes. L&apos;incubation des reptiles varie beaucoup avec la température.</>}
            />
          ),
        },
      ]}
      capabilitiesTitle="Ce que vous tenez à jour"
      capabilities={[
        { title: "Couples et portées", description: "Pour les mammifères : reproducteurs, date de mise en couple, naissance attendue, puis nombre de nés et de vivants." },
        { title: "Une fiche par petit", description: "Sexe, poids, statut, parents et numéro de bague, de puce ou d'élevage. La couleur se note à la naissance, sur la ligne de chaque petit." },
        { title: "Variétés et morphs", description: "Le catalogue propose les variétés courantes de chaque espèce. Vous pouvez en ajouter." },
        { title: "Ascendance", description: "La mère est reliée à la naissance, le père se choisit sur la fiche. L'arbre se remonte ensuite de génération en génération." },
        { title: "Soins", description: "Vaccins, traitements et identification, prévus dans l'agenda puis cochés." },
        { title: "Dépenses", description: "Chaque soin peut porter son coût. Depuis l'atelier Tous, la page Économie additionne par espèce les achats, les aliments et les soins de l'année." },
      ]}
      workflowTitle="Une portée, du couple aux petits"
      workflow={[
        { title: "Créer le couple", description: "Activez d'abord le mode NAC dans les paramètres. Créez ensuite deux fiches avec espèce, variété et parents connus." },
        { title: "Noter la mise en couple", description: "Pour un mammifère, la naissance attendue s'affiche aussitôt. Elle entre dans l'agenda quand la gestation est confirmée." },
        { title: "Décrire les petits", description: "Chacun reçoit sa fiche, reliée à sa mère, et garde son historique. Vous y ajoutez le père." },
      ]}
      limits="Il ne vérifie pas les autorisations de détention, ne tient pas le registre des espèces protégées (CITES, i-FAP), ne produit aucun certificat et ne pilote pas d'incubateur. Si vous vendez vos animaux à titre commercial, le registre de santé demandé par l'arrêté du 19 juin 2025 reste à tenir à part, comme le registre des entrées et sorties pour les furets."
      appel={{ titre: "Commencez par un couple", texte: "Deux rongeurs, une date, et la naissance attendue s'affiche. C'est compris dans la formule gratuite." }}
      faqs={[
        { question: "Quels NAC peut-on suivre ?", answer: "Furet, lapin nain, cochon d'Inde, hamster, rat, souris, gerbille, chinchilla, octodon, cochon nain, perruches, perroquets, canaris, diamants mandarins, tortues terrestres, geckos, pogonas, serpents et axolotls sont dans le catalogue. Vous pouvez ajouter une espèce." },
        { question: "Peut-on suivre les pontes d'un reptile ou d'un oiseau ?", answer: "En partie. Vous notez l'éclosion, avec une ligne par petit. En revanche, Gleba n'enregistre pas la mise en couple des oiseaux, des reptiles et des axolotls du catalogue, et ne calcule pas leur date d'éclosion." },
        { question: "Gleba tient-il le registre obligatoire des espèces protégées ?", answer: "Non. Pour les espèces CITES, le registre, le marquage et les certificats restent à tenir dans les outils officiels." },
        { question: "Est-ce gratuit ?", answer: "Oui, le carnet d'élevage est gratuit, sans période d'essai." },
      ]}
    />
  );
}
