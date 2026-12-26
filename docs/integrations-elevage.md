# Intégrations Élevage

Contrat OpenAPI lisible par une machine :

- production : `GET https://gleba.fr/api/public/elevage-openapi`
- développement : `GET /api/public/elevage-openapi`

## Authentification

Les routes `/api/elevage/*` sont isolées par exploitation et exigent une session
web Gleba. Le cookie de session ne doit jamais être communiqué à un prestataire.

Pour une intégration serveur, gleba.fr parle le protocole MCP à l’adresse
`https://gleba.fr/mcp` ; un client MCP officiel écrit les messages pour vous.
Créez un jeton personnel dans Paramètres > Connexions, en lecture seule ou avec
la saisie, puis envoyez `Authorization: Bearer glb_…`. Il se retire au même
endroit. `tools/list` donne les outils ouverts à ce jeton ; `tools/call` en
exécute un, par exemple `get_animaux`. Une suppression ou un changement en masse
renvoie d’abord ce qui va changer et attend un accord. Le service accepte
600 messages par connexion et 300 appels d’outils par exploitation, par tranche
de 15 minutes. Cette connexion fait partie de l’offre Complet ; une installation
de Gleba chez soi ne la propose pas.

## Imports disponibles

- animaux : JSON via `POST /api/elevage/animaux`, et CSV depuis l’écran
  **Animaux & Lots** ;
- collectes de lait / compteurs : JSON via
  `POST /api/elevage/collectes-lait` ;
- résultats de laboratoire : JSON via `POST /api/elevage/tests-sante` ;
- statuts sanitaires : lecture et mise à jour via
  `/api/elevage/statuts-sanitaires`.

Chaque import doit utiliser l’identifiant interne de l’animal ou du lot et
contrôler les réponses `400`, `401`, `404` et `422`. Une réponse `422` indique
une incohérence métier à corriger ou à confirmer explicitement, jamais une
erreur à ignorer.

## Lait écarté

Une traite couverte par le temps d’attente d’un soin est écartée
automatiquement, et réintégrée si le soin est corrigé ou supprimé. Une traite
écartée par l’éleveur (`ecarteAttente: true`) le reste jusqu’à ce qu’il lève
lui-même l’écartement.

- N’envoyez `ecarteAttente` que pour transmettre une décision de l’éleveur. Une
  intégration qui relit une traite puis la renvoie avec `ecarteAttente: true`
  transforme un écartement dû à un soin en décision manuelle.
- `ecarteAttente: false` lève l’écartement, sauf pendant le temps d’attente d’un
  soin : la traite reste alors écartée et la réponse l’explique dans `info`.
- Quand une écriture écarte une traite déjà transformée (collecte, soin,
  injection, changement de lot), la réponse contient `fromagesEcartes` :
  `message`, le texte à montrer, et `lots`, avec pour chaque lot de fromage les
  pièces encore en stock et les sorties déjà faites. Ce champ est absent quand
  aucun fromage n’est concerné. Rien n’est bloqué ni modifié : c’est à l’éleveur
  de vérifier ces fromages.

## Exports

- inventaire du cheptel : `/api/elevage/inventaire-cheptel` ;
- déclarations réglementaires : export depuis **Registre & pharmacie** ;
- registres PDF/archives : `/api/elevage/registre-sanitaire` et
  `/api/elevage/registre-elevage-complet`.

Le contrat est versionné par la valeur `info.version` du document OpenAPI.
