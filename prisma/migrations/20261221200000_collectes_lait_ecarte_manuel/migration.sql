-- Origine d'un écartement de traite (revue du 2026-12-19) : la base ne disait pas
-- si une traite était écartée par un soin ou à la main. Redater la traite, ou
-- modifier un soin voisin, remettait en circulation un lait écarté volontairement.
-- Reprise : une traite écartée qu'aucun soin fait ne couvre a été écartée à la main
-- (mêmes règles que `couvre`, src/lib/elevage/attente-lait.ts). Aucune traite n'est
-- réintégrée ni écartée ici. Une traite à la fois couverte et écartée à la main ne se
-- distingue pas : elle garde le comportement actuel.
-- L'image précédente ne lit pas cette colonne : retour arrière compatible.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE "collectes_lait" ADD COLUMN IF NOT EXISTS "ecarte_manuel" BOOLEAN NOT NULL DEFAULT false;
WITH soins AS (
  SELECT s."user_id", s."animal_id", s."lot_id", s."date",
    CASE WHEN s."date" = date_trunc('day', s."date") THEN s."date"::date
      ELSE (s."date" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Paris')::date END AS jour_debut,
    CASE WHEN s."fin_attente_lait" = date_trunc('day', s."fin_attente_lait") THEN s."fin_attente_lait"::date
      ELSE (s."fin_attente_lait" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Paris')::date END AS jour_fin
  FROM "soins_animaux" s WHERE s."fait" AND s."fin_attente_lait" IS NOT NULL
), presences AS (
  SELECT h."user_id", h."animal_id", h."lot_id", h."date_debut", h."date_fin",
    CASE WHEN h."date_debut" = date_trunc('day', h."date_debut") THEN h."date_debut"::date
      ELSE (h."date_debut" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Paris')::date END AS jour_entree,
    CASE WHEN h."date_fin" IS NULL THEN NULL
      WHEN h."date_fin" = date_trunc('day', h."date_fin") THEN h."date_fin"::date - 1
      ELSE (h."date_fin" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Paris')::date END AS jour_sortie
  FROM "historique_lots_animaux" h
  UNION ALL
  SELECT a."user_id", a."id", a."lot_id", '-infinity'::timestamp, NULL, '-infinity'::date, NULL
  FROM "animaux" a
  WHERE a."lot_id" IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM "historique_lots_animaux" h WHERE h."user_id" = a."user_id" AND h."animal_id" = a."id")
)
UPDATE "collectes_lait" c SET "ecarte_manuel" = true
WHERE c."ecarte_attente" AND NOT c."ecarte_manuel" AND NOT EXISTS (
  SELECT 1 FROM soins s
  WHERE s."user_id" = c."user_id" AND c."date"::date BETWEEN s.jour_debut AND s.jour_fin AND (
    s."animal_id" = c."animal_id" OR s."lot_id" = c."lot_id"
    OR (s."animal_id" IS NOT NULL AND c."lot_id" IS NOT NULL AND EXISTS (
      SELECT 1 FROM presences p WHERE p."user_id" = c."user_id" AND p."animal_id" = s."animal_id" AND p."lot_id" = c."lot_id"
        AND p.jour_entree <= c."date"::date AND (p.jour_sortie IS NULL OR p.jour_sortie >= c."date"::date)))
    OR (s."lot_id" IS NOT NULL AND c."animal_id" IS NOT NULL AND EXISTS (
      SELECT 1 FROM presences p WHERE p."user_id" = c."user_id" AND p."animal_id" = c."animal_id" AND p."lot_id" = s."lot_id"
        AND p."date_debut" <= s."date" AND (p."date_fin" IS NULL OR s."date" < p."date_fin")))
    OR (s."lot_id" IS NOT NULL AND c."lot_id" IS NOT NULL AND EXISTS (
      SELECT 1 FROM presences t JOIN presences p ON p."user_id" = t."user_id" AND p."animal_id" = t."animal_id"
      WHERE t."user_id" = c."user_id" AND t."lot_id" = s."lot_id"
        AND t."date_debut" <= s."date" AND (t."date_fin" IS NULL OR s."date" < t."date_fin")
        AND p."lot_id" = c."lot_id" AND p.jour_entree <= c."date"::date AND (p.jour_sortie IS NULL OR p.jour_sortie >= c."date"::date)))
  ));
COMMIT;
