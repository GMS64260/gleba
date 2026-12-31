'use client'

import Link from 'next/link'
import { useDevise } from '@/hooks/use-devise'
import { formatMontantDevise, formatNombre } from '@/lib/format-utils'
import type { Devise } from '@/lib/territoires'
import type { VenteCommercialeVerger } from '@/lib/verger/suivi-commercial-types'

const argent = (montant: number, devise: string) => formatMontantDevise(montant, devise as Devise)

export function QuantiteCommerciale({ vente }: { vente: VenteCommercialeVerger }) {
  return <><span>{formatNombre(vente.quantiteNette, 3)} {vente.unite}</span>
    {vente.quantiteRetournee > 0 && <p className="text-xs text-muted-foreground">{formatNombre(vente.quantiteLivree, 3)} livrés · {formatNombre(vente.quantiteRetournee, 3)} retournés</p>}</>
}

export function MontantCommercial({ vente }: { vente: VenteCommercialeVerger }) {
  if (vente.caisse) return <><span>{argent(vente.revenuTTC ?? 0, vente.devise)}</span>
    {vente.montantAvoirs > 0 && <p className="text-xs text-muted-foreground">Après {argent(vente.montantAvoirs, vente.devise)} remboursés</p>}</>
  if (vente.boutique && vente.devise === '') return <><span>À vérifier</span><p className="text-xs text-amber-800">Devise de la commande inconnue · hors total</p></>
  if (vente.boutique) return <><span>{argent(vente.revenuTTC || vente.montantLivre, vente.devise)}</span>
    {!vente.revenuTTC && vente.montantLivre > 0 && <p className="text-xs text-muted-foreground">Commande à encaisser · hors CA</p>}</>
  if (!vente.facture) return <><span>{argent(vente.montantLivre, vente.devise)}</span><p className="text-xs text-muted-foreground">{vente.quantiteNette > 0 ? 'Livré, à facturer' : 'Livraison retournée'} · hors CA</p></>
  return <><span>{vente.revenuTTC == null ? 'À vérifier' : argent(vente.revenuTTC, vente.devise)}</span>
    {vente.revenuTTC == null && <p className="text-xs text-amber-800">Avoir à ventiler · hors total identifié</p>}
    {vente.facture.statut === 'annulee' && <p className="text-xs text-muted-foreground">Facture annulée</p>}
    {vente.montantAvoirs > 0 && <p className="text-xs text-muted-foreground">Après {argent(vente.montantAvoirs, vente.devise)} d’avoirs</p>}</>
}

export function PiecesCommerciales({ vente }: { vente: VenteCommercialeVerger }) {
  return <div className="space-y-1 text-xs">
    {vente.caisse && <Link className="block text-primary underline" href={vente.caisse.href}>Caisse{vente.caisse.marche ? ` · ${vente.caisse.marche}` : ''} · {vente.caisse.ticket}</Link>}
    {vente.boutique && <Link className="block text-primary underline" href="/boutique?tab=commandes">Commande {vente.boutique.numero}</Link>}
    {vente.documents.map(document => <Link key={document.id} className="block text-primary underline" href={`/comptabilite/factures?tab=livraisons&anneeDocuments=all&document=${document.id}`}>{document.numero}</Link>)}
    {vente.facture && <Link className="block text-primary underline" href={`/comptabilite/factures?id=${vente.facture.id}`}>{vente.facture.numero}</Link>}
  </div>
}

/** Vente directe : son montant net d'avoirs et la devise de sa pièce ou de son écriture. */
export interface VenteDirecte { montant: number; devise?: string | null }

/**
 * Totaux par devise, PUR. Une vente directe porte la devise de sa facture ou de
 * son écriture : 100 € vendus avant le passage de la ferme aux francs ne
 * s'additionnent pas à 1 000 F (revue du 2026-12-31). Sans devise servie
 * (`undefined`), celle de la ferme ; devise inconnue (`null`) : à vérifier.
 */
export function totauxRevenus(direct: readonly VenteDirecte[], commercial: readonly VenteCommercialeVerger[], deviseFerme: string) {
  const montants = new Map<string, number>([[deviseFerme, 0]])
  let aVerifier = 0
  for (const vente of direct) {
    if (vente.devise === null) { aVerifier += 1; continue }
    const devise = vente.devise ?? deviseFerme
    montants.set(devise, (montants.get(devise) ?? 0) + vente.montant)
  }
  for (const vente of commercial) {
    // Devise illisible (`''`) : jamais une ligne de total à part, même à zéro.
    if (vente.revenuTTC == null || !vente.devise) aVerifier += 1
    else montants.set(vente.devise, (montants.get(vente.devise) ?? 0) + vente.revenuTTC)
  }
  return { montants, aVerifier }
}

/** Lignes à afficher : les devises qui portent un montant ; si aucune, zéro dans la devise de la ferme. PUR. */
export function lignesRevenus(montants: ReadonlyMap<string, number>, deviseFerme: string): [string, number][] {
  const lignes = [...montants].filter(([, montant]) => montant !== 0)
  return lignes.length ? lignes : [[deviseFerme, 0]]
}

export function RevenusProductions({ direct, commercial, className }: { direct: readonly VenteDirecte[]; commercial: VenteCommercialeVerger[]; className?: string }) {
  const devise = useDevise()
  if (devise === null) return <div className={className}>—</div>
  const { montants, aVerifier } = totauxRevenus(direct, commercial, devise)
  return <div className={className}>
    {lignesRevenus(montants, devise).map(([devise, montant]) => <p key={devise}>{argent(montant, devise)} {aVerifier ? 'CA identifié' : 'CA'}</p>)}
    {aVerifier > 0 && <p className="text-xs text-amber-800">{aVerifier} vente(s) à vérifier (avoir à ventiler ou devise inconnue)</p>}
  </div>
}
