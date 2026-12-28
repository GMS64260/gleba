import type { Metadata } from "next"
import { Emprunts } from "@/components/comptabilite/Emprunts"
import { AppHeader } from "@/components/shell/AppHeader"

export const metadata: Metadata = { title: "Emprunts" }

export default function EmpruntsPage() {
  return (
    <div className="min-h-screen">
      <AppHeader current="comptabilite" />
      <Emprunts />
    </div>
  )
}
