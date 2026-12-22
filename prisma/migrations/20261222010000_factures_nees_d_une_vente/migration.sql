-- Origine d'une facture (revue du 2026-12-19) : le FEC reprend l'encaissement
-- déclaré d'une facture née d'une vente (récolte, fruits, bois, vente d'élevage,
-- abattage). Cette origine ne se lisait que par le lien de la vente, qui
-- disparaît avec les données de culture ou un retour en stock : le même exercice,
-- exporté de nouveau, perdait l'encaissement.
-- Reprise depuis les liens encore présents ; une facture saisie directement reste
-- à faux, sa créance attend son règlement. L'image précédente ne lit pas cette
-- colonne : retour arrière compatible.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE "factures" ADD COLUMN IF NOT EXISTS "nee_d_une_vente" BOOLEAN NOT NULL DEFAULT false;
UPDATE "factures" f SET "nee_d_une_vente" = true
FROM (
  SELECT "user_id", "facture_id" FROM "recoltes"
  UNION SELECT "user_id", "facture_id" FROM "ventes_produits"
  UNION SELECT "user_id", "facture_id" FROM "abattages"
  UNION SELECT "user_id", "facture_id" FROM "recoltes_arbres"
  UNION SELECT "user_id", "facture_id" FROM "production_bois"
) v
WHERE v."facture_id" = f."id" AND v."user_id" = f."user_id" AND NOT f."nee_d_une_vente";
COMMIT;
