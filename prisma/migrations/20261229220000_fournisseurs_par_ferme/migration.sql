-- Des fournisseurs propres à chaque ferme.
--
-- La table était commune à tous les comptes et le nom servait de clé. Une fiche
-- porte désormais un propriétaire (`user_id` ; NULL = catalogue partagé) et un
-- nom affiché distinct de sa clé. Les clés existantes ne bougent pas : aucune
-- référence (variétés, aliments, dépenses) n'est réécrite.

ALTER TABLE "fournisseurs"
  ADD COLUMN "nom" TEXT,
  ADD COLUMN "nom_normalise" TEXT,
  ADD COLUMN "user_id" TEXT;

UPDATE "fournisseurs"
   SET "nom" = "fournisseur",
       "nom_normalise" = gleba_cle_referentiel("fournisseur");

ALTER TABLE "fournisseurs"
  ALTER COLUMN "nom" SET NOT NULL,
  ALTER COLUMN "nom_normalise" SET NOT NULL;

ALTER TABLE "fournisseurs"
  ADD CONSTRAINT "fournisseurs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- Reprise. Jusqu'au 2026-11-04, un nom tapé dans une dépense créait une fiche
-- visible de toutes les fermes (« Jean Martin, voisin, foin »). Ces fiches se
-- reconnaissent : ni type, ni coordonnées, jamais modifiées ; la reprise du
-- 2026-05-15 y avait seulement recopié le nom comme contact. Une ferme qui a
-- ensuite choisi la sienne pour une variété ou un aliment à elle la garde aussi ;
-- citée par une entrée du catalogue (sans propriétaire), la fiche reste commune.
CREATE TEMPORARY TABLE "fournisseurs_nes_de_depenses" ON COMMIT DROP AS
SELECT f."fournisseur" AS "id",
       count(DISTINCT c."compte") AS "comptes",
       count(*) FILTER (WHERE c."depense") AS "depenses",
       count(c."fournisseur") AS "citations",
       min(c."compte") AS "compte"
  FROM "fournisseurs" f
  LEFT JOIN (
    SELECT "fournisseur_id" AS "fournisseur", "user_id" AS "compte", true AS "depense" FROM "depenses_manuelles"
    UNION ALL
    SELECT "fournisseur", "user_id", false FROM "varietes"
    UNION ALL
    SELECT "fournisseur", "owner_user_id", false FROM "aliments"
  ) c ON c."fournisseur" = f."fournisseur"
 WHERE f."type" IS NULL
   AND f."version" = 0
   AND (f."contact" IS NULL OR f."contact" = f."fournisseur")
   AND COALESCE(f."adresse", f."ville", f."code_postal", f."email", f."telephone", f."site_web",
                f."siret", f."siren", f."tva_intra", f."iban", f."bic", f."rib_cle", f."banque_nom", f."notes") IS NULL
 GROUP BY f."fournisseur"
HAVING count(*) FILTER (WHERE c."fournisseur" IS NOT NULL AND c."compte" IS NULL) = 0;

-- Citée par une seule ferme, dont une dépense au moins : la fiche lui revient. Deux graphies
-- du même nom dans une ferme (« Super U », « Super-U ») restent deux fiches :
-- la seconde reçoit une clé distincte plutôt que de bloquer la migration.
WITH "rendues" AS (
  SELECT f."fournisseur" AS "id",
         n."compte",
         row_number() OVER (PARTITION BY n."compte", f."nom_normalise" ORDER BY f."created_at", f."fournisseur") AS "rang"
    FROM "fournisseurs" f
    JOIN "fournisseurs_nes_de_depenses" n ON n."id" = f."fournisseur"
   WHERE n."comptes" = 1 AND n."depenses" > 0
)
UPDATE "fournisseurs" f
   SET "user_id" = r."compte",
       "contact" = NULL,
       "nom_normalise" = f."nom_normalise" || CASE WHEN r."rang" > 1 THEN ' #' || r."rang" ELSE '' END
  FROM "rendues" r
 WHERE r."id" = f."fournisseur";

-- Plus citée par rien (dépense supprimée ou corrigée depuis) : on ne sait plus à
-- qui elle revient. Elle sort des listes, sans être effacée ; l'administration
-- peut la réactiver ou la supprimer.
UPDATE "fournisseurs" f
   SET "actif" = false
  FROM "fournisseurs_nes_de_depenses" n
 WHERE n."id" = f."fournisseur" AND n."citations" = 0;

CREATE INDEX "fournisseurs_user_id_idx" ON "fournisseurs"("user_id");
CREATE UNIQUE INDEX "fournisseurs_user_nomnorm_key"
  ON "fournisseurs" ("user_id", "nom_normalise")
  WHERE "user_id" IS NOT NULL;
