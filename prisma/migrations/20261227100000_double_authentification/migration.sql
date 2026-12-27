-- Double authentification (#12) : une ligne par personne qui la prépare ou l'a
-- activée. Table nouvelle et vide : aucun compte existant n'est touché, et une
-- version antérieure de l'application l'ignore.
--
-- "cle_chiffree" : clé de l'application d'authentification, chiffrée par le
-- serveur. "codes_secours" : empreintes des codes encore utilisables, jamais les
-- codes. "active_le" NULL : préparation en cours, sans effet à la connexion.
CREATE TABLE "double_authentifications" (
  "user_id" TEXT NOT NULL,
  "cle_chiffree" TEXT NOT NULL,
  "preparee_le" TIMESTAMPTZ(3) NOT NULL,
  "active_le" TIMESTAMPTZ(3),
  "derniere_periode" INTEGER NOT NULL DEFAULT 0,
  "codes_secours" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  CONSTRAINT "double_authentifications_pkey" PRIMARY KEY ("user_id")
);

ALTER TABLE "double_authentifications" ADD CONSTRAINT "double_authentifications_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
