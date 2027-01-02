import { z } from 'zod'
import { quantitePrecise, REFUS_PRECISION_QUANTITE } from './precision-quantite'
import { champsArticleStock } from './stock-types'
import { dateIsoFacture } from '@/lib/facture-regles'
import { factureSansTaxe } from '@/lib/territoires'
import { CODE_FISCALITE_CHANGEE } from '@/lib/elevage/lait-indisponible'
import { decimalesMontant, prixUnitaireTTCSaisi } from '@/lib/comptabilite/prix-unitaire'

export const TYPES_DOCUMENT = ['devis', 'livraison'] as const
export const LABELS_STATUT: Record<string, string> = {
  brouillon: 'Brouillon', emis: 'Émis', accepte: 'Accepté', refuse: 'Refusé', livre: 'Livré', retourne: 'Retourné', annule: 'Annulé',
}
/**
 * Statuts d'un bon dont `dateLivraison` est la date réelle posée par « Marquer
 * livré » : le retour en stock garde cette date, la livraison a bien eu lieu.
 * Un bon annulé ne l'a jamais été (voir `transitionDocument`).
 */
export const STATUTS_LIVRAISON_EFFECTUEE: readonly string[] = ['livre', 'retourne']
export const dateCivileSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date attendue : AAAA-MM-JJ').refine((s) => {
  const d = new Date(`${s}T12:00:00Z`)
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s && s >= '2000-01-01' && s <= '2200-12-31'
}, 'Date invalide')
export const dateCivile = (s: string) => new Date(`${s}T12:00:00Z`)

// Convertir les opérandes avant leur multiplication évite de perdre un
// demi-centime dans un produit binaire (225 × 2,1 / 100, par exemple).
function fractionDecimale(n: number): [bigint, bigint] {
  const [mantisse, exposant = '0'] = String(n).split('e')
  const decimales = mantisse.split('.')[1]?.length ?? 0
  const echelle = decimales - Number(exposant)
  const entier = BigInt(mantisse.replace('.', ''))
  const puissance = BigInt(10) ** BigInt(Math.abs(echelle))
  return echelle >= 0 ? [entier, puissance] : [entier * puissance, BigInt(1)]
}

function arrondirFraction(numerateur: bigint, denominateur: bigint, decimales = 2): number {
  const echelle = BigInt(10) ** BigInt(decimales)
  const unites = numerateur * echelle
  let entier = unites / denominateur
  const doubleReste = unites % denominateur * BigInt(2)
  // Comme Math.round : le demi-centime va vers +∞, y compris en négatif.
  if (doubleReste >= denominateur) entier += BigInt(1)
  else if (doubleReste < -denominateur) entier -= BigInt(1)
  return entier === BigInt(0) && numerateur < BigInt(0) ? -0 : Number(entier) / Number(echelle)
}

export function arrondir(n: number): number {
  // Le formulaire appelle le calcul avant validation de la saisie.
  if (!Number.isFinite(n)) return n
  // Conserver la compensation historique des agrégats/proratas flottants
  // reçus des autres appelants. Les produits de ligne passent directement
  // par arrondirFraction, sur leurs opérandes décimaux exacts.
  return arrondirFraction(...fractionDecimale(n + Number.EPSILON))
}

function arrondirProduit(a: number, b: number, diviseur = 1, decimales = 2): number {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return arrondir(a * b / diviseur)
  const [na, da] = fractionDecimale(a)
  const [nb, db] = fractionDecimale(b)
  return arrondirFraction(na * nb, da * db * BigInt(diviseur), decimales)
}

/** HT d'un TTC à un taux, sur leurs écritures décimales : TTC × 100 / (100 + taux). */
function horsTaxe(montantTTC: number, tauxTVA: number, decimales: number): number {
  const [nt, dt] = fractionDecimale(montantTTC)
  const [nx, dx] = fractionDecimale(tauxTVA)
  return arrondirFraction(nt * BigInt(100) * dx, dt * (BigInt(100) * dx + nx), decimales)
}

const ligneSchema = z.object({
  ...champsArticleStock,
  /** Caisse de la préparation que la ligne emporte (bon né d'une commande). */
  caisse: z.string().trim().max(40).nullable().optional(),
  description: z.string().trim().min(1, 'Description requise').max(500),
  quantite: z.number().positive().max(1_000_000).refine(quantitePrecise, REFUS_PRECISION_QUANTITE),
  unite: z.string().trim().min(1).max(20),
  prixUnitaire: z.number().min(0).max(1_000_000),
  tauxTVA: z.union([z.literal(0), z.literal(2.1), z.literal(5.5), z.literal(10), z.literal(20)]),
}).strict()

