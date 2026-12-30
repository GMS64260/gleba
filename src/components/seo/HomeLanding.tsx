/**
 * Page d'accueil publique de gleba.fr, pour les visiteurs non connectés.
 * Rendue par le serveur ; la navigation et le pied de page viennent de
 * MarketingShell.
 *
 * Ce que la page vend (depuis le 2026-12-30) : un logiciel de
 * travail pour les micro-fermes en maraîchage, verger et élevage, qui remplace
 * le carnet de notes. La 3D illustre et sert à vérifier un plan ; le texte ne
 * la présente jamais comme un jeu (« regardez pousser », « sous vos yeux »).
 * « Carnet » seul désigne celui en papier : ici, on crée un compte.
 *
 * L'image de tête est une année de la ferme de démonstration, tirée du plan
 * 3D de l'application. Le reste explique, dans l'ordre où un visiteur se le
 * demande : que fait-il le matin, à quoi sert le plan, que devient la saisie,
 * est-ce pour ma ferme, combien ça coûte.
 *
 * Règle de contenu : chaque affirmation se vérifie dans l'application ou dans
 * la ferme de démonstration. Pas de chiffre d'usage, pas de témoignage, pas de
 * promesse de gratuité définitive du service hébergé (Gleba-produit § Modèle
 * économique).
 */

import Link from "next/link";

import { Offres } from "@/components/abonnement/Offres";
import { AnneeFerme } from "@/components/vitrine/AnneeFerme";
import { PlanEtVue } from "@/components/vitrine/PlanEtVue";
import { TEXTE_EXISTANTS, TEXTE_OFFRE } from "@/lib/abonnement/catalogue";
import { pagePublique, type PagePublique } from "@/lib/seo/pages";
import { CHIFFRES } from "@/lib/vitrine/ferme-demo";

import { Actions, Appel, Ecran, LIEN, Prose, Section, TITRE_BLOC, TITRE_PAGE } from "./blocs";
import { FAQSection, type FAQItem } from "./FAQSection";
import { FilmFerme } from "./FilmFerme";
import { FOCUS } from "./MarketingShell";

const LIEN_TEXTE = `${LIEN} ${FOCUS}`;

/** Ateliers : une phrase, puis les pages qui en parlent, la plus générale d'abord. */
const ATELIERS: { titre: string; texte: string; pages: string[] }[] = [
  {
    titre: "Maraîchage",
    texte: "Planches, semis, plantations, rotations, arrosages et récoltes, en plein champ comme sous abri.",
    pages: ["/logiciel-maraichage", "/planification-maraichage", "/rotation-cultures-maraichage", "/itineraire-technique-maraichage", "/logiciel-potager"],
  },
  {
    titre: "Verger",
    texte: "Chaque arbre a sa fiche : variété, porte-greffe, tailles et récoltes. Vous suivez les fruits jusqu'au jus ou à la confiture.",
    pages: ["/logiciel-verger", "/logiciel-arboriculture", "/logiciel-permaculture"],
  },
  {
    titre: "Élevage",
    texte: "Animaux et lots, soins, naissances, lait, œufs, ventes. Les équidés, les chiens, les chats et les NAC ont leurs pages.",
    pages: ["/logiciel-elevage", "/logiciel-ferme-laitiere", "/logiciel-elevage-volailles", "/logiciel-elevage-ovin", "/logiciel-elevage-caprin", "/logiciel-elevage-equin", "/logiciel-elevage-canin-felin", "/logiciel-elevage-nac"],
  },
];

