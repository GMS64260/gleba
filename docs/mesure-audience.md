# Mesure d’audience des pages publiques

La mesure passe par [Synalyse](https://github.com/GMS64260/synalyse), un logiciel
libre installé par l’éditeur. Elle est désactivée tant que les deux variables
publiques suivantes ne sont pas renseignées dans l’environnement de compilation
Next.js :

- `NEXT_PUBLIC_SYNALYSE_URL` : URL HTTPS de l’installation Synalyse, avec son
  éventuel sous-répertoire, sans identifiants, paramètres ni fragment.
- `NEXT_PUBLIC_SYNALYSE_CLE` : clé publique du site, donnée par Synalyse dans
  « Installer » (la valeur de `data-key`).

Ces valeurs sont publiques ; aucune clé d’API ni aucun secret n’est nécessaire.
Les changements nécessitent une nouvelle compilation pour être servis au client.

Le client attend une session explicitement absente et ne mesure que les chemins
publics autorisés (`src/lib/mesure-audience/pages.ts`). Les pages à jeton et le
suivi de commande sont exclus. Synalyse reçoit une requête `POST …/i` par page
vue, sans cookies (envoi et réception interdits par `credentials: "omit"`), sans
identifiant visiteur, sans titre, paramètres d’URL ou fragment. Elle porte la clé
du site, l’adresse de la page, la langue du navigateur et, pour un référent
externe, sa seule origine. Le traceur de Synalyse n’est pas chargé : rien n’est
lu ni écrit dans le stockage du navigateur pour la mesure, hormis le refus
éventuel. Ce refus, dans le bandeau ou dans `/confidentialite`, le réglage « Ne
pas me pister » et Global Privacy Control empêchent les appels suivants. Un refus
local n’attend pas la réponse du serveur de consentement.

Synalyse n’enregistre pas l’adresse IP. Il en tire, avec l’agent du navigateur, le
domaine et un sel renouvelé chaque nuit à minuit UTC, une empreinte qui ne
reconnaît plus un visiteur ensuite. La conservation des visites détaillées se
règle dans Synalyse : 395 jours, conformément au texte de confidentialité. Ce
réglage, le mode « Mesurer sans bandeau de consentement », les domaines acceptés
et les adresses exclues (postes de l’équipe, sondes) ne sont pas vérifiables par
les tests de ce dépôt.
