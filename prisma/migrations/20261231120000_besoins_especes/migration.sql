-- Repères de fumure des espèces, pour le bilan « besoin, apport, écart ».
--
-- Les espèces ne portaient que des notes de 1 à 5 (`besoin_n`, `besoin_p`,
-- `besoin_k`), bonnes pour la rotation mais sans unité. Quatre colonnes
-- nouvelles disent ce qu'une culture demande : azote (N), phosphore (P2O5) et
-- potasse (K2O) en kg/ha, et le rendement (kg/m²) pour lequel ces repères
-- valent. NULL = inconnu, jamais zéro par défaut. Les notes de 1 à 5 ne
-- bougent pas, sauf deux espèces où des kilos avaient été saisis à leur place.
--
-- Valeurs posées sur les espèces du catalogue Gleba seulement (sans
-- propriétaire), et seulement là où rien n'est encore renseigné : une valeur
-- corrigée par l'équipe n'est pas écrasée si la migration est rejouée ailleurs.
-- Ordres de grandeur pour un sol normalement pourvu.
--
-- Retour arrière : les quatre colonnes peuvent être vidées sans autre effet,
--   UPDATE "especes" SET "besoin_n_kg_ha" = NULL, "besoin_p2o5_kg_ha" = NULL,
--          "besoin_k2o_kg_ha" = NULL, "besoin_rendement_ref" = NULL;

ALTER TABLE "especes"
  ADD COLUMN "besoin_n_kg_ha" DOUBLE PRECISION,
  ADD COLUMN "besoin_p2o5_kg_ha" DOUBLE PRECISION,
  ADD COLUMN "besoin_k2o_kg_ha" DOUBLE PRECISION,
  ADD COLUMN "besoin_rendement_ref" DOUBLE PRECISION;

