export type TypeCibleReglement = 'Facture' | 'VenteProduit' | 'VenteManuelle' | 'DepenseManuelle' | 'Emprunt' | 'EcheanceEmprunt'
export interface IdentiteMiroir {
  id: number
  auto: boolean
  sourceType: string | null
  sourceId: number | null
  sourceRef: string | null
}
export const cleFacture = (id: number) => 'facture:' + id
/** Versement d'un prêt, et capital que rend chacune de ses échéances (E66) : ni recette ni dépense. */
export const cleEmprunt = (id: number) => 'emprunt:' + id
export const cleEcheanceEmprunt = (id: number) => 'echeance-emprunt:' + id
export const estCibleEmprunt = (c: { type: string }) => c.type === 'Emprunt' || c.type === 'EcheanceEmprunt'
export const cleSourceReglement = (
  nature: 'vente' | 'depense',
  type: string,
  id: number | string,
  parRef = false,
) => JSON.stringify([nature, type, parRef ? 'ref' : 'id', String(id)])
/**
 * Annulation d'une commande de boutique déjà vendue : écriture de la même
 * source, sans `sourceId`, dont `sourceRef` désigne la commande
 * (« <commandeId>:annulation »). Une seule par commande : l'unicité est en base.
 */
const SUFFIXE_ANNULATION = ':annulation'
export const refAnnulationCommande = (commandeId: number) => commandeId + SUFFIXE_ANNULATION
/** Commande dont cette écriture annule la vente ; `null` pour toute autre écriture. */
export function commandeAnnuleePar(m: { sourceType: string | null; sourceRef?: string | null }): number | null {
  if (m.sourceType !== 'commande_boutique' || !m.sourceRef?.endsWith(SUFFIXE_ANNULATION)) return null
  const id = Number(m.sourceRef.slice(0, -SUFFIXE_ANNULATION.length))
  return Number.isInteger(id) && id > 0 ? id : null
}

/** Commande de boutique que porte cette écriture : sa vente, ou l'annulation de sa vente. */
export const commandeDeLEcriture = (m: { sourceType: string | null; sourceId: number | null; sourceRef?: string | null }) =>
  m.sourceType === 'commande_boutique' ? m.sourceId ?? commandeAnnuleePar(m) : null

/**
 * Même règle pour une réservation d'élevage, dont les recettes sont
 * « <id>:acompte » et « <id>:solde » : « <id>:acompte:annulation » compense la première.
 */
const RESERVATION = 'reservation_elevage'
type SourceVente = { sourceType: string | null; sourceId?: number | null; sourceRef?: string | null }

/** Somme gardée après le dédit du client : « <id>:acompte:annulation:indemnite » suit l'annulation de la recette. */
const SUFFIXE_INDEMNITE = ':indemnite'
export const refIndemnite = (refAnnulation: string) => refAnnulation + SUFFIXE_INDEMNITE
export const estIndemnite = (m: SourceVente) => m.sourceType === RESERVATION && !!m.sourceRef?.endsWith(SUFFIXE_ANNULATION + SUFFIXE_INDEMNITE)

/** `sourceRef` de l'écriture qui annule cette vente ; `null` si elle ne s'annule pas ainsi. */
export function refAnnulationVente(v: SourceVente): string | null {
  if (v.sourceType === 'commande_boutique' && v.sourceId != null) return refAnnulationCommande(v.sourceId)
  if (v.sourceType !== RESERVATION || !v.sourceRef || v.sourceRef.includes(SUFFIXE_ANNULATION)) return null
  return v.sourceRef + SUFFIXE_ANNULATION
}

