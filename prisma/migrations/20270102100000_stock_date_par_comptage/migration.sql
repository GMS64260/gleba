-- Stock de semences et de plants : chaque quantité garde le jour de SON comptage.
--
-- Poids, nombre de graines et plants partageaient `date_stock` : peser 4 g de graines le 2 janvier datait du même
-- jour les 70 plants comptés la veille, et la planification croyait ces plants recomptés. `date_stock` reste la date
-- du poids. Les lignes existantes reçoivent la date qu'elles portaient : rien ne dit quel comptage l'avait posée.
ALTER TABLE "user_stock_varietes" ADD COLUMN IF NOT EXISTS "date_stock_nb_graines" TIMESTAMP(3);
ALTER TABLE "user_stock_varietes" ADD COLUMN IF NOT EXISTS "date_stock_plants" TIMESTAMP(3);

UPDATE "user_stock_varietes" SET "date_stock_nb_graines" = "date_stock" WHERE "stock_nb_graines" IS NOT NULL AND "date_stock_nb_graines" IS NULL;
UPDATE "user_stock_varietes" SET "date_stock_plants" = "date_stock" WHERE "stock_plants" IS NOT NULL AND "date_stock_plants" IS NULL;
