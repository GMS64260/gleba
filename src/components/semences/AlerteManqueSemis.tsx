"use client"

import * as React from "react"
import { AlertTriangle } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { manqueSemis, type EntreeManqueSemis, type ManqueSemis, type StockSaisi } from "@/lib/semences/manque-semis"
import { libelleStockEstime } from "@/lib/semences/stock-effectif"
import { accorderGraines } from "@/lib/stocks/affichage-stock-variete"
import { formatNombre } from "@/lib/format-utils"

const graines = (n: number) => `${formatNombre(n)} ${accorderGraines(n)}`
const grammes = (n: number) => (n > 0 && n < 0.1 ? "< 0,1 g" : `${formatNombre(n, n < 10 ? 2 : 1)} g`)

function texteStock(stock: StockSaisi) {
  if (stock.grammes === undefined) return graines(stock.graines ?? 0)
  return stock.graines ? libelleStockEstime(stock.grammes, stock.graines) : grammes(stock.grammes)
}

export function AlerteManqueSemis({ manque: m }: { manque: ManqueSemis }) {
  if (m.niveau === "couvert") return null
  if (m.niveau === "non_verifiable") {
    return (
      <Alert>
        <AlertTriangle className="h-4 w-4" />
        <AlertTitle>Stock non vérifiable</AlertTitle>
        <AlertDescription className="break-words">
          Stock : {texteStock(m.stock)}. Le nombre de graines par gramme n&apos;est pas renseigné sur cette variété,
          la comparaison n&apos;est donc pas possible.
        </AlertDescription>
      </Alert>
    )
  }
  const quantite = m.unite === "graines" ? graines : grammes
  const rouge = m.niveau === "rouge"
  return (
    <Alert variant={rouge ? "destructive" : "default"} className={rouge ? undefined : "border-amber-400 bg-amber-50 text-amber-900"}>
      <AlertTriangle className="h-4 w-4" />
      <AlertTitle className="leading-snug">
        {rouge ? "Stock insuffisant" : "Juste pour la germination"} : il manque {m.estime ? "≈ " : ""}{quantite(m.manque)}
      </AlertTitle>
      <AlertDescription className="break-words">
        Besoin : {quantite(m.besoinBrut)}
        {m.besoin > m.besoinBrut && ` (${quantite(m.besoin)} avec la marge de germination de ${m.margePct} %)`}.
        {" "}Stock : {texteStock(m.stock)}.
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
  const especeId = saisie.espece.id
  const [lu, setLu] = React.useState<{ especeId: string; varietes: (EntreeManqueSemis["variete"] & { id: string })[] | null }>()

  React.useEffect(() => {
    let actif = true
    fetch(`/api/varietes?especeId=${encodeURIComponent(especeId)}&pageSize=500`)
      .then(async (res) => (res.ok ? (await res.json()).data : null))
      .catch(() => null)
      .then((varietes) => { if (actif) setLu({ especeId, varietes }) })
    return () => { actif = false }
  }, [especeId])

  if (lu?.especeId !== especeId) return null
  if (!lu.varietes) {
    return <p role="status" className="text-xs text-muted-foreground">Stock de semences non lu : vous pouvez enregistrer quand même.</p>
  }
  const variete = lu.varietes.find((v) => v.id === varieteId)
  const manque = variete ? manqueSemis({ ...saisie, variete }) : null
  return manque ? <AlerteManqueSemis manque={manque} /> : null
}
