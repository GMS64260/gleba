-- Inventaire des stocks au coût, daté, validé puis figé (évolution E64). Table nouvelle, aucune donnée existante touchée.
CREATE TABLE "inventaires_stocks" (
  "id" SERIAL NOT NULL,
  "user_id" TEXT NOT NULL,
  "date" DATE NOT NULL,
  "statut" TEXT NOT NULL DEFAULT 'brouillon',
  "edition" INTEGER NOT NULL DEFAULT 1,
  "devise" TEXT NOT NULL DEFAULT 'EUR',
  "lignes" JSONB NOT NULL,
  "notes" TEXT,
  "motif" TEXT,
  "releve_le" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "version" INTEGER NOT NULL DEFAULT 1,
  "auteur" TEXT,
  "valide_le" TIMESTAMPTZ(3),
  "valide_par" TEXT,
  "remplace_le" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "inventaires_stocks_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "inventaires_stocks_statut_check" CHECK ("statut" IN ('brouillon', 'valide', 'remplace'))
);
CREATE UNIQUE INDEX "inventaires_stocks_user_id_date_edition_key" ON "inventaires_stocks"("user_id", "date", "edition");
CREATE INDEX "inventaires_stocks_user_id_statut_date_idx" ON "inventaires_stocks"("user_id", "statut", "date");
-- Une seule édition validée et un seul brouillon par jour.
CREATE UNIQUE INDEX "inventaires_stocks_un_par_statut" ON "inventaires_stocks"("user_id", "date", "statut") WHERE "statut" <> 'remplace';
ALTER TABLE "inventaires_stocks" ADD CONSTRAINT "inventaires_stocks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
