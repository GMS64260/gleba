-- Une pesée retient le poids saisi à la main qu'elle remplace sur la fiche.
--
-- Colonne facultative, sans reprise : une pesée antérieure n'en porte pas, et
-- son retrait rend comme avant la pesée précédente.

ALTER TABLE "pesees" ADD COLUMN "poids_fiche_avant" DOUBLE PRECISION;