/** À prendre sans compte : ce que chacun peut utiliser dès maintenant. */
const RESSOURCES: { href: string; titre: string; texte: string }[] = [
  { href: "/calendrier-semis", titre: "Le calendrier des semis", texte: "67 cultures, en plein champ et sous abri, d'après les itinéraires techniques de l'INRAE." },
  { href: "/planification-maraichage", titre: "Un plan de culture sur tableur", texte: "Il calcule les dates, les plants à prévoir et les surfaces. À ouvrir dans Excel ou LibreOffice." },
  { href: "/registre-phytosanitaire", titre: "Le modèle de registre phytosanitaire", texte: "Les mentions de l'arrêté dans un tableur, et un PDF à imprimer pour noter au local phyto." },
  { href: "/registre-elevage", titre: "Le modèle de registre d'élevage", texte: "Les feuilles demandées par l'arrêté, prêtes à remplir." },
  { href: "/referentiel", titre: "Le référentiel des cultures", texte: "Plus de 200 végétaux en accès libre : besoins, variétés, voisinages, et le calendrier des principales cultures." },
  { href: "/logiciel-agricole-gratuit", titre: "Dix logiciels gratuits passés en revue", texte: "Ce que chacun offre vraiment sans payer. Nous y sommes, les autres aussi." },
];

const FAQS: FAQItem[] = [
  {
    question: "Gleba, qu'est-ce que c'est ?",
    answer:
      "Un logiciel de gestion de ferme, libre et gratuit, pensé pour les petites fermes diversifiées et les projets d'installation. Il réunit le plan de culture, le verger, l'élevage, les stocks, les registres et les factures au même endroit, sur ordinateur et sur téléphone.",
  },
  {
    question: "Combien coûte Gleba ?",
    answer: `${TEXTE_OFFRE} Le code libre et l'auto-hébergement restent gratuits. ${TEXTE_EXISTANTS}`,
  },
  {
    question: "Faut-il installer quelque chose ?",
    answer:
      "Non. Gleba s'ouvre dans le navigateur, sur ordinateur, tablette et téléphone. Si vous préférez garder la main sur le serveur, il s'installe aussi chez vous avec Docker Compose. L'assistant IA et la boutique en ligne, eux, ne sont disponibles que sur gleba.fr.",
  },
  {
    question: "Est-ce adapté à une ferme en bio ou en permaculture ?",
    answer:
      "Oui. Les rotations, les associations de cultures, les engrais verts et le calendrier lunaire y ont leur place, et le registre note les produits, les doses et les délais avant récolte. Les dates et les espacements proposés se corrigent culture par culture : c'est vous qui connaissez votre sol.",
  },
  {
    question: "Quelle différence avec Brinjel ou Ouvretaferme ?",
    answer:
      "Brinjel se concentre sur la planification des légumes. Ouvretaferme réunit le plan de culture et la vente, avec des factures et une caisse. Gleba ajoute le plan dessiné à l'échelle, la vue en 3D, le verger suivi arbre par arbre et l'élevage. Les trois publient leur code ; Ouvretaferme et Gleba gardent chacun quelques modules hors de la licence libre. Notre comparatif donne les prix et les limites de chacun, sources à l'appui.",
  },
  {
    question: "Gleba remplace-t-il un logiciel de comptabilité ?",
    answer:
      "Non. Les factures sont dans la formule gratuite ; les dépenses, la TVA et les coûts de production font partie de Complet. Gleba prépare aussi un export FEC, à faire compléter par votre comptable. Il ne produit pas de liasse fiscale et ne remplace pas un expert-comptable.",
  },
  {
    question: "Mes données sont-elles à moi ?",
    answer:
      "Oui. Chaque compte exporte ses données de ferme quand il le souhaite : un fichier CSV par table, dans une archive ZIP. La boutique en ligne et les échanges avec l'assistant n'en font pas partie. Il n'y a ni publicité ni vente de données. Le service gleba.fr est hébergé chez IONOS.",
  },
  {
    question: "À quoi sert l'assistant IA ?",
    answer:
      "Il répond à partir de vos propres données : ce qui est planté, ce qui a été récolté, la météo de la parcelle. Il peut aussi noter une récolte ou un arrosage que vous lui dictez. Ses réponses se vérifient, comme tout conseil. Il fait partie de la formule Complet.",
  },
  {
    question: "Peut-on essayer sans s'inscrire ?",
    answer:
      "Oui. La ferme de démonstration s'ouvre sans compte, avec ses planches, ses animaux et ses factures. Tout le monde la partage : n'y mettez rien de personnel.",
  },
];

