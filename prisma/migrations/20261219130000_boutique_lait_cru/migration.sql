-- Lait cru vendu par la boutique en ligne (revue du 2026-12-19) : une fiche
-- « Lait cru » n'avait aucun lien avec le lait de l'exploitation ; ses ventes
-- manquaient au bilan matière et à Économie du lait. Le lait n'est pas un
-- stock dans Gleba (c'est un bilan) : le produit porte donc, de façon
-- explicite, les litres de lait cru contenus dans une unité vendue, recopiés
-- sur la ligne à la commande. Les lecteurs relisent ces lignes ; aucune
-- seconde vente n'est écrite.
-- Colonnes additives sans valeur par défaut : pas de réécriture de table. Les
-- commandes passées ne sont pas reprises (leurs lignes sont figées).
-- L'image précédente ne lit pas ces colonnes : retour arrière compatible.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE "produits_boutique" ADD COLUMN "lait_cru_litres" DOUBLE PRECISION;
ALTER TABLE "produits_boutique" ADD CONSTRAINT "produits_boutique_lait_cru_valide" CHECK (
  "lait_cru_litres" IS NULL
  OR (
    "lait_cru_litres" > 0 AND "lait_cru_litres" <= 1000
    AND round("lait_cru_litres"::NUMERIC * 1000) = "lait_cru_litres"::NUMERIC * 1000
    AND "stock_lie_type" IS NULL AND "recolte_id" IS NULL
  )
);
ALTER TABLE "lignes_commande_boutique" ADD COLUMN "lait_cru_litres" DOUBLE PRECISION;
ALTER TABLE "lignes_commande_boutique" ADD CONSTRAINT "lignes_commande_boutique_lait_cru_valide" CHECK (
  "lait_cru_litres" IS NULL
  OR ("lait_cru_litres" > 0 AND "lait_cru_litres" <= 1000 AND "stock_lie_type" IS NULL)
);
COMMIT;
