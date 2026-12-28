-- Effectif d'un lot à une date : entrées, sorties et comptages datés, et
-- inventaires figés. Additive : rien n'est déduit du passé.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TABLE "mouvements_effectif_lots" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "lot_id" INTEGER NOT NULL,
  "date" DATE NOT NULL,
  "nature" TEXT NOT NULL,
  "quantite" INTEGER NOT NULL,
  "deja_retiree" BOOLEAN NOT NULL DEFAULT false,
  "compte" INTEGER,
  "sans_date" INTEGER,
  "avant_comptage" BOOLEAN NOT NULL DEFAULT false,
  "motif" TEXT,
  "auteur" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "annule_le" TIMESTAMPTZ(3),
  "annule_par" TEXT,
  "annule_motif" TEXT,
  CONSTRAINT "mouvements_effectif_lots_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "mouvements_effectif_lots_user_id_date_idx" ON "mouvements_effectif_lots"("user_id", "date");
CREATE INDEX "mouvements_effectif_lots_lot_id_date_idx" ON "mouvements_effectif_lots"("lot_id", "date");
ALTER TABLE "mouvements_effectif_lots" ADD CONSTRAINT "mouvements_effectif_lots_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "mouvements_effectif_lots" ADD CONSTRAINT "mouvements_effectif_lots_lot_id_fkey"
  FOREIGN KEY ("lot_id") REFERENCES "lots_animaux"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Une fiche mise dans un lot nomme une tête déjà comptée, ou s'y ajoute. Vide pour le passé.
ALTER TABLE "historique_lots_animaux" ADD COLUMN "en_plus" BOOLEAN;
-- Sortie déjà notée quand on a compté le lot ce jour-là : le comptage la comprend.
ALTER TABLE "historique_lots_animaux" ADD COLUMN "sortie_comptee" DATE;

CREATE TABLE "inventaires_cheptel" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "date" DATE NOT NULL,
  "contenu" JSONB NOT NULL,
  "empreinte" TEXT NOT NULL,
  "remarque" TEXT,
  "auteur" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inventaires_cheptel_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "inventaires_cheptel_user_id_date_idx" ON "inventaires_cheptel"("user_id", "date");
ALTER TABLE "inventaires_cheptel" ADD CONSTRAINT "inventaires_cheptel_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
COMMIT;
