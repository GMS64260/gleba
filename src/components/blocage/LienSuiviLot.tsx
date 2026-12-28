import Link from "next/link"
import { hrefLot, type RefLot } from "@/lib/blocage/blocage"

/** Depuis le numéro d'un lot : son origine, ses destinataires et son blocage. */
export function LienSuiviLot({ type, id, nom, children }: { type: RefLot["type"]; id: number | string; nom: string; children?: React.ReactNode }) {
  return (
    <Link href={hrefLot({ type, id: String(id) })} aria-label={`Suivi du lot ${nom}`} title="Origine, destinataires et blocage du lot" className="inline-flex min-h-9 items-center text-sm text-primary underline underline-offset-2 sm:min-h-6">
      {children ?? "Suivi"}
    </Link>
  )
}
