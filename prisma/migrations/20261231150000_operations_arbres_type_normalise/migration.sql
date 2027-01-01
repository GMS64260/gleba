-- Travaux du verger : un type écrit avec un espace ou une majuscule
-- (« traitement » suivi d'un espace, « Traitement ») s'affichait bien, mais le
-- registre phytosanitaire, le contrôle du délai avant récolte et la ventilation
-- de la dépense comparent la chaîne exacte : le traitement sortait du registre
-- et le refus de vente se levait.
--
-- L'écriture normalise le type depuis ce lot (`lireTypeOperation`). Les lignes
-- déjà enregistrées sont réparées ici, seulement quand leur type nettoyé est un
-- type connu : un type hors liste reste tel quel, la fiche le fera corriger.
-- La dépense d'une ligne réparée garde son classement jusqu'au prochain
-- enregistrement du travail.
-- Accents retirés aussi (« Récolte »), comme à l'écriture.
UPDATE "operations_arbres"
SET "type" = translate(lower(btrim("type", E' \t\n\r' || chr(160))), 'éèêë', 'eeee')
WHERE "type" <> translate(lower(btrim("type", E' \t\n\r' || chr(160))), 'éèêë', 'eeee')
  AND translate(lower(btrim("type", E' \t\n\r' || chr(160))), 'éèêë', 'eeee') IN ('taille', 'traitement', 'fertilisation', 'recolte', 'greffe', 'autre');
