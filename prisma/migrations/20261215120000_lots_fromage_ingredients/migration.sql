-- Ingrédients d'un lot de fromage (équipe debug, 2026-12-15) : l'étiquette
-- imprimait « sel, présure, ferments lactiques » en dur, même pour une recette
-- sans eux. Colonne additive à valeur par défaut constante : pas de réécriture
-- de table ni de mise à jour ligne à ligne. Chaque lot existant lit l'ancienne
-- mention ; son étiquette ne change pas tant que l'éleveur ne la corrige pas.
-- L'image précédente ne lit pas cette colonne : retour arrière compatible.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE "lots_fromage" ADD COLUMN "ingredients" TEXT DEFAULT 'sel, présure, ferments lactiques';
COMMIT;
