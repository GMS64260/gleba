-- Suivi de terrain du verger et de la pépinière (évolutions du 2026-12-27) :
-- repère rang et place, mode d'obtention, journal des lots, greffes, réserve de
-- greffons et de porte-greffes, boutures, rangs d'une campagne, gestes à
-- confirmer, pesée reliée à sa tâche, seuil de semences en graines.
-- Additif, sauf la proposition des gestes conditionnels (dernière étape).
BEGIN;
-- Rien n'attend derrière ces verrous : occupées, les tables font échouer la
-- migration, qui se relance.
SET LOCAL lock_timeout = '5s';

ALTER TABLE "arbres" ADD COLUMN     "ligne_campagne_id" INTEGER,
ADD COLUMN     "lot_origine_id" INTEGER,
ADD COLUMN     "materiel_origine_id" INTEGER,
ADD COLUMN     "mode_obtention" TEXT,
ADD COLUMN     "place" INTEGER,
ADD COLUMN     "rang" TEXT,
ADD COLUMN     "situation_porte_greffe" TEXT;

ALTER TABLE "lots_arbres" ADD COLUMN     "ligne_campagne_id" INTEGER,
ADD COLUMN     "materiel_origine_id" INTEGER;

ALTER TABLE "recoltes_arbres" ADD COLUMN     "operation_arbre_id" INTEGER;

ALTER TABLE "operations_arbres" ADD COLUMN     "a_confirmer" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "user_stock_varietes" ADD COLUMN     "stock_min_nb_graines" INTEGER;

