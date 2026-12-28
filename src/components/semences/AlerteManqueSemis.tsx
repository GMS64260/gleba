"use client"

import * as React from "react"
import { AlertTriangle } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { quantiteEntiereAvecMarge } from "@/lib/semences/calcul"
import { manqueSemis, type EntreeManqueSemis, type ManqueSemis, type StockSaisi } from "@/lib/semences/manque-semis"
import { libelleStockEstime } from "@/lib/semences/stock-effectif"
import { accorderGraines } from "@/lib/stocks/affichage-stock-variete"
import { formatNombre } from "@/lib/format-utils"
import { formatGrammes } from "@/lib/semences/grammes"

const graines = (n: number) => `${formatNombre(n)} ${accorderGraines(n)}`

const enStock = (g: number) => formatGrammes(g, "proche")

/** Des grammes dits en graines, arrondis au-dessus : un manque ne tombe jamais à 0. */
const enGraines = (g: number, parGramme: number) =>
  `≈ ${graines(quantiteEntiereAvecMarge(g * parGramme, 0))} (${formatGrammes(g)})`

function texteStock(stock: StockSaisi, parGramme?: number | null) {
  if (stock.grammes === undefined) return graines(stock.graines ?? 0)
  if (!parGramme) return stock.graines ? libelleStockEstime(stock.grammes, stock.graines) : enStock(stock.grammes)
  if (stock.graines) return `${graines(stock.graines)} (≈ ${enStock(stock.grammes)})`
  // Au plus près par défaut, comme `calculerBesoin` sur un poids mesuré.
  const contenues = graines(Math.floor(stock.grammes * parGramme + 1e-6))
  return `${stock.grammes > 0 ? "≈ " : ""}${contenues} (${enStock(stock.grammes)})`
}

export function AlerteManqueSemis({ manque: m }: { manque: ManqueSemis }) {
  if (m.niveau === "couvert") return null
  if (m.niveau === "non_verifiable") {
    return (
      <Alert>
        <AlertTriangle className="h-4 w-4" />
        <AlertTitle>Stock non vérifiable</AlertTitle>
        <AlertDescription className="break-words">
          Stock utilisable : {texteStock(m.stock)}. Le nombre de graines par gramme n&apos;est pas renseigné sur cette variété,
          la comparaison n&apos;est donc pas possible.
        </AlertDescription>
      </Alert>
    )
  }
  const parGramme = m.grainesParGramme
  const quantite = parGramme ? (g: number) => enGraines(g, parGramme) : m.unite === "graines" ? graines : (g: number) => formatGrammes(g)
  const marge = `avec la marge de germination de ${m.margePct} %`
  const rouge = m.niveau === "rouge"
  return (
    <Alert variant={rouge ? "destructive" : "default"} className={rouge ? undefined : "border-amber-400 bg-amber-50 text-amber-900"}>
      <AlertTriangle className="h-4 w-4" />
      <AlertTitle className="leading-snug">
        {rouge ? "Stock insuffisant" : "Juste pour la germination"} : il manque {m.estime && !parGramme ? "≈ " : ""}{quantite(m.manque)}
      </AlertTitle>
      <AlertDescription className="break-words">
        Besoin : {quantite(m.besoinBrut)}
        {m.besoin > m.besoinBrut && (parGramme ? ` ; ${marge} : ${quantite(m.besoin)}` : ` (${quantite(m.besoin)} ${marge})`)}.
        {" "}Stock utilisable : {texteStock(m.stock, parGramme)}.
        {!rouge && m.tauxGermination != null && ` Taux de germination de l'espèce : ${formatNombre(m.tauxGermination)} %.`}
      </AlertDescription>
    </Alert>
  )
}

type Props = Omit<EntreeManqueSemis, "variete" | "espece"> & {
  espece: EntreeManqueSemis["espece"] & { id: string }
  varieteId: string
}

/** Lit le stock de la variété choisie, puis affiche ce qui manque. */
export function ManqueSemisVariete({ varieteId, ...saisie }: Props) {
  // Par identifiant : une page de la liste de l'espèce ne contient pas forcément la variété.
  const url = `/api/varietes?especeId=${encodeURIComponent(saisie.espece.id)}&id=${encodeURIComponent(varieteId)}`
  const [lu, setLu] = React.useState<{ url: string; varietes: (EntreeManqueSemis["variete"] & { id: string })[] | null }>()

  React.useEffect(() => {
    let actif = true
    fetch(url)
      .then(async (res) => (res.ok ? (await res.json()).data : null))
      .catch(() => null)
      .then((varietes) => { if (actif) setLu({ url, varietes }) })
    return () => { actif = false }
  }, [url])

  if (lu?.url !== url) return null
  if (!lu.varietes) {
    return <p role="status" className="text-xs text-muted-foreground">Stock de semences non lu : vous pouvez enregistrer quand même.</p>
  }
  const variete = lu.varietes.find((v) => v.id === varieteId)
  const manque = variete ? manqueSemis({ ...saisie, variete }) : null
  return manque ? <AlerteManqueSemis manque={manque} /> : null
}
