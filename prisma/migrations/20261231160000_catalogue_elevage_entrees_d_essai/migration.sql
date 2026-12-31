-- Catalogue officiel de l'élevage : des entrées d'essai y étaient encore
-- proposées à tous les comptes (revue du 2026-12-31). Deux profils d'élevage
-- datent d'avant 20260713140000, quand une création ne portait pas son auteur ;
-- quatre aliments datent d'avant 20260722150000, quand tout aliment créé était
-- une référence commune.
--
-- Règle, entrée par entrée, sans toucher à un animal, un lot, une
-- consommation ni un stock :
--   - utilisée par UN seul compte : elle devient l'entrée privée de ce compte ;
--   - utilisée par aucun compte : elle quitte le catalogue ;
--   - utilisée par plusieurs comptes : rien n'est fait ici, le cas se tranche
--     à la main.
-- Une race personnelle créée sur un de ces profils compte pour un usage. Seul
-- un compte qui existe encore devient propriétaire : une trace laissée par un
-- compte supprimé (table sans clé étrangère) ne fait pas échouer la migration.
-- Rejouable sans effet : une entrée déjà privée ou déjà retirée n'est plus
-- concernée.

-- 1. Races de poules posées sur ces deux profils de canard par l'ancien semis
--    des races (même règle que 20261226090000) : seules partent celles du
--    catalogue officiel qu'aucun animal ne porte et qu'aucun avis ne note.
DELETE FROM "races_animales" r
 WHERE r."espece_animale_id" IN ('canard_coureur_jul1210_qa', 'canard_barbarie_a3_1011')
   AND r."nom" IN ('Sussex', 'Marans', 'Wyandotte', 'Orpington', 'Leghorn', 'Poule Rousse', 'Bresse Gauloise')
   AND r."user_id" IS NULL
   AND NOT EXISTS (SELECT 1 FROM "animaux" a WHERE a."race_animale_id" = r."id")
   AND NOT EXISTS (SELECT 1 FROM "avis" v WHERE v."ref_type" = 'RACE' AND v."ref_id" = r."id");

-- 2. Profils utilisés par un seul compte : ils deviennent les siens, avec les
--    races officielles qui leur restent.
WITH usages AS (
  SELECT "espece_animale_id" AS id, "user_id" FROM "animaux" WHERE "espece_animale_id" IN ('canard_coureur_jul1210_qa', 'canard_barbarie_a3_1011')
  UNION SELECT "espece_animale_id", "user_id" FROM "lots_animaux" WHERE "espece_animale_id" IN ('canard_coureur_jul1210_qa', 'canard_barbarie_a3_1011')
  UNION SELECT "espece_animale_id", "user_id" FROM "campagnes_reproduction" WHERE "espece_animale_id" IN ('canard_coureur_jul1210_qa', 'canard_barbarie_a3_1011')
  UNION SELECT "espece_animale_id", "user_id" FROM "prophylaxies_elevage" WHERE "espece_animale_id" IN ('canard_coureur_jul1210_qa', 'canard_barbarie_a3_1011')
  UNION SELECT "espece_animale", "user_id" FROM "affectations_elevage" WHERE "espece_animale" IN ('canard_coureur_jul1210_qa', 'canard_barbarie_a3_1011')
  UNION SELECT "espece_animale_id", "user_id" FROM "races_animales" WHERE "user_id" IS NOT NULL AND "espece_animale_id" IN ('canard_coureur_jul1210_qa', 'canard_barbarie_a3_1011')
), seul AS (
  SELECT u.id, min(u."user_id") AS user_id FROM usages u JOIN "users" c ON c."id" = u."user_id" GROUP BY u.id HAVING count(DISTINCT u."user_id") = 1
), profils AS (
  UPDATE "especes_animales" e
     SET "user_id" = s.user_id, "partage_communaute" = false, "version" = e."version" + 1
    FROM seul s
   WHERE e."espece_animale" = s.id AND e."user_id" IS NULL
  RETURNING e."espece_animale" AS id, e."user_id" AS user_id
)
UPDATE "races_animales" r
   SET "user_id" = p.user_id, "partage_communaute" = false
  FROM profils p
 WHERE r."espece_animale_id" = p.id AND r."user_id" IS NULL;

