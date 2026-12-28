-- Espèce ou lot d'où vient une recette ou une charge de l'élevage. Additive.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TABLE "affectations_elevage" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "cle" TEXT NOT NULL,
  "rang" INTEGER NOT NULL,
  "espece_animale" TEXT,
  "lot_id" INTEGER,
  "part" DOUBLE PRECISION NOT NULL,
  "auteur" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "affectations_elevage_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "affectations_elevage_part_check" CHECK ("part" > 0 AND "part" <= 100)
);
CREATE UNIQUE INDEX "affectations_elevage_user_id_cle_rang_key" ON "affectations_elevage"("user_id", "cle", "rang");
CREATE INDEX "affectations_elevage_espece_animale_idx" ON "affectations_elevage"("espece_animale");
CREATE INDEX "affectations_elevage_lot_id_idx" ON "affectations_elevage"("lot_id");
ALTER TABLE "affectations_elevage" ADD CONSTRAINT "affectations_elevage_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "affectations_elevage" ADD CONSTRAINT "affectations_elevage_espece_animale_fkey"
  FOREIGN KEY ("espece_animale") REFERENCES "especes_animales"("espece_animale") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "affectations_elevage" ADD CONSTRAINT "affectations_elevage_lot_id_fkey"
  FOREIGN KEY ("lot_id") REFERENCES "lots_animaux"("id") ON DELETE SET NULL ON UPDATE CASCADE;
COMMIT;
