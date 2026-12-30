import type { Metadata } from "next";
import Link from "next/link";
import { BusinessLanding } from "@/components/seo/BusinessLanding";
import { LIEN } from "@/components/seo/blocs";
import { ogBase } from "@/lib/seo/og";

export const metadata: Metadata = {
  title: "Logiciel ovin gratuit : troupeau, lutte, agnelage",
  description: "Brebis, béliers, lots, campagnes de lutte, agnelages, soins et registre d'élevage : un logiciel de gestion de troupeau ovin libre et gratuit.",
  alternates: { canonical: "https://gleba.fr/logiciel-elevage-ovin" },
  openGraph: { ...ogBase, title: "Logiciel de gestion d'élevage ovin — Gleba", description: "Troupeau, lutte, agnelages, soins et registre d'élevage.", url: "https://gleba.fr/logiciel-elevage-ovin", type: "article" },
};

export default function Page() {
  return (
    <BusinessLanding
      breadcrumb="Élevage ovin"
      currentPath="/logiciel-elevage-ovin"
      title="Logiciel de gestion d'élevage ovin"
      introduction={
        <>
          <p>
            Gleba suit un troupeau de brebis de la lutte à la vente des agneaux&nbsp;: boucles, lots, dates d&apos;agnelage,
            soins, pâturage. Vous retrouvez une bête par son numéro, et le registre d&apos;élevage sort en PDF.
          </p>
          <p>
            La formule gratuite n&apos;a pas de limite d&apos;effectif. La ferme de démonstration a une quinzaine de brebis
            Solognotes, avec leur lutte et leurs agnelages&nbsp;; elle se visite sans compte.
          </p>
        </>
      }
      screenshot={{ src: "/screenshots/vitrine-elevage-ovin-bureau.webp", alt: "Fiche du troupeau de brebis Solognotes dans Gleba : 34 têtes, dépenses et recettes du lot", caption: "Le troupeau de Solognotes de la ferme de démonstration : l'effectif, la pâture, ce que le lot a coûté et ce qu'il a rapporté.", width: 1920, height: 1200 }}
      sections={[
        {
          titre: "Prévoir les agnelages sans noter chaque saillie",
          contenu: (
            <>
              <p>
                En monte naturelle, on connaît rarement la date de chaque saillie. Vous enregistrez donc la campagne de
                lutte&nbsp;: l&apos;espèce, la date d&apos;entrée des béliers, la date de sortie. Gleba décale ces deux dates
                de 147 jours et affiche la période d&apos;agnelage dans l&apos;agenda.
              </p>
              <p>
                Exemple&nbsp;: une lutte du 1er octobre au 5 novembre annonce des agnelages entre le 25 février et le 1er
                avril.
              </p>
              <p>
                Après la saison, le bilan donne la prolificité, la mortalité à la naissance et l&apos;intervalle entre
                agnelages. La fertilité s&apos;y ajoute si vous notez aussi les saillies et leur issue.
              </p>
            </>
          ),
        },
        {
          titre: "À l'agnelage, chaque petit a sa ligne",
          contenu: (
            <>
              <p>
                Mère, date, nombre de nés et de vivants, puis pour chacun&nbsp;: sexe, poids, boucle, élevé sous la mère ou au
                biberon. Les agneaux vivants reçoivent leur fiche, reliée à leur mère&nbsp;; vous y choisissez ensuite le
                bélier.
              </p>
              <p>
                Aux pesées suivantes, le gain quotidien se calcule entre deux passages. Un gain qui baisse d&apos;une
                pesée à l&apos;autre se voit tout de suite.
              </p>
            </>
          ),
        },
      ]}
      capabilitiesTitle="Le reste de l'année"
      capabilities={[
        { title: "Animaux et lots", description: "Recherche par boucle ou par nom, lots de brebis, d'agnelles ou d'agneaux, ventes, abattages et décès." },
        { title: "Soins", description: "Vaccins, vermifuges, parage, tonte, prophylaxies : prévus, faits, avec produit, dose et délai d'attente." },
        { title: "Pâturage", description: "Chargement par hectare, jours d'occupation et de repos de chaque parcelle." },
        { title: "Rations", description: "Foin, céréales, complément : Gleba compare la ration aux besoins de la brebis, selon son poids, son lait et sa gestation, et donne le coût par jour." },
        { title: "Lait de brebis", description: <>Traite, lait écarté, fromages et coût du litre&nbsp;: voir la page <Link href="/logiciel-ferme-laitiere" className={LIEN}>ferme laitière</Link>.</> },
        { title: "Registre d'élevage", description: <>Mouvements, soins et inventaire en PDF. Le contenu attendu est sur la page <Link href="/registre-elevage" className={LIEN}>registre d&apos;élevage</Link>.</> },
      ]}
      workflowTitle="Passer d'un tableur à Gleba"
      workflow={[
        { title: "Importer le troupeau", description: "Votre feuille enregistrée en CSV : boucle, race, sexe, naissance, poids. Un modèle de fichier est fourni. Les parents s'ajoutent ensuite, fiche par fiche." },
        { title: "Créer les lots", description: "Brebis pleines, agnelles, agneaux à l'engrais : un soin ou une distribution d'aliment se note alors pour le lot entier." },
        { title: "Ouvrir la campagne de lutte", description: "Deux dates, et la période d'agnelage apparaît dans l'agenda." },
      ]}
      limits="Il prépare les éléments d'une notification de mouvement sans l'envoyer, ne gère pas les commandes de boucles et ne se connecte pas à une balance. La période d'agnelage est une projection, pas un diagnostic de gestation."
      appel={{ titre: "Importez votre troupeau", texte: "Un fichier CSV suffit pour voir vos brebis. Rangez-les en lots, ajoutez les deux dates de la lutte, et la période d'agnelage apparaît." }}
      faqs={[
        { question: "Existe-t-il un logiciel de gestion de troupeau ovin gratuit ?", answer: "Oui. Le carnet d'élevage de Gleba est gratuit, sans période d'essai ni limite de nombre d'animaux. Le code est libre." },
        { question: "Combien de temps dure la gestation d'une brebis ?", answer: "Environ cinq mois. Gleba compte 147 jours. Pour une autre durée, créez votre propre profil d'élevage." },
        { question: "Peut-on suivre les brebis une par une ?", answer: "Oui, et par lot aussi. Une brebis identifiée garde ses agnelages, ses soins, ses poids et ses parents ; un lot d'agneaux se suit en bloc." },
        { question: "Gleba fait-il les notifications de mouvement ?", answer: "Il rassemble les informations nécessaires. L'envoi se fait dans l'outil officiel que vous utilisez déjà." },
        { question: "Peut-on remplacer un registre d'élevage ovin sur Excel ?", answer: "Oui. Vous saisissez les mouvements et les soins une seule fois ; ils sortent en PDF, avec l'inventaire. Celui-ci existe aussi en CSV, si vous gardez un tableur à côté." },
      ]}
    />
  );
}
