import type { Metadata } from "next"
import { Suspense } from "react"
import { TraceDuLot } from "@/components/blocage/TraceDuLot"
import { AppHeader } from "@/components/shell/AppHeader"

export const metadata: Metadata = { title: "Suivi d’un lot" }

export default function SuiviLotPage() {
  return (
    <div className="min-h-screen">
      <AppHeader />
      <Suspense><TraceDuLot /></Suspense>
    </div>
  )
}
