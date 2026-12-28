import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { InventaireStock } from "@/components/comptabilite/InventaireStock"
import { AppHeader } from "@/components/shell/AppHeader"

export const metadata: Metadata = { title: "Inventaire" }

export default async function InventairePage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id)
  if (!Number.isInteger(id) || id <= 0) notFound()
  return (
    <div className="min-h-screen">
      <AppHeader current="comptabilite" />
      <InventaireStock id={id} />
    </div>
  )
}
