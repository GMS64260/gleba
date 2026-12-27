-- Suite des lots d'arbres (fiche du 2026-12-27) : un lot arraché se clôt sans
-- perdre son historique ; le bois et les observations de santé, donc le
-- registre phytosanitaire, visent un arbre OU un lot. Additif : aucune ligne
-- existante ne change.
BEGIN;
-- Rien n'attend derrière ces verrous : occupées, les tables font échouer la
-- migration, qui se relance.
SET LOCAL lock_timeout = '5s';

ALTER TABLE "lots_arbres" ADD COLUMN "clos_le" TIMESTAMP(3);

-- Un arbre supprimé laisse son bois sans arbre : ici, aucune cible reste permis.
ALTER TABLE "production_bois" ADD COLUMN "lot_arbres_id" INTEGER, ADD COLUMN "effectif_concerne" INTEGER;
ALTER TABLE "production_bois" ADD CONSTRAINT "production_bois_lot_arbres_id_fkey"
  FOREIGN KEY ("lot_arbres_id") REFERENCES "lots_arbres"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "production_bois" ADD CONSTRAINT "production_bois_cible_check"
  CHECK (num_nonnulls("arbre_id", "lot_arbres_id") <= 1);
ALTER TABLE "production_bois" ADD CONSTRAINT "production_bois_effectif_check"
  CHECK ("effectif_concerne" IS NULL OR ("effectif_concerne" > 0 AND "lot_arbres_id" IS NOT NULL));
CREATE INDEX "production_bois_lot_arbres_id_idx" ON "production_bois"("lot_arbres_id");

-- Un bois déjà livré ou facturé ne change pas de lot, comme il ne change pas d'arbre.
DROP TRIGGER "bois_proteger_commercial" ON "production_bois";
CREATE TRIGGER "bois_proteger_commercial" BEFORE UPDATE ON "production_bois" FOR EACH ROW
  EXECUTE FUNCTION proteger_lot_commercial('user_id','volume_stere','volume_m3','poids_kg','statut','date','arbre_id','lot_arbres_id');

ALTER TABLE "observations_sante" ALTER COLUMN "arbre_id" DROP NOT NULL;
ALTER TABLE "observations_sante" ADD COLUMN "lot_arbres_id" INTEGER, ADD COLUMN "effectif_concerne" INTEGER;
ALTER TABLE "observations_sante" ADD CONSTRAINT "observations_sante_lot_arbres_id_fkey"
  FOREIGN KEY ("lot_arbres_id") REFERENCES "lots_arbres"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "observations_sante" ADD CONSTRAINT "observations_sante_cible_check"
  CHECK (num_nonnulls("arbre_id", "lot_arbres_id") = 1);
ALTER TABLE "observations_sante" ADD CONSTRAINT "observations_sante_effectif_check"
  CHECK ("effectif_concerne" IS NULL OR ("effectif_concerne" > 0 AND "lot_arbres_id" IS NOT NULL));
CREATE INDEX "observations_sante_lot_arbres_id_idx" ON "observations_sante"("lot_arbres_id");

COMMIT;
