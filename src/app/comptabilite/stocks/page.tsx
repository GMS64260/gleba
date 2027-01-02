"use client"

/**
 * Page Stocks unifiés - Vue consolidée de tous les stocks
 */

import * as React from "react"
import { useDevise } from "@/hooks/use-devise"
import { formatMontantDevise, formatNombre } from "@/lib/format-utils"
import { MODULE_COMPTA_LABELS, type ModuleCompta } from "@/lib/comptabilite/modules"
import Link from "next/link"
import { ArrowLeft, Package, RefreshCw, AlertTriangle, Sprout, TreeDeciduous, Bird, Filter } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Badge } from "@/components/ui/badge"
import { useToast } from "@/hooks/use-toast"
import { updateDashboardSearchParams } from "@/lib/dashboard-navigation"
import { computeStocksTotaux } from "@/lib/stocks/agregation"

interface StockItem {
  id: string
  module: string
  categorie: string
  nom: string
  stock: number
  unite: string
  stockMin: number | null
  alerteBas: boolean
  valeur: number | null
  /** Méthode de la valeur (récoltes en stock, cultures en cours), cf. `valorisation.ts`. */
  valeurMethode?: string | null
}

const MODULE_ICONS: Record<string, React.ReactNode> = {
  potager: <Sprout className="h-4 w-4 text-green-600" />,
  verger: <TreeDeciduous className="h-4 w-4 text-lime-600" />,
  elevage: <Bird className="h-4 w-4 text-amber-600" />,
}

const libelleModule = (m: string) => MODULE_COMPTA_LABELS[m as ModuleCompta] ?? m
// Au gramme près : une somme de pesées s'affichait « 20.200000000000003 kg ».
const formatQuantite = (n: number) => formatNombre(n, 3)

// Pastilles de la tuile « Répartition », dans l'ordre et avec les libellés du filtre.
const REPARTITION = [
  { cle: "potager", lettre: "M", libelle: "Maraîchage", couleur: "text-green-600" },
  { cle: "verger", lettre: "V", libelle: "Verger", couleur: "text-lime-600" },
  { cle: "elevage", lettre: "E", libelle: "Élevage", couleur: "text-amber-600" },
  { cle: "autre", lettre: "A", libelle: "Autres stocks", couleur: "text-slate-600" },
] as const

interface StocksStats {
  totalItems: number
  alertes: number
  valeurTotale: number
  valeurParModule?: Record<string, number>
  parModule: Record<string, number>
}

interface Reconciliation {
  annee: number
  aDesRecoltes: boolean
  /** Part en kilos seulement ; afficher les champs `*Texte`, ventilés par unité. */
  totalRecoltesAnnee: number
  totalRecoltesAnneeTexte: string
  parStatut: Record<string, number>
  parStatutTexte: Record<string, string>
}

const CATEGORIE_RECOLTES = 'Récoltes en stock'
const STATUTS_RECOLTE: Record<string, string> = { en_stock: 'En stock', vendu: 'Vendu', livre: 'Livré', consomme: 'Consommé', perte: 'Perdu' }

