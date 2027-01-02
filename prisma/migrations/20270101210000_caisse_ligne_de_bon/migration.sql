-- Bon de livraison d'une commande : chaque ligne garde la caisse de la préparation qu'elle emporte.
--
-- La ligne ne portait que le lot. Deux caisses prises sur le même lot se déduisaient dans l'ordre de leur
-- saisie : la seconde partie en premier, la feuille demandait de la livrer à nouveau et la première avait disparu.
-- Les lignes existantes restent à NULL : la lecture rapproche alors la caisse de même quantité, puis l'ordre.
ALTER TABLE "lignes_documents_commerciaux" ADD COLUMN IF NOT EXISTS "caisse" TEXT;
