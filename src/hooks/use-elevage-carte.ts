"use client"

import type { LectureElevage } from "@/components/carte/FicheElevageParcelle"
import { lireJson, useChargement } from "@/hooks/use-chargement"
import type { ElevageDeLaCarte } from "@/lib/elevage/batiments"

/** Soins, délais et bâtiments de la carte. Rien ne s'efface pendant une relecture. */
export function useElevageCarte(actif: boolean, paturage: boolean): { lecture: LectureElevage; relire: () => Promise<void> } {
  const { donnees, erreur, recharger } = useChargement(actif ? "elevage-carte" : null,
    (signal) => lireJson<{ data: ElevageDeLaCarte }>("/api/elevage/carte", signal).then((r) => r.data))
  return { lecture: { donnees, echec: !!erreur, relire: () => void recharger(), paturage }, relire: recharger }
}
