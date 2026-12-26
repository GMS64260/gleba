-- Revue de la comptabilité du 2026-12-25. Additive : aucun montant, aucune pièce et
-- aucun règlement existant n'est réécrit.
--
-- 1. Pointage d'un paiement avant sa saisie détaillée (FB-URVLQZ) : retirer le détail
--    saisi par erreur rend la pièce à son jour et à son mode d'origine. Nul sur les
--    dossiers déjà ouverts, dont l'ancien pointage n'est plus connu.
-- 2. Détail d'une vente qui regroupe plusieurs produits, commande en ligne ou ticket de
--    caisse : l'atelier, le compte et la récolte de chaque ligne sont gardés à la vente et
--    ne suivent plus le catalogue (FB-D562BL, FB-UT1F3P, FB-XURSVP). Montants signés
--    comme la vente, dont ils refont le total au centime.
-- 3. Atelier d'une ligne de facture prise dans la boutique, gardé à l'émission.
-- 4. Unité du prix des graines d'une variété, au kilo ou aux 1 000 graines (FB-X7RLIX).
--    Nulle : non précisée, le coût de semis reste une estimation.
-- 5. Reprise des ventes en ligne déjà faites : leurs lignes de commande, à la catégorie que
--    la commande avait gardée, sinon à celle de la fiche. Une vente dont les lignes ne refont
--    pas le montant, ou dont un produit a visiblement changé de catégorie depuis, reste sans
--    détail et se lit comme avant.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE "dossiers_reglement" ADD COLUMN "date_paiement_declaree" TIMESTAMP(3), ADD COLUMN "mode_paiement_declare" TEXT;
ALTER TABLE "lignes_factures" ADD COLUMN "atelier" TEXT;
ALTER TABLE "varietes" ADD COLUMN "unite_prix_graine" TEXT;

