import type { Metadata } from "next";
import Link from "next/link";
import { BusinessLanding } from "@/components/seo/BusinessLanding";
import { ogBase } from "@/lib/seo/og";

export const metadata: Metadata = {
  title: "Logiciel de haras et d'élevage de chevaux",
  description: "Saillies, date de poulinage, poulains, soins, tests et pedigree : un logiciel d'élevage équin libre et gratuit pour chevaux, poneys et ânes.",
  alternates: { canonical: "https://gleba.fr/logiciel-elevage-equin" },
  openGraph: {
    ...ogBase,
    title: "Logiciel de haras et d'élevage de chevaux — Gleba",
    description: "Saillies, poulinages, soins et pedigree dans un même dossier.",
    url: "https://gleba.fr/logiciel-elevage-equin",
    type: "article",
  },
};

export default function Page() {
  return (
    <BusinessLanding
      breadcrumb="Élevage équin"
      currentPath="/logiciel-elevage-equin"
      title="Logiciel de haras et d'élevage de chevaux"
      introduction={
        <>
          <p>
            Gleba suit la reproduction d&apos;un petit haras&nbsp;: saillie ou insémination, diagnostic, date de poulinage
            calculée à 330 jours, naissance du poulain et filiation. Les soins sont sur la fiche de chaque équidé, les
            tests et les papiers dans l&apos;onglet Sélection.
          </p>
          <p>Il convient aux chevaux, poneys, ânes, mulets et bardots.</p>
        </>
      }
      sections={[
        {
          titre: "La reproduction d'une jument, étape par étape",
          contenu: (
            <>
              <p>
                <strong>Avant la saillie</strong>, comparez la jument et l&apos;étalon dans l&apos;onglet Sélection&nbsp;:
                l&apos;application cherche leurs ancêtres communs sur quatre générations. Les tests ADN, la filiation, les
                radios d&apos;ostéochondrose et le test de Coggins se rangent au même endroit, cheval par cheval.
              </p>
              <p>
                <strong>Le jour de la saillie</strong>, notez la monte naturelle, l&apos;insémination ou le transfert
                d&apos;embryon. Le rappel du diagnostic s&apos;inscrit dans l&apos;agenda et la date de poulinage
                s&apos;affiche.
              </p>
              <p>
                <strong>Au poulinage</strong>, enregistrez le poulain&nbsp;: sexe, robe, poids, vivant ou non. Sa fiche
                est créée et reliée à sa mère. Vous y choisissez l&apos;étalon, puis le pedigree sur trois générations
                s&apos;imprime en PDF. Ce pedigree est un document interne, pas un papier officiel.
              </p>
            </>
          ),
        },
        {
          titre: "Et le registre d'élevage des équidés ?",
          contenu: (
            <>
              <p>
                Tout détenteur d&apos;équidés tient un registre d&apos;élevage, même pour un seul cheval. Il réunit
                l&apos;identité du détenteur et du lieu, les mouvements, les soins, les ordonnances et les visites du
                vétérinaire.
              </p>
              <p>
                Gleba garde une bonne part de ces informations, datées, mais ne produit pas de registre propre aux
                équidés. La page{" "}
                <Link href="/registre-elevage">registre d&apos;élevage&nbsp;: contenu obligatoire</Link> détaille les pièces à
                réunir et propose un modèle à imprimer, avec des pages pour les chevaux.
              </p>
            </>
          ),
        },
      ]}
      capabilitiesTitle="Ce que vous suivez pour chaque équidé"
      capabilities={[
        { title: "Identité et papiers", description: "Numéro SIRE ou UELN, race, sexe, naissance, poids et parents. Le stud-book et les qualifications se notent dans l'onglet Sélection." },
        { title: "Soins et rappels", description: "Vaccins, vermifuges et traitements, prévus puis cochés à la date réelle. Le passage du maréchal ou du dentiste se note au même endroit." },
        { title: "Ordonnances", description: "Produit, dose, voie, vétérinaire et lien vers l'ordonnance numérisée." },
        { title: "Pedigree et parenté", description: "Arbre sur trois générations, recherche d'ancêtres communs sur quatre, descendance d'une jument." },
        { title: "Prés et rotations", description: "La carte montre quel cheval est dans quel pré. La page Pâturage, visible dans l'atelier Tous, compte les jours d'occupation et de repos de chaque pré." },
        { title: "Carnet de saillies", description: "La liste des saillies de l'année sort en PDF, avec les reproducteurs et les dates attendues." },
      ]}
      workflowTitle="Démarrer avec ses juments"
      workflow={[
        { title: "Créer les reproducteurs", description: "Activez d'abord l'atelier Équins dans les paramètres. Créez ensuite juments et étalons, avec leur numéro SIRE et leurs parents quand vous les connaissez." },
        { title: "Noter les saillies de la saison", description: "La jument et la date suffisent pour obtenir le poulinage attendu et le rappel du diagnostic." },
        { title: "Garder les soins à jour", description: "Un soin prévu apparaît dans l'agenda ; une fois fait, il rejoint l'historique du cheval." },
      ]}
      limits="Il n'est relié ni au SIRE ni à l'IFCE, ne délivre aucun document officiel, ne suit pas les chaleurs et ne calcule pas de ration pour les chevaux. Il ne produit pas non plus le registre d'élevage des équidés."
      appel={{ titre: "Entrez votre première jument", texte: "Une saillie, une date, et le poulinage attendu s'affiche. Il entre dans l'agenda quand la gestation est confirmée. C'est compris dans la formule gratuite." }}
      faqs={[
        { question: "Quel logiciel pour gérer la reproduction des chevaux ?", answer: "Gleba enregistre saillies, inséminations et transferts d'embryon, calcule la date de poulinage à 330 jours, rappelle le diagnostic et relie le poulain à sa mère (l'étalon se choisit sur la fiche). Il est gratuit pour tenir ce carnet." },
        { question: "Quelle est la durée de gestation d'une jument ?", answer: "Environ onze mois. Gleba compte 330 jours pour une jument, 335 pour une ponette et 365 pour une ânesse. La naissance peut arriver plusieurs jours, voire quelques semaines, autour de cette date." },
        { question: "Gleba tient-il le registre d'élevage des équidés ?", answer: "Non, pas sous forme de registre dédié. Il conserve les soins et les mouvements datés, avec le lien vers chaque ordonnance, à reporter dans votre registre. Un modèle à imprimer est proposé sur la page consacrée au registre d'élevage." },
        { question: "Les données sont-elles transmises à l'IFCE ?", answer: "Non. Les déclarations de lieu de détention, de saillie ou de naissance restent à faire auprès de l'IFCE." },
        { question: "Peut-on suivre des ânes et des poneys ?", answer: "Oui, ainsi que les mulets et les bardots. Chaque espèce a ses races dans le catalogue." },
      ]}
    />
  );
}
