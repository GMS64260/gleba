-- Commandes des clients : plusieurs bons par commande, reste soldé avec un motif,
-- tournée, préparation et lots mis de côté. Additive : la version précédente
-- garde sa colonne bon_id.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE "commandes_clients"
  ADD COLUMN "tournee" TEXT,
  ADD COLUMN "preparation" TEXT NOT NULL DEFAULT 'a_preparer',
  ADD COLUMN "responsable" TEXT,
  ADD COLUMN "solde_motif" TEXT;

ALTER TABLE "documents_commerciaux" ADD COLUMN "commande_id" TEXT;
ALTER TABLE "documents_commerciaux" ADD CONSTRAINT "documents_commerciaux_commande_id_fkey"
  FOREIGN KEY ("commande_id") REFERENCES "commandes_clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "documents_commerciaux_commande_id_idx" ON "documents_commerciaux"("commande_id");

UPDATE "documents_commerciaux" d SET "commande_id" = c."id"
  FROM "commandes_clients" c WHERE c."bon_id" = d."id";

CREATE TABLE "affectations_commandes" (
  "id" TEXT NOT NULL,
  "commande_id" TEXT NOT NULL,
  "recolte_id" INTEGER NOT NULL,
  "quantite" DOUBLE PRECISION NOT NULL,
  "caisse" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "affectations_commandes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "affectations_commandes_commande_id_idx" ON "affectations_commandes"("commande_id");
CREATE INDEX "affectations_commandes_recolte_id_idx" ON "affectations_commandes"("recolte_id");
ALTER TABLE "affectations_commandes" ADD CONSTRAINT "affectations_commandes_commande_id_fkey"
  FOREIGN KEY ("commande_id") REFERENCES "commandes_clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "affectations_commandes" ADD CONSTRAINT "affectations_commandes_recolte_id_fkey"
  FOREIGN KEY ("recolte_id") REFERENCES "recoltes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
COMMIT;
