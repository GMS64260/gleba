"use client"

import * as React from "react"
import { flushSync } from "react-dom"

/** Une semaine par étape : une année passe en une demi-minute. */
export const RYTHME_LECTURE_MS = 640
/** Au-delà, sans étape, la lecture se dit en attente : elle passerait pour figée. */
export const LENTEUR_DITE_MS = 2000

export interface LecturePlan { active: boolean; enAttente: boolean; lire: () => void; arreter: () => void }

/**
 * Vrai tant que la carte graphique n'a pas fini ce que la scène lui a demandé.
 * Les images du navigateur ne suffisent pas : sans accélération graphique,
 * elles défilent sans l'attendre et le dessin prend du retard sur la date.
 * `abandon` : l'étape est annulée, son repère est rendu sans attendre.
 */
function dessinEnCours(toile: HTMLCanvasElement | null | undefined): (abandon?: boolean) => boolean {
  const gl = toile?.getContext("webgl2")
  let repere = gl?.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) ?? null
  return abandon => {
    if (!gl || !repere) return false
    if (!abandon && gl.clientWaitSync(repere, gl.SYNC_FLUSH_COMMANDS_BIT, 0) === gl.TIMEOUT_EXPIRED) return true
    gl.deleteSync(repere)
    repere = null
    return false
  }
}

/**
 * Lecture du plan, une étape à la fois. La suivante ne se programme qu'une fois
 * la précédente à l'écran : un appareil lent ralentit, il n'empile rien. Seul
 * `lire` la lance, jamais un retour des cultures, du réseau ou de l'onglet.
 */
export function useLecturePlan({ pret, echec, avancer, toile, rythmeMs = RYTHME_LECTURE_MS }: {
  /** Les cultures de l'année affichée sont là. */
  pret: boolean
  /** Leur lecture a échoué. */
  echec: boolean
  /** Avance d'une semaine ; faux à la limite du plan. */
  avancer: () => boolean
  /** Toile de la scène 3D : l'étape suivante attend que son dessin soit fini. */
  toile?: () => HTMLCanvasElement | null | undefined
  rythmeMs?: number
}): LecturePlan {
  const [active, setActive] = React.useState(false)
  const [etape, setEtape] = React.useState(0)
  const debutEtape = React.useRef<number | null>(null)
  const annuler = React.useRef(() => {})
  const rappels = React.useRef({ avancer, toile })
  rappels.current = { avancer, toile }

  if (active && echec) setActive(false)

  const lire = React.useCallback(() => {
    setActive(true)
    setEtape(n => n + 1)
  }, [])
  const arreter = React.useCallback(() => {
    // Sans attendre le rendu : l'étape programmée pourrait partir avant lui.
    annuler.current()
    setActive(false)
  }, [])

  React.useLayoutEffect(() => {
    const debut = debutEtape.current
    debutEtape.current = null
    if (!active || !pret) return
    let minuteur: ReturnType<typeof setTimeout> | undefined
    let images = 0
    let enCours: ReturnType<typeof dessinEnCours> = () => true
    const suivre = () => {
      // La première image porte l'étape ; à la troisième, la scène a demandé son dessin.
      if (++images === 3) enCours = dessinEnCours(rappels.current.toile?.())
      if (enCours()) {
        image = requestAnimationFrame(suivre)
        return
      }
      // Au départ et au retour des cultures, un rythme entier. Sinon le reste,
      // et toujours de quoi laisser passer un appui sur Pause.
      const ecoule = debut === null ? 0 : performance.now() - debut
      minuteur = setTimeout(() => {
        debutEtape.current = performance.now()
        if (rappels.current.avancer()) setEtape(n => n + 1)
        else setActive(false)
      }, Math.max(rythmeMs - ecoule, rythmeMs / 4))
    }
    let image = requestAnimationFrame(suivre)
    annuler.current = () => {
      cancelAnimationFrame(image)
      clearTimeout(minuteur)
      enCours(true)
    }
    return annuler.current
  }, [active, pret, etape, rythmeMs])

  const [lente, setLente] = React.useState(false)
  React.useEffect(() => {
    if (!active || !pret) return
    const minuteur = setTimeout(() => setLente(true), LENTEUR_DITE_MS)
    return () => { clearTimeout(minuteur); setLente(false) }
  }, [active, pret, etape])

  React.useEffect(() => {
    if (!active) return
    // La pause se rend aussitôt : la page écrit sa date avant de disparaître, et avant que Next
    // ne suive un lien (une adresse réécrite pendant une navigation l'annule).
    const quitter = () => flushSync(arreter)
    const masquer = () => { if (document.hidden) quitter() }
    const suivreLien = ({ target }: MouseEvent) => { if (target instanceof Element && target.closest("a")) quitter() }
    document.addEventListener("visibilitychange", masquer)
    document.addEventListener("click", suivreLien, true)
    window.addEventListener("pagehide", quitter)
    return () => {
      document.removeEventListener("visibilitychange", masquer)
      document.removeEventListener("click", suivreLien, true)
      window.removeEventListener("pagehide", quitter)
    }
  }, [active, arreter])

  return { active, enAttente: active && (!pret || lente), lire, arreter }
}