function LiensAtelier({ pages }: { pages: string[] }) {
  const liens = pages.map((href) => pagePublique(href)).filter((p): p is PagePublique => !!p);
  return (
    <ul className="mt-4">
      {liens.map(({ href, titre }) => (
        <li key={href}>
          <Link href={href} className={`inline-flex min-h-11 items-center text-[16px] sm:min-h-9 ${LIEN_TEXTE}`}>{titre}</Link>
        </li>
      ))}
    </ul>
  );
}

export function HomeLanding() {
  return (
    <>
      <section aria-labelledby="titre-accueil" className="pt-10 sm:pt-12 lg:pt-14">
        <div className="relative z-10 mx-auto grid max-w-[75rem] items-end gap-x-14 gap-y-6 px-4 sm:px-6 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)]">
          <h1 id="titre-accueil" className={TITRE_PAGE}>
            Le logiciel <span className="whitespace-nowrap">de micro-ferme</span> qui&nbsp;remplace le&nbsp;carnet de&nbsp;notes
          </h1>
          <div>
            <p className="max-w-[58ch] text-[17px] leading-relaxed text-encre sm:text-lg">
              Gleba est un logiciel de gestion de ferme gratuit et libre, pour le maraîchage, le verger et l&apos;élevage. Vous
              notez semis, récoltes et soins sur votre téléphone. Les registres se remplissent, et chaque matin la liste du travail
              à faire est prête.
            </p>
            {/* La note passe devant le ciel du film : en encre, elle se lit à toutes les saisons. */}
            <div className="mt-6 [&_p]:text-encre">
              <Actions />
            </div>
          </div>
        </div>
        {/* La ferme prend toute la largeur : c'est elle qu'on vient voir. */}
        <AnneeFerme />
        <div className="mx-auto max-w-[75rem] px-4 sm:px-6">
          <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-ardoise">
            Une année à la Ferme du Bois Joli, notre ferme de démonstration&nbsp;: {CHIFFRES.planches} planches, {CHIFFRES.arbres} arbres et{" "}
            {CHIFFRES.cultures} cultures saisies dans Gleba. Elle est fictive. Le ciel et les coteaux sont un décor ajouté pour cette
            page, tout le reste vient du plan 3D de l&apos;application.
          </p>
        </div>
      </section>

      <Section
        titre="Ouvrir Gleba le matin, savoir quoi faire"
        chapeau="Les semis, les plantations, les récoltes, les soins aux animaux et les factures à envoyer tiennent dans une seule liste, du plus pressé au moins pressé."
      >
        <Ecran
          bureau={{ src: "/screenshots/aujourdhui-bureau.webp", width: 1920, height: 1080 }}
          telephone={{ src: "/screenshots/aujourdhui-telephone.webp", width: 780, height: 1380 }}
          alt="Écran Aujourd'hui de Gleba : la liste des travaux du jour, le plan de la ferme et la météo de la semaine"
          legende="L'écran Aujourd'hui de la ferme de démonstration, un vendredi matin de juillet."
        />
        <div className="mt-9 grid gap-x-14 gap-y-6 md:grid-cols-2">
          <Prose>
            <p>
              Le travail fait, vous touchez la ligne. Pour une récolte, Gleba demande la quantité et rien d&apos;autre&nbsp;: elle entre
              en stock, et le registre de culture garde la date et la planche.
            </p>
          </Prose>
          <Prose>
            <p>
              La <Link href="/carnet-de-culture">fiche de suivi des cultures</Link> se remplit ainsi au fil des jours, avec ce que vous avez
              vraiment fait. Au mois de janvier suivant, c&apos;est elle qui sert à refaire le plan.
            </p>
          </Prose>
        </div>
      </Section>

      <Section
        fond="craie"
        titre="Un plan à l'échelle, pour décider avant de planter"
        chapeau="Vous tracez vos planches, vos arbres et vos bâtiments aux vraies mesures. La vue en 3D en découle, à la date de votre choix : vous y vérifiez l'ombre, les espacements et les planches encore vides. Faites glisser la barre."
      >
        <PlanEtVue
          largeur={1920}
          hauteur={1080}
          plan={{ src: "/screenshots/plan-a-plat.webp", alt: "Plan à plat de la ferme de démonstration : verger à gauche, serre et tunnel au centre, planches de plein champ à droite" }}
          vue={{ src: "/screenshots/plan-en-3d.webp", alt: "La même ferme vue en 3D depuis le ciel, à la mi-juillet" }}
        />
        <p className="mt-5 max-w-3xl text-[17px] leading-relaxed text-encre">
          Dans l&apos;application, avancez jusqu&apos;en août pour voir ce qui fera de l&apos;ombre, ou de cinq ans pour juger
          l&apos;écart entre deux pommiers. Avec la formule Complet, une planche qui manque d&apos;eau s&apos;y voit&nbsp;: sa terre
          pâlit, puis se fend. Vous pouvez{" "}
          <Link href="/plan-3d" className={LIEN_TEXTE}>visiter la ferme en 3D</Link> sans compte, puis{" "}
          <Link href="/plan-de-ferme" className={LIEN_TEXTE}>dessiner la vôtre à partir du cadastre</Link>.
        </p>
      </Section>

      <FilmFerme />

      <Section
        fond="craie"
        titre="De la graine à la facture, une seule saisie"
        chapeau="Une culture posée sur le plan devient une ligne dans le registre, un lot en stock, puis une vente. Rien à recopier d'un cahier à l'autre."
      >
        <div className="grid gap-x-12 gap-y-14 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <Ecran
              bureau={{ src: "/screenshots/planches-de-la-saison.webp", width: 1600, height: 1000 }}
              alt="Cultures de l'année dans Gleba, planche par planche, avec les semaines de semis, de plantation et de récolte"
              tailles="(min-width: 1024px) 760px, 100vw"
            />
          </div>
          <div className="lg:col-span-4 lg:self-center">
            <h3 className={TITRE_BLOC}>L&apos;hiver, vous planifiez</h3>
            <p className="mt-2 text-[17px] leading-relaxed text-ardoise">
              Chaque culture se pose sur une planche avec des dates proposées pour votre climat. Les années précédentes restent en vue,
              et Gleba prévient quand une famille revient trop tôt. Voir la{" "}
              <Link href="/planification-maraichage" className={LIEN_TEXTE}>planification maraîchère</Link> et la{" "}
              <Link href="/rotation-cultures-maraichage" className={LIEN_TEXTE}>rotation des cultures</Link>.
            </p>
          </div>

          <div className="lg:order-4 lg:col-span-7">
            <Ecran
              bureau={{ src: "/screenshots/registre-de-la-ferme.webp", width: 1600, height: 759 }}
              alt="Registre phytosanitaire de la ferme de démonstration : date, culture, lieu, cible, produit, dose et surface"
              tailles="(min-width: 1024px) 660px, 100vw"
            />
          </div>
          <div className="lg:order-3 lg:col-span-5 lg:self-center">
            <h3 className={TITRE_BLOC}>Toute l&apos;année, les registres suivent</h3>
            <p className="mt-2 text-[17px] leading-relaxed text-ardoise">
              Traitements, soins aux animaux, entrées et sorties&nbsp;: ce que vous notez au champ alimente le{" "}
              <Link href="/registre-phytosanitaire" className={LIEN_TEXTE}>registre phytosanitaire</Link> et le{" "}
              <Link href="/registre-elevage" className={LIEN_TEXTE}>registre d&apos;élevage</Link>. Un contrôle s&apos;annonce&nbsp;? Vous
              imprimez, ou vous exportez le fichier.
            </p>
          </div>

          <div className="lg:order-5 lg:col-span-8">
            <Ecran
              bureau={{ src: "/screenshots/boutique-de-la-ferme.webp", width: 1600, height: 1000 }}
              alt="Boutique en ligne de la ferme de démonstration, vue par un client"
              tailles="(min-width: 1024px) 760px, 100vw"
            />
          </div>
          <div className="lg:order-6 lg:col-span-4 lg:self-center">
            <h3 className={TITRE_BLOC}>La récolte se vend</h3>
            <p className="mt-2 text-[17px] leading-relaxed text-ardoise">
              Le lot récolté part à l&apos;AMAP, au marché, au restaurant ou dans votre boutique en ligne, et le stock baisse d&apos;autant.
              Devis, bons de livraison et factures sont gratuits. La boutique et la gestion font partie de Complet.
            </p>
          </div>
        </div>
      </Section>

      <Section
        titre="Choisissez vos ateliers"
        chapeau="Vous n'affichez que ce que vous menez. Un maraîcher ne voit pas les brebis, et l'atelier s'ajoute le jour où elles arrivent."
      >
        <div className="grid gap-x-14 gap-y-10 md:grid-cols-3">
          {ATELIERS.map(({ titre, texte, pages }) => (
            <div key={titre}>
              <h3 className={TITRE_BLOC}>{titre}</h3>
              <p className="mt-2 text-[17px] leading-relaxed text-ardoise">{texte}</p>
              <LiensAtelier pages={pages} />
            </div>
          ))}
        </div>
        <p className="mt-9 max-w-3xl text-[17px] leading-relaxed text-encre">
          Vous vous installez&nbsp;? La page <Link href="/logiciel-micro-ferme" className={LIEN_TEXTE}>logiciel pour micro-ferme</Link> montre
          une ferme complète, puis l&apos;ordre dans lequel ouvrir vos ateliers. Vous pouvez dessiner la vôtre et chiffrer les plants
          avant d&apos;avoir le terrain.
        </p>
      </Section>

      <Section
        fond="craie"
        titre="À prendre tout de suite, sans compte"
        chapeau="Des outils que nous aurions aimé trouver plus tôt. Rien à remplir pour les télécharger."
      >
        <ul className="grid gap-x-14 md:grid-cols-2">
          {RESSOURCES.map(({ href, titre, texte }) => (
            <li key={href} className="border-t border-lin">
              <Link href={href} className={`group block py-5 ${FOCUS}`}>
                <span className={`${TITRE_BLOC} transition-colors duration-fast group-hover:text-sauge group-hover:underline group-hover:decoration-1 group-hover:underline-offset-4`}>
                  {titre}
                </span>
                <span className="mt-1 block max-w-[56ch] text-[16px] leading-relaxed text-ardoise">{texte}</span>
              </Link>
            </li>
          ))}
        </ul>
      </Section>

      <div className="px-4 pt-14 sm:px-6 sm:pt-20">
        <div className="mx-auto max-w-6xl">
          <Offres compacte />
          <div className="mt-12 grid gap-x-14 gap-y-6 md:grid-cols-2">
            <Prose>
              <p>
                Gleba est un <Link href="/licence">logiciel libre</Link>, sous licence AGPL-3.0. Son{" "}
                <a href="https://github.com/GMS64260/gleba" rel="noopener">code est public</a>&nbsp;: une coopérative, un lycée agricole ou un
                voisin bricoleur peuvent le lire, l&apos;installer et le modifier.
              </p>
            </Prose>
            <Prose>
              <p>
                Les demandes des utilisateurs et leurs votes sont visibles sur la{" "}
                <Link href="/communaute?tab=roadmap">feuille de route publique</Link>&nbsp;: ce qui est prévu, en cours et déjà livré.
              </p>
            </Prose>
          </div>
        </div>
      </div>

      <FAQSection faqs={FAQS} />

      <Appel
        titre="Commencez par votre journée de demain"
        texte="Quatre planches, un rang de pommiers ou un lot de poules suffisent. Notez votre travail pendant une semaine, puis voyez si le carnet de notes vous manque. C'est gratuit et sans carte bancaire."
      />
    </>
  );
}
