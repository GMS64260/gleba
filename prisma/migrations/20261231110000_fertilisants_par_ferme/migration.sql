-- Des fertilisants propres à chaque ferme, et un catalogue Gleba remis d'aplomb.
--
-- La table était commune à tous les comptes et le nom servait de clé : une ferme
-- ne pouvait pas décrire son compost ni le sac acheté à la coopérative. Une
-- fiche porte désormais un propriétaire (`user_id` ; NULL = catalogue Gleba),
-- un nom affiché distinct de sa clé, la part de son azote disponible l'année de
-- l'apport (`n_disponible_pct`) et un drapeau `actif`. Les clés existantes ne
-- bougent pas : aucun apport, aucun stock, aucune intervention n'est réécrit.
--
-- Catalogue (fiches sans propriétaire uniquement) : natures ramenées à six
-- identifiants, teneurs N, P2O5 et K2O en % du produit BRUT, densités des
-- produits épandus au volume, part d'azote disponible. Ce qui change de façon
-- visible :
--   * purins et urine étaient dix fois trop riches (grammes par litre lus comme
--     des pour cent) ;
--   * « Compost maison » et « Fumier composté » portaient des teneurs sur
--     matière sèche ;
--   * trois doublons sortent des listes de choix sans être effacés : « Cendre
--     de bois », « Farine de sang », et l'un des deux « Purin d'ortie ».
-- Les kilos affichés pour les apports déjà notés avec ces fiches sont recalculés
-- d'après les nouvelles teneurs. `prix`, `stock`, `ca`, `mg` et `s` ne sont pas
-- touchés. Valeurs moyennes : un produit analysé peut s'en écarter.
--
-- Une fiche rangée sous la nature « liquide » fait lire en litres les
-- fertilisations IMPORTÉES qui la citent (la table n'a pas de colonne d'unité) ;
-- les purins du catalogue, de densité 1, gardent donc la même masse.
--
-- Retour arrière des données : les anciennes teneurs ne sont pas conservées ;
-- la sauvegarde d'avant bascule fait foi.
-- Retour arrière du code : la base doit revenir avec lui. L'ancien code ne
-- connaît pas `user_id` : il montrerait à toutes les fermes les fiches créées
-- depuis par chacune. À défaut de restaurer la base, retirer d'abord ces
-- fiches (après avoir délié leurs fertilisations) :
--   DELETE FROM "fertilisants" WHERE "user_id" IS NOT NULL;

ALTER TABLE "fertilisants"
  ADD COLUMN "nom" TEXT,
  ADD COLUMN "nom_normalise" TEXT,
  ADD COLUMN "user_id" TEXT,
  ADD COLUMN "n_disponible_pct" DOUBLE PRECISION,
  ADD COLUMN "actif" BOOLEAN NOT NULL DEFAULT true;

UPDATE "fertilisants"
   SET "nom" = "fertilisant",
       "nom_normalise" = gleba_cle_referentiel("fertilisant");

ALTER TABLE "fertilisants"
  ALTER COLUMN "nom" SET NOT NULL,
  ALTER COLUMN "nom_normalise" SET NOT NULL;

ALTER TABLE "fertilisants"
  ADD CONSTRAINT "fertilisants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "fertilisants_user_id_idx" ON "fertilisants"("user_id");

-- Un nom par ferme. Le catalogue n'a pas d'index unique : il garde ses doublons
-- historiques, désactivés plus bas.
CREATE UNIQUE INDEX "fertilisants_user_nomnorm_key"
  ON "fertilisants" ("user_id", "nom_normalise")
  WHERE "user_id" IS NOT NULL;

