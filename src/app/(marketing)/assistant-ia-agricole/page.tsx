import type { Metadata } from "next";
import Link from "next/link";
import { BusinessLanding } from "@/components/seo/BusinessLanding";
import { Tableau } from "@/components/seo/blocs";
import { FORMULES, MOIS_ESSAI } from "@/lib/abonnement/catalogue";
import { ogBase } from "@/lib/seo/og";

export const metadata: Metadata = {
  title: "Assistant IA agricole branché sur votre ferme",
  description: "Dictez une récolte, montrez une feuille malade, demandez quoi arroser : un assistant IA qui lit vos données de ferme et attend votre accord avant d'écrire.",
  alternates: { canonical: "https://gleba.fr/assistant-ia-agricole" },
  openGraph: { ...ogBase, title: "Un assistant IA agricole qui connaît votre ferme", description: "Il lit vos planches, vos arbres et vos bêtes, et attend votre accord avant d'écrire.", url: "https://gleba.fr/assistant-ia-agricole", type: "article" },
};

const EXEMPLES = [
  ["« J'ai cueilli douze kilos de tomates sur la B1 et six bottes de radis en A3. »", "Prépare les deux récoltes. Vous vérifiez, vous confirmez, c'est noté."],
  ["« Qu'est-ce que je dois arroser ce soir ? »", "Regarde vos planches, les derniers arrosages et la météo de la parcelle."],
  ["« Quelles planches seront libres en septembre ? »", "Lit votre plan de culture et les dates de fin prévues."],
  ["« Quels soins restent à faire ? »", "Lit les soins prévus, avec leurs dates et les animaux concernés."],
  ["Une photo de feuille tachée", "Décrit ce qu'il voit et donne des pistes à vérifier. Ce n'est pas un diagnostic."],
].map((cellules) => ({ cle: cellules[0], cellules }));

export default function Page() {
  return (
    <BusinessLanding
      breadcrumb="Assistant IA agricole"
      currentPath="/assistant-ia-agricole"
      title="Assistant IA agricole, branché sur votre ferme"
      introduction={
        <>
          <p>
            Posez une question à une IA ordinaire, elle vous parlera des tomates en général. L&apos;assistant IA agricole de
            Gleba regarde les vôtres&nbsp;: quelle variété, sur quelle planche, plantée quand, arrosée quand.
          </p>
          <p>
            Il sert surtout à noter sans taper. Vous parlez, il prépare la saisie, et rien n&apos;est enregistré sans votre accord.
          </p>
        </>
      }
      sections={[
        {
          titre: "Ce que vous pouvez lui demander",
          mise: "large",
          contenu: <Tableau legende="Exemples de demandes à l'assistant et ce qu'il en fait" colonnes={["Vous dites, ou vous montrez", "Il fait"]} lignes={EXEMPLES} />,
        },
        {
          titre: "Où vont vos données ?",
          contenu: (
            <>
              <p>
                Vos questions, les derniers messages de la conversation, les photos jointes et un résumé de l&apos;exploitation, sans
                votre nom, sont envoyés à OpenAI, aux États-Unis, qui fait tourner le modèle. Quand il faut lire vos fiches pour répondre, leur
                contenu part aussi&nbsp;: une culture, un animal, une facture avec le nom du client. Si vous dictez, le navigateur peut
                transmettre l&apos;audio à son propre service vocal.
              </p>
              <p>
                Avant l&apos;envoi, les photos sont réduites et leur position GPS est retirée. Dans Gleba, elles restent dans votre
                conversation et disparaissent avec elle. La <Link href="/confidentialite">politique de confidentialité</Link> donne le
                détail.
              </p>
              <p>
                Vous préférez vous en passer&nbsp;? Tout le carnet fonctionne sans l&apos;assistant, et la version que l&apos;on installe sur
                son propre serveur ne le contient pas.
              </p>
            </>
          ),
        },
        {
          titre: "Combien ça coûte",
          contenu: (
            <p>
              L&apos;assistant fait partie de la formule Complet, à {FORMULES.complet.prix}&nbsp;€ HT par mois, avec la météo, la boutique et
              la gestion. Elle s&apos;essaie {MOIS_ESSAI} mois sans carte bancaire. Le reste du{" "}
              <Link href="/logiciel-micro-ferme">carnet de ferme</Link> est gratuit.
            </p>
          ),
        },
      ]}
      capabilitiesTitle="Ce qu'il sait faire"
      capabilities={[
        { title: "Écrire à votre place", description: "Récoltes, arrosages, soins, dépenses : il remplit la fiche et vous la montre avant de l'enregistrer." },
        { title: "Lire vos cahiers", description: "Cultures, arbres, animaux, stocks et factures. Il cite vos chiffres, pas une moyenne." },
        { title: "Regarder des photos", description: "Jusqu'à trois à la fois : une plante à reconnaître, une feuille abîmée, un fruit, une bête." },
        { title: "Croiser avec la météo", description: "Pluie passée et prévue sur la parcelle, pour décider d'un arrosage ou d'un traitement." },
        { title: "Se tenir en lecture seule", description: "Le mode Extra analyse vos données sans pouvoir rien modifier. En mode Normal, chaque écriture attend votre accord." },
        { title: "Se brancher ailleurs", description: "Une clé personnelle ouvre une sélection d'outils à un logiciel compatible MCP. C'est alors ce logiciel qui demande, ou non, votre accord avant d'écrire : Gleba ne repose pas la question." },
      ]}
      workflowTitle="Dicter une récolte depuis le champ"
      workflow={[
        { title: "Appuyer sur le micro", description: "Dites ce que vous avez cueilli, sur quelles planches, en une phrase." },
        { title: "Relire", description: "L'assistant affiche ce qu'il a compris, ligne par ligne." },
        { title: "Confirmer", description: "La récolte entre dans le carnet et dans le stock. Une erreur se corrige sur la fiche." },
      ]}
      limits="Il peut se tromper, avec aplomb. Vérifiez une dose, un délai ou une règle avant d'agir, et appelez le vétérinaire pour une bête malade. Il a besoin du réseau."
      appel={{ titre: "Essayez avec une vraie phrase", texte: `Créez votre carnet : la formule Complet y est ouverte ${MOIS_ESSAI} mois, sans carte bancaire. Dictez votre prochaine récolte.` }}
      faqs={[
        { question: "Existe-t-il une IA pour l'agriculture ?", answer: "Il en existe plusieurs, de l'analyse d'images satellite au pilotage de tracteurs. Celle de Gleba sert au carnet de ferme : noter en parlant et retrouver une information dans ses propres données." },
        { question: "L'assistant peut-il modifier mes données tout seul ?", answer: "Non. En mode Normal, il propose et attend votre confirmation. Le mode Extra analyse sans rien modifier. Une suppression confirmée peut être définitive : relisez avant d'accepter." },
        { question: "Peut-il reconnaître une maladie sur une photo ?", answer: "Il décrit les symptômes et propose des pistes. Une photo ne remplace ni l'examen de la plante entière, ni l'avis d'un technicien ou d'un vétérinaire." },
        { question: "Quelle IA est utilisée ?", answer: "Les demandes sont traitées par OpenAI, par son service Codex, aux États-Unis. Partent avec elles un résumé de l'exploitation, sans votre nom, et les fiches lues pour vous répondre." },
        { question: "Voit-il les données des autres fermes ?", answer: "Non. Il n'accède qu'aux données du compte connecté." },
      ]}
    />
  );
}
