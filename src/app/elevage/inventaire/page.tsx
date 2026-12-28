import type { Metadata } from "next"
import { InventaireCheptel } from "@/components/elevage/InventaireCheptel"
import { AppHeader } from "@/components/shell/AppHeader"

export const metadata: Metadata = { title: "Inventaire du cheptel" }

export default function InventairePage() {
  return (
    <div className="min-h-screen">
      <AppHeader current="elevage" />
      <InventaireCheptel />
    </div>
  )
}