-- Catalogue Gleba. Colonnes : clé, nom affiché, nature, N, P2O5, K2O (% du
-- produit brut), densité (kg/L), part d'azote disponible la première année (%),
-- description, actif.
INSERT INTO "fertilisants" ("fertilisant", "nom", "nom_normalise", "type", "n", "p", "k", "densite", "n_disponible_pct", "description", "actif")
SELECT v."cle", v."nom", gleba_cle_referentiel(v."nom"), v."nature",
       v."n"::double precision, v."p"::double precision, v."k"::double precision,
       v."densite"::double precision, v."n_disponible"::double precision, v."description", v."actif"
  FROM (VALUES
    -- Composts et fumiers
    ('Compost maison',                    'Compost maison',                    'amendement_organique', 0.8,  0.4,  0.8,  0.6,  10,   'Compost de jardin mûr', true),
    ('Compost de déchets verts mûr',      'Compost de déchets verts mûr',      'amendement_organique', 0.9,  0.4,  0.7,  0.6,  10,   'Plus de six mois de compostage', true),
    ('Compost de déchets verts demi-mûr', 'Compost de déchets verts demi-mûr', 'amendement_organique', 0.8,  0.35, 0.75, 0.5,  5,    'Moins de six mois de compostage : peut retenir un temps l’azote du sol', true),
    ('Compost de champignons',            'Compost de champignonnière',        'amendement_organique', 0.7,  0.45, 0.9,  0.5,  15,   'Substrat de culture de champignons, après récolte', true),
    ('Lombricompost',                     'Lombricompost',                     'amendement_organique', 1.4,  1.0,  1.3,  0.6,  15,   NULL, true),
    ('Fumier composté',                   'Fumier composté',                   'amendement_organique', 0.7,  0.45, 1.1,  0.65, 15,   'Fumier de bovins ou de cheval composté au moins six mois', true),
    ('Fumier de vache',                   'Fumier de vache',                   'amendement_organique', 0.55, 0.3,  0.8,  0.75, 25,   'Fumier pailleux de bovins', true),
    ('Fumier de cheval',                  'Fumier de cheval',                  'amendement_organique', 0.7,  0.3,  0.8,  0.4,  20,   'Fumier pailleux', true),
    ('Fumier de mouton',                  'Fumier de mouton',                  'amendement_organique', 0.8,  0.45, 1.2,  0.55, 20,   'Fumier de bergerie', true),
    ('Crottin d’ânes',                    'Crottin d’âne',                     'amendement_organique', 0.7,  0.35, 0.7,  0.4,  20,   NULL, true),
    ('Fumier de lapin',                   'Fumier de lapin',                   'amendement_organique', 2.0,  1.3,  1.0,  0.5,  30,   'Crottes avec peu de litière', true),
    ('Fumier de poules',                  'Fumier de poules',                  'amendement_organique', 1.5,  1.3,  1.0,  0.6,  50,   'Fientes fraîches avec litière', true),
    ('Algues marines',                    'Algues marines séchées',            'amendement_organique', 1.3,  0.3,  2.3,  NULL, 30,   'Farine ou paillettes d’algues', true),
    -- Engrais organiques
    ('Fiente de poules séchées',          'Fientes de poules séchées',         'engrais_organique',    4,    3,    3,    0.7,  60,   'Granulés ou bouchons du commerce', true),
    ('Corne broyée',                      'Corne broyée',                      'engrais_organique',    13,   0.5,  0,    NULL, 65,   'Azote à libération lente', true),
    ('Copeaux de corne',                  'Copeaux de corne',                  'engrais_organique',    12.5, 0.5,  0,    NULL, 50,   'Plus grossiers que la corne broyée : libération plus lente', true),
    ('Sang séché',                        'Sang séché',                        'engrais_organique',    12,   1,    0.5,  NULL, 85,   'Azote rapide', true),
    ('Farine de sang',                    'Farine de sang',                    'engrais_organique',    12,   1,    0.5,  NULL, 85,   'Même produit que « Sang séché »', false),
    ('Farine de poisson',                 'Farine de poisson',                 'engrais_organique',    10,   6,    0.5,  NULL, 75,   NULL, true),
    ('Farine d’os',                       'Farine d’os',                       'engrais_organique',    3,    15,   0,    NULL, 60,   'Phosphore à libération lente', true),
    ('Guano',                             'Guano d’oiseaux marins',            'engrais_organique',    11,   10,   2,    NULL, 90,   NULL, true),
    ('Tourteau de ricin',                 'Tourteau de ricin',                 'engrais_organique',    5,    2,    1,    NULL, 65,   NULL, true),
    ('Farine de plumes',                  'Farine de plumes',                  'engrais_organique',    13,   0,    0,    NULL, 75,   'Plumes hydrolysées', true),
    ('Bouchons de luzerne',               'Bouchons de luzerne',               'engrais_organique',    2.8,  0.6,  2.5,  0.65, 35,   NULL, true),
    -- Engrais et amendements minéraux
    ('Sulfate de potasse',                'Sulfate de potasse',                'engrais_mineral',      0,    0,    50,   NULL, NULL, NULL, true),
    ('Sulfate de potasse et de magnésie', 'Sulfate de potasse et de magnésie', 'engrais_mineral',      0,    0,    30,   NULL, NULL, 'Vendu notamment sous le nom Patentkali', true),
    ('Cendres de bois',                   'Cendres de bois',                   'amendement_mineral',   0,    2,    6,    0.6,  NULL, 'Cendres tamisées, riches en chaux', true),
    ('Cendre de bois',                    'Cendres de bois',                   'amendement_mineral',   0,    2,    6,    0.6,  NULL, 'Doublon de « Cendres de bois »', false),
    -- Purins et engrais liquides (teneurs du produit non dilué)
    ('Purin d''ortie',                    'Purin d’ortie',                     'liquide',              0.08, 0.02, 0.15, 1,    60,   'Non dilué ; teneurs très variables selon la recette', true),
    ('Purin d’ortie',                     'Purin d’ortie',                     'liquide',              0.08, 0.02, 0.15, 1,    60,   'Doublon de « Purin d’ortie »', false),
    ('Purin de consoude',                 'Purin de consoude',                 'liquide',              0.08, 0.04, 0.25, 1,    60,   'Non dilué', true),
    ('Purin de pissenlit',                'Purin de pissenlit',                'liquide',              0.06, 0.02, 0.15, 1,    60,   'Non dilué', true),
    ('Purin de prêle',                    'Purin de prêle',                    'liquide',              0.04, 0.01, 0.08, 1,    60,   'Non dilué', true),
    ('Urine stockée',                     'Urine stockée',                     'liquide',              0.5,  0.1,  0.2,  1,    80,   'Urine humaine stockée, non diluée', true),
    ('Vinasse de betterave',              'Vinasse de betterave',              'liquide',              3,    0.2,  6,    1.28, 50,   'Vinasse concentrée', true),
    -- Paillages : ils nourrissent peu l'année de l'apport
    ('Paille',                            'Paille',                            'paillage',             0.5,  0.2,  1.2,  NULL, 0,    'Paille de céréales', true),
    ('Foin',                              'Foin',                              'paillage',             1.6,  0.5,  2.0,  NULL, 20,   NULL, true),
    ('BRF',                               'BRF (bois raméal fragmenté)',       'paillage',             0.5,  0.1,  0.3,  0.4,  0,    'Peut retenir l’azote du sol la première année', true),
    ('Broyat de bois',                    'Broyat de bois',                    'paillage',             0.3,  0.08, 0.25, 0.3,  0,    'Peut retenir l’azote du sol la première année', true),
    ('Broyat de chanvre',                 'Broyat de chanvre',                 'paillage',             0.6,  0.2,  1.2,  NULL, 0,    'Chènevotte', true)
  ) AS v("cle", "nom", "nature", "n", "p", "k", "densite", "n_disponible", "description", "actif")
