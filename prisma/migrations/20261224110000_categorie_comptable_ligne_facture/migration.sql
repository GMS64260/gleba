-- Catégorie comptable d'une ligne de facture liée à un produit de la boutique ou
-- à un lot de bois, gardée à l'émission : modifier ensuite la fiche ne change
-- plus le compte d'une facture émise dans le FEC (FB-BLXR5Y). Additive ; nulle
-- pour les lignes antérieures, classées comme avant d'après la fiche actuelle.
ALTER TABLE "lignes_factures" ADD COLUMN "categorie_comptable" TEXT;
