/** Mise en tableur du journal des encaissements : le détail, ou ses sous-totaux. Module pur. */
import { formatJourPiece } from '@/lib/facture-regles'
import { MODULE_COMPTA_LABELS } from './modules'
import type { JournalEncaissements } from './journal-encaissements.server'
import { CERTITUDES, ETATS_TAXE, NATURES_MOUVEMENT, RAPPROCHEMENTS, totaliser, type MouvementRecette, type SousTotal } from './journal-encaissements'

export type Cellule = string | number | null
const montant = (centimes: number | null): number | null => (centimes === null ? null : centimes / 100)
const SANS_TOTAL = 'Hors recettes'

const ENTETE_DETAIL = ['Jour', 'Nature', 'Certitude', 'À préciser', 'Pièce', 'Date de la pièce', 'Origine', 'Libellé', 'Client', 'Mode', 'Atelier', 'HT', 'Taxe', 'TTC', 'Devise', 'TTC à qualifier', 'Taxe connue', 'Rapprochement', 'Banque']

/**
 * Une ligne par mouvement et par atelier : la somme de la colonne TTC d'un
 * atelier redonne son sous-total. Un mouvement à qualifier a sa propre colonne.
 * Ce qui n'est pas une recette suit, avec sa nature, sans TTC : le montant est dans le libellé, personne ne l'additionne.
 */
export function lignesDetail(j: JournalEncaissements): Cellule[][] {
  const recettes = j.mouvements.flatMap((m) => m.ateliers.map((a): Cellule[] => { const compte = m.certitude !== 'a_qualifier'; return [
    m.jour, NATURES_MOUVEMENT[m.nature], CERTITUDES[m.certitude], m.motif, m.piece, m.jourPiece, m.origine, m.libelle, m.client, m.mode, MODULE_COMPTA_LABELS[a.module],
    ...(compte ? [montant(a.taxe === null ? null : a.ttc - a.taxe), montant(a.taxe), montant(a.ttc)] : [null, null, null]), m.monnaie ?? 'À préciser',
    compte ? null : montant(a.ttc), ETATS_TAXE[m.etatTaxe], RAPPROCHEMENTS[m.rapprochement], m.banque,
  ] }))
  const hors = (jour: string, nature: string, piece: string, libelle: string, centimes: number, devise: string, precision: string | null): Cellule[] =>
    [jour, nature, SANS_TOTAL, precision, piece, null, null, `${libelle} (${(centimes / 100).toFixed(2).replace('.', ',')} ${devise})`, null, null, null, null, null, null, devise, null, null, null, null]
  return [
    ENTETE_DETAIL, ...recettes,
    ...j.transferts.map((t) => hors(t.jour, 'Transfert interne', '', t.libelle, t.montant, t.monnaie, `De ${t.de} vers ${t.vers}`)),
    ...j.annulees.map((a) => hors(a.jour, 'Saisie annulée', a.piece, a.libelle, a.montant, a.monnaie, `Annulée le ${formatJourPiece(a.annuleLe)}${a.motif ? ` : ${a.motif}` : ''}`)),
    ...j.creditsSansPiece.map((c) => hors(c.jour, 'Entrée en banque sans pièce', '', c.libelle, c.reste, c.monnaie, c.compte)),
  ]
}

export function lignesSousTotaux(mouvements: readonly MouvementRecette[]): Cellule[][] {
  return [
    ['Devise', 'Regroupement', 'Libellé', 'Mouvements', 'HT', 'Taxe', 'TTC', 'TTC dont la taxe est à préciser'],
    ...totaliser(mouvements).flatMap((t) => {
      const ligne = (groupe: string, s: SousTotal): Cellule[] => [t.monnaie ?? 'À préciser', groupe, s.libelle, s.nombre, montant(s.ht), montant(s.taxe), montant(s.ttc), montant(s.ttcSansTaxe)]
      return [
        ligne('Total', t.recu), ...t.parNature.map((s) => ligne('Par nature', s)), ...t.parAtelier.map((s) => ligne('Par atelier', s)),
        ...t.parMode.map((s) => ligne('Par mode', s)), ...t.parMois.map((s) => ligne('Par mois', s)),
        ...(t.aQualifier.nombre ? [ligne('Non compté', t.aQualifier)] : []),
      ]
    }),
  ]
}
