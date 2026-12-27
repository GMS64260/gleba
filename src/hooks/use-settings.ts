/**
 * Réglages du plan du jardin, tels qu'enregistrés dans Paramètres : les mêmes
 * pour toutes les parcelles, et sur tous les appareils de la personne.
 */

import { useState, useEffect } from 'react'
import { nettoyerReglagesPlan } from '@/lib/jardin/reglages-plan'

export const SETTINGS_KEY = 'gleba_settings'
/** Clé des mêmes réglages dans les préférences du compte (`/api/user/preferences`). */
export const SETTINGS_PREF_KEY = 'gardenSettings'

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

// Un réglage enregistré hors bornes (largeur de planche négative, D344)
// reprend sa valeur par défaut.
const completer = (lus: object): GardenSettings =>
  nettoyerReglagesPlan({ ...defaultSettings, ...lus }, defaultSettings)

/** Copie gardée par ce navigateur, affichée sans attendre le serveur. */
export function reglagesDuNavigateur(): GardenSettings | null {
  try {
    const lus: unknown = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null')
    return lus && typeof lus === 'object' ? completer(lus) : null
  } catch {
    return null
  }
}

/** Recopie les réglages du compte dans ce navigateur, qui les montre avant la réponse du serveur. */
export function garderDansCeNavigateur(reglages: GardenSettings): void {
  // Une image de fond d'avant le stockage sur le serveur ne vit qu'ici, avec
  // son calage : `use-fond-plan` la reprend, l'effacer la perdrait.
  const local = reglagesDuNavigateur()
  const fondLocal = local?.backgroundImage
    ? Object.fromEntries(Object.entries(local).filter(([cle]) => cle.startsWith('background')))
    : {}
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...reglages, ...fondLocal }))
  } catch {
    // Stockage plein ou fermé : les réglages servent quand même à cette page.
  }
}

/**
 * Réglages du compte, recopiés dans ce navigateur. `null` : aucun, ou lecture
 * refusée ; la copie locale reste alors affichée.
 */
export async function reglagesDuCompte(): Promise<GardenSettings | null> {
  const reponse = await fetch('/api/user/preferences')
  if (!reponse.ok) return null
  const distants: unknown = (await reponse.json())?.[SETTINGS_PREF_KEY]
  if (!distants || typeof distants !== 'object') return null
  const reglages = completer(distants)
  garderDansCeNavigateur(reglages)
  return reglages
}

export function useSettings(): GardenSettings {
  const [settings, setSettings] = useState<GardenSettings>(defaultSettings)

  useEffect(() => {
    // Une seule clé : les réglages « par parcelle » lus auparavant n'étaient
    // enregistrés nulle part, et choisir une parcelle rendait au plan ses
    // couleurs et ses dimensions d'usine. Le compte fait foi : lue dans le seul
    // navigateur, une couleur choisie sur l'ordinateur restait inconnue du
    // téléphone (FB-PXDTUH).
    let affiche = true
    const local = reglagesDuNavigateur()
    if (local) setSettings(local)
    void reglagesDuCompte()
      .then((compte) => { if (compte && affiche) setSettings(compte) })
      .catch(() => {}) // Hors connexion : la copie de ce navigateur reste.
    return () => { affiche = false }
  }, [])

  return settings
}
