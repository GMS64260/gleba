/** Lots de légumes à la ferme, et ce que d'autres canaux en ont déjà promis : bons, devis acceptés, marché, boutique. */
import type { Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { quantitesCaisse } from '@/lib/caisse/reservations'
import { dateIsoFacture } from '@/lib/facture-regles'
import { chargerVerdictsDarLegumes } from '@/lib/recolte/dar'
import { peremptionDepassee } from '@/lib/recolte/peremption'
import { UNITES_QUANTITE, type UniteQuantite } from '@/lib/recolte/projection'
import { chargerIdsRecoltesHorsStock } from '@/lib/stocks-helpers'

type Db = Prisma.TransactionClient
/**
 * Un lot ne sert une livraison que s'il est récolté au plus tard ce jour-là. Une pesée datée du lendemain
 * était proposée, mise de côté et comptée « Couvert » pour une livraison de la veille, invendable ce jour-là
 * (fiche du 2026-12-31). Une commande en retard se sert aujourd'hui : un lot d'aujourd'hui lui convient.
 */
export const recolteATemps = (lot: { recolteLe: string }, jourLivraison: string, aujourdhui: string): boolean =>
  lot.recolteLe <= (jourLivraison > aujourdhui ? jourLivraison : aujourdhui)
export type LotFerme = {
  id: number
  especeId: string
  unite: UniteQuantite
  recolteLe: string
  jusquAu: string | null
  /** Ce qui est là. */
  physique: number
  /** `physique` moins ce que d'autres canaux ont promis. */
  libre: number
}
/** Quantité qu'aucune commande ne peut prendre : `bon` et `devis` portent leur numéro, `delai` ne se vend pas encore, `bloque` est un lot suspect. */
export type AutreCanal = { canal: 'bon' | 'devis' | 'marche' | 'boutique' | 'delai' | 'bloque'; reference: string | null; quantite: number }
/** À la ferme, mais pas à vendre aujourd'hui : délai avant récolte ou lot bloqué. */
export type LotRetire = Pick<LotFerme, 'especeId' | 'unite' | 'physique'>
export type PromisAilleurs = AutreCanal & { especeId: string; unite: UniteQuantite }

export const uniteConnue = (unite: string | null): UniteQuantite =>
  UNITES_QUANTITE.includes(unite as UniteQuantite) ? (unite as UniteQuantite) : 'kg'

/**
 * Lots vendables aujourd'hui. Ceux qui vivent dans la boutique, qu'un délai
 * avant récolte interdit de vendre ou qu'un doute a fait bloquer, se disent sans compter.
 */
export async function chargerLots(userId: string, aujourdhui: string, db: Db = prisma): Promise<{ lots: LotFerme[]; ailleurs: PromisAilleurs[]; retires: LotRetire[] }> {
  const [exclus, enBoutique, lues, promises, marche] = await Promise.all([
    // Un lot publié en partie garde son reste ici : seule cette règle le sait.
    chargerIdsRecoltesHorsStock(userId, db),
    db.produitBoutique.findMany({ where: { userId, recolteId: { not: null } }, select: { recolteId: true, stockDispo: true } }),
    db.recolte.findMany({
      where: { userId, statut: 'en_stock' },
      select: { id: true, especeId: true, unite: true, date: true, quantite: true, stockDisponibleCommercial: true, datePeremption: true, cultureId: true, culture: { select: { plancheId: true, planche: { select: { parcelleGeoId: true } } } } },
      orderBy: [{ date: 'asc' }, { id: 'asc' }],
    }),
    // Un bon né d'une commande en cours n'est pas « ailleurs » : elle compte déjà ces quantités.
    db.ligneDocumentCommercial.findMany({
      where: {
        articleStockType: 'recolte',
        document: {
          userId, factureId: null,
          OR: [
            { type: 'livraison', statut: { in: ['brouillon', 'emis'] }, commandeId: null },
            { type: 'livraison', statut: { in: ['brouillon', 'emis'] }, commandeClient: { statut: { in: ['livree', 'annulee'] } } },
            { type: 'devis', statut: 'accepte', bonLivraison: { is: null } },
          ],
        },
      },
      select: { articleStockId: true, quantite: true, document: { select: { type: true, numero: true, statut: true } } },
    }),
    quantitesCaisse(db, userId),
  ])
  const horsStock = new Set(exclus)
  const vendables = lues
    .filter((l) => !peremptionDepassee(l.datePeremption, `${aujourdhui}T12:00:00Z`))
    .map((l) => ({ ...l, unite: uniteConnue(l.unite), physique: l.stockDisponibleCommercial ?? l.quantite }))
  const verdicts = await chargerVerdictsDarLegumes(db, userId, vendables.map((l) => ({ id: l.id, cultureId: l.cultureId, plancheId: l.culture?.plancheId ?? null, parcelleId: l.culture?.planche?.parcelleGeoId ?? null, date: l.date })))
  const parId = new Map(vendables.map((l) => [String(l.id), l]))
  const retenu = new Map<string, number>()
  const ailleurs: PromisAilleurs[] = []
  const retires: LotRetire[] = []
  const promettre = (id: string, quantite: number, canal: AutreCanal['canal'], reference: string | null) => {
    const lot = parId.get(id)
    if (!lot || !(quantite > 0)) return
    // Le reste du lot est déjà net de ce que la boutique en a pris.
    if (canal !== 'boutique') retenu.set(id, (retenu.get(id) ?? 0) + quantite)
    const deja = ailleurs.find((a) => a.canal === canal && a.reference === reference && a.especeId === lot.especeId && a.unite === lot.unite)
    if (deja) deja.quantite += quantite
    else ailleurs.push({ canal, reference, quantite, especeId: lot.especeId, unite: lot.unite })
  }
  for (const l of promises) promettre(l.articleStockId ?? '', l.quantite, l.document.type === 'devis' ? 'devis' : 'bon', l.document.statut === 'brouillon' ? null : l.document.numero)
  for (const [cle, quantite] of marche) {
    const [type, id] = cle.split(':')
    if (type === 'recolte') promettre(id, quantite, 'marche', null)
  }
  for (const p of enBoutique) promettre(String(p.recolteId), p.stockDispo ?? parId.get(String(p.recolteId))?.physique ?? 0, 'boutique', null)
  for (const l of vendables) {
    const verdict = verdicts.get(l.id)
    if (horsStock.has(l.id) || verdict?.niveau !== 'bloquant') continue
    horsStock.add(l.id)
    // Moins ce qu'un bon, un devis ou le marché en a déjà promis : compté à leur nom.
    promettre(String(l.id), l.physique - (retenu.get(String(l.id)) ?? 0), verdict.retrait ? 'bloque' : 'delai', null)
    retires.push({ especeId: l.especeId, unite: l.unite, physique: l.physique })
  }
  return {
    lots: vendables.filter((l) => !horsStock.has(l.id)).map((l) => ({
      id: l.id,
      especeId: l.especeId,
      unite: l.unite,
      recolteLe: dateIsoFacture(l.date),
      jusquAu: l.datePeremption ? dateIsoFacture(l.datePeremption) : null,
      physique: l.physique,
      libre: Math.max(0, Math.round((l.physique - (retenu.get(String(l.id)) ?? 0)) * 1000) / 1000),
    })),
    ailleurs: ailleurs.map((a) => ({ ...a, quantite: Math.round(a.quantite * 1000) / 1000 })),
    retires,
  }
}