CREATE TABLE "lignes_campagne" (
    "id" SERIAL NOT NULL,
    "user_id" TEXT NOT NULL,
    "campagne_id" INTEGER NOT NULL,
    "ordre" INTEGER NOT NULL DEFAULT 0,
    "rang" TEXT,
    "espece" TEXT,
    "variete" TEXT,
    "provenance" TEXT,
    "porte_greffe" TEXT,
    "porte_greffe_id" TEXT,
    "nombre_plants" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lignes_campagne_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "mouvements_lots_arbres" (
    "id" SERIAL NOT NULL,
    "user_id" TEXT NOT NULL,
    "lot_arbres_id" INTEGER NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "type" TEXT NOT NULL,
    "quantite" INTEGER NOT NULL,
    "effectif_apres" INTEGER NOT NULL,
    "motif" TEXT,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mouvements_lots_arbres_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "materiels_vegetaux" (
    "id" SERIAL NOT NULL,
    "user_id" TEXT NOT NULL,
    "nature" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "espece" TEXT NOT NULL,
    "variete" TEXT,
    "porte_greffe_id" TEXT,
    "arbre_source_id" INTEGER,
    "provenance" TEXT,
    "date_prelevement" TIMESTAMP(3) NOT NULL,
    "date_mise_en_culture" TIMESTAMP(3),
    "emplacement" TEXT,
    "quantite_initiale" INTEGER NOT NULL,
    "unite" TEXT NOT NULL DEFAULT 'pièce',
    "technique" TEXT,
    "substrat" TEXT,
    "conditions" TEXT,
    "prochain_controle" TIMESTAMP(3),
    "notes" TEXT,
    "clos_le" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "materiels_vegetaux_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "mouvements_materiel" (
    "id" SERIAL NOT NULL,
    "user_id" TEXT NOT NULL,
    "materiel_id" INTEGER NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "type" TEXT NOT NULL,
    "quantite" INTEGER NOT NULL,
    "etat" TEXT,
    "greffe_id" INTEGER,
    "motif" TEXT,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mouvements_materiel_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "greffes" (
    "id" SERIAL NOT NULL,
    "user_id" TEXT NOT NULL,
    "arbre_id" INTEGER NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "variete_greffon" TEXT NOT NULL,
    "provenance" TEXT,
    "materiel_id" INTEGER,
    "nombre_greffons" INTEGER NOT NULL DEFAULT 1,
    "methode" TEXT,
    "emplacement" TEXT,
    "prochain_controle" TIMESTAMP(3),
    "resultat" TEXT NOT NULL DEFAULT 'a_controler',
    "date_resultat" TIMESTAMP(3),
    "notes" TEXT,
    "precedente_id" INTEGER,
    "operation_arbre_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "greffes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "lignes_campagne_user_id_idx" ON "lignes_campagne"("user_id");

CREATE INDEX "lignes_campagne_campagne_id_idx" ON "lignes_campagne"("campagne_id");

CREATE INDEX "lignes_campagne_porte_greffe_idx" ON "lignes_campagne"("porte_greffe_id");

CREATE INDEX "mouvements_lots_arbres_user_id_idx" ON "mouvements_lots_arbres"("user_id");

CREATE INDEX "mouvements_lots_arbres_lot_arbres_id_date_idx" ON "mouvements_lots_arbres"("lot_arbres_id", "date");

CREATE INDEX "materiels_vegetaux_user_id_nature_idx" ON "materiels_vegetaux"("user_id", "nature");

CREATE INDEX "materiels_vegetaux_arbre_source_idx" ON "materiels_vegetaux"("arbre_source_id");

CREATE INDEX "materiels_vegetaux_porte_greffe_idx" ON "materiels_vegetaux"("porte_greffe_id");

CREATE INDEX "mouvements_materiel_user_id_idx" ON "mouvements_materiel"("user_id");

CREATE INDEX "mouvements_materiel_materiel_id_date_idx" ON "mouvements_materiel"("materiel_id", "date");

CREATE INDEX "mouvements_materiel_greffe_idx" ON "mouvements_materiel"("greffe_id");

CREATE INDEX "greffes_user_id_idx" ON "greffes"("user_id");

CREATE INDEX "greffes_arbre_id_date_idx" ON "greffes"("arbre_id", "date");

CREATE INDEX "greffes_materiel_idx" ON "greffes"("materiel_id");

CREATE INDEX "greffes_precedente_idx" ON "greffes"("precedente_id");

CREATE INDEX "greffes_operation_idx" ON "greffes"("operation_arbre_id");

CREATE INDEX "arbres_lot_origine_idx" ON "arbres"("lot_origine_id");

CREATE INDEX "arbres_ligne_campagne_idx" ON "arbres"("ligne_campagne_id");

CREATE INDEX "arbres_materiel_origine_idx" ON "arbres"("materiel_origine_id");

CREATE INDEX "lots_arbres_ligne_campagne_idx" ON "lots_arbres"("ligne_campagne_id");

CREATE INDEX "lots_arbres_materiel_origine_idx" ON "lots_arbres"("materiel_origine_id");

CREATE INDEX "recoltes_arbres_operation_idx" ON "recoltes_arbres"("operation_arbre_id");

ALTER TABLE "arbres" ADD CONSTRAINT "arbres_lot_origine_fkey" FOREIGN KEY ("lot_origine_id") REFERENCES "lots_arbres"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

ALTER TABLE "arbres" ADD CONSTRAINT "arbres_ligne_campagne_fkey" FOREIGN KEY ("ligne_campagne_id") REFERENCES "lignes_campagne"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

ALTER TABLE "arbres" ADD CONSTRAINT "arbres_materiel_origine_fkey" FOREIGN KEY ("materiel_origine_id") REFERENCES "materiels_vegetaux"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

ALTER TABLE "lots_arbres" ADD CONSTRAINT "lots_arbres_ligne_campagne_fkey" FOREIGN KEY ("ligne_campagne_id") REFERENCES "lignes_campagne"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

ALTER TABLE "lots_arbres" ADD CONSTRAINT "lots_arbres_materiel_origine_fkey" FOREIGN KEY ("materiel_origine_id") REFERENCES "materiels_vegetaux"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

ALTER TABLE "recoltes_arbres" ADD CONSTRAINT "recoltes_arbres_operation_fkey" FOREIGN KEY ("operation_arbre_id") REFERENCES "operations_arbres"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

ALTER TABLE "lignes_campagne" ADD CONSTRAINT "lignes_campagne_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "lignes_campagne" ADD CONSTRAINT "lignes_campagne_campagne_id_fkey" FOREIGN KEY ("campagne_id") REFERENCES "campagnes_plantation"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "lignes_campagne" ADD CONSTRAINT "lignes_campagne_porte_greffe_fkey" FOREIGN KEY ("porte_greffe_id") REFERENCES "porte_greffes"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

ALTER TABLE "mouvements_lots_arbres" ADD CONSTRAINT "mouvements_lots_arbres_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "mouvements_lots_arbres" ADD CONSTRAINT "mouvements_lots_arbres_lot_arbres_id_fkey" FOREIGN KEY ("lot_arbres_id") REFERENCES "lots_arbres"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "materiels_vegetaux" ADD CONSTRAINT "materiels_vegetaux_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "materiels_vegetaux" ADD CONSTRAINT "materiels_vegetaux_porte_greffe_fkey" FOREIGN KEY ("porte_greffe_id") REFERENCES "porte_greffes"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

ALTER TABLE "materiels_vegetaux" ADD CONSTRAINT "materiels_vegetaux_arbre_source_fkey" FOREIGN KEY ("arbre_source_id") REFERENCES "arbres"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

ALTER TABLE "mouvements_materiel" ADD CONSTRAINT "mouvements_materiel_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "mouvements_materiel" ADD CONSTRAINT "mouvements_materiel_materiel_id_fkey" FOREIGN KEY ("materiel_id") REFERENCES "materiels_vegetaux"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "mouvements_materiel" ADD CONSTRAINT "mouvements_materiel_greffe_fkey" FOREIGN KEY ("greffe_id") REFERENCES "greffes"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

ALTER TABLE "greffes" ADD CONSTRAINT "greffes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "greffes" ADD CONSTRAINT "greffes_arbre_id_fkey" FOREIGN KEY ("arbre_id") REFERENCES "arbres"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "greffes" ADD CONSTRAINT "greffes_materiel_fkey" FOREIGN KEY ("materiel_id") REFERENCES "materiels_vegetaux"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

ALTER TABLE "greffes" ADD CONSTRAINT "greffes_precedente_fkey" FOREIGN KEY ("precedente_id") REFERENCES "greffes"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

ALTER TABLE "greffes" ADD CONSTRAINT "greffes_operation_fkey" FOREIGN KEY ("operation_arbre_id") REFERENCES "operations_arbres"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- Un lot peut finir à zéro : il est alors clos.
ALTER TABLE "lots_arbres" DROP CONSTRAINT "lots_arbres_effectif_check";
ALTER TABLE "lots_arbres" ADD CONSTRAINT "lots_arbres_effectif_check"
  CHECK ("effectif" > 0 OR ("effectif" = 0 AND "clos_le" IS NOT NULL));

ALTER TABLE "arbres" ADD CONSTRAINT "arbres_place_check" CHECK ("place" IS NULL OR "place" > 0);
ALTER TABLE "arbres" ADD CONSTRAINT "arbres_mode_obtention_check"
  CHECK ("mode_obtention" IS NULL OR "mode_obtention" IN ('bouture', 'semis', 'marcotte', 'greffe', 'inconnu'));
ALTER TABLE "arbres" ADD CONSTRAINT "arbres_situation_porte_greffe_check"
  CHECK ("situation_porte_greffe" IS NULL OR "situation_porte_greffe" IN ('propres_racines', 'inconnu'));
CREATE INDEX "arbres_repere_idx" ON "arbres"("user_id", "parcelle_geo_id", "rang", "place");

ALTER TABLE "lignes_campagne" ADD CONSTRAINT "lignes_campagne_nombre_check" CHECK ("nombre_plants" > 0);
ALTER TABLE "mouvements_lots_arbres" ADD CONSTRAINT "mouvements_lots_arbres_type_check"
  CHECK ("type" IN ('perte', 'individualisation', 'ajout', 'correction'));
ALTER TABLE "mouvements_lots_arbres" ADD CONSTRAINT "mouvements_lots_arbres_quantite_check"
  CHECK ("effectif_apres" >= 0 AND ("quantite" > 0 OR ("type" = 'correction' AND "quantite" <> 0)));
ALTER TABLE "materiels_vegetaux" ADD CONSTRAINT "materiels_vegetaux_nature_check"
  CHECK ("nature" IN ('greffon', 'porte_greffe', 'bouture'));
ALTER TABLE "materiels_vegetaux" ADD CONSTRAINT "materiels_vegetaux_quantite_check" CHECK ("quantite_initiale" > 0);
ALTER TABLE "mouvements_materiel" ADD CONSTRAINT "mouvements_materiel_type_check"
  CHECK ("type" IN ('enracinement', 'perte', 'repiquage', 'utilisation', 'correction'));
ALTER TABLE "mouvements_materiel" ADD CONSTRAINT "mouvements_materiel_quantite_check"
  CHECK ("quantite" > 0 OR ("type" = 'correction' AND "quantite" <> 0));
ALTER TABLE "mouvements_materiel" ADD CONSTRAINT "mouvements_materiel_etat_check"
  CHECK ("etat" IS NULL OR "etat" IN ('attente', 'enracinee'));
ALTER TABLE "greffes" ADD CONSTRAINT "greffes_resultat_check"
  CHECK ("resultat" IN ('a_controler', 'reussie', 'partielle', 'echouee'));
ALTER TABLE "greffes" ADD CONSTRAINT "greffes_nombre_check" CHECK ("nombre_greffons" > 0);
ALTER TABLE "user_stock_varietes" ADD CONSTRAINT "user_stock_varietes_min_nb_graines_check"
  CHECK ("stock_min_nb_graines" IS NULL OR "stock_min_nb_graines" >= 0);

-- Greffes et traitements posés par le calendrier du référentiel : personne ne
-- les a décidés. Ils deviennent des propositions ; une ligne où quelque chose a
-- été saisi reste un travail prévu.
UPDATE "operations_arbres" SET "a_confirmer" = true
WHERE "notes" = 'auto:calendrier' AND "type" IN ('greffe', 'traitement') AND NOT "fait" AND "abandonnee_le" IS NULL
  AND "cout" IS NULL AND "produit" IS NULL AND "quantite" IS NULL AND "dar" IS NULL AND "nature_produit" IS NULL
  AND "duree_minutes" IS NULL AND "temps_heures" IS NULL AND "operateur_id" IS NULL;

COMMIT;
