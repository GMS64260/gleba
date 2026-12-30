"use client"

import { Suspense } from "react"
import { useSearchParams } from "next/navigation"
import { Loader2 } from "lucide-react"

import CarteParcelles from "@/components/carte/CarteParcelles"

/** Carte des parcelles, hors d'Élevage. L'ancien lien `?usage=elevage` mène à l'onglet Carte d'Élevage (`next.config.mjs`). */
function CartePageContent() {
  const searchParams = useSearchParams()
  return <CarteParcelles usage={searchParams.get("usage")} parcelleDemandee={searchParams.get("parcelle")} />
}

export default function CartePage() {
  return (
    <Suspense fallback={
      <div className="flex min-h-0 items-center justify-center" style={{ height: "calc(100dvh - var(--app-header-h, 0px) - var(--navigation-basse-h, 0px))" }}>
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    }>
      <CartePageContent />
    </Suspense>
  )
}
