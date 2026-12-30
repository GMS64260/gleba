import type { Metadata } from "next";
import Link from "next/link";
import { BusinessLanding } from "@/components/seo/BusinessLanding";
import { Etapes, Faits, LIEN, Prose, Tableau } from "@/components/seo/blocs";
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

/** À coller dans l'application. Un navigateur qui ouvre cette adresse est conduit à la section ci-dessous. */
const ADRESSE = "https://gleba.fr/mcp";
const SECTION_CONNEXION = "connecter-une-application";
/** Un appui sélectionne tout, prêt à copier. */
const A_COPIER = "inline-block max-w-full select-all break-words rounded-md border border-lin bg-papier px-2.5 py-1 text-[16px] text-encre";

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
          id: SECTION_CONNEXION,
          titre: "Connecter Claude ou ChatGPT à votre ferme",
          chapeau: "Vous avez déjà vos habitudes dans Claude ou ChatGPT ? Donnez-leur l'adresse de Gleba et votre accord : ils lisent votre carnet et notent vos saisies. Vous n'avez ni mot de passe à leur donner, ni clé à copier.",
          mise: "large",
          contenu: (
            <>
              <div className="grid gap-12 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:gap-16">
                <Etapes
                  items={[
                    { title: "Copiez cette adresse", description: <code translate="no" className={A_COPIER}>{ADRESSE}</code> },
                    { title: "Ajoutez-la dans Claude", description: <>Ouvrez la <a href="https://claude.ai/customize/connectors" rel="noopener" className={LIEN}>page Connecteurs de Claude</a>. Choisissez «&nbsp;Ajouter&nbsp;», puis «&nbsp;Ajouter un connecteur personnalisé&nbsp;». Collez l&apos;adresse et validez.</> },
                    { title: "Donnez votre accord", description: "Appuyez sur « Connecter » : une page de Gleba s'ouvre. Prenez « Lecture seule » ou « Lecture et saisie », puis « Autoriser »." },
                    { title: "Parlez-lui de votre ferme", description: <>Sur l&apos;ordinateur ou le téléphone, essayez&nbsp;:<br />«&nbsp;Qu&apos;est-ce que je dois faire aujourd&apos;hui&nbsp;?&nbsp;»<br />«&nbsp;Note 3&nbsp;kg de tomates récoltées en S4&nbsp;»<br />«&nbsp;Qui me doit de l&apos;argent&nbsp;?&nbsp;»</> },
                  ]}
                />
                <Prose className="[&>h3:first-child]:pt-0">
                  <h3>Avec ChatGPT</h3>
                  <p>
                    Sur le site de ChatGPT, ajoutez un serveur MCP personnalisé avec la même adresse. L&apos;accès dépend de votre formule
                    ChatGPT.
                  </p>
                  <h3>Avec Claude Code</h3>
                  <p>
                    Lancez cette commande, puis tapez <code translate="no">/mcp</code> pour donner votre accord.
                  </p>
                  <p>
                    <code translate="no" className={A_COPIER}>claude mcp add --transport http gleba {ADRESSE}</code>
                  </p>
                  <h3>Avec une autre application</h3>
                  <p>
                    L&apos;adresse est la même, si l&apos;application accepte un «&nbsp;serveur MCP distant&nbsp;». Sinon, créez un jeton
                    personnel dans Paramètres &gt; Connexions.
                  </p>
                </Prose>
              </div>
              <div className="mt-12 border-t border-lin pt-12">
                <Faits
                  items={[
                    { title: "Votre mot de passe reste secret", description: "L'accord se donne sur une page de Gleba. L'application ne reçoit jamais votre mot de passe." },
                    { title: "Vous choisissez ce qu'elle peut faire", description: "Lire seulement, ou noter aussi. Vous pouvez changer d'avis à tout moment." },
                    { title: "Une suppression attend votre accord", description: "Gleba montre d'abord ce qui va changer. Un changement en masse suit la même règle." },
                    { title: "Une saisie s'annule", description: "Elle est notée tout de suite. Pendant sept jours, vous pouvez l'annuler depuis l'application ou dans Paramètres > Connexions." },
                    { title: "Vous la déconnectez quand vous voulez", description: "Un geste suffit, dans Paramètres > Connexions. Changer de mot de passe déconnecte toutes vos applications." },
                    { title: "Vous savez où vont vos données", description: "Ce que l'application lit part chez son éditeur : Anthropic pour Claude, OpenAI pour ChatGPT. Rien ne part tant que vous ne vous en servez pas." },
                  ]}
                />
              </div>
              <p className="mt-9 max-w-[68ch] text-[17px] leading-relaxed text-ardoise">
                Une modification ne s&apos;annule pas&nbsp;: elle se corrige sur la fiche. Gleba peut refuser d&apos;annuler une fiche déjà
                reprise dans une facture. L&apos;offre gratuite de Claude accepte un seul connecteur personnalisé. Avec une offre Équipe ou
                Entreprise, le responsable du compte Claude l&apos;ajoute d&apos;abord. La version de Gleba que l&apos;on installe sur son
                propre serveur n&apos;a pas cette connexion.
              </p>
            </>
          ),
        },
        {
          titre: "Combien ça coûte",
          contenu: (
            <p>
              L&apos;assistant et la connexion d&apos;une application font partie de la formule Complet,
              à {FORMULES.complet.prix}&nbsp;€ HT par mois, avec la météo, la boutique et la gestion. Elle
              s&apos;essaie {MOIS_ESSAI} mois sans carte bancaire. Le reste du{" "}
              <Link href="/logiciel-micro-ferme">logiciel de micro-ferme</Link> est gratuit.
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
        { title: "Laisser la place à Claude ou ChatGPT", description: <>Vous les préférez&nbsp;? Une adresse à coller et votre accord les relient à votre ferme. <Link href={`#${SECTION_CONNEXION}`} className={LIEN}>Voir les étapes</Link>.</> },
      ]}
      workflowTitle="Dicter une récolte depuis le champ"
      workflow={[
        { title: "Appuyer sur le micro", description: "Dites ce que vous avez cueilli, sur quelles planches, en une phrase." },
        { title: "Relire", description: "L'assistant affiche ce qu'il a compris, ligne par ligne." },
        { title: "Confirmer", description: "La récolte entre dans le carnet et dans le stock. Une erreur se corrige sur la fiche." },
      ]}
      limits="Il peut se tromper, avec aplomb. Vérifiez une dose, un délai ou une règle avant d'agir, et appelez le vétérinaire pour une bête malade. Il a besoin du réseau."
      appel={{ titre: "Essayez avec une vraie phrase", texte: `Créez votre compte : la formule Complet y est ouverte ${MOIS_ESSAI} mois, sans carte bancaire. Dictez votre prochaine récolte.` }}
      faqs={[
        { question: "Existe-t-il une IA pour l'agriculture ?", answer: "Il en existe plusieurs, de l'analyse d'images satellite au pilotage de tracteurs. Celle de Gleba sert au carnet de ferme : noter en parlant et retrouver une information dans ses propres données." },
        { question: "L'assistant peut-il modifier mes données tout seul ?", answer: "Non. En mode Normal, il propose et attend votre confirmation. Le mode Extra analyse sans rien modifier. Une suppression confirmée peut être définitive : relisez avant d'accepter." },
        { question: "Peut-il reconnaître une maladie sur une photo ?", answer: "Il décrit les symptômes et propose des pistes. Une photo ne remplace ni l'examen de la plante entière, ni l'avis d'un technicien ou d'un vétérinaire." },
        { question: "Quelle IA est utilisée ?", answer: "Les demandes sont traitées par OpenAI, par son service Codex, aux États-Unis. Partent avec elles un résumé de l'exploitation, sans votre nom, et les fiches lues pour vous répondre." },
        { question: "Peut-on utiliser Gleba depuis Claude ou ChatGPT ?", answer: `Oui. Dans Claude, ajoutez un connecteur personnalisé avec l'adresse ${ADRESSE}, puis donnez votre accord sur la page de Gleba. ChatGPT l'accepte aussi sur son site, selon votre formule. Vous choisissez la lecture seule ou la saisie. La connexion est comprise dans la formule Complet et pendant l'essai.` },
        { question: "Voit-il les données des autres fermes ?", answer: "Non. Il n'accède qu'aux données du compte connecté." },
      ]}
    />
  );
}
