-- Travaux et récoltes du verger notés sur un lot d'arbres (fiche du 2026-12-27).
--
-- Un rang de vingt pommiers suivi en une ligne ne pouvait recevoir ni taille ni
-- récolte : les deux tables exigeaient un arbre individuel. Elles visent
-- désormais un arbre OU un lot, exactement l'un des deux. Additif : aucune ligne
-- existante ne change, toutes gardent leur arbre.
--
-- NO ACTION plutôt que RESTRICT : un lot qui porte des saisies ne se supprime
-- pas seul, mais la suppression du compte efface les deux dans la même
-- instruction.
BEGIN;
-- Rien n'attend derrière ces verrous : occupées, les tables font échouer la
-- migration, qui se relance.
SET LOCAL lock_timeout = '5s';

ALTER TABLE "recoltes_arbres" ALTER COLUMN "arbre_id" DROP NOT NULL;
ALTER TABLE "recoltes_arbres" ADD COLUMN "lot_arbres_id" INTEGER, ADD COLUMN "effectif_concerne" INTEGER;
ALTER TABLE "recoltes_arbres" ADD CONSTRAINT "recoltes_arbres_lot_arbres_id_fkey"
  FOREIGN KEY ("lot_arbres_id") REFERENCES "lots_arbres"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "recoltes_arbres" ADD CONSTRAINT "recoltes_arbres_cible_check"
  CHECK (num_nonnulls("arbre_id", "lot_arbres_id") = 1);
ALTER TABLE "recoltes_arbres" ADD CONSTRAINT "recoltes_arbres_effectif_check"
  CHECK ("effectif_concerne" IS NULL OR ("effectif_concerne" > 0 AND "lot_arbres_id" IS NOT NULL));
CREATE INDEX "recoltes_arbres_lot_arbres_id_idx" ON "recoltes_arbres"("lot_arbres_id");

ALTER TABLE "operations_arbres" ALTER COLUMN "arbre_id" DROP NOT NULL;
ALTER TABLE "operations_arbres" ADD COLUMN "lot_arbres_id" INTEGER, ADD COLUMN "effectif_concerne" INTEGER;
ALTER TABLE "operations_arbres" ADD CONSTRAINT "operations_arbres_lot_arbres_id_fkey"
  FOREIGN KEY ("lot_arbres_id") REFERENCES "lots_arbres"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "operations_arbres" ADD CONSTRAINT "operations_arbres_cible_check"
  CHECK (num_nonnulls("arbre_id", "lot_arbres_id") = 1);
ALTER TABLE "operations_arbres" ADD CONSTRAINT "operations_arbres_effectif_check"
  CHECK ("effectif_concerne" IS NULL OR ("effectif_concerne" > 0 AND "lot_arbres_id" IS NOT NULL));
CREATE INDEX "operations_arbres_lot_arbres_id_idx" ON "operations_arbres"("lot_arbres_id");

-- Une récolte déjà livrée ou facturée ne change pas de lot, comme elle ne change
-- pas d'arbre.
DROP TRIGGER "fruits_proteger_commercial" ON "recoltes_arbres";
CREATE TRIGGER "fruits_proteger_commercial" BEFORE UPDATE ON "recoltes_arbres" FOR EACH ROW
  EXECUTE FUNCTION proteger_lot_commercial('user_id','quantite','statut','date','arbre_id','lot_arbres_id');

COMMIT;
