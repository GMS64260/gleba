import { CODE_LOT_CHANGE, messageLotChange } from '@/lib/api/lot-change'
import { lireVersionLue, versionFichePerimee } from '@/lib/api/version-fiche'
import { formatNombre } from '@/lib/format-utils'
import { cibleDe, type LigneCiblee } from './cible'
import { ErreurVerger } from './erreur'

/**
 * À poids égal, le lot peut être devenu un autre fruit d'une autre parcelle (revue du 2026-12-31) : la fenêtre
 * ouverte sur 10 kg d'oranges facturait 10 kg de mangues au prix des oranges, et la perte confirmée sur les
 * oranges se notait sur les mangues. La version lue par l'écran le dit.
 */
export function exigerFruitLu(saisie: unknown, fruit: LigneCiblee & { version: number; quantite: number; numLot: string | null }, fait: Parameters<typeof messageLotChange>[1]) {
  const lue = lireVersionLue(saisie)
  if (!lue.ok) throw new ErreurVerger(lue.erreur, 400, 'versionLue')
  if (!versionFichePerimee(lue.version, fruit)) return
  const origine = cibleDe(fruit)
  throw new ErreurVerger(messageLotChange(`${origine.nom}${origine.espece ? ` (${origine.espece})` : ''}, ${formatNombre(fruit.quantite, 3)} kg${fruit.numLot ? `, lot ${fruit.numLot}` : ''}`, fait),
    409, undefined, CODE_LOT_CHANGE, { quantiteActuelle: fruit.quantite, versionActuelle: fruit.version })
}
