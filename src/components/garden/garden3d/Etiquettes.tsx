"use client"

import * as React from "react"
import { useFrame, useThree } from "@react-three/fiber"
import { Html } from "@react-three/drei"
import * as THREE from "three"

import type { EauPlanche } from "@/lib/jardin/arrosage-plan"
import { mentionEau } from "@/lib/jardin/phrases-eau"
import { Goutte } from "../arrosage/GoutteEau"
import { etatGoutte } from "../arrosage/tons"
import type { Planche3D } from "./types"
import { COTE_GOUTTE, etiquettesLisibles, type BoiteEtiquette, type FormeEtiquette } from "./chevauchements"
import { nomCulture } from "./detail"
import { SOL } from "./Sol"

const HAUTEUR = SOL + 0.6
/** Une goutte plus haute flotterait entre deux planches : on ne saurait plus laquelle est sèche. */
const HAUTEUR_GOUTTE = SOL + 0.1

// Masquée tant que sa place n'est pas calculée ; la visibilité est ensuite
// écrite directement dans le DOM, sans nouveau rendu React.
const STYLE: React.CSSProperties = {
  visibility: "hidden",
  display: "flex",
  alignItems: "center",
  gap: 4,
  whiteSpace: "nowrap",
  background: "rgba(255,255,255,0.92)",
  color: "#1f2a24",
  font: "600 13px system-ui, sans-serif",
  padding: "3px 9px",
  borderRadius: 999,
  boxShadow: "0 1px 4px rgba(0,0,0,0.25)",
}
/** Formes réduites, écrites dans le DOM avec la visibilité : sans le volume, puis la goutte seule, sans fond. */
const REDUITES = "[&[data-forme=nom]_[data-mention]]:hidden data-[forme=goutte]:!bg-transparent data-[forme=goutte]:!p-0 data-[forme=goutte]:!shadow-none [&[data-forme=goutte]>span]:hidden [&[data-forme=goutte]>svg]:ml-0"

const SEULE = { largeur: COTE_GOUTTE, hauteur: COTE_GOUTTE }
const estimer = (texte: string, goutte: boolean) => texte.length * 7.5 + (goutte ? 40 : 18)
const URGENT = new Set(["arroser", "critique"])

/**
 * Noms des cultures au-dessus des planches, sans superposition (FB-9IASDD).
 * Avec l'arrosage, la goutte et le volume s'y ajoutent ; noms masqués, restent
 * le volume des planches à arroser et la goutte de celles qui ne sont pas
 * calculées. De loin, faute de place, le volume puis le nom s'effacent et la
 * goutte reste seule. Une planche repérée porte toujours son propre nom.
 */