export default function StocksPage() {
  const devise = useDevise()
  const formatMontant = (value: number) => devise === null ? "—" : formatMontantDevise(value, devise)
  const { toast } = useToast()
  const [isLoading, setIsLoading] = React.useState(true)
  const [stocks, setStocks] = React.useState<StockItem[]>([])
  const [alertes, setAlertes] = React.useState<StockItem[]>([])
  const [stats, setStats] = React.useState<StocksStats | null>(null)
  const [reconciliation, setReconciliation] = React.useState<Reconciliation | null>(null)
  const [selectedModule, setSelectedModule] = React.useState<string>("all")
  const [alertesSeulement, setAlertesSeulement] = React.useState(false)
  // Lecture refusée ou coupée : à distinguer d'une liste vide.
  const [illisible, setIllisible] = React.useState(false)

  React.useEffect(() => {
    const lire = () => setAlertesSeulement(new URLSearchParams(window.location.search).get('alerte') === 'bas')
    lire(); window.addEventListener('popstate', lire)
    return () => window.removeEventListener('popstate', lire)
  }, [])

  React.useEffect(() => {
    if (!isLoading && window.location.hash === '#stocks-bas') document.getElementById('stocks-bas')?.scrollIntoView({ block: 'start' })
  }, [isLoading])

  const fetchData = React.useCallback(async () => {
    setIsLoading(true)
    try {
      const response = await fetch('/api/comptabilite/stocks')
      if (!response.ok) throw new Error('Stocks illisibles')
      const result = await response.json()
      setStocks(result.data)
      setAlertes(result.alertes)
      setStats(result.stats)
      setReconciliation(result.reconciliationPotager ?? null)
      setIllisible(false)
    } catch {
      setStocks([]); setAlertes([]); setStats(null); setReconciliation(null)
      setIllisible(true)
      toast({ variant: "destructive", title: "Erreur", description: "Impossible de charger les données" })
    } finally {
      setIsLoading(false)
    }
  }, [toast])

  React.useEffect(() => { fetchData() }, [fetchData])

  const filteredStocks = stocks.filter(s =>
    (selectedModule === 'all' || s.module === selectedModule) && (!alertesSeulement || s.alerteBas))
  const alertesAffichees = alertes.filter(s => selectedModule === 'all' || s.module === selectedModule)

  // Grouper par categorie
  const stocksByCategory = React.useMemo(() => {
    const grouped: Record<string, StockItem[]> = {}
    filteredStocks.forEach(s => {
      if (!grouped[s.categorie]) grouped[s.categorie] = []
      grouped[s.categorie].push(s)
    })
    return grouped
  }, [filteredStocks])

  // DEV1 Ticket 5 (audit QA 2026-05-14) : "Total articles 7" ≠ somme des
  // catégories listées quand un filtre `selectedModule` est actif. Les
  // stats serveur sont globales — on recalcule à partir des stocks filtrés
  // pour garder le compteur cohérent avec ce que l'utilisateur voit.
  // D389 : la répartition et le détail de la valeur suivent les mêmes lignes,
  // « Autres stocks » compris (leur somme égale « Total articles »).
  const filteredStats = React.useMemo(() => {
    const valeurTotale = filteredStocks.reduce((s, item) => s + (item.valeur || 0), 0)
    const alertesFiltered = filteredStocks.filter((s) => s.alerteBas)
    const totaux = computeStocksTotaux(filteredStocks)
    return {
      totalItems: filteredStocks.length,
      alertes: alertesFiltered.length,
      valeurTotale,
      valeurParModule: totaux.valeurParModule,
      parModule: totaux.itemsParModule,
    }
  }, [filteredStocks])

  return (
    <div className="min-h-screen bg-slate-50 aurora-bg-subtle">
      <div className="fixed inset-0 dot-grid opacity-40 pointer-events-none" aria-hidden="true" />
      <header className="border-b bg-white/80 backdrop-blur-sm sticky top-0 z-50">
        <div className="container mx-auto px-4 py-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-4">
            <Link href="/comptabilite"><Button variant="ghost" size="sm"><ArrowLeft className="h-4 w-4 mr-2" />Comptabilité</Button></Link>
            <div className="flex items-center gap-2">
              <Package className="h-6 w-6 text-violet-600" />
              <h1 className="text-xl font-bold">Stocks Unifiés</h1>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Select value={selectedModule} onValueChange={setSelectedModule}>
              <SelectTrigger className="w-[130px]">
                <Filter className="h-4 w-4 mr-2" />
                <SelectValue placeholder="Tous" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tous les modules</SelectItem>
                <SelectItem value="potager">Maraîchage</SelectItem>
                <SelectItem value="verger">Verger</SelectItem>
                <SelectItem value="elevage">Élevage</SelectItem>
                <SelectItem value="autre">Autres stocks</SelectItem>
              </SelectContent>
            </Select>
            <Button asChild variant="outline" size="sm"><Link href="/comptabilite/inventaires">Inventaires</Link></Button>
            <Button variant="outline" size="sm" onClick={fetchData} aria-label="Actualiser" title="Actualiser"><RefreshCw className="h-4 w-4" /></Button>
          </div>
        </div>
      </header>

      <div className="container mx-auto px-4 py-6">
        <label className="mb-4 flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={alertesSeulement} onChange={(e) => {
          const actif = e.target.checked; setAlertesSeulement(actif)
          const q = new URLSearchParams(window.location.search)
          if (actif) q.set('alerte', 'bas'); else q.delete('alerte')
          updateDashboardSearchParams(q, 'replace')
        }} />Uniquement les stocks bas</label>
        {/* Stats */}
        {stats && (
          <div className="grid grid-cols-2 gap-3 md:gap-4 max-md:[&>*>*]:px-3 max-md:[&>*>*:first-child]:pt-3 max-md:[&>*>*:last-child]:pb-3 max-md:[&_.text-2xl]:text-xl md:grid-cols-4 mb-6">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm text-muted-foreground">
                  Total articles{selectedModule && selectedModule !== "all" ? ` (${libelleModule(selectedModule)})` : ""}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold">{filteredStats.totalItems}</p>
                {selectedModule && selectedModule !== "all" && (
                  <p className="text-[10px] text-muted-foreground">sur {stats.totalItems} au total</p>
                )}
              </CardContent>
            </Card>
            <Card className={filteredStats.alertes > 0 ? "border-orange-200 bg-orange-50" : ""}>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm text-muted-foreground flex items-center gap-2">
                  {filteredStats.alertes > 0 && <AlertTriangle className="h-4 w-4 text-orange-500" />}
                  Alertes stock bas
                </CardTitle>
              </CardHeader>
              <CardContent><p className={`text-2xl font-bold ${filteredStats.alertes > 0 ? 'text-orange-600' : ''}`}>{filteredStats.alertes}</p></CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Valeur estimée</CardTitle></CardHeader>
              <CardContent>
                <p className="text-2xl font-bold text-violet-600">{formatMontant(filteredStats.valeurTotale)}</p>
                {/* BUG #7 : breakdown par module en sous-titre (toujours visible
                    plutôt qu'un tooltip qui demande un hover). */}
                <p className="text-[10px] text-muted-foreground mt-1">
                  M {formatMontant(filteredStats.valeurParModule.potager)} ·
                  V {formatMontant(filteredStats.valeurParModule.verger)} ·
                  E {formatMontant(filteredStats.valeurParModule.elevage)}{filteredStats.valeurParModule.autre != null && <> · Autres {formatMontant(filteredStats.valeurParModule.autre)}</>}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Répartition</CardTitle></CardHeader>
              <CardContent>
                <div className="flex flex-wrap gap-x-2 text-sm">
                  {REPARTITION.map(({ cle, lettre, libelle, couleur }) => {
                    const nombre = filteredStats.parModule[cle]
                    if (cle === "autre" && !nombre) return null
                    return (
                      <span key={cle} className={`${couleur} whitespace-nowrap`} title={libelle}>
                        {nombre ?? 0} {lettre}
                      </span>
                    )
                  })}
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Alertes */}
        {alertesAffichees.length > 0 && (
          <Card id="stocks-bas" className="mb-6 scroll-mt-28 border-orange-200 bg-orange-50">
            <CardHeader>
              <CardTitle className="text-orange-700 flex items-center gap-2">
                <AlertTriangle className="h-5 w-5" />
                Stocks bas ({alertesAffichees.length})
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid gap-2 md:grid-cols-2 lg:grid-cols-3">
                {alertesAffichees.map(a => (
                  <div key={a.id} className="flex items-center justify-between bg-white rounded-lg p-3 shadow-sm">
                    <div className="flex items-center gap-2">
                      {MODULE_ICONS[a.module]}
                      <div>
                        <p className="font-medium text-sm">{a.nom}</p>
                        <p className="text-xs text-muted-foreground">{a.categorie}</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="font-bold text-orange-600">{formatQuantite(a.stock)} {a.unite}</p>
                      <p className="text-xs text-muted-foreground">min : {a.stockMin === null ? '-' : formatQuantite(a.stockMin)}</p>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {/* Bug cmp8sqkh2 (Marc 2026-05-16) — Conciliation Récoltes potager
            pour expliquer l'écart entre dashboard et stocks (90 kg récoltés
            ≠ 85 kg en stock = 5 kg vendus/donnés). */}
        {reconciliation && reconciliation.aDesRecoltes && (selectedModule === 'all' || selectedModule === 'potager') && !alertesSeulement && (
          <Card className="mb-6 border-violet-200 bg-violet-50/50">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">
                Conciliation récoltes potager {reconciliation.annee}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid gap-3 grid-cols-2 md:grid-cols-4 text-sm">
                <div>
                  <p className="text-xs text-muted-foreground">Total récolté</p>
                  <p className="font-semibold">{reconciliation.totalRecoltesAnneeTexte}</p>
                </div>
                {Object.entries(reconciliation.parStatutTexte).map(([statut, texte]) => (
                  <div key={statut}>
                    <p className="text-xs text-muted-foreground first-letter:uppercase">{STATUTS_RECOLTE[statut] ?? statut.replace(/_/g, ' ')}</p>
                    <p className="font-medium">{texte}</p>
                  </div>
                ))}
              </div>
              <p className="text-xs text-violet-700 mt-2">
                Le total récolté du tableau de bord inclut les récoltes en stock,
                vendues, données ou perdues. Ce que la boutique a encore d’une récolte compte en stock, quand elle la vend dans la même unité et en suit le stock.{filteredStocks.some((s) => s.categorie === CATEGORIE_RECOLTES) && <> La table « {CATEGORIE_RECOLTES} »
                ci-dessous ne montre que celles qui sont encore en stock.</>}
              </p>
            </CardContent>
          </Card>
        )}

        {illisible && !isLoading && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">Impossible de charger les stocks. Actualisez la page.</p>
        )}
        {/* Stocks par categorie */}
        {isLoading ? (
          <div className="space-y-4">{[...Array(3)].map((_, i) => <Skeleton key={i} className="h-48 w-full" />)}</div>
        ) : (
          <div className="space-y-6">
            {Object.entries(stocksByCategory).map(([categorie, items]) => (
              <Card key={categorie}>
                <CardHeader>
                  <CardTitle className="text-base">{categorie} ({items.length})</CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Module</TableHead>
                        <TableHead>Article</TableHead>
                        <TableHead className="text-right">Stock</TableHead>
                        <TableHead className="text-right">Min</TableHead>
                        <TableHead className="text-right">Valeur</TableHead>
                        <TableHead>Statut</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {items.map(item => (
                        <TableRow key={item.id} className={item.alerteBas ? "bg-orange-50" : ""}>
                          <TableCell>
                            <div className="flex items-center gap-1">
                              {MODULE_ICONS[item.module]}
                              <span className="text-sm">{libelleModule(item.module)}</span>
                            </div>
                          </TableCell>
                          <TableCell className="font-medium">{item.nom}</TableCell>
                          <TableCell className="text-right font-bold">
                            {formatQuantite(item.stock)} {item.unite}
                          </TableCell>
                          <TableCell className="text-right text-muted-foreground">
                            {item.stockMin !== null ? `${formatQuantite(item.stockMin)} ${item.unite}` : '-'}
                          </TableCell>
                          <TableCell className="text-right">
                            {item.valeur !== null ? formatMontant(item.valeur) : '-'}
                            {/* Ticket cmvnvaal2 — la méthode est dite, comme sur
                                Récoltes > Stock qui applique la même règle. */}
                            {item.valeurMethode && (
                              <span className="block text-[10px] text-muted-foreground">{item.valeurMethode}</span>
                            )}
                          </TableCell>
                          <TableCell>
                            {item.alerteBas ? (
                              <Badge className="bg-orange-100 text-orange-800">Bas</Badge>
                            ) : item.stockMin === null ? '-' : (
                              <Badge className="bg-green-100 text-green-800">OK</Badge>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            ))}
            {!illisible && Object.keys(stocksByCategory).length === 0 && (
              <Card>
                <CardContent className="py-8 text-center text-muted-foreground">
                  {/* Un filtre sans article n'est pas un stock vide (FB-1SJ7DV). */}
                  {stocks.length === 0 ? "Aucun stock enregistré"
                    : alertesSeulement ? "Aucun article sous le seuil minimum pour ce filtre."
                    : "Aucun article dans ce module."}
                </CardContent>
              </Card>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
