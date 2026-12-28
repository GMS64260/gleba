"use client"

/**
 * Provider de session NextAuth pour les composants client
 */

import { SessionProvider as NextAuthSessionProvider } from "next-auth/react"
import { IconContext } from "@phosphor-icons/react"
import { GardeSession } from "./GardeSession"
// Refus de validation en français dans tous les formulaires (D283).
import "@/lib/validations/zod-fr"
import { installerReseauFr } from "@/lib/reseau-fr"
import { installerRefusDesJoursIncomplets } from "@/lib/saisie/saisies-invalides"

// Panne de réseau en français, quel que soit l'écran qui l'affiche.
installerReseauFr()
// Une date à moitié écrite n'est pas une date absente.
installerRefusDesJoursIncomplets()

export function SessionProvider({ children }: { children: React.ReactNode }) {
  return (
    <IconContext.Provider value={{ weight: "duotone", size: 20 }}>
      <NextAuthSessionProvider>
        <GardeSession />
        {children}
      </NextAuthSessionProvider>
    </IconContext.Provider>
  )
}
