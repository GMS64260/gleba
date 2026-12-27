/**
 * Délais d'attente retenus pour un soin au médicament référencé.
 *
 * Règle unique de la création et de la correction : un délai laissé vide reprend
 * celui du produit, un usage hors AMM ne descend jamais sous les planchers de la
 * cascade, et le délai « lait » d'une volaille devient un délai œufs.
 */
import type { Prisma } from '@prisma/client'
import { estEspeceSansDelaiLait } from './cibles-collecte-lait'
import {
  PLANCHER_CASCADE_LAIT_J, PLANCHER_CASCADE_OEUFS_J, PLANCHER_CASCADE_VIANDE_J,
  resoudreDelaisVeterinaires, type EspecePourDelai,
} from './delais-veterinaires'

type DelaisSaisis = {
  tempsAttenteLaitJ?: number | null
  tempsAttenteViandeJ?: number | null
  tempsAttenteOeufsJ?: number | null
}
type EspeceDuSoin = EspecePourDelai & {
  type?: string | null
  production?: string | null
  productions?: readonly string[] | null
}
type DelaisProduit = Omit<ReturnType<typeof resoudreDelaisVeterinaires>, 'source'> & { source: string }

/** Soin sans médicament référencé : seuls les délais saisis comptent. */
export const AUCUN_DELAI_PRODUIT: DelaisProduit = {
  tempsAttenteLaitJ: 0, tempsAttenteViandeJ: 0, tempsAttenteOeufsJ: 0, couvertAmm: true, source: 'saisie_libre',
}
export type ReferenceDelais = { produit: DelaisProduit; espece: EspeceDuSoin | null }

/** Délais du produit du soin pour l'espèce de sa cible, relue dans l'exploitation ; null sans produit. */
export async function chargerReferenceDelais(
  db: Pick<Prisma.TransactionClient, 'animal' | 'lotAnimaux' | 'produitVeterinaire'>,
  userId: string,
  soin: { produitId: string | null; animalId: number | null; lotId: number | null },
): Promise<ReferenceDelais | null> {
  if (!soin.produitId) return null
  const especeAnimale = {
    select: { id: true, nom: true, categorieReglementaire: true, type: true, production: true, productions: true },
  } as const
  const cible = soin.animalId != null
    ? await db.animal.findFirst({ where: { id: soin.animalId, userId }, select: { especeAnimale } })
    : soin.lotId != null
      ? await db.lotAnimaux.findFirst({ where: { id: soin.lotId, userId }, select: { especeAnimale } })
      : null
  const espece = cible?.especeAnimale ?? null
  const produit = await db.produitVeterinaire.findUnique({
    where: { id: soin.produitId },
    include: { delaisParEspece: espece ? { where: { especeAnimaleId: espece.id } } : false },
  })
  return produit ? { produit: resoudreDelaisVeterinaires(produit, espece), espece } : null
}

/** Jours retenus (`jours`), valeurs à enregistrer (`stockes`) et origine du délai. */
export function retenirDelais({ produit, espece }: ReferenceDelais, saisis: DelaisSaisis) {
  // Un délai lait hérité ou saisi pour une volaille est un délai œufs : il se
  // reporte, sans écraser une valeur œufs déjà donnée.
  const pourEspece = (lait: number, viande: number, oeufs: number) =>
    lait > 0 && estEspeceSansDelaiLait(espece)
      ? { lait: 0, viande, oeufs: oeufs === 0 ? lait : oeufs }
      : { lait, viande, oeufs }
  const retenir = (saisi: number | null | undefined, duProduit: number, plancher: number) => {
    if (saisi == null) return duProduit
    return produit.couvertAmm ? saisi : Math.max(plancher, saisi)
  }
  const defaut = pourEspece(produit.tempsAttenteLaitJ, produit.tempsAttenteViandeJ, produit.tempsAttenteOeufsJ)
  const jours = pourEspece(
    retenir(saisis.tempsAttenteLaitJ, produit.tempsAttenteLaitJ, PLANCHER_CASCADE_LAIT_J),
    retenir(saisis.tempsAttenteViandeJ, produit.tempsAttenteViandeJ, PLANCHER_CASCADE_VIANDE_J),
    retenir(saisis.tempsAttenteOeufsJ, produit.tempsAttenteOeufsJ, PLANCHER_CASCADE_OEUFS_J),
  )
  const prescrit = jours.lait !== defaut.lait || jours.viande !== defaut.viande || jours.oeufs !== defaut.oeufs
  return {
    jours,
    stockes: {
      tempsAttenteLaitJ: delaiStocke(jours.lait, saisis.tempsAttenteLaitJ),
      tempsAttenteViandeJ: delaiStocke(jours.viande, saisis.tempsAttenteViandeJ),
      tempsAttenteOeufsJ: delaiStocke(jours.oeufs, saisis.tempsAttenteOeufsJ),
    },
    source: prescrit ? 'prescription' : produit.source,
  }
}

/**
 * Un délai de 0 jour SAISI est une information (« aucun délai prescrit ») : il
 * est conservé. L'écrire à null le faisait relire comme « non saisi », et la
 * validation du soin planifié était refusée (DELAIS_ATTENTE_REQUIS).
 */
function delaiStocke(jours: number, saisi: number | null | undefined): number | null {
  return jours > 0 || saisi != null ? jours : null
}