export function Etiquettes({ planches, eau, reperees, noms: avecNoms, cx, cz, survolId, selectionId }: {
  planches: Planche3D[]
  eau?: ReadonlyMap<string, EauPlanche>
  reperees?: ReadonlySet<string>
  noms: boolean
  cx: number
  cz: number
  survolId: string | null
  selectionId: string | null
}) {
  const invalidate = useThree(state => state.invalidate)
  const elements = React.useRef(new Map<string, HTMLDivElement>())
  const visibles = React.useRef(new Map<string, FormeEtiquette>())
  /** Taille entière par texte : une étiquette réduite ne peut plus la donner. */
  const tailles = React.useRef(new Map<string, { largeur: number; hauteur: number; largeurNom?: number }>())
  const aRecalculer = React.useRef(true)
  const vue = React.useRef({ camera: new THREE.Matrix4(), projection: new THREE.Matrix4(), largeur: 0, hauteur: 0 })

  const etiquettes = React.useMemo(() => planches.flatMap(p => {
    const noms = [...new Set(p.cultures.filter(c => c.croissance > 0).map(nomCulture))]
    const lu = eau?.get(p.id)
    const etat = lu?.inconnu === "sans-culture" ? undefined : lu
    const goutte = etat && etatGoutte(etat)
    const aArroser = !!goutte && URGENT.has(goutte)
    const repere = !!reperees?.has(p.id)
    const cultures = avecNoms ? noms.slice(0, 2).join(" · ") + (noms.length > 2 ? ` +${noms.length - 2}` : "") : ""
    const nom = [repere && p.nom, cultures].filter(Boolean).join(" · ")
    const prioritaire = aArroser || repere
    const volume = etat && (avecNoms || aArroser) ? mentionEau(etat) : ""
    if (!nom && !volume && etat?.niveau !== null) return []
    return [{
      id: p.id, nom, mention: nom && volume ? ` · ${volume}` : volume, goutte, prioritaire,
      y: goutte ? HAUTEUR_GOUTTE : HAUTEUR,
      x: (p.posX ?? 0) + Math.max(0.01, p.largeur ?? 1) / 2,
      z: (p.posY ?? 0) + Math.max(0.01, p.longueur ?? 1) / 2,
    }]
  }), [planches, eau, reperees, avecNoms])
  // Le détail au survol remplace l'étiquette, sauf celle de la planche sélectionnée.
  const affichees = etiquettes.filter(e => e.id !== survolId || e.id === selectionId)

  React.useEffect(() => {
    aRecalculer.current = true
    invalidate()
  }, [etiquettes, survolId, selectionId, cx, cz, invalidate])

  const inscrire = React.useCallback((id: string, element: HTMLDivElement | null) => {
    if (element) elements.current.set(id, element)
    else elements.current.delete(id)
    aRecalculer.current = true
    invalidate()
  }, [invalidate])

  useFrame(({ camera, size }) => {
    camera.updateMatrixWorld()
    const v = vue.current
    if (!aRecalculer.current && v.largeur === size.width && v.hauteur === size.height
      && v.camera.equals(camera.matrixWorld) && v.projection.equals(camera.projectionMatrix)) return
    aRecalculer.current = false
    v.camera.copy(camera.matrixWorld)
    v.projection.copy(camera.projectionMatrix)
    v.largeur = size.width
    v.hauteur = size.height

    const point = new THREE.Vector3()
    const boites: BoiteEtiquette[] = []
    for (const { id, nom, mention, goutte, prioritaire, x, y, z } of affichees) {
      const element = elements.current.get(id)
      if (!element) continue
      const texte = nom + mention
      const cle = goutte ? `${goutte} ${texte}` : texte
      const entiere = element.dataset.forme !== "goutte" && element.dataset.forme !== "nom"
      if (texte && entiere && element.offsetWidth) {
        const largeur = element.offsetWidth
        const sansMention = largeur - (element.querySelector<HTMLElement>("[data-mention]")?.offsetWidth ?? 0)
        tailles.current.set(cle, { largeur, hauteur: element.offsetHeight, largeurNom: nom && mention ? sansMention : undefined })
      }
      point.set(x - cx, y, z - cz)
      const distance = point.distanceTo(camera.position)
      point.project(camera)
      if (point.z > 1) continue
      boites.push({
        id, distance, prioritaire, reductible: !!goutte,
        x: (point.x + 1) / 2 * size.width,
        y: (1 - point.y) / 2 * size.height,
        // Taille nulle tant que l'élément sort d'un masquage : l'estimer.
        ...tailles.current.get(cle) ?? (texte ? {
          largeur: estimer(texte, !!goutte), hauteur: 24, largeurNom: nom && mention ? estimer(nom, !!goutte) : undefined,
        } : SEULE),
      })
    }
    visibles.current = etiquettesLisibles(boites, selectionId, visibles.current)
    elements.current.forEach((element, id) => {
      const forme = visibles.current.get(id)
      element.style.visibility = forme ? "visible" : "hidden"
      element.dataset.forme = element.textContent ? forme ?? "" : "goutte"
    })
  })

  return (
    <>
      {affichees.map(({ id, nom, mention, goutte, x, y, z }) => (
        <Html key={id} position={[x, y, z]} center style={{ pointerEvents: "none" }}
          zIndexRange={id === selectionId ? [12, 11] : [10, 0]}>
          <Etiquette id={id} inscrire={inscrire}>
            {goutte && <Goutte etat={goutte} className="-ml-1 h-[18px] w-[18px]" />}
            <span>{nom}{mention && <span data-mention="">{mention}</span>}</span>
          </Etiquette>
        </Html>
      ))}
    </>
  )
}

function Etiquette({ id, inscrire, children }: React.PropsWithChildren<{
  id: string
  inscrire: (id: string, element: HTMLDivElement | null) => void
}>) {
  const ref = React.useCallback((element: HTMLDivElement | null) => inscrire(id, element), [id, inscrire])
  return <div ref={ref} style={STYLE} className={REDUITES}>{children}</div>
}
