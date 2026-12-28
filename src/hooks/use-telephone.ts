"use client"

/** Vrai sous 640 px, le `sm` de Tailwind. Sans navigateur, l'écran est réputé large. */
import { useSyncExternalStore } from "react"

const media = () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(max-width: 639px)") : null)
const suivre = (rappel: () => void) => {
  const m = media()
  m?.addEventListener?.("change", rappel)
  return () => m?.removeEventListener?.("change", rappel)
}

export const useTelephone = () => useSyncExternalStore(suivre, () => media()?.matches ?? false, () => false)
