/** Raccourcis de période du journal des encaissements ; jours civils `AAAA-MM-JJ`. */
export interface PeriodeJournal { cle: string; libelle: string; debut: string; fin: string }

const jour = (annee: number, mois: number, j: number) => new Date(Date.UTC(annee, mois, j)).toISOString().slice(0, 10)

export function periodesJournal(aujourdhui: string): PeriodeJournal[] {
  const [a, m] = aujourdhui.split('-').map(Number)
  const mois = (decalage: number) => ({ debut: jour(a, m - 1 + decalage, 1), fin: jour(a, m + decalage, 0) })
  return [
    { cle: 'mois', libelle: 'Ce mois', ...mois(0) },
    { cle: 'mois-dernier', libelle: 'Mois dernier', ...mois(-1) },
    { cle: 'annee', libelle: String(a), debut: `${a}-01-01`, fin: `${a}-12-31` },
    { cle: 'annee-derniere', libelle: String(a - 1), debut: `${a - 1}-01-01`, fin: `${a - 1}-12-31` },
  ]
}
