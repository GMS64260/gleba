-- Une perte ou une destruction de bois, ou d'un produit transformé, se note sur
-- son lot (revue du 2026-12-28) : bloqué pour un doute sanitaire, un lot de jus
-- ne pouvait sortir du stock que par une vente. La règle s'élargit, aucune
-- ligne existante n'est touchée.
-- Version publique ; la zone privée la remplace par la même règle, augmentée
-- des natures de la caisse de marché.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE "mouvements_stock_commerciaux" DROP CONSTRAINT IF EXISTS "mouvements_stock_commerciaux_nature_check";
ALTER TABLE "mouvements_stock_commerciaux" ADD CONSTRAINT "mouvements_stock_commerciaux_nature_check" CHECK (
  nature IN ('livraison','perte','consomme','utilise','transforme','don','ecart') AND (nature = 'livraison' OR (
    document_id IS NULL AND facture_id IS NULL AND origine_retour_id IS NULL AND cle_idempotence IS NOT NULL
    AND quantite > 0 AND quantite < 'Infinity'::float8
    AND ((fruit_id IS NOT NULL AND bois_id IS NULL AND article_stock_type = 'fruit' AND nature IN ('perte','consomme','transforme'))
      OR (bois_id IS NOT NULL AND fruit_id IS NULL AND article_stock_type = 'bois' AND nature IN ('utilise','perte'))
      OR (lot_transforme_id IS NOT NULL AND fruit_id IS NULL AND bois_id IS NULL AND article_stock_type = 'transforme' AND nature = 'perte')
      OR (recolte_id IS NOT NULL AND fruit_id IS NULL AND bois_id IS NULL AND article_stock_type = 'recolte' AND nature IN ('perte','consomme','don','ecart')))
  ))
  AND ((nature = 'transforme') = (transformation_id IS NOT NULL))
  AND (lot_transforme_id IS NULL OR nature IN ('livraison','perte'))
);
COMMIT;
