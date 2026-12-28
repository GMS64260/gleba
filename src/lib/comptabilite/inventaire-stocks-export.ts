/** Mise en tableur d'un inventaire de stock, tel qu'il a été compté. Module pur. */
import { csvCell } from '@/lib/elevage/declarations-reglementaires'
import { formatJourPiece } from '@/lib/facture-regles'
import { FAMILLES_STOCK, METHODES_COUT, TRAITEMENTS, valeurLigne } from './inventaire-stocks'
import type { FicheInventaire } from './inventaire-stocks.server'
import { MODULE_COMPTA_LABELS } from './modules'

const STATUTS: Record<string, string> = { brouillon: 'Brouillon, non validé', valide: 'Validé', remplace: 'Remplacé par une édition suivante' }

export function csvInventaire(i: FicheInventaire): string {
  const lignes: (string | number | null)[][] = [
    ['Inventaire des stocks au', formatJourPiece(i.date)], ['État', STATUTS[i.statut] ?? i.statut], ['Édition', i.edition],
    ...(i.valideLe ? [['Validé le', formatJourPiece(i.valideLe), i.validePar]] : []), ...(i.motif ? [['Motif de la correction', i.motif]] : []), ...(i.notes ? [['Notes', i.notes]] : []),
    [], ['Atelier', 'Famille', 'Catégorie', 'Article', `Quantité selon Gleba le ${formatJourPiece(i.releveLe)}`, 'Quantité comptée', 'Écart', 'Unité', 'Coût unitaire', 'Méthode du coût', 'Valeur', 'Devise', 'Traitement', 'Note'],
    ...i.contenu.map((l) => [
      MODULE_COMPTA_LABELS[l.atelier], FAMILLES_STOCK[l.famille].libelle, l.categorie, l.nom, l.releve, l.compte,
      l.releve !== null && l.compte !== null && i.releveLe === i.date ? Math.round((l.compte - l.releve) * 1000) / 1000 : null, l.unite,
      l.traitement === 'stock' ? l.cout : null, l.traitement === 'stock' ? METHODES_COUT[l.methode].libelle : null, valeurLigne(l) / 100, i.devise, TRAITEMENTS[l.traitement], l.note,
    ]),
    [], ['Valeur totale', null, null, null, null, null, null, null, null, null, i.valeur, i.devise],
    ...(i.comparaison ? [
      [], ['Variation depuis le', formatJourPiece(i.precedent!.date)], ['Atelier', 'Famille', 'Ouverture', 'Clôture', 'Variation'],
      ...i.comparaison.groupes.map((g) => [MODULE_COMPTA_LABELS[g.atelier], FAMILLES_STOCK[g.famille].libelle, g.ouverture / 100, g.cloture / 100, g.variation / 100]),
      ['Total', null, i.comparaison.ouverture / 100, i.comparaison.cloture / 100, i.comparaison.variation / 100],
    ] : []),
  ]
  return `\uFEFF${lignes.map((l) => l.map((v) => (typeof v === 'number' ? String(v).replace('.', ',') : csvCell(v ?? ''))).join(';')).join('\r\n')}\r\n`
}
