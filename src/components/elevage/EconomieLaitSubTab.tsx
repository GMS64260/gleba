"use client"

/**
 * Sous-onglet Économie lait & fromage — PROMPT 22.
 *
 * MCA (marge sur coût alimentaire), coût de revient du litre, rendement
 * fromager et coût de revient du kg, marge par type de fromage. Comble le trou
 * de `analyse-couts` (œuf/viande) pour une exploitation laitière.
 */

import * as React from "react"
import { useAnneeSousOnglet } from "@/hooks/use-annee-sous-onglet"
import { Euro, TrendingUp, Milk, FileText, Info } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { formatMontantDevise, formatNombre, symboleDevise } from "@/lib/format-utils"
import { useDevise } from "@/hooks/use-devise"

type Economie = {
  annee: number
  production: {
    litresProduits: number
    litresTransformes: number
    litresVendusCru: number
    litresLivres: number
    litresEcartes: number
    kgFromage: number
  }
  couts: { alimentaire: number; sanitaire: number }
  valorisation: { laitCru: number; laitLivre: number; fromage: number }
  indicateurs: {
    valorisation: number
    coutTotal: number
    marge: number
    mca: number
    mcaPour1000L: number | null
    coutAlimentaireLitre: number | null
    coutRevientLitre: number | null
    prixMoyenLitreValorise: number | null
    rendementFromager: number | null
    litresParKgFromage: number | null
    coutRevientKgFromage: number | null
  }
  fromages: {
    type: string
    volumeLaitL: number
    kg: number
    pieces: number
    rendementKgParL: number | null
    litresParKg: number | null
    ca: number
    prixMoyenKg: number | null
    poidsVenduEstime?: boolean
  }[]
  methode: { partGlobaleLaitiere: number; tetesLaitieres: number; tetesTotales: number; note: string }
  piecesEcartees?: { factureId: number; numero: string | null; type: string; motif: string; typesFromage?: string[] }[]
}

