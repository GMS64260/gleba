import { Suspense } from "react"
import type { Metadata } from "next"
import { Investissements } from "@/components/comptabilite/Investissements"
import { AppHeader } from "@/components/shell/AppHeader"

export const metadata: Metadata = { title: "Investissements" }

export default function InvestissementsPage() {
  return (
    <div className="min-h-screen">
      <AppHeader current="comptabilite" />
      <Suspense><Investissements /></Suspense>
    </div>
  )
}
