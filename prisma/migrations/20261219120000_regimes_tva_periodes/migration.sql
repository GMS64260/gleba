-- Historique du régime de TVA (revue du 2026-12-19) : le FEC, l'aide CA3 et
-- Économie du lait ventilaient les opérations d'un exercice passé avec le
-- régime ACTUEL de la fiche. Passer du réel à la franchise effaçait la TVA
-- collectée d'une vente de 2025 ; l'inverse en inventait une. Chaque période
-- porte maintenant son régime : une opération sans contexte fiscal figé suit
-- celui de sa date.
-- Reprise : le régime actuel de chaque exploitation, valable depuis l'origine
-- (date d'effet NULL). Un changement fait avant cette migration ne se
-- reconstitue pas : l'exploitant le déclare dans Paramètres > Exploitation.
-- Table nouvelle, aucune table existante modifiée. L'image précédente ne la
-- lit pas : retour arrière compatible.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TABLE "regimes_tva_periodes" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "regime_tva" TEXT NOT NULL,
    "date_effet" DATE,
    "origine" TEXT NOT NULL DEFAULT 'profil',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "regimes_tva_periodes_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "regimes_tva_periodes_user_id_date_effet_key" ON "regimes_tva_periodes"("user_id", "date_effet");
-- Une seule période « depuis l'origine » par compte : l'unicité ci-dessus ne
-- compare pas deux NULL.
CREATE UNIQUE INDEX "regimes_tva_periodes_origine_unique" ON "regimes_tva_periodes"("user_id") WHERE "date_effet" IS NULL;
ALTER TABLE "regimes_tva_periodes" ADD CONSTRAINT "regimes_tva_periodes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
INSERT INTO "regimes_tva_periodes" ("id", "user_id", "regime_tva", "date_effet", "origine")
SELECT 'reprise-' || md5(e."user_id"), e."user_id", e."regime_tva", NULL, 'reprise'
FROM "exploitations" e
WHERE NOT EXISTS (SELECT 1 FROM "regimes_tva_periodes" r WHERE r."user_id" = e."user_id");
COMMIT;
