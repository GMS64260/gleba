-- Échéance administrative de l'élevage suivie jusqu'à sa clôture : responsable,
-- date effective, motif, justificatif, historique, suite annuelle (évolution du
-- 2026-12-27). Migration additive : l'image précédente ignore ces colonnes.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE "echeances_administratives_elevage"
  ADD COLUMN "responsable" TEXT,
  ADD COLUMN "annuelle" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "cloture_le" TIMESTAMP(3),
  ADD COLUMN "precedente_id" TEXT,
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX "echeances_administratives_elevage_precedente_key" ON "echeances_administratives_elevage"("precedente_id");

ALTER TABLE "echeances_administratives_elevage"
  ADD CONSTRAINT "echeances_administratives_elevage_precedente_fkey" FOREIGN KEY ("precedente_id") REFERENCES "echeances_administratives_elevage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "evenements_echeances_elevage" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "echeance_id" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "date" TIMESTAMP(3) NOT NULL,
  "motif" TEXT,
  "ancienne_date" TIMESTAMP(3),
  "nouvelle_date" TIMESTAMP(3),
  "fichier_url" TEXT,
  "nom_fichier" TEXT,
  "taille_octets" INTEGER,
  "empreinte_sha256" TEXT,
  "auteur" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "evenements_echeances_elevage_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "evenements_echeances_elevage_type_check" CHECK ("type" IN ('faite', 'reportee', 'annulee', 'rouverte', 'piece'))
);

CREATE INDEX "evenements_echeances_elevage_user_id_idx" ON "evenements_echeances_elevage"("user_id");
CREATE INDEX "evenements_echeances_elevage_echeance_id_created_at_idx" ON "evenements_echeances_elevage"("echeance_id", "created_at");

ALTER TABLE "evenements_echeances_elevage"
  ADD CONSTRAINT "evenements_echeances_elevage_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "evenements_echeances_elevage_echeance_fkey" FOREIGN KEY ("echeance_id") REFERENCES "echeances_administratives_elevage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
COMMIT;
