-- Date de clôture d'une culture.
--
-- Clore une fiche (`terminee` : 'x' terminée, 'v' vivace continue, 'NS' non
-- significative) n'écrivait aucune date. Le bilan de fumure doit pourtant
-- savoir jusqu'à quelle année un fraisier arraché a demandé sa fumure, et la
-- dernière écriture de la fiche (`updated_at`) bouge à la moindre correction
-- d'une note : un fraisier arraché en 2024 se remettait à compter en 2026.
--
-- La colonne `terminee_le` est tenue par un déclencheur, pour que tout ce qui
-- écrit une culture (formulaires, import, restauration, assistant) la tienne
-- sans y penser :
--   - fiche ouverte : vide ;
--   - fiche créée déjà close (import, restauration) : la date fournie, sinon
--     sa dernière écriture ;
--   - clôture, ou changement de marque (une « vivace continue » qu'on arrache) :
--     la date fournie par l'écriture, sinon l'instant de l'écriture ;
--   - toute autre écriture d'une fiche close : la date ne bouge pas.
--
-- Reprise : une fiche déjà close reçoit sa dernière écriture, ce qu'on sait de
-- mieux de sa clôture. Additif ; aucune autre colonne ne change. Retour arrière
-- du code sans la base : sans effet, l'ancien code ignore la colonne.
BEGIN;
-- Rien n'attend derrière ce verrou : occupée, la table fait échouer la
-- migration, qui se relance.
SET LOCAL lock_timeout = '5s';

ALTER TABLE "cultures" ADD COLUMN "terminee_le" TIMESTAMP(3);

UPDATE "cultures" SET "terminee_le" = "updated_at" WHERE "terminee" IS NOT NULL;

CREATE FUNCTION gleba_culture_dater_cloture() RETURNS trigger LANGUAGE plpgsql AS $corps$
BEGIN
  IF NEW."terminee" IS NULL THEN
    NEW."terminee_le" := NULL;
  ELSIF TG_OP = 'INSERT' THEN
    NEW."terminee_le" := COALESCE(NEW."terminee_le", NEW."updated_at", timezone('UTC', now()));
  ELSIF NEW."terminee" IS DISTINCT FROM OLD."terminee" AND NEW."terminee_le" IS NOT DISTINCT FROM OLD."terminee_le" THEN
    NEW."terminee_le" := timezone('UTC', now());
  ELSIF NEW."terminee_le" IS NULL THEN
    NEW."terminee_le" := COALESCE(OLD."terminee_le", timezone('UTC', now()));
  END IF;
  RETURN NEW;
END;
$corps$;

CREATE TRIGGER "cultures_dater_cloture" BEFORE INSERT OR UPDATE ON "cultures" FOR EACH ROW
  EXECUTE FUNCTION gleba_culture_dater_cloture();

COMMIT;
