-- Une fertilisation notée au journal peut désigner un fertilisant du catalogue.
--
-- Jusqu'ici l'intrant d'une intervention n'était qu'un nom saisi : impossible de
-- dire combien d'azote, de phosphore ou de potasse un épandage a apporté. La
-- colonne est facultative : la saisie libre reste possible, et `intrant_nom`
-- garde le nom tel qu'il a été noté. Retirer un fertilisant du catalogue détache
-- ses interventions sans les effacer.
--
-- Reprise : une fertilisation déjà notée dont l'intrant porte exactement le nom
-- d'une fiche du catalogue (casse et espaces de bord ignorés) lui est reliée,
-- si ce nom ne désigne qu'une fiche. Rien d'autre n'est modifié. Retour arrière
-- des données : UPDATE "interventions" SET "fertilisant_id" = NULL;

-- AlterTable
ALTER TABLE "interventions" ADD COLUMN "fertilisant_id" TEXT;

-- CreateIndex
CREATE INDEX "interventions_fertilisant_id_idx" ON "interventions"("fertilisant_id");

-- AddForeignKey
ALTER TABLE "interventions" ADD CONSTRAINT "interventions_fertilisant_id_fkey" FOREIGN KEY ("fertilisant_id") REFERENCES "fertilisants"("fertilisant") ON DELETE SET NULL ON UPDATE CASCADE;

-- Reprise des fertilisations déjà notées
UPDATE "interventions" i
SET "fertilisant_id" = f."fertilisant"
FROM "fertilisants" f
WHERE lower(i."type") = 'fertilisation'
  AND i."fertilisant_id" IS NULL
  AND i."intrant_nom" IS NOT NULL
  AND lower(btrim(i."intrant_nom")) = lower(f."fertilisant")
  AND (SELECT count(*) FROM "fertilisants" g WHERE lower(g."fertilisant") = lower(f."fertilisant")) = 1;
