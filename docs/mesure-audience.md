# Mesure d’audience des pages publiques

La mesure passe par [Synalyse](https://github.com/GMS64260/synalyse), un logiciel
libre installé par l’éditeur. Elle est désactivée tant que les deux variables
publiques suivantes ne sont pas renseignées dans l’environnement de compilation
Next.js :

- `NEXT_PUBLIC_SYNALYSE_URL` : URL HTTPS de l’installation Synalyse, avec son
  éventuel sous-répertoire, sans identifiants, paramètres ni fragment.
- `NEXT_PUBLIC_SYNALYSE_CLE` : clé publique du site, donnée par Synalyse dans
  « Installer » (la valeur de `data-key`).

Une troisième, facultative, ouvre la mesure détaillée :

- `NEXT_PUBLIC_SYNALYSE_CLE_ACCORD` : clé publique d’un **second site** de
  Synalyse, hors du mode sans bandeau. Absente, rien n’est jamais envoyé en
  détail ni écrit dans le navigateur.

Ces valeurs sont publiques ; aucune clé d’API ni aucun secret n’est nécessaire.
Les changements nécessitent une nouvelle compilation pour être servis au client.

Le client attend une session explicitement absente et ne mesure que les chemins
publics autorisés (`src/lib/mesure-audience/pages.ts`). Les pages à jeton et le
suivi de commande sont exclus. Synalyse reçoit une requête `POST …/i` par page
vue, sans cookies (envoi et réception interdits par `credentials: "omit"`), sans
identifiant visiteur dans la mesure anonyme, sans titre, paramètres d’URL ou fragment. Elle porte la clé
du site, l’adresse de la page, la langue du navigateur et, pour un référent
externe, sa seule origine. Le traceur de Synalyse n’est pas chargé : rien n’est
lu ni écrit dans le stockage du navigateur pour la mesure, hormis le refus
éventuel. Ce refus, dans le bandeau ou dans `/confidentialite`, le réglage « Ne
pas me pister » et Global Privacy Control empêchent les appels suivants. Un refus
local n’attend pas la réponse du serveur de consentement.

## Mesure détaillée, avec accord

Un visiteur qui accepte « Mesure d’audience détaillée » dans le bandeau envoie
chaque page publique deux fois : au premier site, comme tout le monde, et au
second, avec un numéro tiré au hasard (`gleba-mesure-visiteur`, stockage local)
et les seuls paramètres `utm_*` de l’adresse. Le premier garde ainsi des totaux
complets et anonymes ; le second dit d’où viennent les visiteurs et ce qu’ils
lisent d’une visite à l’autre, pour ceux qui l’ont accepté. Les deux ne
s’additionnent pas.

- L’accord porte sur un texte précis (`ACCORD_MESURE` dans
  `src/lib/consentement-cookies.ts`) : **changer ce que la mesure détaillée
  recueille demande de changer cette valeur**. Un accord donné sur un autre texte
  n’ouvre pas la mesure détaillée : ceux d’avant le 22 décembre 2026 portaient sur
  des « statistiques anonymes, sans cookie ». Ces visiteurs restent comptés ainsi,
  et le bandeau ne revient qu’au bout des trois ans de leur choix.
- Le numéro est effacé à chaque nouveau choix et n’est plus lu au bout de
  trois ans, comme l’accord. Un refus arrête les deux mesures.
- La page où l’accord est donné est envoyée à ce moment-là : c’est souvent celle
  qui porte la campagne.

## Ce que garde Synalyse

Synalyse n’enregistre pas l’adresse IP. Il en tire, avec l’agent du navigateur, le
domaine et un sel renouvelé chaque nuit à minuit UTC, une empreinte qui ne
reconnaît plus un visiteur ensuite. La conservation des visites détaillées se
règle dans Synalyse : 395 jours, conformément au texte de confidentialité. Ce
réglage, le mode « Mesurer sans bandeau de consentement », les domaines acceptés
et les adresses exclues (postes de l’équipe, sondes) ne sont pas vérifiables par
les tests de ce dépôt.
