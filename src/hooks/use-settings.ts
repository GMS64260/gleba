/**
 * Hook pour accéder aux parametres de l'application
 * Supporte des settings par parcelle (parcelleId) ou des settings globaux
 */

import { useState, useEffect } from 'react'
import { nettoyerReglagesPlan } from '@/lib/jardin/reglages-plan'

export const SETTINGS_KEY = 'gleba_settings'

/**
 * Retourne la clé localStorage pour une parcelle donnée
 * Sans parcelleId -> settings globaux (rétro-compatible)
 * Avec parcelleId -> settings spécifiques à la parcelle
 */
export function settingsKey(parcelleId?: string | null): string {
  if (parcelleId) return `${SETTINGS_KEY}_parcelle_${parcelleId}`
  return SETTINGS_KEY
}

export interface GardenSettings {
  // Dimensions du plan
  planWidth: number
  planHeight: number
  gridSize: number
  // Dimensions par défaut des planches
  defaultPlancheLargeur: number
  defaultPlancheLongueur: number
  // Couleurs
  plancheColor: string
  plancheSelectedColor: string
  gridColor: string
  // Image de fond (satellite)
  backgroundImage: string | null // Data URL ou URL
  backgroundOpacity: number // 0-1
  backgroundScale: number // metres par pixel de l'image originale
  backgroundOffsetX: number // decalage X en metres
  backgroundOffsetY: number // decalage Y en metres
  backgroundRotation: number // rotation en degres
}

export const defaultSettings: GardenSettings = {
  planWidth: 50,
  planHeight: 30,
  gridSize: 1,
  defaultPlancheLargeur: 0.8,
  defaultPlancheLongueur: 10,
  plancheColor: '#8B5A2B',
  plancheSelectedColor: '#22c55e',
  gridColor: '#e5e7eb',
  backgroundImage: null,
  backgroundOpacity: 0.5,
  backgroundScale: 0.1, // 10cm par pixel par defaut (1 pixel = 0.1m)
  backgroundOffsetX: 0,
  backgroundOffsetY: 0,
  backgroundRotation: 0,
}

export function useSettings(parcelleId?: string | null): GardenSettings {
  const [settings, setSettings] = useState<GardenSettings>(defaultSettings)

  useEffect(() => {
    const key = settingsKey(parcelleId)
    const stored = localStorage.getItem(key)
    if (stored) {
      try {
        const parsed = JSON.parse(stored)
        // Un réglage enregistré hors bornes (largeur de planche négative, D344)
        // reprend sa valeur par défaut.
        setSettings(nettoyerReglagesPlan({ ...defaultSettings, ...parsed }, defaultSettings))
      } catch {
        // Ignorer les erreurs de parsing
      }
    } else {
      setSettings(defaultSettings)
    }
  }, [parcelleId])

  return settings
}
