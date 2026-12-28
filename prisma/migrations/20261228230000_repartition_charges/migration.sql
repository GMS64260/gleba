-- Clés de partage d'une charge entre ateliers. Additive.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TABLE "repartitions_charges" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "depense_id" INTEGER NOT NULL,
  "base" TEXT NOT NULL,
  "parts" JSONB NOT NULL,
  "du" DATE NOT NULL,
  "au" DATE NOT NULL,
  "auteur" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "remplacee_le" TIMESTAMPTZ(3),
  "remplacee_par" TEXT,
  "remplacee_motif" TEXT,
  CONSTRAINT "repartitions_charges_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "repartitions_charges_base_check" CHECK ("base" IN ('pourcentage', 'montant', 'heures', 'surface')),
  CONSTRAINT "repartitions_charges_periode_check" CHECK ("au" >= "du")
);
CREATE INDEX "repartitions_charges_user_id_remplacee_le_idx" ON "repartitions_charges"("user_id", "remplacee_le");
CREATE INDEX "repartitions_charges_depense_id_idx" ON "repartitions_charges"("depense_id");
-- Une seule clé en vigueur par dépense.
CREATE UNIQUE INDEX "repartitions_charges_depense_id_active_key" ON "repartitions_charges"("depense_id") WHERE "remplacee_le" IS NULL;
ALTER TABLE "repartitions_charges" ADD CONSTRAINT "repartitions_charges_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "repartitions_charges" ADD CONSTRAINT "repartitions_charges_depense_id_fkey"
  FOREIGN KEY ("depense_id") REFERENCES "depenses_manuelles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
COMMIT;
