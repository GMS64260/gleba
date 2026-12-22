"use client"

import { usePathname } from "next/navigation"
import { useSession } from "next-auth/react"
import { useEffect, useRef } from "react"
import { EVENEMENT_CHOIX_COOKIES } from "@/lib/consentement-cookies"
import { envoyerPageDetaillee, envoyerPageVue } from "@/lib/mesure-audience/envoi"

/** Une requête par page publique et par mesure, uniquement après résolution de la session. */
export function MesureAudience() {
  const chemin = usePathname()
  const { status } = useSession()
  const dernierePage = useRef<string | null>(null)
  const dernierePageDetaillee = useRef<string | null>(null)

  useEffect(() => {
    if (status !== "unauthenticated") {
      dernierePage.current = null
      dernierePageDetaillee.current = null
      return
    }
    if (!chemin) return
    if (dernierePage.current !== chemin) dernierePage.current = envoyerPageVue(chemin) ? chemin : null
    const detailler = () => {
      if (dernierePageDetaillee.current !== chemin) dernierePageDetaillee.current = envoyerPageDetaillee(chemin) ? chemin : null
    }
    detailler()
    // L'accord se donne le plus souvent sur la page d'arrivée : elle seule porte la campagne.
    window.addEventListener(EVENEMENT_CHOIX_COOKIES, detailler)
    return () => window.removeEventListener(EVENEMENT_CHOIX_COOKIES, detailler)
  }, [chemin, status])

  return null
}
