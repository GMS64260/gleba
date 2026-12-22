-- Exonération de TVA du client, figée sur l'écriture d'une vente de récolte, de
-- fruits ou de bois (revue du 2026-12-19) : le FEC et l'aide CA3 repartent de la
-- source à un taux fixe et comptaient 5,50 € de TVA sur une vente que sa
-- facture mettait ensuite à 0 €.
-- NULL : vente enregistrée avant cette migration, son calcul ne change pas.
-- Colonne nullable, sans reprise. L'image précédente ne la lit pas : retour
-- arrière compatible.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE "ventes_manuelles" ADD COLUMN IF NOT EXISTS "client_exonere" BOOLEAN;
COMMIT;