-- 3. Profils que personne n'utilise : ils quittent le catalogue. Un profil qui
--    garde une race ou un délai vétérinaire reste : la cascade les emporterait.
DELETE FROM "especes_animales" e
 WHERE e."espece_animale" IN ('canard_coureur_jul1210_qa', 'canard_barbarie_a3_1011')
   AND e."user_id" IS NULL
   AND NOT EXISTS (SELECT 1 FROM "animaux" x WHERE x."espece_animale_id" = e."espece_animale")
   AND NOT EXISTS (SELECT 1 FROM "lots_animaux" x WHERE x."espece_animale_id" = e."espece_animale")
   AND NOT EXISTS (SELECT 1 FROM "campagnes_reproduction" x WHERE x."espece_animale_id" = e."espece_animale")
   AND NOT EXISTS (SELECT 1 FROM "prophylaxies_elevage" x WHERE x."espece_animale_id" = e."espece_animale")
   AND NOT EXISTS (SELECT 1 FROM "affectations_elevage" x WHERE x."espece_animale" = e."espece_animale")
   AND NOT EXISTS (SELECT 1 FROM "races_animales" x WHERE x."espece_animale_id" = e."espece_animale")
   AND NOT EXISTS (SELECT 1 FROM "produits_veterinaires_especes" x WHERE x."espece_animale_id" = e."espece_animale");

-- 4. Aliments utilisés par un seul compte : ils deviennent les siens.
WITH essais(id) AS (
  VALUES ('luzerne_test'), ('foin_prairie_demo'), ('cereales_volaille_demo'), ('granules__agneau')
), usages AS (
  SELECT "aliment_id" AS id, "user_id" FROM "consommations_aliments" WHERE "aliment_id" IN (SELECT id FROM essais)
  UNION SELECT "aliment_id", "user_id" FROM "user_stock_aliments" WHERE "aliment_id" IN (SELECT id FROM essais)
  UNION SELECT "aliment_id", "user_id" FROM "justificatifs_aliments_elevage" WHERE "aliment_id" IN (SELECT id FROM essais)
  UNION SELECT e.id, p."user_id" FROM "plans_ration" p JOIN essais e ON p."composition" @> jsonb_build_array(jsonb_build_object('alimentId', e.id))
), seul AS (
  SELECT u.id, min(u."user_id") AS user_id FROM usages u JOIN "users" c ON c."id" = u."user_id" GROUP BY u.id HAVING count(DISTINCT u."user_id") = 1
)
UPDATE "aliments" x
   SET "owner_user_id" = s.user_id, "origine" = 'prive'
  FROM seul s
 WHERE x."aliment" = s.id AND x."owner_user_id" IS NULL;

-- 5. Aliments que personne n'utilise : ils quittent le catalogue.
DELETE FROM "aliments" x
 WHERE x."aliment" IN ('luzerne_test', 'foin_prairie_demo', 'cereales_volaille_demo', 'granules__agneau')
   AND x."owner_user_id" IS NULL
   AND NOT EXISTS (SELECT 1 FROM "consommations_aliments" c WHERE c."aliment_id" = x."aliment")
   AND NOT EXISTS (SELECT 1 FROM "user_stock_aliments" c WHERE c."aliment_id" = x."aliment")
   AND NOT EXISTS (SELECT 1 FROM "justificatifs_aliments_elevage" c WHERE c."aliment_id" = x."aliment")
   AND NOT EXISTS (SELECT 1 FROM "plans_ration" p WHERE p."composition" @> jsonb_build_array(jsonb_build_object('alimentId', x."aliment")));