/** Source de la vente que cette écriture annule, ou dont elle porte la somme gardée ; `null` pour toute autre écriture. */
export function venteAnnuleePar(m: SourceVente): { sourceType: string; sourceId: number | null; sourceRef: string | null } | null {
  const commande = commandeAnnuleePar(m)
  if (commande != null) return { sourceType: 'commande_boutique', sourceId: commande, sourceRef: null }
  if (m.sourceType !== RESERVATION || !m.sourceRef?.includes(SUFFIXE_ANNULATION)) return null
  return { sourceType: RESERVATION, sourceId: null, sourceRef: m.sourceRef.slice(0, m.sourceRef.indexOf(SUFFIXE_ANNULATION)) }
}

/** L'acompte d'une réservation est encaissé dans Élevage ; seul son solde se règle comme une autre vente (FB-4CN36I). */
export const estAcompteReservation = (m: SourceVente) => m.sourceType === RESERVATION && !!m.sourceRef?.endsWith(':acompte')

/** Ventes que le FEC reprend de leur source, sous le numéro de celle-ci. */
const PREFIXE_SOURCE: Record<string, string> = { recolte: 'RECOLTE-', recolte_arbre: 'FRUIT-', production_bois: 'BOIS-', vente_produit: 'ELEV-', abattage: 'ABATT-' }
/** Numéro d'une vente ou d'une dépense sans pièce saisie : celui du FEC, partout. `id` est celui de l'écriture. */
export function numeroSansPiece(cle: string, id: number | string): string {
  const [nature, type, , source] = cle.startsWith('[') ? (JSON.parse(cle) as string[]) : cle.split(':')
  if (nature === 'depense') return 'DM-' + id
  return PREFIXE_SOURCE[type] ? PREFIXE_SOURCE[type] + source : 'VM-' + id
}
/** Un dossier d'avant le 2026-12-25 garde « V-12 » ou « D-12 » : il se lit sous le numéro de sa vente ou de sa dépense au FEC. */
const ANCIEN_NUMERO: Record<string, string> = { VenteManuelle: 'V-', DepenseManuelle: 'D-' }
export function pieceDuDossier(d: { referencePiece: string; cibles: { cle: string; type: string; reference: string }[] }): string {
  const ancienne = d.cibles.find((c) => d.referencePiece === ANCIEN_NUMERO[c.type] + c.reference)
  return ancienne ? numeroSansPiece(ancienne.cle, ancienne.reference) : d.referencePiece
}

export function cleMiroirReglement(nature: 'vente' | 'depense', m: IdentiteMiroir): string {
  // Une annulation se règle sur la vente qu'elle annule, jamais à part.
  const annulee = m.auto ? venteAnnuleePar(m) : null
  if (annulee) return cleSourceReglement(nature, annulee.sourceType, annulee.sourceId ?? annulee.sourceRef!, annulee.sourceId == null)
  if (m.auto && m.sourceType && (m.sourceId != null || m.sourceRef != null))
    return cleSourceReglement(nature, m.sourceType, m.sourceId ?? m.sourceRef!, m.sourceId == null)
  return nature + ':manuel:' + m.id
}

/** Une vente native se règle par son ID, même si la liste expose aussi son miroir. */
export function cibleReglementLigne(ligne: {
  source: string
  sourceId: number
  facture?: { id: number } | null
  ecriture?: { id: number } | null
  comptable?: boolean
  reglementsDisponibles?: boolean
}, nature: 'vente' | 'depense'): { type: TypeCibleReglement; id: number } | null {
  if (ligne.comptable === false || ligne.reglementsDisponibles === false) return null
  if (ligne.facture) return { type: 'Facture', id: ligne.facture.id }
  if (ligne.source === 'VenteProduit') return { type: 'VenteProduit', id: ligne.sourceId }
  if (ligne.source === 'Facture') return { type: 'Facture', id: ligne.sourceId }
  if (ligne.source === 'VenteManuelle' || ligne.source === 'DepenseManuelle') {
    return { type: ligne.source, id: ligne.sourceId }
  }
  return ligne.ecriture ? { type: nature === 'vente' ? 'VenteManuelle' : 'DepenseManuelle', id: ligne.ecriture.id } : null
}
