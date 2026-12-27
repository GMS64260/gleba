-- Fruits du verger vendus par la boutique en ligne (FB-84YKMH) : un produit ne
-- pouvait se relier qu'aux œufs, à la ruche ou aux fromages, si bien que des
-- pommes commandées en ligne restaient dans le stock du verger. Les deux
-- contrôles acceptent maintenant le type « fruit », dont la référence est
-- l'espèce et la variété de l'arbre (servies sur leurs récoltes en stock, de la
-- plus ancienne à la plus récente). Aucune ligne existante n'est modifiée.
-- Retour arrière : l'image précédente ne connaît pas ce type et vendrait un
-- produit relié aux fruits sans rien sortir du verger. Retirer ces liens avant.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE "produits_boutique" DROP CONSTRAINT "produits_boutique_stock_lie_valide";
ALTER TABLE "produits_boutique" ADD CONSTRAINT "produits_boutique_stock_lie_valide" CHECK (
  ("stock_lie_type" IS NULL AND "stock_lie_ref" IS NULL AND "stock_lie_conditionnement" IS NULL)
  OR (
    "stock_lie_type" IN ('oeufs', 'ruche', 'fromage', 'fruit')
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
    "stock_lie_type" IN ('oeufs', 'ruche', 'fromage', 'fruit')
    AND "stock_lie_ref" IS NOT NULL AND length("stock_lie_ref") BETWEEN 1 AND 120
    AND "stock_lie_conditionnement" IS NOT NULL
    AND "stock_lie_conditionnement" > 0 AND "stock_lie_conditionnement" <= 1000000
  )
);
COMMIT;
