-- Lait cru d'un article de la boutique livré par bon ou facturé (revue du 2026-12-19) :
-- seules les commandes payées en ligne entraient dans le bilan du lait et dans Économie
-- du lait. Le volume par unité est figé sur la sortie de stock, comme sur la ligne d'une
-- commande : corriger ensuite la fiche du produit ne réécrit pas l'historique.
-- Colonne additive sans valeur par défaut. Les sorties passées ne sont pas reprises,
-- comme les commandes passées (20261219130000) : leur volume n'avait pas été figé.
-- L'image précédente ne lit pas cette colonne : retour arrière compatible.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE "mouvements_stock_commerciaux" ADD COLUMN IF NOT EXISTS "lait_cru_litres" DOUBLE PRECISION;
COMMIT;
