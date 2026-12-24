-- D328 (équipe debug, 2026-12-04) : la modification d'une observation de santé
-- enregistrait une chaîne vide dans les champs de traitement laissés vides.
-- Le registre phytosanitaire retient toute observation dont le produit ou le
-- numéro d'AMM est « non nul » : un simple diagnostic y entrait alors comme un
-- traitement. La route enregistre désormais NULL ; cette reprise remet à NULL
-- les chaînes vides déjà écrites. Aucune valeur saisie n'est modifiée.
UPDATE "observations_sante" SET "produit" = NULL WHERE "produit" IS NOT NULL AND btrim("produit") = '';
UPDATE "observations_sante" SET "num_amm" = NULL WHERE "num_amm" IS NOT NULL AND btrim("num_amm") = '';
UPDATE "observations_sante" SET "methode_traitement" = NULL WHERE "methode_traitement" IS NOT NULL AND btrim("methode_traitement") = '';
UPDATE "observations_sante" SET "traitement" = NULL WHERE "traitement" IS NOT NULL AND btrim("traitement") = '';
UPDATE "observations_sante" SET "unite_dose" = NULL WHERE "unite_dose" IS NOT NULL AND btrim("unite_dose") = '';
