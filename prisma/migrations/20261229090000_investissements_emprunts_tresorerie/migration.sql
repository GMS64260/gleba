-- Biens durables, emprunts et trésorerie prévisionnelle. Additive.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TABLE "immobilisations" (
  "id" SERIAL NOT NULL,
  "user_id" TEXT NOT NULL,
  "libelle" TEXT NOT NULL,
  "nature" TEXT NOT NULL,
  "depense_id" INTEGER,
  "montant_centimes" BIGINT NOT NULL,
  "devise" TEXT NOT NULL DEFAULT 'EUR',
  "date_acquisition" DATE NOT NULL,
  "mise_en_service" DATE NOT NULL,
  "duree_mois" INTEGER,
  "reprise_au" DATE,
  "reprise_amorti_centimes" BIGINT,
  "ateliers" JSONB NOT NULL,
  "cede_le" DATE,
  "motif_sortie" TEXT,
  "vente_id" INTEGER,
  "notes" TEXT,
  "historique" JSONB NOT NULL DEFAULT '[]',
  "version" INTEGER NOT NULL DEFAULT 1,
  "auteur" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "immobilisations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "immobilisations_sortie_check" CHECK (("cede_le" IS NULL) = ("motif_sortie" IS NULL)),
  CONSTRAINT "immobilisations_reprise_check" CHECK (("reprise_au" IS NULL) = ("reprise_amorti_centimes" IS NULL)),
  CONSTRAINT "immobilisations_montant_check" CHECK ("montant_centimes" > 0 AND ("duree_mois" IS NULL OR "duree_mois" > 0))
);
CREATE TABLE "emprunts" (
  "id" SERIAL NOT NULL,
  "user_id" TEXT NOT NULL,
  "libelle" TEXT NOT NULL,
  "preteur" TEXT,
  "capital_centimes" BIGINT NOT NULL,
  "devise" TEXT NOT NULL DEFAULT 'EUR',
  "date_deblocage" DATE NOT NULL,
  "taux_annuel" DOUBLE PRECISION,
  "reprise_au" DATE,
  "reprise_restant_centimes" BIGINT,
  "immobilisation_id" INTEGER,
  "ateliers" JSONB NOT NULL,
  "notes" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "auteur" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "emprunts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "emprunts_reprise_check" CHECK (("reprise_au" IS NULL) = ("reprise_restant_centimes" IS NULL)),
  CONSTRAINT "emprunts_capital_check" CHECK ("capital_centimes" > 0)
);
CREATE TABLE "echeances_emprunt" (
  "id" SERIAL NOT NULL,
  "user_id" TEXT NOT NULL,
  "emprunt_id" INTEGER NOT NULL,
  "date" DATE NOT NULL,
  "capital_centimes" BIGINT NOT NULL,
  "interets_centimes" BIGINT NOT NULL,
  "assurance_centimes" BIGINT NOT NULL DEFAULT 0,
  CONSTRAINT "echeances_emprunt_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "echeances_emprunt_montants_check" CHECK ("capital_centimes" >= 0 AND "interets_centimes" >= 0 AND "assurance_centimes" >= 0)
);
CREATE TABLE "soldes_tresorerie" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "compte_id" TEXT,
  "jour" DATE NOT NULL,
  "montant_centimes" BIGINT NOT NULL,
  "devise" TEXT NOT NULL DEFAULT 'EUR',
  "auteur" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "remplace_le" TIMESTAMPTZ(3),
  CONSTRAINT "soldes_tresorerie_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "previsions_tresorerie" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "sens" TEXT NOT NULL,
  "libelle" TEXT NOT NULL,
  "nature" TEXT NOT NULL,
  "montant_centimes" BIGINT NOT NULL,
  "devise" TEXT NOT NULL DEFAULT 'EUR',
  "jour" DATE NOT NULL,
  "rythme" TEXT NOT NULL DEFAULT 'unique',
  "jusqu_au" DATE,
  "engagee" BOOLEAN NOT NULL DEFAULT false,
  "atelier" TEXT NOT NULL DEFAULT 'autre',
  "notes" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "auteur" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "previsions_tresorerie_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "previsions_tresorerie_montant_check" CHECK ("montant_centimes" > 0),
  CONSTRAINT "previsions_tresorerie_sens_check" CHECK ("sens" IN ('entree', 'sortie')),
  CONSTRAINT "previsions_tresorerie_rythme_check" CHECK ("rythme" IN ('unique', 'semaine', 'mois', 'trimestre', 'semestre', 'an'))
);
CREATE TABLE "occurrences_prevision" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "prevision_id" TEXT NOT NULL,
  "jour" DATE NOT NULL,
  "nouveau_jour" DATE,
  "montant_centimes" BIGINT,
  "abandonnee" BOOLEAN NOT NULL DEFAULT false,
  "cle" TEXT,
  "type" TEXT,
  "reference" TEXT,
  "auteur" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "occurrences_prevision_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "occurrences_prevision_piece_check" CHECK (("cle" IS NULL) = ("type" IS NULL) AND ("cle" IS NULL) = ("reference" IS NULL))
);
CREATE TABLE "dates_attendues" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "cle" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "jour" DATE NOT NULL,
  "auteur" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "dates_attendues_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "immobilisations_user_id_idx" ON "immobilisations"("user_id");
