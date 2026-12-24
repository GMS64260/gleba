-- Suppression d'un compte : reprise des itinéraires partagés par « Communauté Gleba ».
--
-- La reprise (`reprendreReferentielCommunaute`) change seulement l'auteur de
-- l'itinéraire. Deux règles de saisie la faisaient échouer, et avec elle toute
-- la suppression du compte (erreur 500) :
--
-- 1. `itps_periode_unique_idx` compte par auteur depuis le 2026-08-19, sentinelle
--    comprise : deux membres partis après avoir partagé le même scénario (espèce,
--    semaines, type de planche) entraient en conflit chez elle. Elle en est
--    exclue, comme des index de noms (20260713180000_sentinelle_hors_unicite_perso).
-- 2. `itp_dates_consistency` rejouait le contrôle des semaines à chaque
--    écriture : un itinéraire admis avant que son espèce reçoive un mode
--    d'implantation refusait jusqu'au changement d'auteur.
--
-- Les deux règles deviennent plus permissives : aucune ligne ne peut les violer.

DROP INDEX IF EXISTS "itps_periode_unique_idx";
CREATE UNIQUE INDEX "itps_periode_unique_idx"
  ON "itps" (
    COALESCE("user_id", '<officiel>'),
    "espece",
    COALESCE("s_semis", -1),
    COALESCE("s_plantation", -1),
    COALESCE("s_recolte", -1),
    COALESCE("type_planche", '<vide>')
  )
  WHERE "espece" IS NOT NULL
    AND "source_record_id" IS NULL
    AND "user_id" IS DISTINCT FROM 'gleba-communaute';

-- Le contrôle ne porte que sur ces colonnes : il se rejoue quand l'une d'elles est écrite.
DROP TRIGGER IF EXISTS "itp_dates_consistency" ON "itps";
CREATE TRIGGER "itp_dates_consistency"
  BEFORE INSERT OR UPDATE OF "espece", "s_semis", "s_plantation", "s_recolte", "source_record_id" ON "itps"
  FOR EACH ROW
  EXECUTE FUNCTION enforce_itp_dates();
