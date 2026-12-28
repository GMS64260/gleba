import type { Metadata } from "next"
import { EditionCloture } from "@/components/comptabilite/EditionCloture"
import { AppHeader } from "@/components/shell/AppHeader"

export const metadata: Metadata = { title: "Comptes gardés" }

export default async function EditionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return (
    <div className="min-h-screen">
      <AppHeader current="comptabilite" />
      <EditionCloture id={id} />
    </div>
  )
}