CREATE INDEX "immobilisations_depense_id_idx" ON "immobilisations"("depense_id");
CREATE INDEX "immobilisations_vente_id_idx" ON "immobilisations"("vente_id");
CREATE INDEX "emprunts_user_id_idx" ON "emprunts"("user_id");
CREATE INDEX "emprunts_immobilisation_id_idx" ON "emprunts"("immobilisation_id");
CREATE INDEX "echeances_emprunt_user_id_date_idx" ON "echeances_emprunt"("user_id", "date");
CREATE INDEX "echeances_emprunt_emprunt_id_date_idx" ON "echeances_emprunt"("emprunt_id", "date");
CREATE INDEX "soldes_tresorerie_user_id_compte_id_jour_idx" ON "soldes_tresorerie"("user_id", "compte_id", "jour");
-- Un seul solde en vigueur par compte (ou caisse) et par jour.
CREATE UNIQUE INDEX "soldes_tresorerie_actif_key" ON "soldes_tresorerie"("user_id", COALESCE("compte_id", ''), "jour") WHERE "remplace_le" IS NULL;
CREATE INDEX "previsions_tresorerie_user_id_jour_idx" ON "previsions_tresorerie"("user_id", "jour");
CREATE UNIQUE INDEX "occurrences_prevision_prevision_id_jour_key" ON "occurrences_prevision"("prevision_id", "jour");
CREATE UNIQUE INDEX "occurrences_prevision_user_id_cle_key" ON "occurrences_prevision"("user_id", "cle");
CREATE UNIQUE INDEX "dates_attendues_user_id_cle_key" ON "dates_attendues"("user_id", "cle");
ALTER TABLE "immobilisations" ADD CONSTRAINT "immobilisations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "immobilisations" ADD CONSTRAINT "immobilisations_depense_id_fkey" FOREIGN KEY ("depense_id") REFERENCES "depenses_manuelles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "immobilisations" ADD CONSTRAINT "immobilisations_vente_id_fkey" FOREIGN KEY ("vente_id") REFERENCES "ventes_manuelles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "emprunts" ADD CONSTRAINT "emprunts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "emprunts" ADD CONSTRAINT "emprunts_immobilisation_id_fkey" FOREIGN KEY ("immobilisation_id") REFERENCES "immobilisations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "echeances_emprunt" ADD CONSTRAINT "echeances_emprunt_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "echeances_emprunt" ADD CONSTRAINT "echeances_emprunt_emprunt_id_fkey" FOREIGN KEY ("emprunt_id") REFERENCES "emprunts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "soldes_tresorerie" ADD CONSTRAINT "soldes_tresorerie_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "soldes_tresorerie" ADD CONSTRAINT "soldes_tresorerie_compte_id_user_id_fkey" FOREIGN KEY ("compte_id", "user_id") REFERENCES "comptes_bancaires"("id", "user_id") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "previsions_tresorerie" ADD CONSTRAINT "previsions_tresorerie_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "occurrences_prevision" ADD CONSTRAINT "occurrences_prevision_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "occurrences_prevision" ADD CONSTRAINT "occurrences_prevision_prevision_id_fkey" FOREIGN KEY ("prevision_id") REFERENCES "previsions_tresorerie"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "dates_attendues" ADD CONSTRAINT "dates_attendues_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
COMMIT;
