-- Stock de semences et de plants : chaque quantité garde le jour de SON comptage.
--
-- Poids, nombre de graines et plants partageaient `date_stock` : peser 4 g de graines le 2 janvier datait du même
-- jour les 70 plants comptés la veille, et la planification croyait ces plants recomptés. `date_stock` reste la date
-- du poids. Les deux colonnes neuves restent à NULL sur les lignes existantes : la lecture y prend la date commune,
-- et la première pesée la leur transmet. Un comptage fait par l'ancienne version pendant la mise à jour reste donc juste.
ALTER TABLE "user_stock_varietes" ADD COLUMN IF NOT EXISTS "date_stock_nb_graines" TIMESTAMP(3);
ALTER TABLE "user_stock_varietes" ADD COLUMN IF NOT EXISTS "date_stock_plants" TIMESTAMP(3);
