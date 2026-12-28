import type { Devise } from '@/lib/territoires'
import { arrondiEuros } from './arrondi'

/**
 * Créances impayées — source unique de l'onglet Comptabilité > Factures >
 * Impayées.
 *
 * QA cmsqlqcuq / cmsqmbfxs : l'écran additionnait trois sources sans les
 * réconcilier, et affichait 2 365,48 € là où le Bilan affichait 1 223,44 €
 * pour les mêmes données. Deux défauts, tous deux corrigés ici :
 *
 *   1. Une `VenteProduit` déjà rattachée à une facture était comptée DEUX fois,
 *      une fois par sa facture et une fois par elle-même (la vente « Tomme de
 *      chèvre » à 1 111,24 €).
 *   2. Les avoirs étaient exclus de la liste mais jamais IMPUTÉS sur leur
 *      facture d'origine, alors que le Bilan les déduit déjà — cf. le
 *      commentaire de `src/app/api/comptabilite/bilan/route.ts` : « Un avoir
 *      réduit la créance : on somme donc les factures avec leur signe ».
 *
 * La fonction est pure et testable. Le bilan, le tableau de bord et l'onglet
 * (GET /api/comptabilite/impayees) l'appellent tous par `chargerEncoursCompta` :
 * l'écran n'additionne plus de listes plafonnées (FB-IBPVRH).
 */

export interface Impayee {
  id: number
  source: 'Facture' | 'VenteProduit' | 'VenteManuelle'
  date: string
  type: string
  description: string
  montant: number
  client: string | null
  /** Fiche du client, quand la pièce en désigne une : l'écran y renvoie. */
  clientId?: number | null
  numero?: string
  /** Identité figée des factures : la devise courante ne peut pas la remplacer. */
  emetteurSnapshot?: unknown
  /**
   * Devise figée d'une vente manuelle (`monnaieVente`) ; `null` : devise
   * historique inconnue. Absente : la devise courante s'applique.
   */
  monnaie?: Devise | null
}

/** Une facture telle que renvoyée par GET /api/comptabilite/factures. */
export interface FactureImpayee {
  id: number
  type?: string | null
  statut?: string | null
  date: string
  numero?: string
  objet?: string | null
  clientNom?: string | null
  clientId?: number | null
  totalTTC: number
  montantRegle?: number | null
  factureOrigineId?: number | null
  emetteurSnapshot?: unknown
}

/** Une vente de produit telle que renvoyée par GET /api/elevage/ventes. */
export interface VenteImpayee {
  id: number
  date: string
  type: string
  description?: string | null
  prixTotal: number
  montantRegle?: number | null
  client?: string | null
  factureId?: number | null
  /** Devise résolue de la vente (contexte figé, versements actifs, sinon courante). */
  monnaie?: Devise | null
}

/** Une vente saisie à la main (GET /api/comptabilite/ventes-manuelles). */
export interface VenteManuelleImpayee {
  id: number
  date: string
  categorie: string
  description: string
  montant: number
  montantRegle?: number | null
  resteAPayer?: number | null
  client?: string | null
  /** Nom du client tel que la route le rend. */
  clientNom?: string | null
  clientId?: number | null
  auto?: boolean
  sourceType?: string | null
  sourceId?: number | null
  /** Devise figée projetée par GET /api/comptabilite/ventes-manuelles. */
  monnaie?: Devise | null
}

/** Chaque pièce au centime avant toute somme, comme au FEC (FB-88N2JL) ; puis les montants nets, qui passent par une soustraction. */
const centimes = arrondiEuros

export function construireImpayees(sources: {
  factures?: FactureImpayee[]
  /** `null` : ventes d'élevage non lues, leur copie comptable porte alors la créance. */
  ventes?: VenteImpayee[] | null
  ventesManuelles?: VenteManuelleImpayee[]
}): { items: Impayee[]; total: number } {
  const factures = sources.factures ?? []
  const ventes = sources.ventes ?? []
  const ventesManuelles = sources.ventesManuelles ?? []

  // Un avoir réduit la créance de la facture qu'il corrige.
  const avoirsParOrigine = new Map<number, number>()
  for (const a of factures) {
    if (a.type !== 'avoir' || !['emise', 'payee'].includes(a.statut ?? '') || !a.factureOrigineId) continue
    avoirsParOrigine.set(a.factureOrigineId, (avoirsParOrigine.get(a.factureOrigineId) ?? 0) + centimes(a.totalTTC))
  }

  const items: Impayee[] = []

  for (const f of factures) {
    if (f.type === 'avoir') continue
    // Un journal de règlements l'emporte sur l'état « payée », comme au bilan
    // (`chargerEncoursCompta`) : un avoir remboursé puis annulé laisse un reste
    // dû (FB-8ZO1CU). Sans journal, une facture pointée payée est soldée.
    if (f.statut !== 'emise' && !(f.statut === 'payee' && f.montantRegle != null)) continue
    const net = centimes(centimes(f.totalTTC) - (avoirsParOrigine.get(f.id) ?? 0) - (f.montantRegle ?? 0))
    // Une facture intégralement soldée par avoir n'est plus une créance.
    if (net <= 0.005) continue
    items.push({
      id: f.id,
      source: 'Facture',
      date: f.date,
      type: 'facture',
      description: f.objet || `Facture ${f.numero ?? ''}`.trim(),
      montant: net,
      client: f.clientNom ?? null,
      ...(f.clientId ? { clientId: f.clientId } : {}),
      numero: f.numero,
      emetteurSnapshot: f.emetteurSnapshot,
    })
  }

  for (const v of ventes) {
    // Déjà portée par sa facture : ne pas compter la créance deux fois.
    if (v.factureId != null) continue
    const restant = centimes(centimes(v.prixTotal) - (v.montantRegle ?? 0))
    if (restant <= 0) continue
    items.push({
      id: v.id,
      source: 'VenteProduit',
      date: v.date,
      type: v.type,
      description: v.description || `Vente ${v.type}`,
      montant: restant,
      client: v.client ?? null,
      ...(v.monnaie !== undefined ? { monnaie: v.monnaie } : {}),
    })
  }

  for (const m of ventesManuelles) {
    // Les ventes d’atelier sont déjà lues ci-dessus depuis VenteProduit.
    const copieElevage = m.auto && m.sourceType === 'vente_produit'
    if (copieElevage && sources.ventes !== null) continue
    const restant = centimes(m.resteAPayer??(centimes(m.montant) - (m.montantRegle ?? 0)))
    if (restant <= 0) continue
    items.push({
      // La copie se règle sous l'identité de la vente qu'elle porte.
      ...(copieElevage && m.sourceId != null
        ? { id: m.sourceId, source: 'VenteProduit' as const }
        : { id: m.id, source: 'VenteManuelle' as const }),
      date: m.date,
      type: m.categorie,
      description: m.description,
      montant: restant,
      client: m.client ?? m.clientNom ?? null,
      ...(m.clientId ? { clientId: m.clientId } : {}),
      ...(m.monnaie !== undefined ? { monnaie: m.monnaie } : {}),
    })
  }

  items.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
  return { items, total: centimes(items.reduce((sum, i) => sum + i.montant, 0)) }
}

// Implémentation publique unique, partagée avec la page Factures.
export { ventilerImpayeesParDevise } from './ventilation-impayees'
