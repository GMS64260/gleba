-- FB-3XVMZ7 : huit espèces du catalogue officiel n'existaient que sur les
-- installations anciennes. Aucune migration ni aucun seed ne les créait, alors
-- que la première configuration propose « Poules pondeuses », « Poulets de
-- chair », « Chèvres » et « Lapins » (src/lib/onboarding-config.ts) et que la
-- ferme de démonstration s'appuie sur les trois races rustiques.
--
-- Données de référence seulement. Une espèce déjà présente, officielle ou créée
-- par un membre, n'est jamais modifiée : sur une installation en service,
-- rejouable sans effet. Rendement carcasse : ratio du poids vif, comme l'API.
INSERT INTO "especes_animales"
    ("espece_animale", "nom", "type", "production", "categorie_reglementaire", "productions",
     "duree_gestation", "duree_couvaison", "duree_elevage", "poids_adulte", "rendement_carcasse",
     "ponte_annuelle", "conso_jour", "prix_achat", "couleur", "description", "filiere")
VALUES
    ('poule_pondeuse',   'Poule pondeuse',            'volaille',        'oeufs',  'Volaille de ponte', ARRAY['Œufs'],            NULL, 21,   150,  2.5, 0.65, 280,  0.12, 15,  '#F59E0B', NULL,                                  'rente'),
    ('poulet_chair',     'Poulet de chair',           'volaille',        'viande', 'Volaille de chair', ARRAY['Viande'],          NULL, 21,   90,   3.5, 0.70, NULL, 0.15, 5,   '#d4a574', 'Poulet fermier label',                'rente'),
    ('chevre_laitiere',  'Chèvre laitière',           'mammifere_grand', 'lait',   'Caprin',            ARRAY['Lait'],            150,  NULL, 365,  55,  0.45, NULL, 1.5,  200, '#6EE7B7', NULL,                                  'rente'),
    ('chevre_alpine',    'Chèvre Alpine chamoisée',   'mammifere_grand', 'lait',   'Caprin',            ARRAY['Lait','Saillie'],  150,  NULL, NULL, 65,  NULL, NULL, 2.5,  350, '#a07050', 'Chèvre laitière (~ 700 L/lactation)', 'rente'),
    ('lapin_chair',      'Lapin de chair',            'mammifere_petit', 'viande', 'Cuniculture',       ARRAY['Viande'],          31,   NULL, 90,   4,   0.55, NULL, 0.15, 10,  '#A78BFA', NULL,                                  'rente'),
    ('lapin_geant',      'Lapin Géant des Flandres',  'mammifere_petit', 'viande', 'Cuniculture',       ARRAY['Viande'],          31,   NULL, NULL, 7,   0.60, NULL, 0.15, 35,  '#a89070', 'Grande race, élevage familial',       'rente'),
    ('brebis_solognote', 'Brebis Solognote',          'mammifere_grand', 'viande', 'Ovin',              ARRAY['Viande','Laine'],  147,  NULL, NULL, 55,  0.45, NULL, 2,    220, '#8b6f3e', 'Race rustique solognote',             'rente'),
    ('cochon_gascon',    'Cochon Gascon',             'mammifere_grand', 'viande', 'Porcin',            ARRAY['Viande'],          115,  NULL, NULL, 250, 0.75, NULL, 2.8,  200, '#1a1a1a', 'Race rustique noire',                 'rente')
ON CONFLICT ("espece_animale") DO NOTHING;

-- Le seed des races (prisma/seed-races.ts) classait « Lapin de chair », le
-- canard, l'oie, la dinde et la pintade parmi les poules : leur fiche proposait
-- Sussex ou Marans. Seules partent les races du catalogue officiel qu'aucun
-- animal ne porte ; celles créées par un membre ne sont pas concernées.
DELETE FROM "races_animales" r
 WHERE r."espece_animale_id" IN ('lapin_chair', 'canard_rouen', 'dinde_fermiere', 'oie_toulouse', 'pintade_fermiere')
   AND r."nom" IN ('Sussex', 'Marans', 'Wyandotte', 'Orpington', 'Leghorn', 'Poule Rousse', 'Bresse Gauloise')
   AND r."user_id" IS NULL
   AND NOT EXISTS (SELECT 1 FROM "animaux" a WHERE a."race_animale_id" = r."id");
