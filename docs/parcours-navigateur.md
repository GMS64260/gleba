# Rejouer une campagne agricole

L’essai commence sur une ferme fictive. On effectue les gestes dans Gleba, puis on compare l’écran, les enregistrements PostgreSQL et le fichier comptable téléchargé. Chaque scénario a son propre compte. Les références du catalogue viennent des migrations.

## Préparer une copie de test

Utiliser un clone de développement local avec Node 24, npm et Docker. La machine doit pouvoir démarrer un conteneur PostGIS et disposer d’un navigateur Chromium de test. L’installation des bibliothèques système peut demander les droits d’administration sur Linux.

```sh
npm ci --legacy-peer-deps
node node_modules/prisma/build/index.js generate
npm ci --prefix tests/parcours --ignore-scripts
node tests/parcours/node_modules/@playwright/test/cli.js install --with-deps chromium --only-shell
node --test tests/parcours/*.test.mjs
node node_modules/typescript/bin/tsc --noEmit -p tests/parcours/tsconfig.json
```

Le lanceur refuse les fichiers `.env` et `.env.*` à la racine et sous `prisma/`, hormis `.env.example`. Utiliser une autre copie si le poste contient déjà une configuration. Le lanceur crée sa propre base, choisit ses ports sur `127.0.0.1` et applique les migrations. Il n’accepte ni adresse de serveur applicatif ni base existante. Il copie l’application sans les fichiers utilisateurs de `public/uploads`. L’arrêt normal, y compris Ctrl+C, supprime la copie et le conteneur avec ses volumes.

## Choisir le contrôle

```sh
node tests/parcours/lancer.mjs rapide
node tests/parcours/lancer.mjs campagne --preuves
node tests/parcours/lancer.mjs tous --preuves
```

Pour une seconde passe avec WebKit et un profil tactile d’iPhone, installer le moteur de test puis demander le groupe voulu.

```sh
node tests/parcours/node_modules/@playwright/test/cli.js install --with-deps webkit
node tests/parcours/lancer.mjs rapide --webkit --preuves
```

| Groupe | Opérations et critères de réussite |
| --- | --- |
| `rapide` | Sur téléphone simulé, peser 10 kg, perdre la réponse après écriture, recharger et ressaisir. Un seul lot et 10 kg affichés. Au bureau, refuser 11 kg, vendre 6 kg à 2 €, contrôler le FEC et annuler. |
| `campagne` | Dessiner la parcelle, créer une planche de 1 × 10 m, semer 100 radis personnels, noter 12,5 L malgré la pluie, saisir un traitement avec trois jours de délai. Reprendre le parcours rapide à la date limite. |
| `delai` | Récolter 5 kg la veille de la fin du délai. Le téléphone avertit. Le bureau ne peut pas vendre ce lot après le délai, même en demandant une facture. Aucun mouvement comptable. |
| `incidents` | Double pression pendant un envoi lent sur petit écran, zéro, date avant la plantation, coupure avant envoi, réponse perdue, correction, deuxième cagette voulue, onglet fermé et confirmation quittée au clavier. Vérifier le nombre de lots et le cumul. |
| `verger` | Cueillir 7,5 kg sur le pommier, vérifier qu’un règlement sans mode est incomplet, vendre à crédit à 1,60 €/kg, contrôler le compte de produits et annuler. |
| `elevage` | Cocher une tâche hors connexion, fermer l’onglet, rouvrir en ligne, perdre la réponse et retrouver la connexion. Tester aussi le report par une autre session et la même échéance cochée depuis deux appareils. |
| `commerce` | Refuser un nom ambigu, choisir la bonne fiche, perdre la réponse après facturation et retrouver la vente par une simple lecture. Contrôler l’avoir et le retour physique, le refus d’une deuxième vente sur un écran resté ouvert, le passage de décembre à janvier et l’arrondi de 2,5 kg à 4,27 €/kg. Sur 360 px de large, un SIREN manquant doit afficher le motif sur place, sans produire de faux fichier. |
| `encaissement` | Facturer 6 kg à 2 €/kg. Interrompre la confirmation d’un virement de 5 €, vérifier qu’il n’est compté qu’une fois, refuser 8 € et accepter les 7 € restants. Vérifier la facture soldée, les 4 kg restants et les sept lignes du FEC. Sur une deuxième ferme, confirmer le virement et couper seulement la lecture du solde. |

