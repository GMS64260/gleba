import { Suspense } from "react"

import { GalerieChampignons } from "@/components/garden/champignons3d/GalerieChampignons"
import { AppHeader } from "@/components/shell/AppHeader"

export const metadata = { title: "Champignons en 3D" }

export default function ChampignonsPage() {
  return (
    <div className="bg-papier">
      <AppHeader current="maraichage" />
      <Suspense>
        <GalerieChampignons />
      </Suspense>
    </div>
  )
}