export const contenuDocumentSchema = z.object({
  type: z.enum(TYPES_DOCUMENT),
  clientId: z.number().int().positive(),
  date: dateCivileSchema,
  dateValidite: dateCivileSchema.nullable(),
  dateLivraison: dateCivileSchema.nullable(),
  objet: z.string().trim().min(1, 'Objet requis').max(500),
  notes: z.string().trim().max(5000).default(''),
  adresseLivraison: z.string().trim().max(500).default(''),
  categorieOperation: z.enum(['biens', 'services', 'mixte']).default('biens'),
  lignes: z.array(ligneSchema).min(1).max(100),
}).strict().superRefine((d, ctx) => {
  if (d.categorieOperation === 'services' && d.lignes.some((l) => l.articleStockId)) ctx.addIssue({ code: 'custom', path: ['categorieOperation'], message: 'Choisissez Biens ou Biens et services pour les produits liés au stock.' })
  if (d.type === 'devis' && (!d.dateValidite || d.dateValidite < d.date)) {
    ctx.addIssue({ code: 'custom', path: ['dateValidite'], message: 'La validité doit couvrir la date du devis' })
  }
  if (d.type === 'livraison' && d.categorieOperation !== 'biens') {
    ctx.addIssue({ code: 'custom', path: ['categorieOperation'], message: 'Un bon de livraison concerne des biens' })
  }
})
export const creationDocumentSchema = z.object({ cle: z.string().uuid(), contenu: contenuDocumentSchema, commandeId: z.string().min(1).max(80).optional(), commandeVersion: z.number().int().min(0).optional() }).strict()
// `confirmerLaitEcarte` : sortie confirmée d'un fromage au lait écarté (422
// FROMAGE_LAIT_ECARTE, revue du 2026-12-19). `confirmerStockPromis` : sortie
// confirmée d'un stock promis à la boutique (422 STOCK_PROMIS_BOUTIQUE).
// `confirmerMisDeCote` : d'un lot gardé pour une autre commande (422 STOCK_MIS_DE_COTE).
export const actionDocumentSchema = z.object({
  action: z.enum(['emettre', 'accepter', 'refuser', 'livrer', 'annuler', 'retourner']),
  dateLivraison: dateCivileSchema.optional(),
  /** Jour réel d'un retour en stock, s'il n'est pas d'aujourd'hui (action `retourner`). */
  dateRetour: dateCivileSchema.optional(),
  confirmerLaitEcarte: z.literal(true).optional(),
  confirmerStockPromis: z.literal(true).optional(),
  confirmerMisDeCote: z.literal(true).optional(),
}).strict()
export const facturationDocumentsSchema = z.object({
  ids: z.array(z.string().min(1).max(80)).min(1).max(20).refine((ids) => new Set(ids).size === ids.length, 'Sélection répétée'),
  dateEcheance: dateCivileSchema,
  confirmerLaitEcarte: z.literal(true).optional(),
  confirmerStockPromis: z.literal(true).optional(),
  confirmerMisDeCote: z.literal(true).optional(),
  /** Pièce établie avant un changement de TVA : montants recalculés, acceptés par l'exploitant (422 FISCALITE_CHANGEE). */
  confirmerFiscalite: z.literal(true).optional(),
  /** Taux des lignes établies sans TVA, quand la vente y est désormais soumise. */
  tauxTVA: z.union([z.literal(2.1), z.literal(5.5), z.literal(10), z.literal(20)]).optional(),
  /** Le même, ligne par ligne : miel à 5,5 % et bougies à 20 % sur un même bon. */
  tauxParLigne: z.record(z.string().max(80), z.union([z.literal(2.1), z.literal(5.5), z.literal(10), z.literal(20)])).optional(),
}).strict()

export type ContenuDocument = z.infer<typeof contenuDocumentSchema>

/** Les montants reçus du navigateur ne sont jamais une source de vérité. PU saisi HT. */
/**
 * Montants d'une ligne de pièce commerciale, au centime décimal exact.
 * Seule règle d'arrondi des devis, bons et factures (D341 : l'écran des
 * factures arrondissait en binaire, 23 × 5,5 % donnait 1,26 au lieu de 1,27).
 *
 * Un prix HT issu d'un prix TTC (`prixUnitaireTTCSaisi` : 7 € TTC font
 * 6,6350710… HT) garde ce prix TTC : arrondir le HT puis la TVA facturait
 * 7,01 €. En francs CFP, sans centimes, les montants s'arrondissent au franc :
 * le PDF demandait 500 F d'une facture de 499,50 (revue du 2026-12-27).
 */
export function montantsLigne(quantite: number, prixUnitaire: number, tauxTVA: number, devise = 'EUR') {
  const decimales = decimalesMontant(devise)
  const prixTTC = prixUnitaireTTCSaisi({ prixUnitaire, tauxTVA }, devise)
  if (prixTTC !== null && Number.isFinite(quantite)) {
    const montantTTC = arrondirProduit(quantite, prixTTC, 1, decimales)
    const montantHT = horsTaxe(montantTTC, tauxTVA, decimales)
    return { montantHT, montantTVA: arrondir(montantTTC - montantHT), montantTTC }
  }
  const montantHT = arrondirProduit(quantite, prixUnitaire, 1, decimales)
  const montantTVA = arrondirProduit(montantHT, tauxTVA, 100, decimales)
  return { montantHT, montantTVA, montantTTC: arrondir(montantHT + montantTVA) }
}