-- Colonnes : espèce, N, P2O5, K2O (kg/ha), rendement de référence (kg/m²).
UPDATE "especes" e
   SET "besoin_n_kg_ha" = v."n"::double precision,
       "besoin_p2o5_kg_ha" = v."p2o5"::double precision,
       "besoin_k2o_kg_ha" = v."k2o"::double precision,
       "besoin_rendement_ref" = v."rendement"::double precision
  FROM (VALUES
    ('Ail', 130, 45, 200, 2),
    ('Aneth', 70, 40, 190, 1.5),
    ('Artichaut', 160, 70, 250, 1.2),
    ('Asperge', 140, 30, 130, 0.5),
    ('Aubergine', 190, 50, 200, 4),
    ('Basilic', 70, 40, 190, 1.5),
    ('Betterave', 120, 35, 150, 4),
    ('Blette', 110, 30, 110, 3.5),
    ('Carotte', 120, 60, 380, 6),
    ('Chicorée frisée', 120, 30, 140, 2.5),
    ('Chicorée sauvage', 120, 35, 130, 2.5),
    ('Chou', 190, 70, 230, 3.5),
    ('Chou brocoli', 250, 50, 170, 1.8),
    ('Chou de Bruxelles', 240, 65, 220, 1.5),
    ('Chou de Chine', 140, 55, 180, 3.5),
    ('Chou frisé', 140, 40, 240, 3),
    ('Chou kale', 170, 60, 280, 4),
    ('Chou pommé', 220, 100, 330, 5),
    ('Chou romanesco', 300, 100, 420, 3.5),
    ('Chou-fleur', 300, 100, 420, 3.5),
    ('Chou-rave', 140, 60, 180, 3),
    ('Ciboule-cébette', 180, 40, 180, 3),
    ('Ciboulette', 140, 20, 90, 1.5),
    ('Cive', 140, 20, 90, 1.5),
    ('Concombre', 150, 55, 160, 8),
    ('Coriandre', 70, 40, 190, 1.5),
    ('Cornichon', 150, 50, 250, 3),
    ('Courge', 150, 30, 150, 5),
    ('Courge butternut', 150, 30, 150, 5),
    ('Courgette', 150, 30, 150, 5),
    ('Céleri', 170, 60, 330, 4),
    ('Céleri branche', 200, 80, 400, 6),
    ('Céleri-rave', 210, 90, 500, 6),
    ('Endive', 80, 60, 250, 4),
    ('Fenouil', 180, 50, 280, 4),
    ('Fraisier', 80, 40, 130, 1),
    ('Fève', 30, 60, 180, 1.5),
    ('Haricot', 30, 60, 200, 1.5),
    ('Haricot vert', 30, 60, 200, 1.5),
    ('Laitue', 90, 30, 90, 2.5),
    ('Lavande', 40, 15, 60, 0.5),
    ('Marjolaine', 40, 15, 60, 0.5),
    ('Maïs', 150, 80, 260, 1.8),
    ('Melon', 150, 50, 250, 4),
    ('Menthe', 100, 35, 160, 2),
    ('Mesclun', 60, 30, 100, 1.5),
    ('Mâche', 60, 30, 90, 1.5),
    ('Mélisse', 70, 40, 190, 1.5),
    ('Navet', 150, 50, 250, 4),
    ('Oignon', 100, 35, 90, 3.5),
    ('Origan', 40, 15, 60, 0.5),
    ('Panais', 200, 120, 410, 4),
    ('Pastèque', 150, 50, 250, 4),
    ('Patate douce', 80, 50, 160, 3),
    ('Persil', 100, 40, 160, 2.5),
    ('Petit pois', 20, 50, 210, 1),
    ('Piment', 110, 20, 100, 2.5),
    ('Poireau', 190, 50, 200, 3.5),
    ('Pois', 20, 50, 210, 1),
    ('Poivron', 130, 35, 170, 4),
    ('Poivron piment', 110, 20, 100, 2.5),
    ('Pomme de terre', 140, 70, 300, 4.5),
    ('Potimarron', 150, 30, 150, 5),
    ('Potiron', 150, 30, 150, 5),
    ('Pourpier', 70, 20, 90, 1.5),
    ('Radis', 40, 10, 40, 1.5),
    ('Radis noir', 100, 30, 140, 2.5),
    ('Rhubarbe', 140, 50, 220, 4.5),
    ('Romarin', 40, 15, 60, 0.5),
    ('Roquette', 150, 30, 150, 2),
    ('Rutabaga', 160, 50, 220, 4),
    ('Salsifis', 130, 40, 150, 2.5),
    ('Sarriette', 40, 15, 60, 0.5),
    ('Sauge', 40, 15, 60, 0.5),
    ('Scorsonère', 130, 40, 150, 2.5),
    ('Thym', 40, 15, 60, 0.5),
    ('Tomate', 110, 30, 160, 5),
    ('Échalote', 130, 45, 200, 2),
    ('Épinard', 160, 60, 240, 2)
  ) AS v("espece", "n", "p2o5", "k2o", "rendement")
 WHERE e."espece" = v."espece"
   AND e."user_id" IS NULL
   AND e."besoin_n_kg_ha" IS NULL AND e."besoin_p2o5_kg_ha" IS NULL AND e."besoin_k2o_kg_ha" IS NULL;

-- Un engrais vert ne se fertilise pas : besoin nul, ce qui n'est pas « inconnu ».
UPDATE "especes"
   SET "besoin_n_kg_ha" = 0, "besoin_p2o5_kg_ha" = 0, "besoin_k2o_kg_ha" = 0
 WHERE "type" = 'engrais_vert'
   AND "user_id" IS NULL
   AND "besoin_n_kg_ha" IS NULL AND "besoin_p2o5_kg_ha" IS NULL AND "besoin_k2o_kg_ha" IS NULL;

-- Deux espèces portaient des kilos dans les notes de 1 à 5 : elles reviennent
-- sur l'échelle, sans toucher une valeur déjà corrigée.
UPDATE "especes" SET "besoin_n" = 3, "besoin_p" = 2, "besoin_k" = 3
 WHERE "espece" = 'Cassissier' AND "user_id" IS NULL AND "besoin_n" = 40;
UPDATE "especes" SET "besoin_n" = 3, "besoin_p" = 2, "besoin_k" = 4
 WHERE "espece" = 'Kiwi' AND "user_id" IS NULL AND "besoin_n" = 60;
