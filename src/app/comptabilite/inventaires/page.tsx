import type { Metadata } from "next"
import { Inventaires } from "@/components/comptabilite/Inventaires"
import { AppHeader } from "@/components/shell/AppHeader"

export const metadata: Metadata = { title: "Inventaires" }

export default function InventairesPage() {
  return (
    <div className="min-h-screen">
      <AppHeader current="comptabilite" />
      <Inventaires />
    </div>
  )
}
