'use client'

import * as React from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SelectNatif } from '@/components/ui/select-natif'
import { cleArticle, messagesArticle, type ArticleStockCommercial } from '@/lib/commercial/stock-types'
import { contientTexte } from '@/lib/recherche/texte'

/**
 * Prix unitaire hors taxes d'un article du stock, dont le prix est TTC. Exact :
 * arrondi à quatre décimales, 7 € TTC en faisaient 7,01 sur la facture.
 * `fermeSansTaxe` : la ferme ne facture pas de TVA, son prix de vente est le
 * prix à payer. L'exonération d'un client n'y entre pas : il paie le prix hors
 * taxes, qu'il soit choisi avant ou après l'article (revue du 2026-12-27).
 */
export function prixHTDuStock(a: ArticleStockCommercial, fermeSansTaxe: boolean) {
  return a.prixTTC == null ? null : a.prixTTC / (fermeSansTaxe ? 1 : 1 + a.tauxTVA / 100)
}

/** Lot mis de côté pour une commande : ajouté d'office dès que le stock est lu. */
export type LotMisDeCote = { cle: string; quantite: number; produit: string; caisse: string | null }

export function ChoisirStock({ onChoisir, onStocks, preselection, misDeCote, commandeId, dateEffet }: { onChoisir: (a: ArticleStockCommercial, lot?: LotMisDeCote) => void; /** Stocks à la date de la pièce : les lignes déjà ajoutées y relisent leur blocage. */ onStocks?: (articles: ArticleStockCommercial[]) => void; preselection?: string; misDeCote?: LotMisDeCote[]; commandeId?: string; dateEffet?: string }) {
  const [articles, setArticles] = React.useState<ArticleStockCommercial[]>([])
  const [charge, setCharge] = React.useState(true)
  const [erreur, setErreur] = React.useState('')
  const [recherche, setRecherche] = React.useState('')
  const [choix, setChoix] = React.useState('')
  const [version, setVersion] = React.useState(0)
  const id = React.useId()
  const callback = React.useRef(onChoisir); callback.current = onChoisir
  const lus = React.useRef(onStocks); lus.current = onStocks
  const preselectionFaite = React.useRef(false)
  const enAttente = React.useRef(misDeCote ?? [])
  React.useEffect(() => {
    const controller = new AbortController()
    setCharge(true); setErreur(''); setArticles([])
    const q = new URLSearchParams({ ...(dateEffet && { date: dateEffet }), ...(commandeId && { commande: commandeId }) })
    fetch('/api/comptabilite/documents/stock' + (q.size ? `?${q}` : ''), { signal: controller.signal })
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Stocks indisponibles'); return j.data as ArticleStockCommercial[] })
      .then((liste) => {
        setArticles(liste)
        lus.current?.(liste)
        // Le produit choisi le reste quand la date change, avec ce qu'il y a à en dire.
        setChoix((c) => (liste.some((a) => cleArticle(a) === c) ? c : ''))
        const a = liste.find((a) => cleArticle(a) === preselection)
        if (a && !preselectionFaite.current) {
          preselectionFaite.current = true
          setChoix(cleArticle(a))
          // Bloqué, il est montré avec son motif, sans prendre de ligne (FB-7WSA29).
          if (!a.blocageDar) callback.current(a)
        }
        const trouves = enAttente.current.flatMap((lot) => { const article = liste.find((x) => cleArticle(x) === lot.cle); return article ? [{ article, lot }] : [] })
        // Pas encore récolté à cette date : le lot attend qu'on la corrige.
        enAttente.current = enAttente.current.filter((lot) => !trouves.some((t) => t.lot === lot))
        for (const { article, lot } of trouves) callback.current(article, lot)
      })
      // Stocks illisibles à cette date : le blocage lu à l'ancienne date ne vaut plus, le serveur tranchera.
      .catch((e) => { if (!controller.signal.aborted) { setErreur(e.message); lus.current?.([]) } })
      .finally(() => { if (!controller.signal.aborted) setCharge(false) })
    return () => controller.abort()
  }, [version, preselection, dateEffet, commandeId])
  // La date se cherche comme elle s'affiche, et le numéro du lot comme il est étiqueté.
  const visibles = articles.filter((a) => contientTexte(`${a.nom} ${a.categorie} ${a.dateLot ? a.dateLot.split('-').reverse().join('/') : ''} ${a.numLot ?? ''}`, recherche))
  const selection = articles.find((a) => cleArticle(a) === choix)
  return <div className="space-y-3 rounded-lg border border-green-200 bg-green-50/50 p-3">
    <p className="font-medium">Ajouter depuis mes stocks</p>
    <div className="grid gap-3 sm:grid-cols-2">
      <div><Label htmlFor={`${id}-recherche`}>Rechercher un produit ou un lot</Label><Input id={`${id}-recherche`} value={recherche} onChange={(e) => { setRecherche(e.target.value); setChoix('') }} placeholder="Carotte, œufs, miel…" /></div>
      <div><Label htmlFor={`${id}-stock`}>Produit disponible</Label><SelectNatif id={`${id}-stock`} value={choix} disabled={charge} onChange={(e) => setChoix(e.target.value)}>
        <option value="">{charge ? 'Chargement des stocks…' : visibles.length ? 'Choisir un produit' : 'Aucun stock correspondant'}</option>
        {[...new Set(visibles.map((a) => a.categorie))].map((categorie) => <optgroup key={categorie} label={categorie}>{visibles.filter((a) => a.categorie === categorie).map((a) => <option key={cleArticle(a)} value={cleArticle(a)}>{a.nom}{a.dateLot ? ` · ${a.dateLot.split('-').reverse().join('/')}` : ''} · {a.disponible == null ? 'stock non limité' : `${a.disponible.toLocaleString('fr-FR')} ${a.unite}`}{a.blocageDar ? ' · bloqué' : ''}</option>)}</optgroup>)}
      </SelectNatif></div>
    </div>
    <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={!selection || !!selection.blocageDar || charge} onClick={() => { if (selection) onChoisir(selection) }}>Ajouter ce produit</Button><Button type="button" variant="ghost" disabled={charge} onClick={() => setVersion((v) => v + 1)}>Actualiser les stocks</Button></div>
    <p className="text-xs text-muted-foreground">La désignation, l’unité et le prix connu sont repris. Ajustez la quantité et le prix HT avant d’enregistrer.</p>
    {selection?.blocageDar && <p className="text-sm font-medium text-red-700">Ce produit est bloqué : il ne peut pas être ajouté.</p>}
    {selection && messagesArticle(selection).map((message) => <p key={message} role="alert" className="text-sm text-amber-800">{message}</p>)}
    {erreur && <p role="alert" className="text-sm text-red-700">{erreur}</p>}
  </div>
}
