-- Le bâtiment du plan où loge un lot d'animaux : chèvrerie, poulailler, tunnel…
--
-- Colonne facultative, sans reprise : aucun lot n'a de bâtiment tant qu'on ne
-- l'a pas choisi sur sa fiche. Indépendante de la parcelle du lot. Retirer le
-- bâtiment du plan détache ses lots, sans rien changer d'autre chez eux.

-- AlterTable
ALTER TABLE "lots_animaux" ADD COLUMN "batiment_id" INTEGER;

-- CreateIndex
CREATE INDEX "lots_animaux_batiment_id_idx" ON "lots_animaux"("batiment_id");

-- AddForeignKey
ALTER TABLE "lots_animaux" ADD CONSTRAINT "lots_animaux_batiment_id_fkey" FOREIGN KEY ("batiment_id") REFERENCES "objets_jardin"("id") ON DELETE SET NULL ON UPDATE CASCADE;
