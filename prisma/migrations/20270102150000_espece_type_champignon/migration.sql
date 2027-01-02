-- Type « champignon » : pleurotes, shiitakés ou champignons de Paris se cultivent
-- sur sacs, ballots, bûches ou caissettes, sans planche. Faute de ce type, ils se
-- rangeaient en légumes.
--
-- Le CHECK double le zod (src/lib/validations/espece.ts), dont il reprend l'ordre.
-- Il accepte une valeur de plus : aucune ligne existante n'est relue ni modifiée.
ALTER TABLE especes DROP CONSTRAINT IF EXISTS especes_type_check;
ALTER TABLE especes ADD CONSTRAINT especes_type_check CHECK (
  type = ANY (ARRAY[
    'legume'::text,
    'aromatique'::text,
    'fleur'::text,
    'engrais_vert'::text,
    'champignon'::text,
    'arbre_fruitier'::text,
    'petit_fruit'::text,
    'liane'::text,
    'ornement'::text
  ])
);
