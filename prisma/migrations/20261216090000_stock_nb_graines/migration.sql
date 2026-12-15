-- Nombre de graines comptées pour le stock d'une variété, indépendant du poids
-- (stock_graines, en g). Additive et idempotente : aucune donnée existante modifiée.
ALTER TABLE "user_stock_varietes" ADD COLUMN IF NOT EXISTS "stock_nb_graines" INTEGER;
