/** Coût d'une opération du verger : même règle à l'écran et sur toutes les routes (FB-0U5AW9). */
export const MESSAGE_COUT_NEGATIF =
  'Le coût d’une opération ne peut pas être négatif. Saisissez 0 ou un montant positif ; pour corriger une dépense, modifiez le coût de l’opération d’origine.'

/** `undefined` = champ absent (inchangé), `null` = coût retiré. */
export function lireCoutOperation(valeur: unknown): { cout: number | null | undefined } | { refus: string; champ: 'cout' } {
  if (valeur === undefined || valeur === null) return { cout: valeur }
  if (typeof valeur === 'string' && !valeur.trim()) return { cout: null }
  const cout = typeof valeur === 'number' ? valeur : typeof valeur === 'string' ? Number(valeur.trim().replace(',', '.')) : NaN
  if (!Number.isFinite(cout)) return { refus: 'Le coût doit être un nombre, par exemple 12,50.', champ: 'cout' }
  if (cout < 0) return { refus: MESSAGE_COUT_NEGATIF, champ: 'cout' }
  return { cout }
}
