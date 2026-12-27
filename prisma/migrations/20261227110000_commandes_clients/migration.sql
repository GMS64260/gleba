-- Commandes des clients à livrer (#14), comparées aux récoltes prévues. Deux
-- tables nouvelles et vides : rien d'existant n'est touché.
--
-- Une commande n'est ni une vente ni une pièce comptable : elle ne sort aucun
-- stock. Le bon de livraison (`bon_id`) garde ce rôle.
CREATE TABLE "commandes_clients" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "client_id" INTEGER,
  "client_nom" TEXT NOT NULL,
  "date_livraison" DATE NOT NULL,
  "statut" TEXT NOT NULL DEFAULT 'a_confirmer',
  "notes" TEXT,
  "bon_id" TEXT,
  "version" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "commandes_clients_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "commandes_clients_statut_check" CHECK ("statut" IN ('a_confirmer', 'confirmee', 'livree', 'annulee'))
);
CREATE UNIQUE INDEX "commandes_clients_bon_id_key" ON "commandes_clients"("bon_id");
CREATE INDEX "commandes_clients_user_id_date_livraison_idx" ON "commandes_clients"("user_id", "date_livraison");
CREATE INDEX "commandes_clients_client_id_idx" ON "commandes_clients"("client_id");
ALTER TABLE "commandes_clients" ADD CONSTRAINT "commandes_clients_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "commandes_clients" ADD CONSTRAINT "commandes_clients_client_id_fkey"
  FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "commandes_clients" ADD CONSTRAINT "commandes_clients_bon_id_fkey"
  FOREIGN KEY ("bon_id") REFERENCES "documents_commerciaux"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "lignes_commandes_clients" (
  "id" TEXT NOT NULL,
  "commande_id" TEXT NOT NULL,
  "ordre" INTEGER NOT NULL,
  "espece_id" TEXT,
  "produit" TEXT NOT NULL,
  "quantite" DOUBLE PRECISION NOT NULL,
  "unite" TEXT NOT NULL DEFAULT 'kg',
  CONSTRAINT "lignes_commandes_clients_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "lignes_commandes_clients_quantite_check" CHECK ("quantite" > 0),
  CONSTRAINT "lignes_commandes_clients_unite_check" CHECK ("unite" IN ('kg', 'tige', 'piece', 'botte'))
);
CREATE INDEX "lignes_commandes_clients_commande_id_idx" ON "lignes_commandes_clients"("commande_id");
CREATE INDEX "lignes_commandes_clients_espece_id_idx" ON "lignes_commandes_clients"("espece_id");
ALTER TABLE "lignes_commandes_clients" ADD CONSTRAINT "lignes_commandes_clients_commande_id_fkey"
  FOREIGN KEY ("commande_id") REFERENCES "commandes_clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "lignes_commandes_clients" ADD CONSTRAINT "lignes_commandes_clients_espece_id_fkey"
  FOREIGN KEY ("espece_id") REFERENCES "especes"("espece") ON DELETE SET NULL ON UPDATE CASCADE;
