import type { Metadata } from "next"
import { Tresorerie } from "@/components/comptabilite/Tresorerie"
import { AppHeader } from "@/components/shell/AppHeader"

export const metadata: Metadata = { title: "Trésorerie" }

export default function TresoreriePage() {
  return (
    <div className="min-h-screen">
      <AppHeader current="comptabilite" />
      <Tresorerie />
    </div>
  )
}
