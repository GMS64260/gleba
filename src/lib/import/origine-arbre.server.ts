import type { Prisma } from '@prisma/client'
import { normalizeReferentielKey } from '@/lib/normalize'
import { MODES_OBTENTION, SITUATIONS_SANS_PORTE_GREFFE } from '@/lib/verger/porte-greffe-situation'

/** `especes` : les noms sous lesquels la ligne du compte désigne son espèce. */
type Origine = { id: number; especes: (string | null | undefined)[] }

const cle = (nom: unknown) => (typeof nom === 'string' && nom.trim() ? normalizeReferentielKey(nom) : null)

/**
 * Lot, rang de plantation et matériel dont un arbre du fichier est issu.
 *
 * Le fichier n'en porte que le numéro, propre à son installation : il ne vaut
 * que pour une ligne du compte de la même espèce. Le lien compte : sans lui,
 * une plantation déjà passée à l'inventaire proposerait de recréer ses arbres.
 */
export async function lireOriginesArbres(tx: Prisma.TransactionClient, userId: string) {
  const [lots, rangs, materiels] = await Promise.all([
    tx.lotArbres.findMany({ where: { userId }, select: { id: true, espece: true } }),
    tx.ligneCampagne.findMany({ where: { userId }, select: { id: true, espece: true, campagne: { select: { especeId: true, essenceLibre: true, espece: { select: { nom: true, nomLatin: true } } } } } }),
    tx.materielVegetal.findMany({ where: { userId }, select: { id: true, espece: true } }),
  ])
  const seule = ({ id, espece }: { id: number; espece: string }): Origine => ({ id, especes: [espece] })
  const [desLots, duMateriel] = [lots.map(seule), materiels.map(seule)]
  const plantes = rangs.map(({ id, espece, campagne: { especeId, essenceLibre, espece: essence } }): Origine => ({ id, especes: espece ? [espece] : [especeId, essenceLibre, essence?.nom, essence?.nomLatin] }))
  const designee = (duCompte: readonly Origine[], id: unknown, item: Record<string, unknown>) => {
    const meme = duCompte.find((ligne) => ligne.id === id)
    const deLArbre = [cle(item.espece), cle(item.especeId)]
    return meme?.especes.some((espece) => cle(espece) !== null && deLArbre.includes(cle(espece))) ? meme.id : null
  }
  return (item: Record<string, unknown>) => {
    const origine = {
      lotOrigineId: designee(desLots, item.lotOrigineId, item),
      ligneCampagneId: designee(plantes, item.ligneCampagneId, item),
      materielOrigineId: designee(duMateriel, item.materielOrigineId, item),
    }
    const champs = Object.keys(origine) as (keyof typeof origine)[]
    return { origine, sansOrigine: champs.some((champ) => item[champ] != null && origine[champ] === null) }
  }
}

/** Retire d'un arbre les valeurs que la base refuse, et tout l'import avec : leurs noms. */
export function ecarterValeursRefusees(champs: Record<string, unknown>): string[] {
  const admise = (valeur: unknown, liste: readonly { value: string }[]) => valeur == null || liste.some(({ value }) => value === valeur)
  const refusees = [
    ...(typeof champs.place === 'number' && champs.place < 1 ? ['place'] : []),
    ...(admise(champs.modeObtention, MODES_OBTENTION) ? [] : ['modeObtention']),
    ...(admise(champs.situationPorteGreffe, SITUATIONS_SANS_PORTE_GREFFE) ? [] : ['situationPorteGreffe']),
  ]
  for (const champ of refusees) delete champs[champ]
  return refusees
}
