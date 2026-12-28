import { Suspense } from "react"
import type { Metadata } from "next"
import { JournalEncaissements } from "@/components/comptabilite/JournalEncaissements"
import { AppHeader } from "@/components/shell/AppHeader"

export const metadata: Metadata = { title: "Encaissements" }

export default function EncaissementsPage() {
  return (
    <div className="min-h-screen">
      <AppHeader current="comptabilite" />
      <Suspense><JournalEncaissements /></Suspense>
    </div>
  )
}
