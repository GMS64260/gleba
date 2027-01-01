-- Récolte d'arbre : ce qui se lisait sur la fiche de l'arbre, ou se devinait à
-- la forme du numéro, se note à la pesée.
--
-- `espece_snapshot`, `variete_snapshot` : le fruit pesé ce jour-là. L'étiquette
-- d'un ancien lot suivait la fiche de l'arbre, corrigée ou surgreffée depuis.
-- `num_lot_auto` : le numéro a été généré par Gleba (vrai) ou saisi (faux). Un
-- numéro saisi sous la forme des numéros générés était renuméroté à la
-- première correction de date.
--
-- Les lots existants restent à NULL : leur valeur n'est pas connue, la lecture
-- se replie sur la fiche de l'arbre et sur la forme du numéro, comme avant.
ALTER TABLE "recoltes_arbres"
  ADD COLUMN "espece_snapshot" TEXT,
  ADD COLUMN "variete_snapshot" TEXT,
  ADD COLUMN "num_lot_auto" BOOLEAN;
