import React from "react"
import * as THREE from "three"
import { rnd } from "../../src/components/garden/garden3d/procedural"
import { saisonArbre } from "../../src/components/garden/garden3d/saisons"

// Coordonnées du grand potager de démonstration, en mètres.
const troncs = [
  [-1.9, 19.55],
  [-2.13, 3.4],
  [-2.3, 13.2],
]
const touffes = [
  // Centre, rayons de dispersion, couleur des fleurs.
  [-4.18, -0.43, 0.44, 0.72, 0xf5c140],
  [-4.48, 2.1, 0.3, 1.3, 0xfff7dc],
  [-3.91, 5.75, 0.58, 0.7, 0xa08cde],
  [-3.38, 6.53, 0.39, 0.56, 0xffe6f4],
  [-1.25, 6.62, 0.49, 0.5, 0xf6c84c],
  [-3.92, 8.85, 0.56, 0.74, 0xfff7dc],
  [-2.96, 9.58, 0.74, 0.36, 0x998de2],
  [-4.45, 12.79, 0.49, 1.27, 0xfbce48],
  [-4.09, 15.55, 0.61, 0.76, 0xffebcd],
  [-4.36, 20.78, 0.53, 1.38, 0xe06a4a],
  [-3.87, 22.09, 0.42, 0.49, 0xfcf1dc],
  [-4.42, 23.61, 0.36, 0.71, 0xf3be46],
]

const tour = 2 * Math.PI
function libre(x, z) {
  // Dégager l'allée, la surface de l'eau et le terrain sous l'ombre du pommier.
  if (x > -0.24 || (x > -2.35 && z > 11 && z < 12.22)) return false
  if (x > -1.65 && z > 15.1 && z < 21.3) return false
  return ((x + 2.38) / 1.53) ** 2 + ((z - 7.97) / 1.4) ** 2 > 1
}

function vegetation(saison) {
  const pos = [],
    couleurs = [],
    indices = []
  const ton = new THREE.Color()
  function sommet(x, y, z, c, v = 1) {
    pos.push(x, y, z)
    ton.setHex(c).multiplyScalar(v)
    couleurs.push(ton.r, ton.g, ton.b)
  }
  const sec = saison < 2 || saison === 6
  const verts = sec ? [0x827a37, 0x9b843b, 0x9c924f, 0x72743d] : [0x829934, 0xadc354, 0x5b892e, 0x97ab3a]
  function herbes(x, z, hauteur, graine) {
    if (!libre(x, z)) return
    const c = verts[Math.floor(rnd(graine) * 4)]
    for (let k = 0; k < 6; k++) {
      const t = graine + k * 2.4
      const u = Math.cos(t),
        v = Math.sin(t)
      const h = hauteur * (0.48 + rnd(graine + k) * 0.68) * (saison < 2 ? 0.54 : 1)
      const d = 0.024 + h * rnd(graine - k) * 0.83
      const i = pos.length / 3
      sommet(x + 0.018 * u - 0.008 * v, -0.005, z + 0.018 * v + 0.008 * u, c, 0.17)
      sommet(x + 0.018 * u + 0.008 * v, -0.005, z + 0.018 * v - 0.008 * u, c, 0.35)
      sommet(x + d * u + 0.018, h, z + d * v, c, 1.42)
      indices.push(i, i + 1, i + 2)
    }
  }

  // Des îlots de densité variable le long de la clôture et quelques repousses sous les fruitiers.
  for (let i = 0; i < 980; i++) {
    const z = -1.71 + rnd(i) * 26
    const masse = 0.53 + Math.sin(2.42 * z) * 0.25 + Math.sin(5.2 * z) * 0.21
    herbes(-4.64 + rnd(i + 1000) * (0.21 + 0.62 * masse), z, 0.08 + masse * 0.17, i * 19)
  }
  for (const [x, z] of troncs) {
    for (let i = 0; i < 192; i++) {
      const a = i * 2.4 + z
      const r = 0.21 + rnd(x + i) ** 2 * 1.31
      herbes(x + Math.cos(a) * r, z + Math.sin(a) * r, 0.05 + 0.14 / (1 + 6 * (r - 0.21)), i * 31 + z)
    }
    if (saison === 6) {
      for (let j = 0; j < 65; j++) {
        const a = j * 2.4 + x,
          r = 0.17 + rnd(j + z) * 1.55
        const dx = x + r * Math.cos(a),
          dz = z + r * Math.sin(a)
        if (!libre(dx, dz)) continue
        const c = [0x8e4521, 0xc08630, 0x8a602e, 0xbd913d][j % 4]
        const i = pos.length / 3
        const u = Math.cos(j) * 0.054,
          v = Math.sin(j) * 0.054
        sommet(dx - u, 0.003, dz - v, c, 0.59)
        sommet(dx - v * 0.52, 0.015, dz + u * 0.52, c, 0.87)
        sommet(dx + u, 0.009, dz + v, c, 1.2)
        sommet(dx + v * 0.49, 0.012, dz - u * 0.49, c)
        indices.push(i, i + 1, i + 2, i, i + 2, i + 3)
      }
    }
  }

  touffes.forEach(([cx, cz, rx, rz, c], k) => {
    for (let j = 0; j < 68; j++) {
      const s = 3000 + k * 117 + j
      const a = j * 2.4,
        r = Math.sqrt(rnd(s))
      const x = cx + Math.cos(a) * rx * r,
        z = cz + Math.sin(a) * rz * r
      herbes(x, z, 0.11 + 0.16 * (1 - r), s)
      if (sec || !libre(x, z) || j % (saison === 5 ? 5 : 3)) continue
      const i = pos.length / 3
      const h = 0.16 + rnd(s + 110) * 0.18
      const tx = x + Math.cos(s) * 0.043,
        tz = z + Math.sin(s) * 0.043
      sommet(x - 0.005, 0, z, 0x456125)
      sommet(x + 0.005, 0, z, 0x688743)
      sommet(tx, h, tz, 0x8ea536)
      indices.push(i, i + 1, i + 2)
      // Corolle irrégulière, cœur doré et pétales un peu relevés.
      const taille = 0.018 + rnd(s + 211) * 0.019
      sommet(tx, h + 0.003, tz, 0xf1a421)
      for (let b = 0; b < 12; b++) {
        const angle = (b * tour) / 12 + s
        const rayon = taille * (b % 2 ? 1 : 0.53)
        sommet(tx + Math.cos(angle) * rayon, h + rayon * 0.41, tz + Math.sin(angle) * rayon, c, b % 2 ? 1.47 : 0.88)
        indices.push(i + 3, i + 4 + ((b + 1) % 12), i + 4 + b)
      }
    }
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute("color", new THREE.Float32BufferAttribute(couleurs, 3))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}

export function Bordures({ semaine }) {
  const { saison } = saisonArbre(semaine)
  const geo = React.useMemo(() => vegetation(saison), [saison])
  React.useEffect(() => () => geo.dispose(), [geo])
  return (
    <mesh geometry={geo} receiveShadow>
      <meshLambertMaterial vertexColors side={THREE.DoubleSide} />
    </mesh>
  )
}