CREATE TABLE "lignes_ventes_manuelles" (
  "id" SERIAL NOT NULL,
  "vente_id" INTEGER NOT NULL,
  "ordre" INTEGER NOT NULL DEFAULT 0,
  "libelle" TEXT NOT NULL,
  "atelier" TEXT NOT NULL,
  "categorie" TEXT NOT NULL,
  "recolte_id" INTEGER,
  "quantite" DOUBLE PRECISION NOT NULL,
  "unite" TEXT NOT NULL,
  "taux_tva" DOUBLE PRECISION NOT NULL,
  "montant_ht" DOUBLE PRECISION NOT NULL,
  "montant_tva" DOUBLE PRECISION NOT NULL,
  "montant_ttc" DOUBLE PRECISION NOT NULL,
  CONSTRAINT "lignes_ventes_manuelles_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "lignes_ventes_manuelles_vente_id_idx" ON "lignes_ventes_manuelles"("vente_id");
CREATE INDEX "lignes_ventes_manuelles_recolte_id_idx" ON "lignes_ventes_manuelles"("recolte_id");
ALTER TABLE "lignes_ventes_manuelles" ADD CONSTRAINT "lignes_ventes_manuelles_vente_id_fkey"
  FOREIGN KEY ("vente_id") REFERENCES "ventes_manuelles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "lignes_ventes_manuelles" ADD CONSTRAINT "lignes_ventes_manuelles_recolte_id_fkey"
  FOREIGN KEY ("recolte_id") REFERENCES "recoltes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

WITH lues AS (
  SELECT v."id" AS vente_id, v."montant" AS montant_vente, v."categorie" AS categorie_vente, l."id" AS ligne_id, l."nom", l."unite",
    CASE WHEN v."montant" < 0 THEN -1 ELSE 1 END AS signe,
    round(l."total"::NUMERIC, 2) AS ttc, l."quantite", l."stock_lie_type", l."lait_cru_litres" > 0 AS lait_cru, p."recolte_id",
    -- Le taux et la catégorie que la commande a gardés, sinon ceux de sa vente et de la fiche.
    COALESCE((garde.ligne->>'tauxBp')::NUMERIC / 100, v."taux_tva"::NUMERIC) AS taux,
    COALESCE(NULLIF(garde.ligne->>'categorie', ''), NULLIF(p."categorie", '')) AS categorie_produit,
    garde.ligne IS NOT NULL AS gardee,
    -- Produit supprimé depuis : reste la catégorie de la vente.
    CASE WHEN p."id" IS NULL THEN v."categorie" END AS repli
  FROM "ventes_manuelles" v
  JOIN "commandes_boutique" c ON c."user_id" = v."user_id"
    AND (c."id" = v."source_id" OR (v."source_id" IS NULL AND v."source_ref" = c."id" || ':annulation'))
  JOIN "lignes_commande_boutique" l ON l."commande_id" = c."id" AND l."total" > 0
  LEFT JOIN "produits_boutique" p ON p."id" = l."produit_id"
  LEFT JOIN LATERAL (
    SELECT f AS ligne FROM jsonb_array_elements(CASE jsonb_typeof(to_jsonb(c)->'fiscalite_snapshot'->'lignes')
      WHEN 'array' THEN to_jsonb(c)->'fiscalite_snapshot'->'lignes' ELSE '[]'::JSONB END) f
    WHERE COALESCE(f->>'ligneId' = l."id"::TEXT, f->>'produitId' = l."produit_id"::TEXT) LIMIT 1
  ) garde ON TRUE
  WHERE v."auto" AND v."source_type" = 'commande_boutique'
), lignes AS (
  SELECT *,
    -- Même classement que `atelierProduitBoutique`.
    CASE
      WHEN "recolte_id" IS NOT NULL THEN 'potager'
      WHEN "stock_lie_type" = 'fruit' THEN 'verger'
      WHEN "stock_lie_type" IS NOT NULL OR lait_cru THEN 'elevage'
      ELSE CASE COALESCE(categorie_produit, repli)
        WHEN 'legumes' THEN 'potager' WHEN 'fleurs' THEN 'potager' WHEN 'fruits' THEN 'verger'
        WHEN 'viande' THEN 'elevage' WHEN 'oeufs' THEN 'elevage' WHEN 'miel' THEN 'elevage' ELSE 'autre' END
    END AS atelier,
    -- Même compte que `categorieProduitBoutique`.
    CASE
      WHEN lait_cru THEN 'transformations'
      WHEN categorie_produit IS NOT NULL THEN categorie_produit
      WHEN "recolte_id" IS NOT NULL THEN 'legumes'
      WHEN "stock_lie_type" = 'fruit' THEN 'fruits'
      WHEN "stock_lie_type" = 'oeufs' THEN 'oeufs'
      WHEN "stock_lie_type" = 'ruche' THEN 'produits_ruche'
      WHEN "stock_lie_type" = 'fromage' THEN 'produits_transformes'
      ELSE COALESCE(repli, 'autre')
    END AS categorie
  FROM lues
), retenues AS (
  SELECT "vente_id" FROM lignes GROUP BY "vente_id", montant_vente, categorie_vente, signe
  HAVING sum(ttc) = round((signe * montant_vente)::NUMERIC, 2)
    -- La vente porte la catégorie qui faisait la moitié du panier ; si les fiches ne la
    -- redonnent plus, l'une d'elles a changé et le compte d'origine n'est plus connu.
    AND (bool_and(gardee) OR categorie_vente = 'autre' OR 2 * sum(ttc) FILTER (WHERE categorie = categorie_vente) >= sum(ttc))
)
INSERT INTO "lignes_ventes_manuelles" ("vente_id", "ordre", "libelle", "atelier", "categorie", "recolte_id", "quantite", "unite", "taux_tva", "montant_ht", "montant_tva", "montant_ttc")
SELECT "vente_id", row_number() OVER (PARTITION BY "vente_id" ORDER BY ligne_id) - 1, "nom", atelier, categorie, "recolte_id",
  signe * "quantite", "unite", taux, signe * (ttc - round(ttc * taux / (100 + taux), 2)), signe * round(ttc * taux / (100 + taux), 2), signe * ttc
FROM lignes JOIN retenues USING ("vente_id");

COMMIT;
