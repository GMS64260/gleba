import type { LaitEcarteDuLot } from './stock-fromage'

/**
 * Texte du signalement « fromages déjà faits avec un lait écarté » (revue du
 * 2026-12-19). Module pur : le serveur l'écrit pour une opération, l'écran le
 * réécrit quand plusieurs opérations de suite touchent les mêmes lots.
 */

/** Ce qui est sorti de la cave par une même vente, un même bon, etc. (retours déduits). */
export interface SortieFromageFaite { origine: string; libelle: string; pieces: number; kg: number }

export interface LotFromageTouche {
  lotFromageId: string
  nom: string
  laitEcarte: LaitEcarteDuLot
  piecesRestantes: number
  sorties: SortieFromageFaite[]
}

export interface SignalementFromages { message: string; lots: LotFromageTouche[] }

/** Au-delà, le message résume : la liste complète reste dans `lots[].sorties`. */
const SORTIES_CITEES = 6

const litres = (l: number) => String(l).replace('.', ',')

export function formatLaitEcarte(a: LaitEcarteDuLot): string {
  return `${a.collectes > 1 ? `${a.collectes} traites écartées` : 'une traite écartée'} (${litres(a.litres)} L)`
}

const pieces = (n: number) => `${n} pièce${n > 1 ? 's' : ''}`
const quantite = (s: SortieFromageFaite) => (s.pieces > 0 ? pieces(s.pieces) : `${String(s.kg).replace('.', ',')} kg`)

function resumerSorties(sorties: SortieFromageFaite[]): string {
  const citees = sorties.slice(0, SORTIES_CITEES).map((s) => `${quantite(s)} (${s.libelle})`)
  const autres = sorties.length - citees.length
  if (autres > 0) citees.push(`et ${autres} autre${autres > 1 ? 's' : ''} sortie${autres > 1 ? 's' : ''}`)
  return citees.join(' ; ')
}

export function messageFromagesTouches(lots: LotFromageTouche[]): string {
  const lignes = lots.map((l) => `${l.nom} : ${formatLaitEcarte(l.laitEcarte)}, `
    + `${l.piecesRestantes > 0 ? `${pieces(l.piecesRestantes)} encore en stock` : 'plus aucune pièce en stock'}.`
    + (l.sorties.length ? ` Déjà sorti de la cave : ${resumerSorties(l.sorties)}.` : ''))
  const restent = lots.filter((l) => l.piecesRestantes > 0).length
  return [
    'Ce lait avait déjà servi à faire du fromage.',
    ...lignes,
    ...(restent ? [`Vérifiez ${restent > 1 ? 'ces fromages' : 'ce fromage'} avant toute nouvelle vente : Gleba demandera une confirmation à chaque vente.`] : []),
    ...(lots.some((l) => l.sorties.length) ? ['Pour les pièces déjà sorties, c’est à vous de juger s’il faut prévenir les acheteurs.'] : []),
  ].join('\n')
}
