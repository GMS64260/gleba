-- État d'un lot de fromage avant qu'une sortie ne l'épuise (revue du
-- 2026-12-19) : annuler la vente complète d'un lot encore en affinage le
-- rendait « prêt » et publiait ses pièces dans la boutique, sans décision de
-- fin d'affinage. La sortie qui épuise un lot note désormais l'état quitté, et
-- le retour en stock le restitue.
-- Colonne nullable, sans reprise : l'état d'un lot déjà écoulé avant cette
-- migration n'est pas connu. L'image précédente ne la lit pas : retour arrière
-- compatible.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE "lots_fromage" ADD COLUMN IF NOT EXISTS "etat_avant_ecoule" TEXT;
COMMIT;
