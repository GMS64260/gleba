-- Fromage de la cave vendu par la boutique en ligne (revue du 2026-12-19) :
-- un produit ne pouvait se relier qu'aux œufs ou à un produit de la ruche, si
-- bien qu'une tomme commandée en ligne ne sortait pas de la cave. Les deux
-- contrôles acceptent maintenant le type « fromage », dont la référence est le
-- type de fromage de la cave (servi sur ses lots prêts, du plus ancien au plus
-- récent). Mêmes règles pour le reste ; aucune ligne existante n'est modifiée.
-- Retour arrière : l'image précédente ne connaît pas ce type et vendrait un
-- produit relié au fromage sans sortir la cave. Retirer ces liens avant.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE "produits_boutique" DROP CONSTRAINT "produits_boutique_stock_lie_valide";
ALTER TABLE "produits_boutique" ADD CONSTRAINT "produits_boutique_stock_lie_valide" CHECK (
  ("stock_lie_type" IS NULL AND "stock_lie_ref" IS NULL AND "stock_lie_conditionnement" IS NULL)
  OR (
    "stock_lie_type" IN ('oeufs', 'ruche', 'fromage')
    AND "stock_lie_ref" IS NOT NULL AND length("stock_lie_ref") BETWEEN 1 AND 120
    AND "stock_lie_conditionnement" IS NOT NULL
    AND "stock_lie_conditionnement" > 0 AND "stock_lie_conditionnement" <= 1000000
    AND round("stock_lie_conditionnement"::NUMERIC * 1000) = "stock_lie_conditionnement"::NUMERIC * 1000
    AND "recolte_id" IS NULL AND "stock_dispo" IS NULL
  )
);
ALTER TABLE "lignes_commande_boutique" DROP CONSTRAINT "lignes_commande_boutique_stock_lie_valide";
ALTER TABLE "lignes_commande_boutique" ADD CONSTRAINT "lignes_commande_boutique_stock_lie_valide" CHECK (
  ("stock_lie_type" IS NULL AND "stock_lie_ref" IS NULL AND "stock_lie_conditionnement" IS NULL)
  OR (
    "stock_lie_type" IN ('oeufs', 'ruche', 'fromage')
    AND "stock_lie_ref" IS NOT NULL AND length("stock_lie_ref") BETWEEN 1 AND 120
    AND "stock_lie_conditionnement" IS NOT NULL
    AND "stock_lie_conditionnement" > 0 AND "stock_lie_conditionnement" <= 1000000
  )
);
COMMIT;
