"use client"

import { useCallback, useEffect, useState, type SetStateAction } from "react"
import { DEFAULT_LAYERS, type GardenLayers } from "@/lib/jardin/calques"
import { useExploitation } from "@/hooks/use-exploitation"

export function gardenLayersKey(tenantId: string): string {
  return `gleba_jardin_calques:${tenantId}`
}

interface Calques {
  layers: GardenLayers
  /** Choix de l'utilisateur pour « Arrosage » ; absent, le réglage d'office vaut. */
  arrosageMemorise?: boolean
}

function lireCalques(tenantId: string | null, base: GardenLayers = DEFAULT_LAYERS): Calques {
  const layers = { ...base }
  let arrosageMemorise: boolean | undefined
  if (!tenantId) return { layers }
  try {
    const value: unknown = JSON.parse(localStorage.getItem(gardenLayersKey(tenantId)) ?? "null")
    if (value && typeof value === "object") {
      for (const key of Object.keys(layers) as (keyof GardenLayers)[]) {
        const choix = (value as Record<string, unknown>)[key]
        if (typeof choix !== "boolean") continue
        layers[key] = choix
        if (key === "arrosage") arrosageMemorise = choix
      }
    }
  } catch {
    // Stockage indisponible ou ancienne valeur invalide : garder le plan utilisable.
  }
  return { layers, arrosageMemorise }
}

/** Réglage « Arrosage » : ce qui est allumé, et si quelqu'un l'a demandé. */
export interface ReglageArrosage {
  allume: boolean
  /** Choix mémorisé, ou lien ouvert avec « arrosage=1 ». Faux : allumé d'office. */
  choisi: boolean
  /** Allumé d'un clic sur cette page : l'utilisateur attend une réponse. */
  clique: boolean
  choisir: (allume: boolean) => void
}

/**
 * Préférence du plan liée à l'exploitation, jamais à l'acteur de la session
 * brute. `arrosageDemande` : l'adresse porte « arrosage=1 ». Il vaut pour cette
 * visite, sans remplacer le choix mémorisé.
 */
export function useGardenLayers(arrosageDemande = false) {
  const { contexte } = useExploitation()
  const tenantId = contexte?.tenantId ?? null
  const [demande] = useState(arrosageDemande)
  const [clique, setClique] = useState(false)
  const [etat, setEtat] = useState<Calques & { tenantId: string | null }>({ tenantId: null, layers: DEFAULT_LAYERS })

  useEffect(() => {
    const { layers, arrosageMemorise } = lireCalques(tenantId)
    setEtat({ tenantId, layers: { ...layers, arrosage: demande || layers.arrosage }, arrosageMemorise })
  }, [tenantId, demande])

  useEffect(() => {
    // Attendre la lecture de la bonne exploitation avant toute écriture.
    if (!tenantId || etat.tenantId !== tenantId) return
    try {
      // Non choisi, « arrosage » est omis : il suivra le réglage d'office.
      localStorage.setItem(gardenLayersKey(tenantId), JSON.stringify({ ...etat.layers, arrosage: etat.arrosageMemorise }))
    } catch {
      console.warn("Impossible de conserver les calques du plan sur cet appareil.")
    }
  }, [tenantId, etat])

  const modifier = useCallback((action: (calques: Calques) => Calques) => {
    setEtat(previous => {
      // Relire le stockage : un autre onglet a pu changer un autre calque depuis
      // l'ouverture, et ce réglage était annulé (équipe debug, D235).
      const courants = previous.tenantId === tenantId ? previous.layers : DEFAULT_LAYERS
      const { layers, arrosageMemorise } = lireCalques(tenantId, courants)
      return { tenantId, ...action({ layers: { ...layers, arrosage: courants.arrosage }, arrosageMemorise }) }
    })
  }, [tenantId])
  const setLayers = useCallback((action: SetStateAction<GardenLayers>) => {
    modifier(({ layers, arrosageMemorise }) => ({ layers: typeof action === "function" ? action(layers) : action, arrosageMemorise }))
  }, [modifier])
  const choisir = useCallback((allume: boolean) => {
    setClique(allume)
    modifier(({ layers }) => ({ layers: { ...layers, arrosage: allume }, arrosageMemorise: allume }))
  }, [modifier])

  useEffect(() => {
    if (!tenantId) return
    const cle = gardenLayersKey(tenantId)
    const synchroniser = (e: StorageEvent) => {
      if (e.key !== cle) return
      setEtat(previous => {
        const lus = lireCalques(tenantId)
        // « Arrosage » inchangé dans l'autre onglet : garder ce que montre cette page.
        if (previous.tenantId === tenantId && previous.arrosageMemorise === lus.arrosageMemorise) {
          lus.layers.arrosage = previous.layers.arrosage
        }
        return { tenantId, ...lus }
      })
    }
    window.addEventListener("storage", synchroniser)
    return () => window.removeEventListener("storage", synchroniser)
  }, [tenantId])

  const lu = etat.tenantId === tenantId
  const layers = lu ? etat.layers : DEFAULT_LAYERS
  const choisi = demande || clique || (lu && etat.arrosageMemorise !== undefined)
  const arrosage: ReglageArrosage = {
    // D'office seulement une fois la préférence lue : elle peut l'éteindre.
    allume: layers.arrosage && (choisi || (lu && tenantId !== null)),
    choisi, clique, choisir,
  }
  return [layers, setLayers, arrosage] as const
}
