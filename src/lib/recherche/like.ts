/**
 * Filtre Prisma « contient ce texte », au sens littéral.
 *
 * `contains` produit un `LIKE` sans échappement : `%`, `_` et `\` saisis par
 * l'utilisateur y sont des jokers. Chercher « % » ramenait toutes les lignes
 * (équipe debug, D25 pour la recherche globale, D229 pour la liste des
 * cultures).
 */
export function contientLitteral(texte: string) {
  return { contains: texte.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const }
}

/**
 * Filtres Prisma « un mot commence par ce texte », au sens littéral : début de
 * champ, ou texte précédé d'un des séparateurs (espace, tiret, apostrophe par
 * défaut). À mettre dans un `OR` sur le champ. « marma » trouve « Tomate-Marmande »,
 * « mande » non.
 */
export function debutDeMotLitteral(texte: string, separateurs: readonly string[] = [' ', '-', "'"]) {
  const echappe = texte.replace(/[\\%_]/g, '\\$&')
  return [
    { startsWith: echappe, mode: 'insensitive' as const },
    ...separateurs.map((s) => ({ contains: `${s}${echappe}`, mode: 'insensitive' as const })),
  ]
}