La tâche `parcours` du workflow `Tests` exécute `rapide` sur les demandes de fusion vers `main` et les envois sur `main`. Exécuter `tous` avant livraison et après modification de la synchronisation, de la traçabilité, du stock ou des écritures. Chaque groupe redémarre le serveur de développement. Un échec, un scénario ignoré, un succès après relance ou une suite vide invalident le passage. Les tests de règles et de [routes sur PostgreSQL](tests-integration.md) restent complémentaires.

Avec `--preuves`, le lanceur indique un répertoire temporaire privé. Il garde les captures des écrans après connexion, les FEC téléchargés et le PDF de l’avoir fictif. Chaque groupe réussi laisse un fichier JSON avec le moteur, les scénarios, leur identifiant et leur durée. L’identifiant préfixe les pièces correspondantes. Le contrôle porte aussi sur le nom du FEC, son exercice et ses 18 colonnes. Le PDF de l’avoir est relu pour vérifier le montant, le destinataire, la référence d’origine et l’absence de demande de paiement. Un groupe interrompu peut laisser des captures sans bilan. Conserver les pièces utiles avec le commit testé et le nom du groupe. Les données doivent rester fictives.

## Contrôler la même ferme au bureau et sur téléphone

Sur l’ordinateur de test, lancer une seule des commandes suivantes. Sans option, le réseau reste intact. Avec `--coupure`, le relais interrompt le corps de la première pesée acceptée après un octet. Un refus et une nouvelle présentation de la même clé passent normalement. Avec `--coupure-vente`, le relais remplace la première confirmation de vente de récolte par une erreur de passerelle HTTP 504. Avec `--coupure-reglement`, le corps du premier règlement est coupé après le statut 201 qui confirme son enregistrement. Avec `--coupure-solde`, la confirmation arrive puis la première relecture de cette pièce reçoit une erreur 504. Chaque perturbation intervient une seule fois après l’écriture en base.

```sh
node tests/parcours/lancer.mjs manuel
node tests/parcours/lancer.mjs manuel --coupure
node tests/parcours/lancer.mjs manuel --coupure-vente
node tests/parcours/lancer.mjs manuel --coupure-reglement
node tests/parcours/lancer.mjs manuel --coupure-solde
```

