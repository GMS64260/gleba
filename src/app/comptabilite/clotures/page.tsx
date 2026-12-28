import type { Metadata } from "next"
import { Clotures } from "@/components/comptabilite/Clotures"
import { AppHeader } from "@/components/shell/AppHeader"

export const metadata: Metadata = { title: "Clôtures" }

export default function CloturesPage() {
  return (
    <div className="min-h-screen">
      <AppHeader current="comptabilite" />
      <Clotures />
    </div>
  )
}
