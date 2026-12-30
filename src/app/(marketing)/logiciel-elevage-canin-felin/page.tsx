import type { Metadata } from "next";
import { BusinessLanding } from "@/components/seo/BusinessLanding";
import { ogBase } from "@/lib/seo/og";

export const metadata: Metadata = {
  title: "Logiciel d'élevage canin et félin gratuit",
  description: "Chiens, chats, portées, tests de santé, ancêtres communs, réservations, acomptes et documents de cession : un logiciel d'élevage libre et gratuit.",
  alternates: { canonical: "https://gleba.fr/logiciel-elevage-canin-felin" },
  openGraph: {
    ...ogBase,
    title: "Logiciel d'élevage canin et félin — Gleba",
    description: "Reproducteurs, portées, santé et réservations dans un même suivi.",
    url: "https://gleba.fr/logiciel-elevage-canin-felin",
    type: "article",
  },
};

export default function Page() {
  return (
    <BusinessLanding
      breadcrumb="Élevage canin et félin"
      currentPath="/logiciel-elevage-canin-felin"
      title="Logiciel d'élevage canin et félin"
      introduction={
        <>
          <p>
            Gleba suit un élevage de chiens ou de chats de la saillie à la cession&nbsp;: reproducteurs et pedigree, tests de
            santé, portée détaillée petit par petit, liste d&apos;attente, acomptes et documents de cession à compléter.
          </p>
          <p>
            Le mode Chiens et chats masque les écrans agricoles&nbsp;: ni traite, ni pâturage, ni abattage. La ferme de
            démonstration a une portée de cinq chiots, avec ses réservations et ses acomptes&nbsp;; elle se visite sans compte.
          </p>
        </>
      }
      sections={[
        {
          titre: "Choisir un mariage",
          contenu: (
            <>
              <p>
                Dans l&apos;onglet Sélection, choisissez la femelle et le mâle&nbsp;: Gleba remonte quatre générations et affiche
                les ancêtres qu&apos;ils ont en commun. Les résultats de santé de chacun sont juste en dessous&nbsp;:
                dysplasie, tares oculaires, panels ADN, filiation.
              </p>
              <p>
                L&apos;application montre les parentés, elle ne calcule pas de pourcentage de consanguinité et ne décide
                pas à votre place.
              </p>
            </>
          ),
        },
        {
          titre: "De la liste d'attente au départ du chiot",
          contenu: (
            <>
              <p>
                Une réservation porte un nom, un prix, un acompte et une date de départ prévue&nbsp;; les préférences vont dans
                les notes. Vous la rattachez à une portée. La liste montre qui attend encore et les acomptes reçus&nbsp;; le
                solde figure sur le contrat imprimé.
              </p>
              <p>
                Trois documents sortent en PDF avec vos saisies&nbsp;: un projet de contrat de réservation, une trame pour le
                certificat d&apos;engagement et de connaissance, et un projet d&apos;attestation de cession. Ils sont à
                relire et à compléter. Le certificat lui-même est délivré par une personne habilitée, au moins sept jours
                avant la cession.
              </p>
            </>
          ),
        },
      ]}
      capabilitiesTitle="Pour chaque animal, chaque portée"
      capabilities={[
        { title: "Fiche individuelle", description: "Identification, race, sexe, naissance et poids. Le numéro de LOF ou de LOOF, la confirmation et la cotation se notent dans l'onglet Sélection." },
        { title: "Portées détaillées", description: "Nés, vivants, sexe, poids et couleur de chaque petit, puis une fiche individuelle pour ceux qui vivent." },
        { title: "Santé et rappels", description: "Vaccins, vermifuges, traitements et identification, prévus dans l'agenda puis validés." },
        { title: "Pedigree en PDF", description: "Trois générations d'ancêtres, à titre d'information. Ce n'est pas un pedigree officiel." },
        { title: "Races séparées", description: "Le catalogue distingue chiens et chats ; vous ne parcourez que les races de votre espèce." },
        { title: "Saillies et dates attendues", description: "Chaque saillie garde ses reproducteurs, son statut et la mise-bas prévue." },
      ]}
      workflowTitle="Une portée dans Gleba"
      workflow={[
        { title: "Enregistrer les reproducteurs", description: "Activez d'abord le mode Chiens et chats dans les paramètres. Notez ensuite race, identification, parents connus et tests déjà faits." },
        { title: "Noter la saillie, puis la naissance", description: "La date attendue s'affiche aussitôt et entre dans l'agenda quand la gestation est confirmée. À l'arrivée, vous décrivez chaque petit." },
        { title: "Attribuer et céder", description: "Reliez les réservations à la portée, notez l'acompte reçu, imprimez les documents de départ." },
      ]}
      limits="Il ne transmet rien à I-CAD, au LOF ou au LOOF, ne délivre pas de pedigree officiel et ne suit pas les chaleurs. Le registre des entrées et sorties et le registre de santé demandés aux éleveurs de chiens et de chats restent à tenir à part."
      appel={{ titre: "Commencez par vos reproducteurs", texte: "Créez deux fiches, notez un mariage, puis la portée. Le carnet d'élevage est gratuit." }}
      faqs={[
        { question: "Existe-t-il un logiciel d'élevage canin gratuit ?", answer: "Oui. Le mode Chiens et chats de Gleba fait partie de la formule gratuite : fiches, portées, santé, réservations et documents PDF, sans période d'essai." },
        { question: "Peut-on gérer des chiens et des chats ensemble ?", answer: "Oui. Les deux espèces coexistent avec des catalogues de races séparés et les mêmes fonctions." },
        { question: "Chaque chiot ou chaton a-t-il sa fiche ?", answer: "Oui. La naissance décrit chaque petit, et ceux qui vivent reçoivent leur propre fiche, reliée à leur mère. Le père se choisit ensuite sur la fiche." },
        { question: "Le pedigree généré est-il officiel ?", answer: "Non. C'est un document interne sur trois générations. Seuls la Société Centrale Canine et le LOOF délivrent un pedigree officiel." },
        { question: "Gleba est-il relié à I-CAD ?", answer: "Non. L'identification et le changement de détenteur se déclarent sur le site d'I-CAD." },
      ]}
    />
  );
}