1. Attendre le démarrage de Next. Lire le fichier temporaire affiché par le lanceur. Il contient l’adresse exacte et deux comptes. Le premier permet de créer la campagne depuis la parcelle. Le second dispose de radis prêts à récolter, d’un pommier et de deux clients homonymes. Le fichier disparaît à l’arrêt. Garder ces accès hors des captures et des tickets.
2. Sur un Android de test relié en USB et autorisé sur le poste, exécuter la commande `adb reverse` affichée. Ouvrir la même adresse de connexion que sur l’ordinateur, avec le même compte. La [redirection de port Android](https://developer.android.com/develop/ui/views/layout/webapps/access-local-server) permet de garder le serveur sur la boucle locale. Ne pas publier le serveur de développement sur Internet.
3. Sur le téléphone, ouvrir la saisie de récolte. Vérifier le clavier décimal et la virgule, saisir 10 kg, puis enregistrer. Avec `--coupure`, attendre le message de confirmation incomplète. Recharger la page, ressaisir exactement la même pesée et choisir « Non, c’est le même ». Vérifier le cumul de 10 kg et un seul lot au bureau.
4. Essayer de vendre 11 kg, puis 6 kg à 2 €. Il reste 4 kg. Dans Comptabilité, vérifier et télécharger le FEC. La pièce de vente doit avoir 12 € au débit du compte client, 11,37 € de produit et 0,63 € de TVA au crédit. Sans facture, annuler la vente doit rétablir les 10 kg et retirer ces trois lignes.
5. Pour une vente facturée, recommencer sur une ferme neuve avec `--coupure-vente`. Récolter 10 kg, puis en vendre 6 à 2 € en cochant la création d’une facture. Saisir le nom commun aux deux clients, observer le refus, puis choisir la fiche de Pau. À l’alerte « Vente à vérifier », choisir « Vérifier le lot ». Vérifier le client, le prix et la présence d’une seule facture dans « Factures émises ». Émettre un avoir intégral. Le stock reste à 4 kg jusqu’au retour physique. Après ce retour, il reste deux pièces opposées et 10 kg en stock.
6. Pour tester les encaissements, repartir sur une ferme neuve pour chaque coupure. Refaire la facture de 12 € et la garder ouverte sans émettre d’avoir. Dans « Factures émises », choisir « Règlements ». La vente directe est déclarée payée par défaut, sans virement détaillé. Saisir un premier virement de 5 € pour remplacer ce pointage par le montant réellement reçu. Avec `--coupure-reglement`, le solde doit se mettre à jour malgré le corps de réponse incomplet. Avec `--coupure-solde`, utiliser « Actualiser le solde ». Vérifier qu’il y a un seul virement, 5 € réglés et 7 € à payer. Saisir 8 € et vérifier le refus. Corriger à 7 €, rouvrir la pièce et vérifier que le solde est nul. Dans le FEC, les deux virements débitent la banque et créditent le même compte client. La vente et sa TVA n’apparaissent qu’une fois.
7. Dans Élevage, ouvrir la tournée en ligne, créer une tâche et vérifier sa présence. Passer hors ligne, cocher « Fait » et vérifier « 1 à synchroniser ». Fermer l’onglet, rétablir le réseau puis rouvrir la tournée. La tâche est acquittée une seule fois. La redirection USB peut rester joignable en mode avion. Vérifier le badge « Hors ligne » et retirer temporairement la redirection pour éprouver une indisponibilité du serveur.
8. Terminer avec Ctrl+C. Supprimer la redirection avec `adb reverse --remove tcp:PORT` en remplaçant `PORT` par celui indiqué. Fermer les onglets et effacer les données du site sur le téléphone. Le serveur manuel s’arrête aussi après une heure.

## Signaler une anomalie

Ces essais n’écrivent rien dans le registre des bugs de production. Une trace de test peut décrire une panne de la machine ou une attente mal placée. Pour un défaut confirmé dans Gleba, vérifier les doublons dans le registre et y déposer une fiche par cause, préfixée `QA`. Compléter une fiche existante si elle décrit déjà le problème. Conserver la référence renvoyée par Gleba.

- Indiquer la version et les modules testés, le modèle ou le profil simulé, le navigateur, la page et la connexion.
- Reprendre les gestes sur une ferme fictive. Donner l’attendu, l’observé, l’écart de quantité ou de montant et la pièce de contrôle.
- Ajouter le scénario de régression et le résultat avant et après correction. Distinguer une correction locale d’une version déployée et vérifiée.
- Ne joindre ni fichier d’accès, ni journal brut, ni donnée d’une ferme réelle.

## Interpréter le résultat

- Les contextes tactiles utilisent les profils Pixel 7 sur Chromium et iPhone 13 sur WebKit. Vérifier séparément le clavier natif, la mise en veille, le navigateur installé et les radios sur les appareils visés. La redirection USB décrite ici concerne Android.
- La météo est fictive, avec 7 mm de pluie par jour. Le navigateur automatisé coupe les requêtes vers les sites externes, dont les fonds de carte. Il dessine réellement le polygone. En manuel, ne saisir que des données d’essai.
- La saisie rapide réutilise pendant 24 heures une clé locale liée à la personne, à la ferme et à la culture. Elle ne sauvegarde ni poids ni notes. Elle exige de ressaisir les valeurs après rechargement. Si le stockage est bloqué ou si l’on change d’appareil, vérifier le lot avant de recommencer.
- Sur le bureau, « Vérifier le lot » relit le lot initial. Si une vente est présente, vérifier le client et le montant, car elle peut venir d’un autre appareil. Si la quantité reste intacte, il faut confirmer soi-même une nouvelle tentative. Une relecture impossible ne valide rien.
- La tournée utilise son service worker et IndexedDB. L’essai de fermeture couvre la réouverture **après** retour du réseau. Tester aussi le réveil, la fermeture forcée et la réouverture encore hors ligne sur appareil physique avec le cache normal du navigateur et une version compilée de test. Le serveur de développement et les interceptions de requêtes modifient la mise en cache des scripts.
- Les exports sont vérifiés sur les données et le paramétrage de la ferme témoin. Les envois de courriels, paiements externes et connexions à des services tiers restent hors de ce banc.

Pour chaque essai physique, relever le commit, le modèle, le système, le navigateur ou l’application installée, l’état du réseau, le dernier geste, les quantités avant et après, les références des pièces et le résultat. En cas d’écart, conserver l’état fautif avant de recommencer. Ajouter un cas qui reproduit l’écart au niveau le plus précis possible et rejouer le parcours complet.
