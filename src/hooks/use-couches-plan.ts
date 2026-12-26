"use client"

import * as React from "react"

import type { Hemisphere } from "@/lib/jardin/frise"

const COUCHES = { objets: "objets et bâtiments", arbres: "arbres", contours: "contours des parcelles" } as const
type Couche = keyof typeof COUCHES
const TOUTES_COUCHES: Couche[] = ["objets", "arbres", "contours"]

/** Ce que la vue 3D montre en plus des planches, et qui ne dépend pas de la campagne. */
export interface CouchesPlan {
  objets: Record<string, unknown>[]
  arbres: Record<string, unknown>[]
  geometryParcelle: string | null
  /** Nord pour une ferme sans contour. */
  hemisphere: Hemisphere
  /** Celles de la frise : `null` entre les tropiques, qui n'en ont pas quatre, ou tant que les contours ne sont pas lus. */
  saisons: Hemisphere | null
  echecs: Couche[]
}

const TROPIQUE = 23.44

/** Un échec de lecture n'est pas une liste vide : il est rendu à part (FB-3A28HK). */
async function lireCouche(couche: Couche, parcelleId: string | null): Promise<Record<string, unknown>[] | "echec" | "session"> {
  const suffixe = `?parcelle=${parcelleId ? encodeURIComponent(parcelleId) : "all"}`
  const url = { objets: `/api/objets-jardin${suffixe}`, arbres: `/api/arbres${suffixe}`, contours: "/api/carte" }[couche]
  try {
    const reponse = await fetch(url)
    if (reponse.status === 401) return "session"
    // Membre sans accès au verger : rien à relire.
    if (reponse.status === 403 && couche === "arbres") return []
    const liste = reponse.ok ? await reponse.json() : null
    return Array.isArray(liste) ? liste : "echec"
  } catch {
    return "echec"
  }
}

export function useCouchesPlan(parcelleId: string | null) {
  const [couches, setCouches] = React.useState<CouchesPlan | null>(null)
  const [sessionExpiree, setSessionExpiree] = React.useState(false)
  const [enLecture, setEnLecture] = React.useState(false)

  const demonte = React.useRef(false)
  const charger = React.useCallback(async (demandees: Couche[]) => {
    setEnLecture(true)
    const lectures = await Promise.all(demandees.map(couche => lireCouche(couche, parcelleId)))
    if (demonte.current) return
    setEnLecture(false)
    if (lectures.includes("session")) {
      setSessionExpiree(true)
      return
    }
    setCouches(precedent => {
      const echecs: Couche[] = []
      const suivant: CouchesPlan = { objets: [], arbres: [], geometryParcelle: null, hemisphere: "nord", saisons: null, ...precedent, echecs }
      demandees.forEach((couche, i) => {
        const liste = lectures[i]
        if (typeof liste === "string") echecs.push(couche)
        else if (couche === "contours") {
          const parcelle = liste.find(item => item.id === parcelleId)
          suivant.geometryParcelle = typeof parcelle?.geometry === "string" ? parcelle.geometry : null
          // La parcelle affichée, sinon la première qui est située.
          const latitude = [parcelle, ...liste].map(item => item?.centroidLat).find(lat => typeof lat === "number")
          suivant.hemisphere = Number(latitude) < 0 ? "sud" : "nord"
          suivant.saisons = Math.abs(Number(latitude)) < TROPIQUE ? null : suivant.hemisphere
        } else {
          suivant[couche] = liste
        }
      })
      return suivant
    })
  }, [parcelleId])
  React.useEffect(() => {
    demonte.current = false
    void charger(TOUTES_COUCHES)
    return () => {
      demonte.current = true
    }
  }, [charger])

  const echecs = couches?.echecs ?? []
  return {
    couches, sessionExpiree, enLecture,
    /** En clair, pour le message « Plan incomplet ». */
    nonChargees: echecs.map(couche => COUCHES[couche]) as string[],
    relireEchecs: () => { if (echecs.length) void charger(echecs) },
  }
}
