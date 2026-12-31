/**
 * Statut bio des lignes d'une pièce commerciale, confronté à sa source.
 *
 * Une ligne de bon copie le statut du lot à la création du brouillon, puis ne le
 * relisait plus : un lot déclassé avant l'émission restait « AB » sur le bon,
 * puis sur la facture (revue du 2026-12-31). La comparaison se fait avec la
 * source elle-même (la récolte, le lot transformé, le fromage, le produit de la
 * boutique), pas avec le catalogue, qui écarte les lots épuisés ou périmés.
 *
 * Une ligne sans statut, une ligne libre et une source disparue ne sont pas
 * jugées : rien n'y est affirmé, ou un autre contrôle s'en charge.
 */
import type { Prisma } from '@prisma/client'
import { STATUTS_BIO } from '@/lib/statut-bio'

type Tx = Prisma.TransactionClient

export interface LigneAuStatut {
  description: string
  statutBio?: string | null
  articleStockType?: string | null
  articleStockId?: string | null
}

export interface EcartStatutBio { description: string; inscrit: string; actuel: string | null }

const cle = (type: string, id: string) => `${type}:${id}`
const entiers = (ids: string[]) => ids.map(Number).filter((n) => Number.isInteger(n) && n > 0)

/** Statut que porte aujourd'hui chaque source liée, par « type:id ». Une source introuvable est absente de la carte. */
export async function statutsBioDesSources(tx: Tx, userId: string, lignes: readonly LigneAuStatut[]): Promise<Map<string, string | null>> {
  const ids = (type: string) => [...new Set(lignes.filter((l) => l.articleStockType === type && l.articleStockId).map((l) => l.articleStockId!))]
  const [recoltes, fruits, transformes, fromages, produits] = await Promise.all([
    ids('recolte').length ? tx.recolte.findMany({ where: { userId, id: { in: entiers(ids('recolte')) } }, select: { id: true, statutBioSnapshot: true } }) : [],
    ids('fruit').length ? tx.recolteArbre.findMany({ where: { userId, id: { in: entiers(ids('fruit')) } }, select: { id: true, statutBioSnapshot: true } }) : [],
    ids('transforme').length ? tx.lotTransforme.findMany({ where: { userId, id: { in: entiers(ids('transforme')) } }, select: { id: true, statutBioSnapshot: true } }) : [],
    ids('fromage').length ? tx.lotFromage.findMany({ where: { userId, id: { in: ids('fromage') } }, select: { id: true, statutBioSnapshot: true } }) : [],
    ids('boutique').length ? tx.produitBoutique.findMany({ where: { userId, id: { in: entiers(ids('boutique')) } }, select: { id: true, statutBio: true } }) : [],
  ])
  return new Map<string, string | null>([
    ...recoltes.map((r) => [cle('recolte', String(r.id)), r.statutBioSnapshot] as const),
    ...fruits.map((r) => [cle('fruit', String(r.id)), r.statutBioSnapshot] as const),
    ...transformes.map((r) => [cle('transforme', String(r.id)), r.statutBioSnapshot] as const),
    ...fromages.map((r) => [cle('fromage', String(r.id)), r.statutBioSnapshot] as const),
    ...produits.map((r) => [cle('boutique', String(r.id)), r.statutBio] as const),
  ])
}

/** Lignes dont le statut inscrit n'est plus celui de leur source. PUR. */
export function ecartsStatutBio(lignes: readonly LigneAuStatut[], actuels: ReadonlyMap<string, string | null>): EcartStatutBio[] {
  return lignes.flatMap((l) => {
    if (!l.statutBio || !l.articleStockType || !l.articleStockId) return []
    const source = cle(l.articleStockType, l.articleStockId)
    if (!actuels.has(source)) return []
    const actuel = actuels.get(source) ?? null
    return actuel === l.statutBio ? [] : [{ description: l.description, inscrit: l.statutBio, actuel }]
  })
}

const libelle = (statut: string | null) => statut ?? 'sans statut'

/** « Pommes · Golden » : AB sur la pièce, Conventionnel sur le lot. `max` : au-delà, le nombre restant. */
export function phraseEcartsStatutBio(ecarts: readonly EcartStatutBio[], max = 3): string {
  return ecarts.slice(0, max).map((e) => `« ${e.description} » : ${libelle(e.inscrit)} sur la pièce, ${libelle(e.actuel)} sur le lot`).join(' ; ')
    + (ecarts.length > max ? ` ; et ${ecarts.length - max} autre${ecarts.length - max > 1 ? 's' : ''}` : '')
}

/** Écarts entre les lignes d'une pièce et leurs sources, relus en base. */
export async function lireEcartsStatutBio(tx: Tx, userId: string, lignes: readonly LigneAuStatut[]): Promise<EcartStatutBio[]> {
  if (!lignes.some((l) => l.statutBio && l.articleStockType && l.articleStockId)) return []
  return ecartsStatutBio(lignes, await statutsBioDesSources(tx, userId, lignes))
}

/** Du moins au plus exigeant ; sans statut ou statut inconnu, rien n'est affirmé. */
const rang = (statut: string | null) => (statut ? (STATUTS_BIO as readonly string[]).indexOf(statut) : -1)

/**
 * Lignes d'une facture de bons DÉJÀ LIVRÉS, et la trace à garder dans ses
 * notes. Le bon ne se refait pas ; la facture, elle, ne doit pas annoncer
 * « bio » un lot déclassé depuis : elle prend le statut du lot quand il est
 * plus bas. Jamais l'inverse : une facture ne gagne pas une mention que la
 * marchandise livrée ne portait pas. Un produit de la boutique n'est pas jugé :
 * son statut est celui de sa fiche aujourd'hui, pas celui de ce qui a été livré.
 * Choix à confirmer par Guillaume (fiche DOC) : l'autre voie serait de refuser
 * la facture tant que le bon n'est pas repris.
 */
export async function lignesAuStatutDuJour<T extends LigneAuStatut>(tx: Tx, userId: string, lignes: readonly T[]): Promise<{ lignes: T[]; trace: string }> {
  const jugees = lignes.filter((l) => l.statutBio && l.articleStockType && l.articleStockId && l.articleStockType !== 'boutique')
  if (!jugees.length) return { lignes: [...lignes], trace: '' }
  const actuels = await statutsBioDesSources(tx, userId, jugees)
  const baisse = (l: T): EcartStatutBio | null => {
    if (!jugees.includes(l)) return null
    const source = cle(l.articleStockType!, l.articleStockId!)
    if (!actuels.has(source)) return null
    const actuel = actuels.get(source) ?? null
    return rang(actuel) < rang(l.statutBio!) ? { description: l.description, inscrit: l.statutBio!, actuel } : null
  }
  const baisses = lignes.map(baisse)
  const ecarts = baisses.flatMap((b) => b ?? [])
  if (!ecarts.length) return { lignes: [...lignes], trace: '' }
  return {
    lignes: lignes.map((l, i) => (baisses[i] ? { ...l, statutBio: baisses[i]!.actuel } : l)),
    // Toutes les lignes revues sont nommées : la trace est la seule mémoire de ce que portait le bon.
    trace: `Statut bio revu à la baisse depuis la livraison, la facture porte celui du lot : ${phraseEcartsStatutBio(ecarts, Infinity).replaceAll('sur la pièce', 'sur le bon')}.`,
  }
}
