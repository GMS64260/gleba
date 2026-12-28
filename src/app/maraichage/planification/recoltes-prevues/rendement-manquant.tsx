import Link from "next/link"

import { Badge } from "@/components/ui/badge"
import { lienChezMoiEspece } from "@/lib/especes/fiche-url"
import { formatQuantiteParUnite, type QuantiteParUnite } from "@/lib/recolte/quantites"

export type EspeceSansRendement = { id: string; nom: string }

/** « 0 kg » ne se distinguait pas d'une récolte qu'on ne sait pas estimer (fiche du 2026-12-27). */
export function EspecePrevue({ espece: e }: {
  espece: { especeId: string; especeNom?: string; especeCouleur: string | null; quantiteParUnite?: QuantiteParUnite; rendementInconnu?: boolean }
}) {
  const nom = e.especeNom ?? e.especeId
  if (e.rendementInconnu) {
    return (
      <Link href={lienChezMoiEspece(e.especeId)} className="inline-flex min-h-6 items-center rounded-md border border-amber-300 bg-amber-50 px-2.5 text-xs font-semibold text-amber-900 underline-offset-2 hover:underline max-md:min-h-9">
        {nom} : rendement à renseigner
      </Link>
    )
  }
  return (
    <Badge
      variant="outline"
      className="text-xs"
      style={{
        borderColor: e.especeCouleur || undefined,
        backgroundColor: e.especeCouleur ? `${e.especeCouleur}20` : undefined,
      }}
    >
      {nom}: {formatQuantiteParUnite(e.quantiteParUnite ?? {})}
    </Badge>
  )
}

export function TotauxPartiels({ especes }: { especes: EspeceSansRendement[] | undefined }) {
  if (!especes?.length) return null
  return (
    <div role="status" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
      <p>
        <strong>Totaux partiels.</strong> {especes.length > 1 ? "Ces espèces n’ont" : "Cette espèce n’a"} pas de rendement au m² : leur récolte n’est pas comptée. Ouvrez la fiche et indiquez votre rendement dans « Chez moi ».
      </p>
      <ul className="mt-2 flex flex-wrap gap-2">
        {especes.map((e) => (
          <li key={e.id}>
            <Link href={lienChezMoiEspece(e.id)} className="inline-flex min-h-9 items-center rounded-md border border-amber-300 bg-white px-3 font-medium underline-offset-2 hover:underline">{e.nom}</Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
