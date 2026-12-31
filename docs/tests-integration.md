# Tests d’intégration PostgreSQL

`TEST_DATABASE_URL=… node scripts/tests-integration.mjs` lance les fichiers
présents correspondant à `src/**/*.integration.test.ts`,
`src/**/integration.test.ts` (nom historique de la caisse) et
`src/**/*.postgres.test.ts` (occupation des planches, désactivation des
associations). Aucun inventaire de fichiers privés n’est nécessaire au dépôt public.
La base doit être migrée avant le lancement ; le script ne crée ni ne réinitialise
aucune base. Il refuse une `TEST_DATABASE_URL` absente ou différente d’une base
PostgreSQL locale (`localhost` ou `127.0.0.1`) nommée exactement `gleba_tests`.

Le script fixe `DATABASE_URL=TEST_DATABASE_URL`, `CAISSE_TEST_DB=oui` et
`TZ=Europe/Paris`. Vitest exécute les fichiers successivement dans un seul thread,
avec 30 secondes par test et par hook. Les options Vitest supplémentaires sont
transmises, par exemple `--reporter=json --outputFile=/chemin/preuve.json`.
Le singleton Prisma global est déconnecté et effacé entre les fichiers : les
espions posés sur ses délégués proxy ne doivent pas contaminer une autre suite.
Les gardes propres aux suites restent actives. La suite unitaire `npm test`
continue d’ignorer les tests PostgreSQL sans leurs variables d’activation.

La CI (`base-neuve`, étape « Integration tests on the shared PostgreSQL base ») crée et migre
`gleba_tests`, puis appelle ce script ; elle exécute ensuite l’attente lait sur
sa base dédiée. Avant le 2026-11-19, la CI ne lançait que l’attente lait et les
suites `*.postgres.test.ts` dépendaient d’une variable définie nulle part : elles
n’avaient jamais tourné. Aucun accès externe ni donnée réelle n’est requis.

## Dates et fuseaux

La CI lance `npm test` avec `TZ=Europe/Paris`, puis `node scripts/test-tz.mjs UTC`
pour les tests sensibles au changement de jour ou d’exercice. Ce second passage
exige les fichiers publics et inclut les suites privées présentes localement.
Conserver le pool `forks` pour les tests qui changent `process.env.TZ`. Dans les
threads Node, ce changement ne modifie pas le fuseau utilisé par `Date`.
Le banc PostgreSQL commun utilise un thread avec le fuseau fixé au démarrage.

## Suites à base dédiée

`node scripts/tests-integration-dedies.mjs [filtre]` lance les suites du tableau
ci-dessous, chacune sur la base que sa garde de nom exige. Le lanceur migre une
base modèle une seule fois, crée chaque base par copie du modèle, lance la suite
puis supprime la base. `TEST_ADMIN_DATABASE_URL` désigne un PostgreSQL local
(PostGIS) et ne sert qu’à créer et supprimer les bases de la liste `SUITES` du
script. La CI le lance dans le job `base-neuve` depuis le 2026-11-25 ; avant,
aucune de ces suites ne tournait. Leur premier lancement a montré trois tests
périmés (devise des pièces émises depuis le 2026-06-29, refus de vente pendant
un délai avant récolte), corrigés le même jour, et aucun défaut de l’application.

Les quatre fichiers `src/lib/__tests__/integration/*.postgres.ts`, hors des
globs, passent par leurs configurations `scripts/qa/vitest-*.config.mjs`.
Un filtre sans correspondance échoue avant la création du modèle. Chaque fichier
des bancs dédiés doit s’exécuter sans test ignoré. Le contrôle
`scripts/qa/exiger-tests-executes.mjs` ne s’applique pas au banc commun qui
découvre aussi les fichiers réservés aux autres bases.

### Repérer les tests restés sans exécution

