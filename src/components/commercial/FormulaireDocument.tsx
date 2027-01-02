'use client'

import * as React from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ChampDecimal } from '@/components/ui/champ-decimal'
import { lireNombreSaisi } from '@/lib/saisie/nombre'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { SelectNatif } from '@/components/ui/select-natif'
import { calculerDocument, contenuDocumentSchema, factureSansTaxe, type ContenuDocument } from '@/lib/commercial/regles'
import { aujourdhuiPiece, dateIsoFacture } from '@/lib/facture-regles'
import { optionsClients, type FicheAChoisir } from '@/lib/comptabilite/rattachement-client'
import { ChoisirStock, prixHTDuStock, type LotMisDeCote } from './ChoisirStock'
import { deviseCouranteExploitation } from '@/lib/comptabilite/devise-reglement'
import { blocageDeLigne, cleArticle, type ArticleStockCommercial, type TypeStockCommercial } from '@/lib/commercial/stock-types'
import { mentionPrixUnitaireTTC, prixDansUnChamp } from '@/lib/comptabilite/prix-unitaire'
import { libelleUniteQuantite, type UniteQuantite } from '@/lib/recolte/projection'
import type { CommandeVue } from '@/lib/commandes/service'
import { copieDeCommande, type DocumentVue } from './DocumentsCommerciaux'
import type { EmetteurSnapshot } from '@/lib/facture-utils'

interface ClientVue extends FicheAChoisir { exonererTVA: boolean }
const nouvelleLigne = () => ({ cle: crypto.randomUUID(), description: '', quantite: '1', unite: 'kg', prixUnitaire: '', tauxTVA: '5.5', articleStockType: null as TypeStockCommercial | null, articleStockId: null as string | null, articleNom: undefined as string | undefined, caisse: null as string | null, prixExact: null as number | null })
/** Prix repris (stock, brouillon rouvert) : l'exact part à l'enregistrement tant que le champ, à quatre décimales, n'est pas retouché. */
const prixRepris = (prix: number | null) => ({ prixUnitaire: prix == null ? '' : String(prixDansUnChamp(prix)), prixExact: prix })