-- Un doublon désactivé n'est repris que là où il existe déjà : une base neuve ne le reçoit pas.
 WHERE v."actif" OR EXISTS (SELECT 1 FROM "fertilisants" e WHERE e."fertilisant" = v."cle")
ON CONFLICT ("fertilisant") DO UPDATE
   SET "nom" = EXCLUDED."nom",
       "nom_normalise" = EXCLUDED."nom_normalise",
       "type" = EXCLUDED."type",
       "n" = EXCLUDED."n",
       "p" = EXCLUDED."p",
       "k" = EXCLUDED."k",
       "densite" = EXCLUDED."densite",
       "n_disponible_pct" = EXCLUDED."n_disponible_pct",
       "description" = COALESCE(EXCLUDED."description", "fertilisants"."description"),
       "actif" = EXCLUDED."actif"
 WHERE "fertilisants"."user_id" IS NULL;

-- Reprise des fertilisations notées à la main : le lien posé le 2026-12-31
-- exigeait le nom exact de la clé. Avec la clé de comparaison, « purin
-- d’ortie » ou « Compost  maison » retrouvent leur fiche du catalogue, par son
-- nom affiché comme par son ancienne clé (« crottin d'ânes », « Fiente de
-- poules sechees »), si une seule fiche active y répond. Le nom saisi n'est
-- pas réécrit.
UPDATE "interventions" i
   SET "fertilisant_id" = c."fertilisant"
  FROM (
    SELECT n."cle", min(n."fertilisant") AS "fertilisant"
      FROM (
        SELECT "fertilisant", "nom_normalise" AS "cle" FROM "fertilisants" WHERE "user_id" IS NULL AND "actif"
        UNION
        SELECT "fertilisant", gleba_cle_referentiel("fertilisant") FROM "fertilisants" WHERE "user_id" IS NULL AND "actif"
      ) n
     GROUP BY n."cle"
    HAVING count(DISTINCT n."fertilisant") = 1
  ) c
 WHERE lower(i."type") = 'fertilisation'
   AND i."fertilisant_id" IS NULL
   AND i."intrant_nom" IS NOT NULL
   AND c."cle" = gleba_cle_referentiel(i."intrant_nom");
