-- Prix au kilo du jour où une distribution d'aliment a été notée. Additive : les notes
-- antérieures restent sans prix, et leur coût enregistré ne change pas.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE "consommations_aliments" ADD COLUMN "prix_unitaire" DOUBLE PRECISION;
COMMIT;
