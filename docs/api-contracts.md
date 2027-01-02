# API Contracts — Gleba

> Généré le 2026-03-12 | Scan level: deep | 70+ endpoints

## Patterns communs

- **Auth** : Toutes les routes nécessitent `requireAuthApi()` (JWT via NextAuth)
- **Multi-tenancy** : Les données sont filtrées par `userId: session.user.id`
- **Pagination** : `page`, `pageSize`, `sortBy`, `sortOrder` (la plupart des endpoints GET list)
- **Soft deletes** : Factures (statut=annulee), Clients (actif=false), VenteProduit (annule=true)
- **Créations rejouables** : un envoi renvoyé sous la même clé (`x-cle-creation`) rend la première réponse. Autre contenu : 409 `DEJA_ENREGISTRE`. Pour les ventes, dépenses, factures, consommations, récoltes, cultures, arrosages, interventions, stocks d'œufs et de ruche, le même envoi annulé ou supprimé depuis : 409 `ENVOI_ANNULE`, rien n'est refait
- **Suppression de la fiche affichée** : une suppression ou une annulation qui joint `?vu=<empreinte>` (`avecEtatVu`, `src/lib/api/etat-vu.ts`) est refusée si la fiche a changé depuis : 409 `FICHE_CHANGEE`, rien n'est écrit. Sans `vu`, pas de contrôle
- **Vente ou sortie du lot affiché** : `PATCH /api/recoltes/{id}` et `PATCH /api/arbres/recoltes/{id}` acceptent `versionLue`, la version du lot montré. Lot corrigé depuis : 409 `LOT_CHANGE`, rien n'est écrit, et le message nomme le lot du moment. Sans `versionLue`, pas de contrôle. Même règle par lot de fruits dans `POST /api/arbres/transformations` (`sources[].versionLue`)
- **Lot choisi pour un document ou une caisse de commande** : une ligne de devis, de bon ou de facture reliée au stock peut dire `articleNom`, le nom lu au choix du stock (409 si le lot en a changé ; le nom ne s'enregistre pas). `PUT /api/planification/commandes/{id}/preparation` accepte `lots[].especeLue` (409 `LOT_CHANGE`). Une ligne de bon garde `caisse`, le nom de la caisse préparée qu'elle emporte : la préparation la déduit de celle-là. Une récolte portée par un document encore à livrer ou à facturer ne change plus d'espèce (409 qui nomme le document)
- **Sortie de stock à confirmer** : le refus porte un code et le même envoi repart avec l'accord : `STOCK_INSUFFISANT`, `STOCK_MIS_DE_COTE` (422, `confirmerMisDeCote`), `DAR_A_CONFIRMER` (409, avec `darVu`), `RECOLTE_PERIMEE` (`confirmerPeremption`, avec `peremptionVue` sur une consommation)
- **Auto-comptabilité** : Ventes, Récoltes, Abattages créent automatiquement des écritures comptables

---

## Module Jardin

| Méthode | Path | Description |
|---------|------|-------------|
| GET | `/api/jardin` | Planches avec positions et cultures actives (filtres `annee` et `parcelle`). `terminees=1`, réservé au plan 3D, ajoute les cultures terminées, leur dernier jour en place (`sortie`) et le dernier où elles ont pu y être (`jusque`) |
| GET | `/api/objets-jardin` | Liste des objets jardin (allées, serres, etc.) |
| POST | `/api/objets-jardin` | Créer un objet jardin |
| PUT | `/api/objets-jardin/[id]` | Modifier un objet jardin |
| DELETE | `/api/objets-jardin/[id]` | Supprimer un objet jardin |

## Module Cultures

| Méthode | Path | Description |
|---------|------|-------------|
| GET | `/api/cultures` | Lister les cultures (pagination, filtres annee/espece/planche/etat) |
| POST | `/api/cultures` | Créer une culture (valide dates, occupation, décremente stock) |
| GET | `/api/cultures/[id]` | Détail culture |
| PUT | `/api/cultures/[id]` | Mise à jour complète |
| PATCH | `/api/cultures/[id]` | Mise à jour partielle (semisFait, plantationFaite, etc.) |
| DELETE | `/api/cultures/[id]` | Supprimer (cascade récoltes) |
| PATCH | `/api/cultures/irriguer` | Noter un arrosage (ou l'annuler), cocher « à irriguer ». `planchesVues` (`{ idCulture: idPlanche ou null }`) dit la planche affichée : 409 `CULTURE_DEPLACEE` si toutes ses cultures l'ont quittée |

## Module Récoltes

| Méthode | Path | Description |
|---------|------|-------------|
| GET | `/api/recoltes` | Lister récoltes (pagination, filtres espece/culture/date) |
| POST | `/api/recoltes` | Créer récolte (valide ownership culture) |
| GET | `/api/recoltes/[id]` | Détail récolte |
| PUT | `/api/recoltes/[id]` | Modifier récolte |
| PATCH | `/api/recoltes/[id]` | Marquer vendu + auto-facture + auto-compta |
| DELETE | `/api/recoltes/[id]` | Supprimer (cleanup auto-compta) |

## Module Planches

| Méthode | Path | Description |
|---------|------|-------------|
| GET | `/api/planches` | Lister planches (pagination, recherche, filtres ilot/rotation) |
| POST | `/api/planches` | Créer planche (nom unique per-user, auto-calcul surface) |
| GET | `/api/planches/[id]` | Détail planche (id=nom, rotation, cultures, fertilisations) |
| GET | `/api/planches/[id]/history` | Historique de la planche : cultures par année, et `fertilisations` réunissant les fertilisations notées au journal (`source: "intervention"`) et les lignes importées (`source: "import"`), chacune avec `kg`, `n`, `p2o5`, `k2o` en kilos ou `nonCalcule` (`sans_fertilisant`, `sans_quantite`, `unite`, `densite`) ; `surfaceM2` de la planche ; `bilans[]` : pour chaque année de `yearsAvailable`, le bilan de fumure de la planche (même forme qu'une planche de `bilan` ci-dessous, avec le besoin de chaque culture) |
| GET | `/api/maraichage/fertilisation` | Apports de l'année par planche (`?annee=`) : `planches[]` (`plancheId`, `plancheNom`, `surfaceM2`, `total` en kg de N, P2O5 et K2O avec les éléments `partiels`, `nonComptes`, `teneursInconnues`), `total` de la ferme. Un apport non converti, ou un produit dont une teneur manque, n'est jamais compté pour zéro : l'élément concerné est `partiel`, son total est un minimum. `bilan` (campagne de la même année) : `planches[]` avec, pour `n`, `p2o5` et `k2o`, `besoin` et `apport` en kg, `ecart` (`null` si le besoin est inconnu ou sans culture), `besoinPartiel`, `apportPartiel`, `besoinInconnu`, `surfaceInconnue` (le repère existe, la planche n'a pas de dimensions), `sansCulture`, `apportsComptes` ; `cultures[]` (besoin de chacune, `null` sans repère ou sans surface ; surface moyenne occupée pendant la campagne) ; `cumul` sur trois campagnes. L'azote d'un apport y est compté en azote disponible l'année de l'apport ; un apport revient aux cultures en place ce jour-là (un couvert ne compte pas ; une culture d'hiver porte l'année de sa plantation et garde les apports du printemps, sauf dans son dernier mois, où ils sont pour la culture de l'année), sinon à la culture suivante dans l'année, sinon à son année civile. Une plante qui reste (espèce vivace, ou fiche « vivace continue ») compte chaque année jusqu'à sa clôture (`Culture.termineeLe`), l'année de la clôture au prorata des jours où elle est restée (`cultures[].partDeLAnnee`) ; année par année, une fiche plus récente de la même espèce tient la place de la précédente, sauf si elles tiennent côte à côte sur la planche, et une fiche ouverte la reprend quand celle qui l'avait remplacée est close ; une fiche « vivace continue » passe la main à la suivante, pour de bon. Une fiche close ne compte que si elle a été mise en place (étape faite sur la planche, récolte pesée, ou date de mise en place atteinte avant la clôture ; un semis en pépinière n'en est pas une). `sansPlace` : les autres cultures ne laissent aucune place à celle-ci (0 m²). `cumul.campagnesSansNote` : campagnes cultivées où la ferme n'a noté aucune fertilisation (le cumul n'y prouve pas un manque). Règles dans `src/lib/fertilisation/sejours.ts` |
| PUT | `/api/planches/[id]` | Modifier planche |
| DELETE | `/api/planches/[id]` | Supprimer (échec si cultures existent) |

## Module Espèces (Référentiel global)

| Méthode | Path | Description |
|---------|------|-------------|
| GET | `/api/especes` | Lister espèces (pagination, filtres type/famille) |
| POST | `/api/especes` | Créer espèce (Admin) |
| GET | `/api/especes/[id]` | Détail espèce (variétés, ITPs) |
| PUT | `/api/especes/[id]` | Modifier espèce |
| DELETE | `/api/especes/[id]` | Supprimer (échec si cultures/récoltes) |

## Module Variétés

| Méthode | Path | Description |
|---------|------|-------------|
| GET | `/api/varietes` | Lister variétés (filtres espece/fournisseur, inclut stock user) |
| POST | `/api/varietes` | Créer variété (Admin) |
| PUT | `/api/varietes/[id]` | Modifier variété (Admin) |
| DELETE | `/api/varietes/[id]` | Supprimer variété (Admin) |

## Module ITPs (Itinéraires Techniques)

| Méthode | Path | Description |
|---------|------|-------------|
| GET | `/api/itps` | Lister ITPs (filtres especeId) |
| POST | `/api/itps` | Créer ITP |
| GET | `/api/itps/[id]` | Détail ITP |
| PUT | `/api/itps/[id]` | Modifier ITP |
| DELETE | `/api/itps/[id]` | Supprimer ITP (échec si cultures/rotations) |

## Module Arbres (Verger)

| Méthode | Path | Description |
|---------|------|-------------|
| GET | `/api/arbres` | Lister arbres (filtres parcelle/type/zone/etat) |
| POST | `/api/arbres` | Créer arbre (auto-génère calendrier soins) |
| GET | `/api/arbres/[id]` | Détail arbre |
| PUT | `/api/arbres/[id]` | Modifier arbre |
| DELETE | `/api/arbres/[id]` | Supprimer arbre |
| GET | `/api/arbres/recoltes` | Lister récoltes arbres (filtres arbreId/year/statut) |
| POST | `/api/arbres/recoltes` | Créer récolte arbre |
| PUT | `/api/arbres/recoltes/[id]` | Modifier récolte arbre |
| PATCH | `/api/arbres/recoltes/[id]` | Marquer vendu + auto-facture |
| DELETE | `/api/arbres/recoltes/[id]` | Supprimer récolte arbre |
| GET | `/api/arbres/bois` | Lister productions bois |
| POST | `/api/arbres/bois` | Créer production bois |
| PUT | `/api/arbres/bois/[id]` | Modifier production bois |
| DELETE | `/api/arbres/bois/[id]` | Supprimer production bois |
| GET | `/api/arbres/operations` | Lister opérations arbre |
| POST | `/api/arbres/operations` | Créer opération |
| PUT | `/api/arbres/operations/[id]` | Modifier opération |
| DELETE | `/api/arbres/operations/[id]` | Supprimer opération |
| POST | `/api/arbres/[id]/generer-calendrier` | Générer calendrier soins pour un arbre |
| GET | `/api/arbres/observations` | Lister observations santé |
| POST | `/api/arbres/observations` | Créer observation santé |
| GET | `/api/arbres/pollinisation` | Matrice de pollinisation |
| GET | `/api/arbres/zones` | Lister zones verger |
| GET | `/api/arbres/taches` | Tâches verger à venir |

## Module Élevage

| Méthode | Path | Description |
|---------|------|-------------|
| GET | `/api/elevage/animaux` | Lister animaux (filtres espece/statut/lot/sexe) |
| POST | `/api/elevage/animaux` | Créer animal |
| PATCH | `/api/elevage/animaux` | Mise à jour rapide animal |
| GET | `/api/elevage/animaux/[id]` | Détail animal (généalogie, naissances, productions, soins) |
| PUT | `/api/elevage/animaux/[id]` | Modifier animal complet |
| PATCH | `/api/elevage/animaux/[id]` | Mise à jour partielle (statut, poids) |
| DELETE | `/api/elevage/animaux/[id]` | Supprimer animal |
| GET | `/api/elevage/lots` | Lister lots d'animaux |
| POST | `/api/elevage/lots` | Créer lot |
| PUT | `/api/elevage/lots/[id]/batiment` | Choisir le bâtiment du plan où loge le lot (`batimentId`, ou `null` pour le retirer) |
| GET | `/api/elevage/batiments` | Bâtiments du plan et lots logés : têtes, soins à faire, délais d'attente ; lots sans bâtiment |
| POST | `/api/elevage/batiments` | Poser un bâtiment sur le plan par ses mesures, à une place libre, et y loger des lots |
| POST | `/api/elevage/placements` | Placer des lots et des animaux sur une parcelle (`parcelleId`), ou les en retirer (`null`) : tous, ou aucun |
| GET | `/api/elevage/carte` | Pour la carte des parcelles : soins et délais de chaque lot présent et des bêtes placées seules, bâtiments du plan, animaux sans parcelle |
| GET | `/api/elevage/soins` | Lister soins (filtres animal/lot/type/fait) |
| POST | `/api/elevage/soins` | Créer soin |
| PATCH | `/api/elevage/soins` | Modifier soin |
| DELETE | `/api/elevage/soins` | Supprimer soin |
| GET | `/api/elevage/production-oeufs` | Lister productions oeufs |
| POST | `/api/elevage/production-oeufs` | Créer production oeufs |
| PATCH | `/api/elevage/production-oeufs` | Modifier production oeufs |
| DELETE | `/api/elevage/production-oeufs` | Supprimer production oeufs |
| GET | `/api/elevage/ventes` | Lister ventes produits (filtres type/date/paye) |
| POST | `/api/elevage/ventes` | Créer vente (auto-compta, met à jour statut animal) |
| PATCH | `/api/elevage/ventes` | Modifier vente (paye, facture) |
| DELETE | `/api/elevage/ventes` | Soft-delete vente |
| GET | `/api/elevage/abattages` | Lister abattages |
| POST | `/api/elevage/abattages` | Créer abattage |
| GET | `/api/elevage/consommations-aliments` | Lister consommations aliments |
| POST | `/api/elevage/consommations-aliments` | Créer consommation aliment |
| GET | `/api/elevage/naissances` | Lister naissances |
| POST | `/api/elevage/naissances` | Créer naissance |
| GET | `/api/elevage/stats` | Statistiques élevage (effectifs, production, coûts) |
| GET | `/api/elevage/analyse-couts` | Analyse coûts élevage |
| GET | `/api/elevage/mortalites` | Taux de mortalité |
| GET | `/api/elevage/taches` | Tâches élevage à venir |

## Module Comptabilité

| Méthode | Path | Description |
|---------|------|-------------|
| GET | `/api/comptabilite/clients` | Lister clients (filtres type/actif/recherche) |
| POST | `/api/comptabilite/clients` | Créer client |
| PATCH | `/api/comptabilite/clients` | Modifier client |
| DELETE | `/api/comptabilite/clients` | Soft-delete client |
| GET | `/api/comptabilite/fournisseurs` | Fiches de la ferme (`personnel: true`) puis catalogue commun (filtres type/actif/recherche) |
| POST | `/api/comptabilite/fournisseurs` | Créer une fiche de la ferme ; `partage: true` au catalogue commun, administrateur seulement |
| PATCH | `/api/comptabilite/fournisseurs` | Modifier, renommer ou réactiver (403 sur le catalogue, 404 sur la fiche d'une autre ferme) |
| DELETE | `/api/comptabilite/fournisseurs` | Effacer une fiche que rien ne cite, sinon la désactiver (`supprime`) |
| GET | `/api/comptabilite/factures` | Lister factures (filtres year/statut/type/client) |
| POST | `/api/comptabilite/factures` | Créer facture (auto-numéro) |
| PATCH | `/api/comptabilite/factures` | Modifier facture (statut, paiement) |
| DELETE | `/api/comptabilite/factures` | Soft-delete facture (annulee) |
| GET | `/api/comptabilite/revenus` | Revenus unifiés (tous modules agrégés) |
| GET | `/api/comptabilite/depenses` | Dépenses unifiées (tous modules agrégés) |
| GET | `/api/comptabilite/ventes-manuelles` | Lister ventes manuelles |
| POST | `/api/comptabilite/ventes-manuelles` | Créer vente manuelle |
| PATCH | `/api/comptabilite/ventes-manuelles` | Modifier vente manuelle |
| DELETE | `/api/comptabilite/ventes-manuelles` | Supprimer vente manuelle |
| GET | `/api/comptabilite/depenses-manuelles` | Lister dépenses manuelles |
| POST | `/api/comptabilite/depenses-manuelles` | Créer dépense manuelle |
| PATCH | `/api/comptabilite/depenses-manuelles` | Modifier dépense manuelle |
| DELETE | `/api/comptabilite/depenses-manuelles` | Supprimer dépense manuelle |
| GET | `/api/comptabilite/stats` | Statistiques comptables (CA, marges, TVA) |
| GET | `/api/comptabilite/tva` | Déclarations TVA |
| GET | `/api/comptabilite/couts-production` | Coûts de production par culture |

## Modules Transversaux

| Méthode | Path | Description |
|---------|------|-------------|
| GET | `/api/calendrier` | Événements calendrier (semis, plantations, récoltes, arrosages notés) |
| GET | `/api/taches` | Tâches à faire (tous modules) |
| POST | `/api/taches` | Créer tâche |
| GET | `/api/interventions` | Lister interventions terrain ; une fertilisation porte `apport` (`n`, `p2o5`, `k2o` en kg, `nonCalcule`) |
| POST | `/api/interventions` | Créer intervention (traçabilité phytosanitaire). `fertilisantId` relie une fertilisation à une fiche de la ferme ou du catalogue Gleba : inconnue, d'une autre ferme ou retirée des listes, elle est refusée en 400 (`champ: "fertilisantId"`) ; il est ignoré pour tout autre type. Un lien déjà posé n'est pas recontrôlé à la modification |
| GET | `/api/stocks/fertilisants` | Fiches de la ferme (`personnel: true`) puis catalogue Gleba : `id`, `nom`, `type` (nature), teneurs `n`, `p`, `k` (N, P2O5, K2O en % du produit brut), `densite`, `nDisponiblePct`, `description`, `actif`. `?inactifs=1` ajoute les fiches retirées des listes (les siennes ; celles du catalogue pour un administrateur) |
| POST | `/api/stocks/fertilisants` | Créer une fiche de la ferme (409 si elle en a déjà une de ce nom) ; `partage: true` au catalogue Gleba, administrateur seulement. Refus de validation : `error` et `champ` |
| PATCH | `/api/stocks/fertilisants` | Modifier les champs envoyés, renommer, remettre dans les listes (`actif: true`) ; 403 sur le catalogue, 404 sur la fiche d'une autre ferme. 409 pour remettre au catalogue une fiche dont le nom est déjà porté par une autre fiche active. Corriger une teneur recalcule les apports déjà notés avec la fiche. `lues` (facultatif) : valeur affichée de chaque champ envoyé ; si l'un a changé ailleurs, 409 `FICHE_CHANGEE` avec la fiche du moment dans `data`, rien n'est écrit |
| DELETE | `/api/stocks/fertilisants?id=` | Effacer une fiche de la ferme que rien ne cite, sinon la retirer des listes en gardant ses apports (`supprime`). Une fiche du catalogue est toujours retirée des listes, jamais effacée |
| GET | `/api/tracabilite` | Registre de traçabilité |
| GET | `/api/carte` | Données carte (parcelles géo) |
| POST | `/api/carte` | Créer parcelle géo |
| GET | `/api/meteo` | Données météo (cache Open-Meteo) |
| GET | `/api/agroclimat/gel` | Gel de la parcelle sur trente ans (`?parcelleId=`, sinon la parcelle de référence) : dernière gelée de printemps, première d'automne, date de prudence, saison sans gel, tendance. États `pret`, `en_preparation`, `hors_couverture`, `indisponible`, `sans_localisation` |
| GET | `/api/lunaire` | Calendrier lunaire |
| GET | `/api/sol` | Données pédologiques (SoilGrids) |
| GET | `/api/portees-creation` | Portées des clés de création, par adresse : l'écran les demande quand une saisie est validée avant l'arrivée de sa liste |

## Admin

| Méthode | Path | Description |
|---------|------|-------------|
| GET | `/api/admin/logs` | Logs de connexion |
| GET | `/api/admin/metrics` | Métriques système |

## Auth

| Méthode | Path | Description |
|---------|------|-------------|
| POST | `/api/auth/register` | Inscription utilisateur |
| POST | `/api/auth/verify` | Vérification email |
| POST | `/api/auth/resend-verify` | Renvoyer email de vérification |
| * | `/api/auth/[...nextauth]` | Routes NextAuth (signIn, signOut, session) |
