-- Revue du 2026-12-28.
-- L'option pour la TVA d'après les débits se date, comme le régime : la cocher
-- déplaçait la TVA de ventes déjà déclarées. [{ "du": "AAAA-MM-JJ", "option": true }]
ALTER TABLE "exploitations" ADD COLUMN "option_tva_debits_historique" JSONB;

-- Une saisie corrigée n'a jamais eu lieu ; un paiement rejeté a été reçu puis repris.
ALTER TABLE "reglements" ADD COLUMN "nature_annulation" TEXT;
ALTER TABLE "reglements" ADD CONSTRAINT "reglements_nature_annulation_check"
  CHECK ("nature_annulation" IS NULL OR "nature_annulation" IN ('erreur', 'rejet'));