Le job `base-neuve` crée un répertoire temporaire vide par passage. Vitest y
écrit `commune.json` et `lait.json`, puis un rapport par base dédiée. En fin
de passage, `scripts/bilan-tests-postgres.mjs` recherche, pour chaque test
ignoré sur la base commune, une réussite dans le même fichier, sous le même
nom complet. Deux lignes issues de `it.each` avec le même nom exigent deux
réussites. Rejouer deux fois le même cas ne suffit pas.

Pour ce rapprochement local, reprendre les commandes de la CI avec un
répertoire neuf dans `GLEBA_RAPPORTS_PG`. Demander à Vitest les rapports
`--reporter=default --reporter=json --outputFile.json=…` aux deux premières
étapes, en conservant le contrôle strict du lait. Le lanceur des suites
dédiées écrit les autres rapports et refuse un filtre dans ce mode.
Ne pas réutiliser les rapports d’un passage antérieur.

Les deux changements de TVA de la réservation décrits ci-dessous sont les
seules exceptions lorsque le schéma public ne connaît pas la colonne du
contexte fiscal. Le rapprochement échoue sur tout autre cas non exécuté.
Les tests du vérificateur se lancent avec `node --test scripts/bilan-tests-postgres.test.mjs`.

### Vérifier le parcours du champ à la comptabilité

Pour passer par les véritables écrans, vérifier la reprise après coupure et
télécharger le FEC, suivre [Rejouer une campagne agricole](parcours-navigateur.md).

Avec `TEST_ADMIN_DATABASE_URL` défini pour le serveur PostGIS local jetable,
lancer `node scripts/tests-integration-dedies.mjs parcours-maraichage`.
Le scénario crée la parcelle, la planche et la culture par les routes, enregistre
un binage puis suit la récolte. À la vente partielle, à la correction du prix,
au rejeu et à l’annulation, il compare le stock, la marge de la culture, la TVA
et les lignes du fichier des écritures comptables (FEC). D’autres cas vérifient
la saisie après une coupure, la date de récolte par rapport au traitement et
la vente sur l’exercice suivant.

Pour les droits d’un invité et la protection d’un exercice clos, lancer aussi
`node scripts/tests-integration.mjs membres/recoltes.integration.test.ts cloture.integration.test.ts`
avec `TEST_DATABASE_URL` sur la base commune migrée. Les routes sont appelées
directement avec des identités fictives, sans navigateur ni serveur de messagerie.

Avec un client Prisma généré depuis un schéma privé (assemblage), ces suites
échouent sur des colonnes absentes des migrations publiques : générer le client
du schéma public avant de les lancer.

## Suites ignorées sur la base commune

Deux cas d’annulation de réservation d’élevage dépendent de la conservation
du régime de TVA à la vente. Leur garde `CONTEXTE_FISCAL_VENTE_DISPONIBLE`
se lève dans l’assemblage complet, avec son propre schéma et ses migrations.
Vérifier alors les deux changements de régime en lançant
`node scripts/tests-integration.mjs elevage/reservations/route.integration.test.ts`
sur cette base migrée, avec `TEST_DATABASE_URL`.

Les suites du tableau sont découvertes par les globs, mais restent ignorées sans leur
variable dédiée. Ne pas faire pointer ces variables vers `gleba_tests` : leurs
gardes de nom refusent volontairement cette substitution. Utiliser le lanceur
dédié pour préparer les bases et définir les variables. L’attente lait conserve
son étape distincte dans `.github/workflows/test.yml`.