export function FormulaireDocument({ type, initial, commande, copie, preselection, onSauver, onFermer }: {
  /** Commande à livrer (#14) : son client, son jour et ses produits préremplissent le bon. */
  commande?: CommandeVue; preselection?: string; type: 'devis' | 'livraison'; initial?: DocumentVue; copie?: boolean;
  onSauver: (contenu: ContenuDocument) => Promise<void>; onFermer: () => void;
}) {
  const [clients, setClients] = React.useState<ClientVue[]>([])
  // Établi sans TVA, le document garde 0 % sur ses lignes : repris tel quel quand
  // la vente devient taxable, il repartait sans TVA (revue du 2026-12-28).
  const sansTvaALOrigine = !!initial && (initial.clientExonere || factureSansTaxe((initial.emetteurSnapshot as unknown as EmetteurSnapshot | null)?.regimeTva))
  const [regime, setRegime] = React.useState<string | null>(null)
  const [devise, setDevise] = React.useState('EUR')
  const [charge, setCharge] = React.useState(true)
  const [erreur, setErreur] = React.useState('')
  const [clientId, setClientId] = React.useState(String((initial ?? commande)?.clientId || ''))
  const [adresseLivraison, setAdresseLivraison] = React.useState(initial?.adresseLivraison || '')
  const [lignes, setLignes] = React.useState(() => initial?.lignes.map((l) => ({ cle: crypto.randomUUID(), description: l.description, quantite: String(l.quantite), unite: l.unite, ...prixRepris(l.prixUnitaire), tauxTVA: sansTvaALOrigine && !l.tauxTVA ? '' : String(l.tauxTVA), articleStockType: l.articleStockType as TypeStockCommercial | null, articleStockId: l.articleStockId, articleNom: undefined as string | undefined, caisse: l.caisse })) || commande?.suivi.filter((p) => p.aPreparer > 0).map((p) => ({ ...nouvelleLigne(), description: p.produit, quantite: String(p.aPreparer), unite: libelleUniteQuantite(p.unite, 1) })) || [nouvelleLigne()])
  /** Lots mis de côté sur la feuille de préparation : ils prennent leur place dès que le stock est lu. */
  const misDeCote = React.useMemo(() => commande?.lots.flatMap((l) => {
    const produit = commande.suivi.find((p) => p.especeId === l.especeId && p.unite === l.unite)?.produit
    // Déjà sur un autre bon : le reprendre ici sortirait deux fois le même lot.
    return produit && l.aPorter > 0 ? [{ cle: cleArticle({ type: 'recolte', id: String(l.recolteId) }), quantite: l.aPorter, produit, caisse: l.caisse }] : []
  }), [commande])
  // Bon né d'une commande (#14) : ses lignes attendent leur lot.
  const deCommande = type === 'livraison' && (!!commande || (copie ? copieDeCommande(initial) : !!initial?.commandeClient))
  // Le bon livre la commande de son client : l'établir à un autre nom soldait la mauvaise (revue du 2026-12-27).
  const clientCommande = deCommande ? (commande ?? initial?.commandeClient)?.clientId ?? null : null
  // Fiche désactivée après la commande : absente de la liste, sans un mot.
  const clientDesactive = !charge && !erreur && clientCommande && !clients.some((c) => c.id === clientCommande) ? (commande ?? initial?.commandeClient)?.clientNom ?? null : null
  const [stocks, setStocks] = React.useState<ArticleStockCommercial[]>([])
  const verrou = React.useRef(false)
  const [sauve, setSauve] = React.useState(false)
  // Jour de Paris, celui que le serveur compare aux pièces (D312). Une pièce est
  // rangée à midi UTC : lue à l'heure de Wallis-et-Futuna, elle serait du lendemain.
  const today = aujourdhuiPiece()
  const jourPiece = (d: string | null | undefined, defaut: string) => (d ? dateIsoFacture(d) : defaut)
  const [dateBrouillon, setDateBrouillon] = React.useState(copie ? today : jourPiece(initial?.date, today))
  const [dateLivraison, setDateLivraison] = React.useState(copie ? '' : jourPiece(initial?.dateLivraison, commande ? (commande.dateLivraison < today ? today : commande.dateLivraison) : ''))
  // Trente jours après « aujourd'hui à Paris », en jours civils.
  const dans30jours = new Date(Date.parse(`${today}T00:00:00Z`) + 30 * 86_400_000).toISOString().slice(0, 10)
  const fermeSansTaxe = factureSansTaxe(regime)
  const sansTaxe = fermeSansTaxe || !!clients.find((c) => c.id === Number(clientId))?.exonererTVA
  const tauxAChoisir = lignes.some((l) => l.tauxTVA === '')
  // D402 — même lecture que les autres formulaires (« 2,50 », « 1 200,5 »).
  const nombre = (s: string) => lireNombreSaisi(s) ?? NaN
  const totaux = calculerDocument(lignes.map((l) => ({ ...l, quantite: nombre(l.quantite), prixUnitaire: l.prixExact ?? nombre(l.prixUnitaire), tauxTVA: (nombre(l.tauxTVA) || 0) as 5.5 })), sansTaxe, devise)
  /** « soit 7,00 € TTC » sous un prix repris du stock. */
  const mentionTTC = (l: (typeof lignes)[number]) => sansTaxe || l.prixExact == null ? null : mentionPrixUnitaireTTC({ prixUnitaire: l.prixExact, tauxTVA: nombre(l.tauxTVA) }, devise)
  const argent = (n: number) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: devise }).format(Number.isFinite(n) ? n : 0)

  React.useEffect(() => {
    let actif = true
    Promise.all(['/api/comptabilite/clients?actif=true', '/api/exploitation'].map(async (url) => {
      const r = await fetch(url); const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Données indisponibles'); return j.data
    })).then(([fiches, exploitation]) => {
      if (actif) { setClients(fiches); setRegime(exploitation?.regimeTva); setDevise(deviseCouranteExploitation(exploitation)) }
    }).catch((e) => { if (actif) setErreur(e.message) }).finally(() => { if (actif) setCharge(false) })
    return () => { actif = false }
  }, [])

  function changerLigne(cle: string, champ: string, valeur: string) {
    setLignes((ls) => ls.map((l) => l.cle === cle ? { ...l, [champ]: valeur, ...(champ === 'prixUnitaire' ? { prixExact: null } : {}) } : l))
  }

  function ajouterStock(a: ArticleStockCommercial, lot?: LotMisDeCote) {
    const ligne = { ...nouvelleLigne(), description: a.nom, unite: a.unite, ...prixRepris(prixHTDuStock(a, fermeSansTaxe)), tauxTVA: String(a.tauxTVA), articleStockType: a.type, articleStockId: a.id, articleNom: a.nom, caisse: lot?.caisse ?? null }
    const reponds = (l: { description: string }) => (lot ? l.description === lot.produit : a.nom === l.description || a.nom.startsWith(`${l.description} · `))
    // Plusieurs lots mis de côté arrivent ensemble : chacun part des lignes laissées par le précédent.
    setLignes((ls) => {
      // Le lot prend la place de la ligne de la commande : ajouté à côté, le
      // produit était facturé deux fois. Un lot trop petit laisse le reste à relier.
      const visee = deCommande ? ls.find((l) => !l.articleStockId && [a.unite, libelleUniteQuantite(a.unite as UniteQuantite, 1)].includes(l.unite) && l.description && reponds(l)) : undefined
      // Mis de côté pour un produit déjà servi : rien à ajouter au bon.
      if (!visee && lot) return ls
      if (!visee) return ls.length === 1 && !ls[0].description && !ls[0].articleStockId ? [ligne] : [...ls, ligne]
      const demande = nombre(visee.quantite)
      const pris = Math.min(demande, a.disponible ?? Infinity, lot?.quantite ?? Infinity)
      const reste = Math.round((demande - pris) * 1000) / 1000
      const liee = { ...ligne, quantite: Number.isFinite(pris) ? String(pris) : visee.quantite, ...(visee.prixUnitaire ? { prixUnitaire: visee.prixUnitaire, prixExact: visee.prixExact } : {}) }
      return ls.flatMap((l) => l.cle !== visee.cle ? [l] : reste > 0 ? [liee, { ...l, cle: crypto.randomUUID(), quantite: String(reste) }] : [liee])
    })
  }

  async function soumettre(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (verrou.current) return
    const bloquee = lignes.findIndex((l) => blocageDeLigne(l, stocks))
    if (bloquee >= 0) { setErreur(`Ligne ${bloquee + 1} : ce produit est bloqué à la date de la livraison. Retirez-la du document.`); return }
    const f = new FormData(event.currentTarget)
    const texte = (k: string) => String(f.get(k) || '').trim()
    const contenu = {
      type, clientId: Number(texte('clientId')), date: texte('date'), dateValidite: type === 'devis' ? texte('dateValidite') : null,
      dateLivraison: texte('dateLivraison') || null, objet: texte('objet'), notes: texte('notes'), adresseLivraison: texte('adresseLivraison'),
      categorieOperation: texte('categorieOperation') || 'biens',
      lignes: lignes.map((l) => ({ description: texte(`${l.cle}-description`), quantite: nombre(texte(`${l.cle}-quantite`)), unite: texte(`${l.cle}-unite`),
        articleStockType: l.articleStockType as TypeStockCommercial | null, articleStockId: l.articleStockId, articleNom: l.articleNom, caisse: l.caisse, prixUnitaire: l.prixExact ?? nombre(texte(`${l.cle}-prixUnitaire`)), tauxTVA: nombre(texte(`${l.cle}-tauxTVA`)) })),
    }
    const parsed = contenuDocumentSchema.safeParse(contenu)
    if (!parsed.success) { setErreur(parsed.error.issues[0]?.message || 'Vérifiez la saisie'); return }
    verrou.current = true; setSauve(true); setErreur('')
    try { await onSauver(parsed.data) }
    catch (e) { setErreur(e instanceof Error ? e.message : 'Enregistrement impossible') }
    finally { verrou.current = false; setSauve(false) }
  }

  return <form onSubmit={soumettre} className="space-y-5 rounded-xl border bg-white p-4 md:p-6">
    <h3 className="text-lg font-semibold">{initial && !copie ? 'Modifier le brouillon' : type === 'devis' ? 'Nouveau devis' : 'Nouveau bon de livraison'}</h3>
    <p className="text-sm text-muted-foreground">Enregistrez un brouillon, vérifiez son PDF puis émettez-le pour lui attribuer un numéro. Les prix sont saisis hors taxes.</p>
    <div className="grid gap-4 sm:grid-cols-2">
      <div><Label htmlFor="doc-client">Fiche client *</Label><SelectNatif id="doc-client" name="clientId" required value={clientId} onChange={(e) => {
        // D'un client à l'autre, l'adresse du premier ne suit pas : vide, celle de la fiche est reprise.
        if (clientId) setAdresseLivraison('')
        setClientId(e.target.value)
      }}><option value="">Choisir un client</option>{optionsClients(clients).filter(({ client: c }) => !clientCommande || c.id === clientCommande).map(({ client: c, label }) => <option key={c.id} value={c.id}>{label}</option>)}</SelectNatif>{clientCommande ? <p className="text-sm text-muted-foreground">Ce bon livre une commande : il reste au nom de son client.</p> : null}{clientDesactive ? <p role="alert" className="text-sm text-amber-800">La fiche client de {clientDesactive} est désactivée. Réactivez-la depuis « Gérer les fiches clients » pour établir ce bon.</p> : null}<Link href="/comptabilite/clients" className="text-sm text-primary underline">Gérer les fiches clients</Link></div>
      <div><Label htmlFor="doc-objet">Objet *</Label><Input id="doc-objet" name="objet" required maxLength={500} defaultValue={initial?.objet || ''} placeholder="Légumes pour le restaurant" /></div>
      <div><Label htmlFor="doc-date">Date du brouillon *</Label><Input id="doc-date" name="date" type="date" required value={dateBrouillon} onChange={e => setDateBrouillon(e.target.value)} /></div>
      {type === 'devis' && <div><Label htmlFor="doc-validite">Valable jusqu’au *</Label><Input id="doc-validite" name="dateValidite" type="date" required defaultValue={copie ? dans30jours : jourPiece(initial?.dateValidite, dans30jours)} /></div>}
      <div><Label htmlFor="doc-livraison">Livraison prévue le</Label><Input id="doc-livraison" name="dateLivraison" type="date" value={dateLivraison} onChange={e => setDateLivraison(e.target.value)} /></div>
      <div><Label htmlFor="doc-categorie">Nature de l’opération</Label><SelectNatif id="doc-categorie" name="categorieOperation" defaultValue={type === 'livraison' ? 'biens' : initial?.categorieOperation || 'biens'} disabled={type === 'livraison'}><option value="biens">Livraison de biens</option><option value="services">Prestation de services</option><option value="mixte">Biens et services</option></SelectNatif></div>
    </div>
    <div><Label htmlFor="doc-adresse">Adresse de livraison</Label><Textarea id="doc-adresse" name="adresseLivraison" maxLength={500} value={adresseLivraison} onChange={(e) => setAdresseLivraison(e.target.value)} placeholder="Laisser vide pour reprendre l’adresse de la fiche client" /></div>
    {sansTaxe && <p className="rounded-md bg-amber-50 p-3 text-sm">TVA à 0 % : régime de l’exploitation ou exonération de la fiche client. Les prix HT saisis restent les prix à payer.</p>}
    {!charge && !sansTaxe && tauxAChoisir && <p role="note" className="rounded-md bg-amber-50 p-3 text-sm">Ce document avait été établi sans TVA. Vos ventes y sont maintenant soumises : choisissez le taux de chaque ligne, il s’ajoute à vos prix hors taxes.</p>}
    {!charge && <ChoisirStock dateEffet={dateLivraison || dateBrouillon} onChoisir={ajouterStock} onStocks={setStocks} preselection={preselection} misDeCote={misDeCote} commandeId={commande?.id ?? initial?.commandeClient?.id} />}
    <p className="text-sm text-muted-foreground">{type === 'devis' ? 'Les quantités restent disponibles jusqu’à la livraison ou la facturation directe du devis.' : 'Les produits liés au stock seront déduits lorsque vous confirmerez la livraison.'} Les lignes libres restent possibles pour les prestations et produits sans stock suivi.</p>
    <div className="space-y-3">{lignes.map((l, index) => <fieldset key={l.cle} className="grid gap-3 rounded-lg border bg-slate-50 p-3 sm:grid-cols-6">
      <legend className="px-1 text-sm font-medium">Ligne {index + 1}{l.articleStockId ? ' · Liée au stock' : ' · Ligne libre'}{l.caisse && ` · Caisse ${l.caisse}`}</legend>
      <div className="sm:col-span-6"><Label htmlFor={`${l.cle}-description`}>Désignation *</Label><Input id={`${l.cle}-description`} name={`${l.cle}-description`} required maxLength={500} value={l.description} onChange={(e) => changerLigne(l.cle, 'description', e.target.value)} /></div>
      <div><Label htmlFor={`${l.cle}-quantite`}>Quantité *</Label><ChampDecimal id={`${l.cle}-quantite`} name={`${l.cle}-quantite`} required value={l.quantite} onValeur={(v) => changerLigne(l.cle, 'quantite', v)} /></div>
      <div><Label htmlFor={`${l.cle}-unite`}>Unité *</Label><Input id={`${l.cle}-unite`} name={`${l.cle}-unite`} required readOnly={!!l.articleStockId} maxLength={20} value={l.unite} onChange={(e) => changerLigne(l.cle, 'unite', e.target.value)} /></div>
      <div className="sm:col-span-2"><Label htmlFor={`${l.cle}-prixUnitaire`}>Prix unitaire HT *</Label><ChampDecimal id={`${l.cle}-prixUnitaire`} name={`${l.cle}-prixUnitaire`} required value={l.prixUnitaire} onValeur={(v) => changerLigne(l.cle, 'prixUnitaire', v)} aria-describedby={mentionTTC(l) ? `${l.cle}-prix-ttc` : undefined} />{mentionTTC(l) && <p id={`${l.cle}-prix-ttc`} className="mt-1 text-xs text-muted-foreground">{mentionTTC(l)}</p>}</div>
      <div><Label htmlFor={`${l.cle}-tauxTVA`}>TVA</Label><SelectNatif id={`${l.cle}-tauxTVA`} name={`${l.cle}-tauxTVA`} required value={sansTaxe ? '0' : l.tauxTVA} onChange={(e) => changerLigne(l.cle, 'tauxTVA', e.target.value)}>{!sansTaxe && l.tauxTVA === '' && <option value="">Choisir un taux</option>}{[0, 2.1, 5.5, 10, 20].map((t) => <option key={t} value={t}>{t.toLocaleString('fr-FR')} %</option>)}</SelectNatif></div>
      <div className="flex items-end"><Button type="button" variant="ghost" disabled={lignes.length === 1 && !l.articleStockId} onClick={() => setLignes((ls) => ls.length > 1 ? ls.filter((v) => v.cle !== l.cle) : [nouvelleLigne()])} aria-label={`Retirer la ligne ${index + 1}`}>Retirer</Button></div>
      {blocageDeLigne(l, stocks) && <p role="alert" className="text-sm text-red-700 sm:col-span-6">Produit bloqué, ce document ne peut pas être enregistré avec lui. {blocageDeLigne(l, stocks)}</p>}
      {l.articleStockId && <div className="sm:col-span-6"><Button type="button" variant="ghost" size="sm" onClick={() => setLignes((ls) => ls.map((v) => v.cle === l.cle ? { ...v, articleStockType: null, articleStockId: null, articleNom: undefined, caisse: null } : v))}>Passer en ligne libre (sans sortie de stock)</Button></div>}
      {deCommande && !l.articleStockId && l.description && <p className="text-sm text-amber-800 sm:col-span-6">Cette ligne ne sortira rien de votre stock. Pour la relier, ajoutez ce produit avec « Ajouter depuis mes stocks » : il prendra sa place.</p>}
    </fieldset>)}</div>
    <Button type="button" variant="outline" disabled={lignes.length >= 100} onClick={() => setLignes((ls) => [...ls, nouvelleLigne()])}>Ajouter une ligne</Button>
    <p className="text-right font-medium">HT {argent(totaux.totalHT)} · TVA {argent(totaux.totalTVA)} · TTC {argent(totaux.totalTTC)}</p>
    <div><Label htmlFor="doc-notes">Conditions et notes</Label><Textarea id="doc-notes" name="notes" maxLength={5000} defaultValue={initial?.notes || ''} placeholder="Conditions de livraison et de paiement convenues avec le client…" /></div>
    {erreur && <p role="alert" className="text-sm text-red-700">{erreur}</p>}
    <div className="flex flex-wrap gap-2"><Button type="submit" disabled={charge || sauve}>{sauve ? 'Enregistrement…' : 'Enregistrer le brouillon'}</Button><Button type="button" variant="outline" disabled={sauve} onClick={onFermer}>Fermer</Button></div>
  </form>
}