export function calculerDocument(lignes: ContenuDocument['lignes'], sansTaxe = false, devise = 'EUR') {
  const calculees = lignes.map((l, ordre) => {
    const tauxTVA = sansTaxe ? 0 : l.tauxTVA
    return { ...l, ordre, tauxTVA, ...montantsLigne(l.quantite, l.prixUnitaire, tauxTVA, devise) }
  })
  return {
    lignes: calculees,
    totalHT: arrondir(calculees.reduce((s, l) => s + l.montantHT, 0)),
    totalTVA: arrondir(calculees.reduce((s, l) => s + l.montantTVA, 0)),
    totalTTC: arrondir(calculees.reduce((s, l) => s + l.montantTTC, 0)),
  }
}

export class ErreurCommerciale extends Error {
  constructor(message: string, public status = 409) { super(message) }
}

/** Pièce établie avec une autre TVA que celle de la vente : refus confirmable (422). `lignesSansTaux` : celles dont le taux reste à choisir. */
export class ErreurFiscaliteChangee extends ErreurCommerciale {
  readonly code = CODE_FISCALITE_CHANGEE
  get tauxRequis() { return this.lignesSansTaux.length > 0 }
  constructor(message: string, readonly lignesSansTaux: Array<{ id: string; description: string }> = []) { super(message, 422) }
}

export function transitionDocument(d: { type: string; statut: string; dateValidite: Date | null; factureId: number | null; bonLivraison?: { id: string } | null }, action: string, maintenant = new Date()) {
  if (action === 'retourner' && d.type === 'livraison' && d.statut === 'livre') return 'retourne'
  if (d.factureId || d.bonLivraison) throw new ErreurCommerciale('Ce document a déjà été converti. Consultez le document lié.')
  const suivantes: Record<string, Record<string, string>> = d.type === 'devis' ? {
    brouillon: { emettre: 'emis' },
    emis: { accepter: 'accepte', refuser: 'refuse', annuler: 'annule' },
    accepte: { annuler: 'annule' },
    // Un bon livré ne s'annule pas : « retourner » remet le stock et garde la
  // trace de la livraison (statut, date réelle). Annulé, il se confondait avec
  // un bon jamais livré, dont la date de livraison n'est que prévue.
  } : { brouillon: { emettre: 'emis' }, emis: { livrer: 'livre', annuler: 'annule' } }
  const cible = suivantes[d.statut]?.[action]
  if (!cible) throw new ErreurCommerciale('Cette action ne correspond plus à l’état du document. Actualisez la liste.')
  if (d.type === 'devis' && ['emettre', 'accepter'].includes(action) && (!d.dateValidite || dateIsoFacture(d.dateValidite) < dateIsoFacture(maintenant))) {
    throw new ErreurCommerciale('Ce devis est expiré. Dupliquez-le pour proposer une nouvelle offre.')
  }
  return cible
}

export interface SourceFacturable {
  type: string; statut: string; clientId: number | null; clientNom: string; clientAdresse: string | null
  clientSiret: string | null; clientSiren: string | null; clientTvaIntra: string | null; clientExonere: boolean
  dateLivraison: Date | null; categorieOperation: string; factureId: number | null
  bonLivraison?: { id: string } | null
}

export function verifierSourcesFacturables(docs: SourceFacturable[]) {
  const premier = docs[0]
  if (!premier) throw new ErreurCommerciale('Sélectionnez un document', 400)
  if (docs.some((d) => d.factureId)) throw new ErreurCommerciale('Un document de cette sélection est déjà facturé')
  if (docs.some((d) => !d.clientId || d.clientId !== premier.clientId)) throw new ErreurCommerciale('Choisissez des bons du même client, avec une fiche client encore disponible')
  const identite = (d: SourceFacturable) => JSON.stringify([d.clientNom, d.clientAdresse, d.clientSiret, d.clientSiren, d.clientTvaIntra, d.clientExonere])
  if (docs.some((d) => identite(d) !== identite(premier))) throw new ErreurCommerciale('Les coordonnées ou le régime du client diffèrent entre ces documents. Facturez-les séparément.')
  if (premier.type === 'devis') {
    if (docs.length !== 1 || premier.statut !== 'accepte' || premier.bonLivraison) throw new ErreurCommerciale('Seul un devis accepté, sans bon de livraison, peut être facturé directement')
  } else {
    if (docs.some((d) => d.type !== 'livraison' || d.statut !== 'livre' || !d.dateLivraison)) throw new ErreurCommerciale('Seuls les bons marqués livrés peuvent être facturés')
    if (docs.length > 1) {
      if (docs.some((d) => d.categorieOperation !== 'biens')) throw new ErreurCommerciale('Le regroupement concerne les livraisons de biens')
      const mois = dateIsoFacture(premier.dateLivraison!).slice(0, 7)
      if (docs.some((d) => dateIsoFacture(d.dateLivraison!).slice(0, 7) !== mois)) throw new ErreurCommerciale('Regroupez uniquement des livraisons du même mois civil')
    }
  }
}

export { factureSansTaxe }