| Suite (sous `src/lib/`) | Condition d’activation et garde | Raison du maintien hors base commune |
| --- | --- | --- |
| `elevage/__tests__/attente-lait.integration.test.ts` | `GLEBA_ATTENTE_LAIT_QA_DATABASE_URL`, base `gleba_attente_lait_qa_<6 hex>` | Banc historique isolé du SQL lait ; exécuté séparément en CI. |
| `elevage/__tests__/chaine-kpi.integration.test.ts` | `GLEBA_ELEVAGE_QA_DATABASE_URL`, base `gleba_reglements_qa_<lettres/chiffres/underscores>` | Parcours élevage/comptabilité avec horloge figée et fixtures spécifiques. |
| `comptabilite/__tests__/reglements.integration.test.ts` | `GLEBA_BANQUE_QA_DATABASE_URL`, base `gleba_reglements_qa_banque_20261027_<6 hex>` | Banc dédié aux règlements, rapprochements et simulations Stripe. Fichier éventuellement absent du public. |
| `capteurs/postgres.integration.test.ts` | `CAPTEURS_TEST_DATABASE_URL=DATABASE_URL`, hôte `127.0.0.1`, base `gleba_capteurs_regression` | Agrégation/purge et contrôle des séquences sur un banc isolé. |
| `verger/__tests__/parcours.integration.test.ts` | `GLEBA_VERGER_QA_DATABASE_URL=DATABASE_URL`, base `gleba_verger_qa_corrige_20261028_<8 hex>` | Parcours complet exigeant une base QA dédiée. |
| `verger/__tests__/six-points.integration.test.ts` | Même variable et même garde que le parcours verger | Contre-vérification sur les fixtures du banc verger dédié. |
| `verger/__tests__/transformation.integration.test.ts` | Même variable et même garde que le parcours verger | Transformations et stocks sur le banc verger dédié. |
| `verger/__tests__/raccords.integration.test.ts` | `GLEBA_VERGER_RACCORDS_QA_DATABASE_URL=DATABASE_URL`, base `gleba_verger_qa_raccords_<8 hex>` | Raccords entre modules sur un banc synthétique distinct. Avec le module assistant, la création atomique d’un arbre est aussi testée, même si le nom du fichier sort des globs d’intégration. |
| `../app/api/associations/migration-famille.postgres.test.ts` | `DATABASE_URL` vers une base `gleba_jetable_*` | Rejoue un SQL qui nettoie le référentiel global des associations. |
| `../app/api/associations/migration-desactivation.postgres.test.ts` | `GLEBA_ASSOCIATIONS_QA_DATABASE_URL=DATABASE_URL`, base `gleba_jetable_associations_ci` | Rejoue deux fois la migration sur trois règles fictives et une règle témoin. |
| `agroclimat/import-safran.integration.test.ts` | `GLEBA_AGROCLIMAT_QA_DATABASE_URL`, base `gleba_agroclimat_qa_ci` | Import SAFRAN sur une base isolée. |
| `verger/__tests__/suivi-commercial.integration.test.ts` | `GLEBA_VERGER_BL_QA_DATABASE_URL=DATABASE_URL`, base `gleba_verger_bl_qa_20261028_<8 hex>` | Documents commerciaux et stocks sur un banc distinct. |

Les suites de caisse présentes dans l’arbre privé sont activées par
`CAISSE_TEST_DB=oui` et gardées par `baseTestCaisseAcceptee` : en local, elles
acceptent notamment la base du banc d’équipe `gleba_tests`, rôle `banc`, port
55434. Elles sont absentes de la CI publique ; l’activation ne contourne pas
leur garde fermée. Les suites DAR, boutique/reprise, cultures, session et
traçabilité compatibles avec `gleba_tests` sont activées par les deux URL
identiques. Les suites utilisant `estBaseTestJetable` acceptent aussi les noms
`gleba_tests_<suffixe>` ; le lanceur commun reste volontairement sur le nom exact,
compatible avec toutes les autres gardes.

La suite DOM `socle-clavier-palette-taches.test.ts` n’a plus de condition
facultative : `jsdom` et `@testing-library/dom` sont des devDependencies ; une
installation incomplète doit faire échouer le test plutôt que masquer sa recette.

Vérifier ces dépendances avec une installation neuve (`npm ci --legacy-peer-deps`
comme en CI), puis lancer
`npm test -- src/components/__tests__/socle-clavier-palette-taches.test.ts --maxWorkers=1`.
