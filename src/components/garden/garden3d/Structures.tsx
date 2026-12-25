import * as React from "react"
import * as THREE from "three"
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js"
import { Surface } from "./Sol"

/** Pièces en bois regroupées en un seul maillage par ouvrage. */
export function Bois({ type, l, p, h, couleur }: { type: string; l: number; p: number; h: number; couleur?: string }) {
  const geo = React.useMemo(() => {
    const pieces: THREE.BoxGeometry[] = []
    function madrier(x: number, y: number, z: number, a: number, b: number, c: number) {
      const g = new THREE.BoxGeometry(a, b, c)
      const pos = g.attributes.position, uv = g.attributes.uv, normale = g.attributes.normal
      for (let i = 0; i < pos.count; i++) {
        const vertical = b > Math.max(a, c)
        const u = Math.abs(normale.getX(i)) ? pos.getZ(i) : pos.getX(i)
        const v = Math.abs(normale.getY(i)) ? pos.getZ(i) : pos.getY(i)
        uv.setXY(i, (vertical ? v : u) + pieces.length * 0.41, (vertical ? u : v) + pieces.length * 0.13)
      }
      pieces.push(g.translate(x, y, z))
    }
    if (type === "cloture") {
      const n = Math.min(24, Math.max(1, Math.ceil(p / 2)))
      for (let i = 0; i <= n; i++) madrier(0, h / 2, (i / n - 0.5) * p, l, h, l)
      for (const y of [0.35, 0.76]) madrier(l / 2, h * y, 0, 0.045, 0.11, p)
    } else if (type === "compost") {
      const x = l / 2, z = p / 2
      for (const a of [-1, 1]) {
        for (const b of [-1, 1]) madrier(a * (x - 0.05), h / 2, b * (z - 0.05), 0.09, h, 0.09)
        for (let i = 0; i < 6; i++) {
          const y = h * (i + 0.5) / 6
          madrier(x * a, y, 0, 0.03, h / 8, p)
          madrier(0, y, z * a, l, h / 8, 0.03)
        }
      }
    } else madrier(0, h / 2, 0, l, h, p)
    return mergeGeometries(pieces)
  }, [type, l, p, h])
  React.useEffect(() => () => geo.dispose(), [geo])
  return (
    <mesh geometry={geo} castShadow receiveShadow>
      <Surface nom="bois" couleur={couleur} relief={0.65} />
    </mesh>
  )
}

/** Film ouvert aux extrémités, arceaux et faîtière en tube galvanisé. */
export function Abri({ l, p, bas = false }: { l: number; p: number; bas?: boolean }) {
  const { film, armature } = React.useMemo(() => {
    const rayon = l / 2
    const h = bas ? 0.65 : Math.min(3.8, 1.15 + rayon * 0.78)
    const voute = Math.min(rayon, h * 0.82)
    const points = [new THREE.Vector3(-rayon, 0, 0)]
    for (let i = 0; i <= 20; i++) {
      const a = i * Math.PI / 20
      points.push(new THREE.Vector3(-rayon * Math.cos(a), h - voute + voute * Math.sin(a), 0))
    }
    points.push(new THREE.Vector3(rayon, 0, 0))
    const film = new THREE.PlaneGeometry(1, 1, points.length - 1, 1)
    points.forEach(({ x, y }, i) => {
      film.attributes.position.setXYZ(i, x, y, -p / 2)
      film.attributes.position.setXYZ(i + points.length, x, y, p / 2)
    })
    film.computeVertexNormals()
    const ep = bas ? 0.012 : 0.021
    const arche = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 36, ep, 6, false)
    const nb = Math.min(32, Math.max(2, Math.ceil(p / 1.7)))
    const tubes: THREE.BufferGeometry[] = Array.from({ length: nb + 1 }, (_, i) =>
      arche.clone().translate(0, 0, (i / nb - 0.5) * p))
    for (const i of [1, 11, 21]) {
      const { x, y } = points[i]
      tubes.push(new THREE.CylinderGeometry(ep, ep, p, 6).rotateX(Math.PI / 2).translate(x, y, 0))
    }
    return { film, armature: mergeGeometries(tubes) }
  }, [l, p, bas])
  React.useEffect(() => () => { film.dispose(); armature.dispose() }, [film, armature])
  return (
    <>
      <mesh geometry={armature} castShadow receiveShadow>
        <meshStandardMaterial color="#b4c0bf" roughness={0.5} metalness={0.26} />
      </mesh>
      <mesh geometry={film}>
        <meshStandardMaterial color="#dcebe9" transparent opacity={0.15} depthWrite={false} side={THREE.DoubleSide} roughness={0.36} />
      </mesh>
    </>
  )
}