export function EconomieLaitSubTab({ year }: { year?: number } = {}) {
  const devise = useDevise()
  const symbole = devise === null ? "—" : symboleDevise(devise)
  const montant = (v: number | null | undefined, decimales = 0) => v == null || devise === null ? "—" : formatMontantDevise(v, devise, decimales)
  const { annee, setAnnee, annees } = useAnneeSousOnglet(year)
  const [data, setData] = React.useState<Economie | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [erreur, setErreur] = React.useState<string | null>(null)
  const [tentative, setTentative] = React.useState(0)

  React.useEffect(() => {
    setLoading(true)
    setErreur(null)
    let actif = true
    fetch(`/api/elevage/economie-lait?annee=${annee}`)
      .then(async (r) => {
        const corps = await r.json().catch(() => null)
        if (!actif) return
        // Un refus du serveur (pièce non ventilable, devises mêlées…) renvoie
        // { error } : le lire comme un bilan faisait planter tout l’onglet.
        if (!r.ok || !corps?.production || !corps?.indicateurs) {
          setData(null)
          setErreur(typeof corps?.error === "string" ? corps.error : "Le bilan du lait n’a pas pu être chargé.")
          return
        }
        setData(corps)
      })
      .catch(() => {
        if (!actif) return
        setData(null)
        setErreur("Le bilan du lait n’a pas pu être chargé. Vérifiez votre connexion puis réessayez.")
      })
      .finally(() => { if (actif) setLoading(false) })
    return () => { actif = false }
  }, [annee, tentative])

  if (loading) return <div className="text-sm text-slate-500 p-4">Chargement…</div>
  if (erreur) {
    return (
      <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-900">
        <p>{erreur}</p>
        <button type="button" className="mt-2 min-h-11 underline" onClick={() => setTentative((n) => n + 1)}>Réessayer</button>
      </div>
    )
  }
  if (!data) return <div className="text-sm text-slate-500 p-4">Données indisponibles.</div>

  const i = data.indicateurs
  const aucuneDonnee = data.production.litresProduits === 0 && i.valorisation === 0

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Euro className="h-5 w-5 text-emerald-600" />
                Économie lait & fromage {data.annee}
              </CardTitle>
              <CardDescription>
                Marge sur coût alimentaire, coût de revient du litre et du kg de fromage, rendement de transformation.
              </CardDescription>
            </div>
            <select
              aria-label="Année du bilan"
              className="h-9 rounded-md border border-slate-300 px-2 bg-white text-sm"
              value={annee}
              onChange={(e) => setAnnee(parseInt(e.target.value, 10))}
            >
              {annees.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          {aucuneDonnee ? (
            <div className="text-sm text-slate-500 bg-slate-50 p-4 rounded">
              Aucune donnée laitière pour {data.annee}. Saisissez des collectes de lait, des fabrications de fromage et
              leurs ventes pour activer l&apos;analyse économique.
            </div>
          ) : (
            <>
              {data.piecesEcartees && data.piecesEcartees.length > 0 && (
                <div role="status" className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                  <p className="font-medium">
                    {data.piecesEcartees.length > 1
                      ? `${data.piecesEcartees.length} pièces ne sont pas comptées dans les recettes de fromage ou de lait cru`
                      : "Une pièce n’est pas comptée dans les recettes de fromage ou de lait cru"}
                    {data.piecesEcartees.some((piece) => piece.typesFromage?.length) && " (prix moyen au kg non calculé pour les fromages concernés)"}
                  </p>
                  <ul className="mt-1 list-disc pl-5">
                    {data.piecesEcartees.map((piece) => (
                      <li key={piece.factureId}>
                        {piece.type === "avoir" ? "Avoir" : "Facture"} {piece.numero ?? `n° ${piece.factureId}`} : {piece.motif}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {/* Indicateurs clés */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <KpiTile
                  label="MCA (marge / coût alim.)"
                  value={montant(i.mca)}
                  sub={i.mcaPour1000L != null ? `${montant(i.mcaPour1000L)} / 1000 L` : undefined}
                  tone={i.mca >= 0 ? "good" : "bad"}
                  icon={<TrendingUp className="h-3.5 w-3.5" />}
                />
                <KpiTile
                  label="Coût alim. / litre"
                  value={i.coutAlimentaireLitre != null ? `${formatNombre(i.coutAlimentaireLitre, 3)} ${symbole}` : "—"}
                  sub={i.coutRevientLitre != null ? `revient : ${formatNombre(i.coutRevientLitre, 3)} ${symbole}/L` : undefined}
                  tone="neutral"
                />
                <KpiTile
                  label="Prix moyen valorisé"
                  value={i.prixMoyenLitreValorise != null ? `${formatNombre(i.prixMoyenLitreValorise, 3)} ${symbole}/L` : "—"}
                  tone="neutral"
                />
                <KpiTile
                  label="Marge nette"
                  value={montant(i.marge)}
                  sub={`valorisation ${montant(i.valorisation)}`}
                  tone={i.marge >= 0 ? "good" : "bad"}
                />
              </div>

              {/* Production / Valorisation / Coûts */}
              <div className="grid md:grid-cols-3 gap-4">
                <div className="rounded-lg border p-4">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-700 mb-2">
                    <Milk className="h-4 w-4 text-blue-600" /> Production
                  </div>
                  <Ligne label="Litres produits" value={`${data.production.litresProduits.toLocaleString("fr-FR")} L`} />
                  <Ligne label="Transformés en fromage" value={`${data.production.litresTransformes.toLocaleString("fr-FR")} L`} />
                  <Ligne label="Vendus en lait cru" value={`${data.production.litresVendusCru.toLocaleString("fr-FR")} L`} />
                  <Ligne label="Payés (laiterie)" value={`${data.production.litresLivres.toLocaleString("fr-FR")} L`} />
                  <Ligne label="Écartés (attente véto)" value={`${data.production.litresEcartes.toLocaleString("fr-FR")} L`} />
                  <Ligne label="Fromage fabriqué" value={`${data.production.kgFromage.toLocaleString("fr-FR")} kg`} strong />
                </div>
                <div className="rounded-lg border p-4">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-700 mb-2">
                    <TrendingUp className="h-4 w-4 text-emerald-600" /> Valorisation
                  </div>
                  <Ligne label="Ventes fromage" value={montant(data.valorisation.fromage)} />
                  <Ligne label="Ventes lait cru" value={montant(data.valorisation.laitCru)} />
                  <Ligne label="Lait livré (laiterie)" value={montant(data.valorisation.laitLivre)} />
                  <Ligne label="Total" value={montant(i.valorisation)} strong />
                </div>
                <div className="rounded-lg border p-4">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-700 mb-2">
                    <Euro className="h-4 w-4 text-red-600" /> Coûts affectés
                  </div>
                  <Ligne label="Alimentaire" value={montant(data.couts.alimentaire)} />
                  <Ligne label="Sanitaire" value={montant(data.couts.sanitaire)} />
                  <Ligne label="Total" value={montant(i.coutTotal)} strong />
                </div>
              </div>

              {/* Rendement & marge par type de fromage */}
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-700 mb-2">
                  <FileText className="h-4 w-4 text-amber-600" /> Rendement & valorisation par type de fromage
                </div>
                {data.fromages.length === 0 ? (
                  <div className="text-sm text-slate-500 bg-slate-50 p-3 rounded">Aucune fabrication cette année.</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="min-w-full text-sm">
                      <thead className="border-b">
                        <tr>
                          <th className="p-2 text-left">Type</th>
                          <th className="p-2 text-right">Lait utilisé</th>
                          <th className="p-2 text-right">Fromage</th>
                          <th className="p-2 text-right">Pièces</th>
                          <th className="p-2 text-right">Rendement</th>
                          <th className="p-2 text-right">L / kg</th>
                          <th className="p-2 text-right">CA</th>
                          <th className="p-2 text-right">Prix moy. /kg vendu</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.fromages.map((f) => (
                          <tr key={f.type} className="border-b hover:bg-slate-50">
                            <td className="p-2 font-medium">{f.type}</td>
                            <td className="p-2 text-right">{f.volumeLaitL.toLocaleString("fr-FR")} L</td>
                            <td className="p-2 text-right">{f.kg.toLocaleString("fr-FR")} kg</td>
                            <td className="p-2 text-right text-slate-500">{f.pieces || "—"}</td>
                            <td className="p-2 text-right">
                              {f.rendementKgParL != null ? `${formatNombre(f.rendementKgParL * 100, 1)} %` : "—"}
                            </td>
                            <td className="p-2 text-right text-slate-600">{f.litresParKg != null ? formatNombre(f.litresParKg, 2) : "—"}</td>
                            <td className="p-2 text-right">{montant(f.ca)}</td>
                            <td className="p-2 text-right font-semibold">
                              {f.prixMoyenKg != null ? montant(f.prixMoyenKg, 2) : "—"}
                              {f.prixMoyenKg != null && f.poidsVenduEstime && <span className="ml-1 text-xs text-muted-foreground" title="Poids vendu estimé : les ventes à la pièce ne sont pas pesées, Gleba calcule leur poids d’après le lot.">est.</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {i.coutRevientKgFromage != null && (
                  <p className="text-xs text-slate-500 mt-2">
                    Coût de revient moyen du kg de fromage (coûts alloués au prorata des litres transformés) :{" "}
                    <span className="font-semibold text-slate-700">{montant(i.coutRevientKgFromage, 2)}/kg</span>
                    {i.rendementFromager != null && (
                      <> · rendement global {formatNombre(i.rendementFromager * 100, 1)} %{i.litresParKgFromage != null && ` (${formatNombre(i.litresParKgFromage, 3)} L/kg)`}</>
                    )}
                  </p>
                )}
              </div>

              {/* Méthode d'affectation */}
              <div className="flex items-start gap-2 text-xs text-slate-500 bg-slate-50 rounded p-3">
                <Info className="h-4 w-4 flex-shrink-0 mt-0.5" />
                <span>
                  {data.methode.note}{" "}
                  {data.methode.tetesTotales > 0 && (
                    <Badge variant="outline" className="ml-1 text-[10px]">
                      part laitière {Math.round(data.methode.partGlobaleLaitiere * 100)} % ({data.methode.tetesLaitieres}/
                      {data.methode.tetesTotales} têtes)
                    </Badge>
                  )}
                </span>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function KpiTile({
  label,
  value,
  sub,
  tone,
  icon,
}: {
  label: string
  value: string
  sub?: string
  tone: "good" | "bad" | "neutral"
  icon?: React.ReactNode
}) {
  const toneCls =
    tone === "good" ? "text-emerald-700" : tone === "bad" ? "text-red-700" : "text-slate-800"
  return (
    <div className="rounded-lg border p-3">
      <div className="text-xs text-slate-500 flex items-center gap-1">
        {icon}
        {label}
      </div>
      <div className={`text-xl font-semibold ${toneCls}`}>{value}</div>
      {sub && <div className="text-xs text-slate-400 mt-0.5">{sub}</div>}
    </div>
  )
}

function Ligne({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex items-center justify-between py-1 ${strong ? "font-semibold border-t mt-1 pt-1.5" : ""}`}>
      <span className="text-slate-500 text-xs">{label}</span>
      <span className="text-sm">{value}</span>
    </div>
  )
}
