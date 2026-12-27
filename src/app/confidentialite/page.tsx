/**
 * DEV2 audit comptable - P0 #2
 * Politique de confidentialité (RGPD).
 *
 * Mentions obligatoires CNIL : responsable de traitement, finalités, base
 * légale, durée de conservation, droits utilisateur, contact.
 *
 * Cette page est aussi le document que Google Play confronte à la fiche
 * « Sécurité des données » de l'application Android : toute catégorie déclarée
 * dans la Play Console doit apparaître ici, et réciproquement. En cas de
 * modification des données collectées, mettre à jour les DEUX.
 */

import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import { OppositionMesureAudience } from "@/components/mesure-audience/OppositionMesureAudience"
import { GererCookies } from "@/components/GererCookies"
import { Button } from "@/components/ui/button"

export const metadata = {
  title: "Politique de confidentialité",
  description:
    "Politique de confidentialité de Gleba (RGPD) : responsable de traitement, données collectées, finalités, base légale, durées de conservation et droits.",
  alternates: {
    canonical: "https://gleba.fr/confidentialite",
  },
}

export default function ConfidentialitePage() {
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b bg-white">
        <div className="container mx-auto px-4 py-4 max-w-3xl flex items-center gap-4">
          <Link href="/">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4 mr-1" />
              Retour
            </Button>
          </Link>
          <h1 className="text-xl font-bold">Politique de confidentialité</h1>
        </div>
      </header>

      <main className="container mx-auto px-4 py-8 max-w-3xl prose prose-slate">
        <p className="lead">
          Cette politique s&apos;applique au site gleba.fr, à l&apos;application
          Android Gleba et aux boutiques en ligne hébergées par la plateforme.
        </p>

        <h2>1. Qui est responsable de vos données</h2>
        <p>Deux situations doivent être distinguées.</p>
        <ul>
          <li>
            <strong>Vous êtes membre de Gleba</strong> (vous avez un compte pour gérer
            votre exploitation). Le responsable de traitement est Guillaume Gomes,
            éditeur de la plateforme Gleba, joignable à{" "}
            <a href="mailto:contact@gleba.fr">contact@gleba.fr</a>.
          </li>
          <li>
            <strong>Vous êtes client d&apos;une boutique</strong>{" "}
            hébergée sur Gleba.
            Le responsable de traitement est le producteur dont vous consultez la
            boutique, dont l&apos;identité figure sur sa fiche publique et sur les{" "}
            <Link href="/mentions-legales">mentions légales</Link>. Gleba intervient
            alors comme sous-traitant technique, au sens de l&apos;article 28 du RGPD.
          </li>
        </ul>

        <h2>2. Données collectées</h2>

        <h3>2.1 Compte et identité</h3>
        <ul>
          <li>Nom et adresse e-mail, indispensables à la création du compte.</li>
          <li>
            Mot de passe, jamais conservé en clair : seule une empreinte bcrypt est
            stockée.
          </li>
          <li>
            Si vous choisissez la connexion Google, Google nous transmet votre
            adresse e-mail, votre nom et l&apos;état de vérification de
            l&apos;adresse. Nous ne recevons jamais votre mot de passe Google et
            un compte créé ainsi n&apos;a pas de mot de passe Gleba tant que vous
            n&apos;en définissez pas un.
          </li>
          <li>
            Identité de l&apos;exploitation : raison sociale, adresse du siège, code
            postal, commune, SIRET, téléphone et e-mail de contact.
          </li>
        </ul>

        <h3>2.2 Position géographique</h3>
        <p>
          Les contours de vos parcelles sont enregistrés sous forme de coordonnées
          géographiques. Avec votre autorisation, l&apos;application peut lire la
          position de votre appareil pour vous situer sur le plan ou dessiner une
          parcelle depuis le terrain. Cette autorisation est facultative et
          révocable à tout moment dans les réglages de votre téléphone ou de votre
          navigateur ; l&apos;application reste utilisable sans elle.
        </p>

        <h3>2.3 Données d&apos;exploitation</h3>
        <p>
          Tout ce que vous saisissez dans l&apos;outil : parcelles, planches, plans
          du jardin, cultures, semis, interventions, traitements phytosanitaires,
          irrigations, récoltes, verger et arbres, animaux, lots, suivi sanitaire,
          reproduction, productions, stocks, tâches et notes.
        </p>

        <p>
          Si vous configurez un connecteur de capteurs, Gleba reçoit les mesures que
          votre serveur de réseau ou votre outil lui envoie : valeur, unité, date,
          identifiant du capteur et, lorsqu&apos;ils sont transmis, position géographique,
          batterie et qualité du signal. Le nom, le fuseau horaire, les règles de
          décodage et le rattachement du capteur sont conservés dans votre exploitation.
          Les mesures et positions restent privées à celle-ci et sont accessibles à
          ses membres selon leurs droits. La connexion est facultative et peut être
          désactivée ou supprimée depuis les paramètres. Le jeton du connecteur est
          stocké sous forme d&apos;empreinte, jamais en clair.
        </p>

        <h3>2.4 Données financières</h3>
        <ul>
          <li>
            Écritures comptables, ventes, dépenses, factures, devis et exports
            réglementaires (FEC).
          </li>
          <li>
            Coordonnées bancaires de votre exploitation (IBAN et BIC) lorsque vous
            les renseignez pour les faire figurer sur vos factures. Elles servent
            uniquement à cet affichage : Gleba n&apos;exécute aucun paiement et
            n&apos;a accès à aucun moyen de paiement.
          </li>
          <li>
            Relevés bancaires que vous importez au format CSV : leurs opérations
            rejoignent votre comptabilité. Le fichier lui-même est conservé 30 jours
            pour vous aider en cas d&apos;échec d&apos;import et améliorer sa lecture,
            puis effacé automatiquement. Seul l&apos;administrateur de Gleba peut
            l&apos;ouvrir, et uniquement pour l&apos;assistance.
          </li>
        </ul>

        <h3>2.5 Photos, fichiers et documents</h3>
        <ul>
          <li>Photos et images que vous téléversez, y compris les fonds de plan satellite ou drone.</li>
          <li>Justificatifs comptables et pièces jointes.</li>
          <li>Registres d&apos;élevage archivés et documents générés par l&apos;application.</li>
        </ul>

        <h3>2.6 Données techniques</h3>
        <ul>
          <li>Journaux de connexion et adresse IP, à des fins de sécurité.</li>
          <li>
            Cookies, dont l&apos;adresse IP conservée sous forme hachée pour la preuve
            du consentement.
          </li>
          <li>
            Mesure d&apos;audience des pages publiques, sans cookie : date et heure,
            pages vues, site d&apos;origine, type d&apos;appareil, système, navigateur
            et langue. L&apos;adresse IP n&apos;est pas enregistrée (voir la section 11).
          </li>
          <li>
            Avec votre accord, mesure détaillée des mêmes pages : en plus, un numéro
            gardé dans votre navigateur et la campagne qui vous amène (voir la
            section 11).
          </li>
        </ul>

        <h3>2.7 Boutique en ligne</h3>
        <p>
          Pour les clients d&apos;une boutique : nom, coordonnées, commandes,
          factures et préférences de livraison, sous la responsabilité du producteur.
        </p>

        <h3>2.8 Forum et ancien salon</h3>
        <p>
          Les messages que vous publiez dans le salon de la page Communauté, avec
          votre nom et leur date d&apos;envoi. Ils sont lisibles par tous les membres
          connectés, jamais par les visiteurs ni depuis le compte de démonstration.
          Vous pouvez supprimer chacun de vos messages à tout moment ; ils sont
          effacés avec votre compte.
        </p>

        <p>
          Le forum général est également réservé aux comptes personnels connectés.
          Les sujets et réponses portent la signature publique que vous choisissez.
          Vous pouvez retirer vos propres publications ; l’équipe peut modérer les
          échanges. À la suppression du compte, vos sujets et réponses sont effacés,
          ainsi que les réponses rattachées aux sujets que vous aviez ouverts.
        </p>

        <h3>2.9 Encyclopédie collaborative</h3>
        <p>
          Les discussions publiées sur une fiche végétale sont accessibles à tous,
          avec la signature choisie, le texte et la date. Le formulaire le précise
          avant l’envoi. Les avis terrain historiques restent réservés aux membres.
          Les photos suivent leur propre procédure de proposition et de validation.
          La suppression du compte efface celles qui ne sont pas publiées, ou dont la
          fiche est privée ; les autres restent, sous la licence CC BY 4.0 acceptée à
          l&apos;envoi, avec le nom que vous aviez indiqué pour le crédit.
        </p>
        <p>
          Une proposition documentaire comprend votre texte, ses sources, le motif
          et une signature publique. Elle est visible par vous et par l’équipe de
          relecture. Après validation, son texte et sa signature sont publiés sous
          la licence CC BY 4.0 explicitement acceptée au formulaire, et conservés
          dans l’historique des versions. La suppression du compte efface les
          propositions et remplace la signature des versions publiées par
          « Ancien membre » ; ces versions restent consultables pour préserver
          l’histoire de la connaissance commune.
        </p>

        <h3>2.10 Projet de site vitrine</h3>
        <p>
          Si vous demandez un site vitrine, nous conservons votre
          projet, le domaine souhaité et le suivi de la proposition dans un dossier privé
          accessible à Guillaume et à l’équipe Gleba pour échanger avec vous. Votre acceptation de la proposition et votre demande
          d’activation sont datées et rattachées à votre compte. Ce dossier ne
          constitue pas une publication du site.
        </p>
        <p>
          Vous pouvez choisir de faire préparer une maquette par l’agent IA. Cette
          préparation est facultative : le nom, la présentation, les couleurs,
          le lien de la boutique publiée et les libellés, descriptions, prix, devise et
          unités de huit produits actifs au maximum sont alors transmis au moteur. Les commandes,
          données des acheteurs, champs de coordonnées et documents comptables
          ne sont pas ajoutés à cet envoi. Vérifiez toutefois que les textes de
          présentation ne contiennent pas d’informations personnelles inutiles.
          Les fichiers produits restent dans le
          dossier privé pour une relecture par l’équipe Gleba.
        </p>

        <h3>2.11 Applications que vous connectez</h3>
        <p>
          Vous pouvez relier à votre exploitation une application comme Claude ou
          ChatGPT. Vous donnez votre accord sur une page de Gleba et vous choisissez
          son droit : lecture seule, ou lecture et saisie. L&apos;application ne
          reçoit jamais votre mot de passe. Pour chaque connexion, Gleba conserve :
        </p>
        <ul>
          <li>le nom de l&apos;application et son site ;</li>
          <li>le droit accordé ;</li>
          <li>les dates de l&apos;accord, de la dernière utilisation et du retrait ;</li>
          <li>
            une empreinte du jeton personnel, si vous en créez un, avec ses premiers
            caractères pour le reconnaître, jamais le jeton entier ;
          </li>
          <li>la liste de ce qu&apos;elle a noté dans votre exploitation.</li>
        </ul>

        <h3>2.12 Double authentification</h3>
        <p>
          Si vous l&apos;activez, Gleba conserve la clé partagée avec votre
          application d&apos;authentification, chiffrée, et une empreinte de chaque
          code de secours, jamais le code. Tout est effacé dès que vous la
          désactivez ou que vous supprimez votre compte.
        </p>

        <h2>3. Finalités</h2>
        <ul>
          <li>Fournir les fonctions de gestion agricole que vous utilisez.</li>
          <li>Gérer votre compte, votre authentification et la sécurité du service.</li>
          <li>Relier à votre exploitation les applications que vous choisissez, et vous permettre de revoir ou d&apos;annuler ce qu&apos;elles ont noté.</li>
          <li>Produire vos documents réglementaires : registres, traçabilité, comptabilité.</li>
          <li>Traiter les commandes et la facturation des boutiques.</li>
          <li>Étudier votre demande de site vitrine et, si vous le choisissez, préparer un POC avec l’IA.</li>
          <li>Vous envoyer les e-mails nécessaires au service (vérification d&apos;adresse, réinitialisation de mot de passe, confirmations).</li>
          <li>Vous adresser des informations sur le produit, uniquement si vous ne vous y êtes pas opposé, avec un lien de désabonnement en un clic dans chaque envoi.</li>
          <li>Vous assister en cas de difficulté et corriger les défauts du service, par exemple un relevé bancaire que l&apos;import ne sait pas lire.</li>
          <li>Respecter les obligations légales, notamment comptables.</li>
        </ul>
        <p>
          Gleba n&apos;affiche aucune publicité, n&apos;utilise aucun traqueur
          publicitaire et ne vend aucune donnée.
        </p>

        <h2>4. Base légale</h2>
        <ul>
          <li><strong>Exécution du contrat et mesures précontractuelles demandées</strong> : compte, fonctionnalités, commandes et demandes de site vitrine.</li>
          <li><strong>Obligation légale</strong> : comptabilité, traçabilité, registres réglementaires.</li>
          <li><strong>Consentement</strong> : géolocalisation, notifications, cookies de marketing et de personnalisation, mesure d&apos;audience détaillée, assistant IA, connexion d&apos;une application extérieure et préparation facultative du POC de site vitrine.</li>
          <li><strong>Intérêt légitime</strong> : sécurité du service, prévention des abus, assistance et correction des défauts (fichiers de relevés bancaires conservés 30 jours), mesure d&apos;audience des pages publiques sans cookie.</li>
        </ul>

        <h2>5. Destinataires et sous-traitants</h2>
        <p>
          Vos données ne sont ni vendues, ni cédées, ni transmises à des fins
          publicitaires. Elles sont hébergées par IONOS SE sur des
          serveurs situés en Allemagne, dans l&apos;Union européenne.
          Certaines fonctions font toutefois appel à des services extérieurs :
        </p>
        <ul>
          <li>
            <strong>Assistant IA</strong> : lorsque vous l&apos;interrogez, votre
            question, les derniers messages de la conversation, un résumé
            pseudonymisé de votre exploitation (sans nom ni coordonnées de
            personnes) et, lorsque la réponse le demande, des données lues dans
            votre compte sont transmis à OpenAI (service Codex), établi aux
            États-Unis, hors de l&apos;Union européenne, qui génère la réponse.
            Ces données peuvent comprendre vos cultures, vos animaux et vos
            stocks, vos ventes et vos factures, le nom et la ville de vos clients,
            et la fiche de votre exploitation avec son SIRET, son adresse et son
            courriel de contact.
            Le traitement de ces contenus par OpenAI relève de ses propres
            conditions et de sa politique de confidentialité. Si vous ne
            souhaitez pas ce transfert, n&apos;utilisez pas l&apos;assistant : le
            reste de l&apos;application fonctionne sans lui.
            Si vous utilisez le micro, la dictée peut aussi transmettre votre
            audio au service vocal de votre navigateur.
            Les photos que vous choisissez de joindre sont également transmises
            pour analyse visuelle. Elles sont redimensionnées et leurs
            métadonnées EXIF (dont la position GPS) sont retirées avant cet envoi.
            Elles restent privées dans votre conversation Gleba et sont
            supprimées avec celle-ci. Évitez d&apos;y inclure des personnes ou
            des documents personnels sans nécessité.
          </li>
          <li>
            <strong>Application que vous connectez</strong> : quand vous vous en
            servez, ce qu&apos;elle lit dans votre exploitation est envoyé à son
            éditeur, Anthropic pour Claude ou OpenAI pour ChatGPT. Rien ne part tant
            que vous ne vous en servez pas. Ces données peuvent comprendre vos
            cultures, vos animaux et vos stocks, vos ventes et vos factures, le nom et
            la ville de vos clients, les commandes de votre boutique avec le message
            du client, et la fiche de votre exploitation avec son SIRET, son adresse
            et son courriel de contact. Vous avez choisi cet éditeur : il les traite
            selon ses propres règles et le contrat que vous avez avec lui, y compris
            hors de l&apos;Union européenne. Vous retirez votre accord à tout moment
            dans <strong>Paramètres</strong>, rubrique <strong>Connexions</strong>.
            Changer de mot de passe déconnecte toutes vos applications. Pour ce
            qu&apos;une application a déjà lu, adressez-vous à son éditeur.
          </li>
          <li>
            <strong>POC du site vitrine</strong> : si vous demandez explicitement
            sa préparation, les informations de boutique décrites ci-dessus sont
            transmises à OpenAI (service Codex, États-Unis) par le moteur Hermes,
            dans les mêmes conditions de traitement et de transfert que
            l’assistant IA. La demande de site et l’aperçu fonctionnent sans
            cette préparation facultative.
          </li>
          <li>
            <strong>Météo, sol et eau</strong> : les coordonnées de la parcelle
            concernée sont envoyées à Open-Meteo, à SoilGrids (ISRIC) et au service
            public Hub&apos;Eau afin d&apos;obtenir prévisions, données pédologiques
            et données hydrologiques. Aucune information de compte ne les accompagne.
          </li>
          <li>
            <strong>Station météo personnelle</strong> : si, et seulement si, vous en
            configurez une, l&apos;application interroge le service de votre
            fabricant avec les identifiants que vous fournissez.
          </li>
          <li>
            <strong>Abonnement au service Gleba</strong> : si vous souscrivez,
            Stripe traite votre paiement, vos coordonnées de facturation et vos
            justificatifs. Les données de carte sont saisies chez Stripe et ne
            transitent pas par Gleba. Nous conservons les identifiants techniques
            du contrat, votre formule, les périodes payées et la preuve de votre
            accord. Ce traitement est distinct des ventes de votre exploitation.
          </li>
          <li>
            <strong>Envoi d&apos;e-mails</strong> : un prestataire SMTP achemine les
            messages transactionnels.
          </li>
          <li>
            <strong>Connexion Google</strong> : si vous utilisez « Continuer avec
            Google », l&apos;authentification est effectuée par Google (Google
            Ireland Ltd), qui nous communique uniquement votre identité (nom,
            e-mail, vérification de l&apos;adresse). L&apos;usage que Google fait
            de vos données est décrit dans sa propre politique de confidentialité.
            Cette méthode de connexion est facultative : l&apos;inscription par
            e-mail et mot de passe reste toujours disponible.
          </li>
          <li>
            <strong>Mesure d&apos;audience</strong> : Synalyse, logiciel libre installé
            sur un serveur de l&apos;éditeur (hébergé chez IONOS) ;
            aucune donnée de mesure n&apos;est transmise à un tiers.
          </li>
          <li>
            <strong>Films de démonstration</strong> : ils sont diffusés depuis nos
            serveurs, sans lecteur extérieur. Aucune donnée n&apos;est transmise à
            YouTube quand vous les regardez sur ce site, par exemple sur la page{" "}
            <Link href="/videos/un-matin-a-la-ferme">Une journée à la ferme</Link>.
          </li>
        </ul>

        <h2>6. Durée de conservation</h2>
        <ul>
          <li>Compte et données d&apos;exploitation : tant que le compte existe, puis 3 ans après le dernier accès.</li>
          <li>
            Capteurs connectés : les mesures détaillées sont purgées par journées
            complètes après le seuil de 90 jours, après conservation des agrégats
            journaliers. Ceux-ci, ainsi que les réglages et la dernière position
            transmise, restent jusqu&apos;à la suppression du capteur, du connecteur
            ou des données de l&apos;exploitation.
          </li>
          <li>
            Applications connectées : la liste de ce qu&apos;elles ont noté est gardée
            12 mois. Une application qui ne sert pas pendant 90 jours perd son accès.
            Un jeton personnel reste valable jusqu&apos;à son retrait ou jusqu&apos;à un
            changement de mot de passe. Une connexion retirée ou éteinte est effacée au
            bout de 12 mois. Un accord que l&apos;application n&apos;a jamais utilisé est
            effacé dans les deux jours.
          </li>
          <li>Données comptables : 10 ans (Code de commerce, art. L123-22).</li>
          <li>Fichiers de relevés bancaires importés : 30 jours, puis effacement automatique.</li>
          <li>Journaux de connexion : 12 mois.</li>
          <li>Choix de cookies : 3 ans, puis le bandeau vous les redemande.</li>
          <li>
            Mesure d&apos;audience : détail des visites 13 mois, et jusqu&apos;à 6 mois de
            plus dans nos sauvegardes ; ensuite, seulement des comptes par jour.
            Numéro de la mesure détaillée : 3 ans au plus dans votre navigateur.
          </li>
        </ul>
        <p>
          En cas de suppression de votre compte, ces durées ne s&apos;appliquent plus
          qu&apos;aux catégories que la loi impose de conserver.
        </p>

        <h2>7. Supprimer votre compte et vos données</h2>
        <p>
          Vous pouvez supprimer votre compte vous-même, à tout moment, depuis{" "}
          <strong>Paramètres</strong>, rubrique <strong>Compte et sécurité</strong>. La
          suppression est immédiate et définitive, et un e-mail de confirmation vous
          est envoyé. Vous pouvez aussi effacer vos seules données d&apos;exploitation
          en conservant votre compte.
        </p>
        <p>
          La procédure détaillée, la liste de ce qui est supprimé et de ce qui est
          conservé figurent sur la page{" "}
          <Link href="/suppression-compte">Supprimer mon compte</Link>.
        </p>
        <p>
          Les fiches de référentiel que vous avez explicitement choisi de partager
          avec la communauté (espèces, variétés, itinéraires techniques, races) ne
          sont pas supprimées : elles restent utiles aux autres membres et sont
          réattribuées au compte « Communauté Gleba », détachées de votre identité.
          Vous pouvez les repasser en privé avant de supprimer votre compte si vous
          souhaitez qu&apos;elles disparaissent avec lui. Une fiche privée reste aussi si
          elle sert encore à un autre membre, à une fiche partagée ou à une rotation
          commune. Elle ne porte plus votre nom, n&apos;est pas proposée aux autres et
          s&apos;efface quand plus aucun membre ne l&apos;a dans ses données, sauf si elle
          est signalée, si elle figure dans une association de cultures ou si elle porte
          des contributions à l&apos;encyclopédie.
        </p>

        <h2>8. Vos droits</h2>
        <p>
          Conformément au RGPD et à la loi Informatique et Libertés, vous disposez
          d&apos;un droit d&apos;accès, de rectification, d&apos;effacement, de
          limitation, de portabilité et d&apos;opposition. L&apos;application vous
          permet d&apos;exercer directement l&apos;essentiel de ces droits :
          consultation et correction de vos données dans chaque écran, export complet
          au format lisible depuis les paramètres, et suppression de votre compte.
        </p>
        <p>
          Pour toute autre demande, écrivez à{" "}
          <a href="mailto:contact@gleba.fr">contact@gleba.fr</a>. Si vous êtes client
          d&apos;une boutique, adressez-vous au producteur concerné. Vous pouvez
          également introduire une réclamation auprès de la CNIL{" "}
          <a href="https://www.cnil.fr/" target="_blank" rel="noopener noreferrer">
            (cnil.fr)
          </a>
          .
        </p>

        <h2>9. Sécurité</h2>
        <p>
          Les échanges avec l&apos;application sont chiffrés en transit via HTTPS.
          Les mots de passe sont hachés. Les justificatifs comptables, fonds de plan
          et registres archivés sont stockés hors de la racine publique du site et
          servis uniquement après vérification que vous en êtes le propriétaire.
        </p>

        <h2>10. Application Android</h2>
        <p>
          L&apos;application Android est une enveloppe qui affiche le site gleba.fr :
          elle ne collecte rien de plus que ce qui est décrit ci-dessus et ne contient
          aucun kit publicitaire ni outil de mesure tiers. Comme sur le site, les pages
          publiques affichées sans être connecté font l&apos;objet de la mesure
          d&apos;audience décrite en section 11. Elle demande deux
          autorisations, toutes deux facultatives : la position, pour vous situer sur
          vos parcelles, et les notifications, pour vous alerter sur vos tâches et
          rappels. Vous pouvez les refuser ou les retirer dans les réglages Android.
        </p>

        <h2>11. Cookies</h2>
        <p>
          Le site utilise des cookies essentiels, toujours actifs, pour la session, le
          panier et la sécurité, et, avec votre consentement, des cookies de marketing
          et de personnalisation, ainsi que le numéro de la mesure d&apos;audience
          détaillée. Vous pouvez modifier ou retirer votre choix à tout
          moment :
        </p>
        <p>
          <GererCookies />
        </p>

        <h3>Mesure d&apos;audience</h3>
        <p>
          Pour savoir quelles pages sont lues et si le site fonctionne bien, la
          fréquentation des pages publiques (accueil, pages de présentation, pages
          légales, connexion et boutiques publiques) est mesurée avec Synalyse, un
          logiciel libre installé sur un serveur de l&apos;éditeur. Rien n&apos;est mesuré
          une fois connecté à l&apos;application.
        </p>
        <p>
          <strong>Sans action de votre part, la mesure n&apos;écrit rien dans votre
          navigateur</strong> et fonctionne sans cookie. Elle porte sur la date et l&apos;heure, les
          pages vues, le site ou le moteur de recherche d&apos;origine, le type
          d&apos;appareil, le système, le navigateur et la langue. L&apos;adresse IP
          n&apos;est jamais enregistrée : elle sert, avec le type de navigateur, à
          calculer un code, gardé avec ces informations, pour ne pas compter deux fois
          le même visiteur dans la journée. Ce code change chaque nuit, à 1 h ou 2 h du
          matin selon la saison :
          ensuite, vous n&apos;êtes plus reconnu.
          Le détail des visites est supprimé au bout de 13 mois ; il ne reste alors que
          des comptes par jour, par exemple le nombre de visites d&apos;une page. Ces
          données ne sont ni transmises à un tiers, ni croisées avec votre compte, ni
          utilisées pour vous suivre sur d&apos;autres sites.
        </p>
        <p>
          <strong>Avec votre accord, la mesure est détaillée</strong> : nous voulons
          savoir comment les visiteurs découvrent Gleba, ce qu&apos;ils lisent d&apos;une
          visite à l&apos;autre et quelles annonces sont utiles. Un numéro tiré au hasard
          est alors écrit dans votre navigateur, pour 3 ans au plus, et relie vos
          visites de ces mêmes pages. S&apos;y ajoute le nom de la campagne quand vous
          arrivez par un lien qui en porte un. Ces visites sont gardées à part des
          premières, sur le même serveur et pour la même durée. Elles ne sont ni
          transmises à un tiers, ni croisées avec votre compte, ni utilisées pour vous
          suivre sur d&apos;autres sites. Vous retirez votre accord par « Modifier mes
          choix de cookies », plus haut : le numéro est effacé aussitôt.
        </p>
        <p>
          Vous pouvez vous opposer à toute mesure ci-dessous, ou en refusant dans le
          bandeau cookies : vos visites ne sont alors plus comptées. Le réglage « Ne pas
          me pister » de votre navigateur est également respecté.
        </p>
        <OppositionMesureAudience />

        <p className="text-xs text-slate-500 mt-12">
          Dernière mise à jour : 2026-12-27, version 2.14.
        </p>
      </main>
    </div>
  )
}
