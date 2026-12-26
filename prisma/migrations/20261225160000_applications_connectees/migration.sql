-- Applications connectées (Claude, ChatGPT…). Additive : aucune donnée de ferme n'est touchée.
--
-- 1. Accès donnés par une personne à une application, par la page d'autorisation ou par un
--    jeton personnel. Aucun secret n'y est gardé.
-- 2. Ce que ces applications ont écrit, pour que la personne le voie.
-- 3. Reprise des jetons personnels déjà en service : seule leur empreinte est recopiée, ils
--    continuent de fonctionner sans rien changer. La copie en clair (« users.api_token »)
--    reste trois jours, pour pouvoir revenir à la version précédente ; la purge de nuit l'efface.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE "connexions_applications" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "exploitation_id" TEXT,
  "session_version" INTEGER NOT NULL,
  "genre" TEXT NOT NULL,
  "nom" TEXT NOT NULL,
  "hote" TEXT,
  "ecriture" BOOLEAN NOT NULL DEFAULT false,
  "client_id" TEXT,
  "redirection" TEXT,
  "defi" TEXT,
  "code_expire_le" TIMESTAMPTZ(3),
  "code_utilise_le" TIMESTAMPTZ(3),
  "generation" INTEGER NOT NULL DEFAULT 0,
  "generation_vue" INTEGER NOT NULL DEFAULT 0,
  "renouvele_le" TIMESTAMPTZ(3),
  "jeton_hash" TEXT,
  "jeton_apercu" TEXT,
  "expire_le" TIMESTAMPTZ(3),
  "derniere_utilisation" TIMESTAMPTZ(3),
  "revoque_le" TIMESTAMPTZ(3),
  "motif_revocation" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "connexions_applications_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "connexions_applications_genre_check" CHECK (
    ("genre" = 'accord' AND "jeton_hash" IS NULL AND "client_id" IS NOT NULL AND "redirection" IS NOT NULL AND "defi" IS NOT NULL AND "exploitation_id" IS NOT NULL)
    OR ("genre" = 'jeton' AND "jeton_hash" IS NOT NULL)
  )
);
CREATE UNIQUE INDEX "connexions_applications_jeton_hash_key" ON "connexions_applications"("jeton_hash");
CREATE INDEX "connexions_applications_user_id_idx" ON "connexions_applications"("user_id");
ALTER TABLE "connexions_applications" ADD CONSTRAINT "connexions_applications_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "actions_applications" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "connexion_id" TEXT NOT NULL,
  "outil" TEXT NOT NULL,
  "resume" TEXT NOT NULL,
  "reussie" BOOLEAN NOT NULL,
  "cibles" JSONB,
  "empreinte" TEXT,
  "annulee_le" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "actions_applications_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "actions_applications_connexion_id_created_at_idx" ON "actions_applications"("connexion_id", "created_at");
CREATE INDEX "actions_applications_user_id_idx" ON "actions_applications"("user_id");
ALTER TABLE "actions_applications" ADD CONSTRAINT "actions_applications_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "actions_applications" ADD CONSTRAINT "actions_applications_connexion_id_fkey"
  FOREIGN KEY ("connexion_id") REFERENCES "connexions_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "connexions_applications" ("id", "user_id", "session_version", "genre", "nom", "ecriture", "jeton_hash", "jeton_apercu")
SELECT gen_random_uuid()::text, "id", "session_version", 'jeton', 'Jeton personnel', true,
  encode(sha256(convert_to("api_token", 'UTF8')), 'hex'), left("api_token", 12)
FROM "users" WHERE "api_token" IS NOT NULL;

COMMIT;
