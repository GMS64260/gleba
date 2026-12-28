-- Lots suspects retirés de la vente, avec leur levée. Additive.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TABLE "blocages_lots" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "nom" TEXT NOT NULL,
  -- Genre du lot : il reste quand la clé étrangère s'est vidée avec le lot.
  "type" TEXT NOT NULL,
  "date" DATE NOT NULL,
  "motif" TEXT NOT NULL,
  "auteur" TEXT,
  "avec_derives" BOOLEAN NOT NULL DEFAULT true,
  "leve_le" DATE,
  "motif_levee" TEXT,
  "auteur_levee" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "recolte_id" INTEGER,
  "fruit_id" INTEGER,
  "bois_id" INTEGER,
  "transforme_id" INTEGER,
  "ponte_id" INTEGER,
  "ruche_id" INTEGER,
  "fromage_id" TEXT,
  "collecte_id" TEXT,
  CONSTRAINT "blocages_lots_pkey" PRIMARY KEY ("id"),
  -- Zéro quand le lot a été supprimé depuis : la trace du blocage reste.
  CONSTRAINT "blocages_lots_cible_check" CHECK (num_nonnulls("recolte_id", "fruit_id", "bois_id", "transforme_id", "ponte_id", "ruche_id", "fromage_id", "collecte_id") <= 1)
);
CREATE INDEX "blocages_lots_user_id_leve_le_idx" ON "blocages_lots"("user_id", "leve_le");
ALTER TABLE "blocages_lots" ADD CONSTRAINT "blocages_lots_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "blocages_lots" ADD CONSTRAINT "blocages_lots_recolte_id_fkey"
  FOREIGN KEY ("recolte_id") REFERENCES "recoltes"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- Sert la clé étrangère, et refuse deux blocages actifs du même lot.
CREATE INDEX "blocages_lots_recolte_id_idx" ON "blocages_lots"("recolte_id") WHERE "recolte_id" IS NOT NULL;
CREATE UNIQUE INDEX "blocages_lots_recolte_id_actif_key" ON "blocages_lots"("recolte_id") WHERE "leve_le" IS NULL;
ALTER TABLE "blocages_lots" ADD CONSTRAINT "blocages_lots_fruit_id_fkey"
  FOREIGN KEY ("fruit_id") REFERENCES "recoltes_arbres"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- Sert la clé étrangère, et refuse deux blocages actifs du même lot.
CREATE INDEX "blocages_lots_fruit_id_idx" ON "blocages_lots"("fruit_id") WHERE "fruit_id" IS NOT NULL;
CREATE UNIQUE INDEX "blocages_lots_fruit_id_actif_key" ON "blocages_lots"("fruit_id") WHERE "leve_le" IS NULL;
ALTER TABLE "blocages_lots" ADD CONSTRAINT "blocages_lots_bois_id_fkey"
  FOREIGN KEY ("bois_id") REFERENCES "production_bois"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- Sert la clé étrangère, et refuse deux blocages actifs du même lot.
CREATE INDEX "blocages_lots_bois_id_idx" ON "blocages_lots"("bois_id") WHERE "bois_id" IS NOT NULL;
CREATE UNIQUE INDEX "blocages_lots_bois_id_actif_key" ON "blocages_lots"("bois_id") WHERE "leve_le" IS NULL;
ALTER TABLE "blocages_lots" ADD CONSTRAINT "blocages_lots_transforme_id_fkey"
  FOREIGN KEY ("transforme_id") REFERENCES "lots_transformes"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- Sert la clé étrangère, et refuse deux blocages actifs du même lot.
CREATE INDEX "blocages_lots_transforme_id_idx" ON "blocages_lots"("transforme_id") WHERE "transforme_id" IS NOT NULL;
CREATE UNIQUE INDEX "blocages_lots_transforme_id_actif_key" ON "blocages_lots"("transforme_id") WHERE "leve_le" IS NULL;
ALTER TABLE "blocages_lots" ADD CONSTRAINT "blocages_lots_ponte_id_fkey"
  FOREIGN KEY ("ponte_id") REFERENCES "production_oeufs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- Sert la clé étrangère, et refuse deux blocages actifs du même lot.
CREATE INDEX "blocages_lots_ponte_id_idx" ON "blocages_lots"("ponte_id") WHERE "ponte_id" IS NOT NULL;
CREATE UNIQUE INDEX "blocages_lots_ponte_id_actif_key" ON "blocages_lots"("ponte_id") WHERE "leve_le" IS NULL;
ALTER TABLE "blocages_lots" ADD CONSTRAINT "blocages_lots_ruche_id_fkey"
  FOREIGN KEY ("ruche_id") REFERENCES "productions_ruche"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- Sert la clé étrangère, et refuse deux blocages actifs du même lot.
CREATE INDEX "blocages_lots_ruche_id_idx" ON "blocages_lots"("ruche_id") WHERE "ruche_id" IS NOT NULL;
CREATE UNIQUE INDEX "blocages_lots_ruche_id_actif_key" ON "blocages_lots"("ruche_id") WHERE "leve_le" IS NULL;
ALTER TABLE "blocages_lots" ADD CONSTRAINT "blocages_lots_fromage_id_fkey"
  FOREIGN KEY ("fromage_id") REFERENCES "lots_fromage"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- Sert la clé étrangère, et refuse deux blocages actifs du même lot.
CREATE INDEX "blocages_lots_fromage_id_idx" ON "blocages_lots"("fromage_id") WHERE "fromage_id" IS NOT NULL;
CREATE UNIQUE INDEX "blocages_lots_fromage_id_actif_key" ON "blocages_lots"("fromage_id") WHERE "leve_le" IS NULL;
ALTER TABLE "blocages_lots" ADD CONSTRAINT "blocages_lots_collecte_id_fkey"
  FOREIGN KEY ("collecte_id") REFERENCES "collectes_lait"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- Sert la clé étrangère, et refuse deux blocages actifs du même lot.
CREATE INDEX "blocages_lots_collecte_id_idx" ON "blocages_lots"("collecte_id") WHERE "collecte_id" IS NOT NULL;
CREATE UNIQUE INDEX "blocages_lots_collecte_id_actif_key" ON "blocages_lots"("collecte_id") WHERE "leve_le" IS NULL;
COMMIT;
