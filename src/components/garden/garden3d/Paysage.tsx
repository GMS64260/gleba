import * as React from "react"
import * as THREE from "three"

const tour = Math.PI * 2

// Le décor de la démonstration reste stable quand on déplace le curseur.
function generateur(graine: number) {
  let n = graine
  return () => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0
    return n / 4294967296
  }
}

/** Crêtes à différentes profondeurs. Le pied du premier coteau passe sous le pré. */
function coteaux(automne: boolean) {
  const rand = generateur(53)
  const n = 240
  const geo = new THREE.PlaneGeometry(1, 1, n, 24)
  const pos = geo.attributes.position
  const tons: number[] = []
  const lande = new THREE.Color(automne ? "#a79657" : "#899d55")
  const foret = new THREE.Color("#355744")
  const brume = new THREE.Color("#738fa1")
  const ton = new THREE.Color()
  for (let j = 0; j <= 24; j++) {
    const plan = Math.floor(j / 8)
    const phase = plan * 17
    for (let i = 0; i <= n; i++) {
      const t = (i % n) * tour / n
      const r = 2.09 + j * 0.111 + 0.11 * Math.sin(4 * t) + 0.13 * Math.sin(2 * t + 0.3)
      const relief = 0.29 + plan * 0.17 + 0.105 * Math.sin(3 * t + phase)
        + 0.064 * Math.cos(7 * t - phase) + 0.028 * Math.cos(17 * t + phase)
        + 0.028 * Math.sin(27 * t) + 0.018 * Math.sin(53 * t + phase) + (i % n ? rand() : 0.5) * 0.031
      const pente = Math.sin(Math.PI * (j % 8) / 8)
      const y = -0.038 + plan * 0.083 + relief * pente
      pos.setXYZ(j * (n + 1) + i, r * Math.cos(t), y, r * Math.sin(t))
      const clairiere = 0.38 + 0.26 * Math.cos(6 * t + j * 0.42) + 0.18 * Math.sin(t * 21 - j) + rand() * 0.17
      ton.lerpColors(foret, lande, clairiere).lerp(brume, 0.21 + plan * 0.27)
      tons.push(ton.r, ton.g, ton.b)
    }
  }
  geo.setAttribute("color", new THREE.Float32BufferAttribute(tons, 3))
  geo.computeVertexNormals()
  return geo
}

/** Quatre silhouettes ramifiées en une texture. Les ramures persistent en hiver. */
function ramures(saison: number) {
  const canvas = document.createElement("canvas")
  canvas.width = 1024
  canvas.height = 384
  const ctx = canvas.getContext("2d")!
  const pousse = [0, 0.12, 0.45, 0.78, 1, 1, 0.88][saison] ?? 1
  for (let i = 0; i < 4; i++) {
    const rand = generateur(i * 181 + 34)
    const feuille = generateur(i * 71 + 424)
    ctx.save()
    ctx.beginPath()
    ctx.rect(i * 256, 0, 256, 384)
    ctx.clip()
    ctx.translate(128 + i * 256, 384)
    ctx.scale(0.82, 1)
    ctx.lineCap = "round"
    function branche(x: number, y: number, longueur: number, angle: number, ordre: number) {
      const bx = x + Math.sin(angle) * longueur
      const by = y - Math.cos(angle) * longueur
      ctx.strokeStyle = "#ba947b"
      ctx.lineWidth = 0.75 + ordre * ordre * 0.27
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(bx, by)
      ctx.stroke()
      if (ordre > 0) {
        for (const sens of [-1, 0, 1]) {
          const a = angle * 0.69 + sens * (0.32 + rand() * 0.68) + (rand() - 0.5) * 0.41
          branche(bx, by, longueur * (0.64 + rand() * 0.19 - Math.abs(sens) * 0.14), a, ordre - 1)
        }
      } else {
        const valeur = 0.52 - by * 0.0012 + feuille() * 0.23
        for (let j = 0; j < 42; j++) {
          const a = feuille() * tour, r = Math.sqrt(feuille()) * 20
          const v = Math.floor((0.63 + feuille() * 0.39) * valeur * 255)
          const rayon = (1.2 + feuille() * 3.2) * pousse
          if (rayon < 0.2) continue
          ctx.fillStyle = `rgb(${v},${v},${v})`
          ctx.beginPath()
          ctx.arc(bx + r * Math.cos(a), by + r * Math.sin(a), rayon, 0, tour)
          ctx.fill()
        }
      }
    }
    branche(0, 4, 97, 0.08 * (rand() - 0.5), 5)
    ctx.restore()
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

function bosquets(saison: number) {
  const rand = generateur(92)
  const positions: number[] = [], couleurs: number[] = [], uv: number[] = [], indices: number[] = []
  const sol: number[] = [], ombres: number[] = []
  const vert = new THREE.Color(saison === 6 ? "#945634" : "#386145")
  const or = new THREE.Color(saison === 6 ? "#e4a442" : "#92ad52")
  const ton = new THREE.Color()
  for (let i = 0; i < 35; i++) {
    const centre = rand() * tour
    const rayon = 1.26 + rand() * 0.32
    const taille = 0.14 + rand() * 0.35
    for (let j = 0; j < 13; j++) {
      const a = centre + (rand() - 0.5) * 0.58
      const r = rayon + rand() * 0.23
      const x = Math.cos(a) * r, z = Math.sin(a) * r
      const h = taille * (0.33 + 0.81 * rand())
      const largeur = h * (0.48 + rand() * 0.71)
      ton.lerpColors(vert, or, rand() ** 2).multiplyScalar(0.82 + rand() * 0.4)
      // Trois pans croisés décalés pour garder du volume quand on tourne.
      for (let k = 0; k < 3; k++) {
        const s = positions.length / 3
        const u = Math.floor(rand() * 4) * 0.25
        const angle = k * Math.PI / 3 + a
        const dx = Math.cos(angle) * largeur / 2, dz = Math.sin(angle) * largeur / 2
        for (const v of [0, 1]) {
          for (const signe of [-1, 1]) {
            positions.push(x + signe * dx + dz * v * 0.14, h * v, z + signe * dz - dx * v * 0.14)
            uv.push(u + (signe === 1 ? 0.248 : 0.002), v)
            const f = v ? 1.17 : 0.52
            couleurs.push(ton.r * f, ton.g * f, ton.b * f)
          }
        }
        indices.push(s, s + 1, s + 2, s + 1, s + 3, s + 2)
      }
      // Ombre de contact hors de la zone couverte par la carte d'ombres du jardin.
      for (let k = 0; k < 9; k++) {
        sol.push(x, 0.0005, z)
        ombres.push(0, 0.014, 0.012, 0.57)
        for (const t of [k * tour / 9, (k + 1) * tour / 9]) {
          sol.push(x + largeur * 0.69 * Math.cos(t), 0.0005, z + largeur * 0.6 * Math.sin(t))
          ombres.push(0, 0.014, 0.012, 0)
        }
      }
    }
  }
  const arbres = new THREE.BufferGeometry()
  arbres.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
  arbres.setAttribute("color", new THREE.Float32BufferAttribute(couleurs, 3))
  arbres.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2))
  arbres.setIndex(indices)
  const contact = new THREE.BufferGeometry()
  contact.setAttribute("position", new THREE.Float32BufferAttribute(sol, 3))
  contact.setAttribute("color", new THREE.Float32BufferAttribute(ombres, 4))
  return { arbres, contact }
}

function fleurs(saison: number) {
  const rand = generateur(51)
  const positions: number[] = [], couleurs: number[] = []
  const sec = saison < 2 || saison === 6
  const vert = new THREE.Color(sec ? "#a89155" : "#809737")
  const or = new THREE.Color(sec ? "#bea262" : "#bec568")
  const ton = new THREE.Color()
  const petales = ["#fff7dd", "#f7ba36", "#e7d8ff", "#db553a"].map(c => new THREE.Color(c))
  for (let i = 0; i < 210; i++) {
    const a = rand() * tour, r = 1.028 + rand() * 0.62 + 0.26 * Math.sin(a * 4) ** 2
    const teinte = petales[i % 4]
    const hauteur = rand() * 0.019 + 0.005
    for (let j = 0; j < 54; j++) {
      const b = a + (rand() - 0.5) * 0.28
      const d = r + (rand() - 0.5) * 0.18
      const x = d * Math.cos(b), z = d * Math.sin(b)
      const h = hauteur * (rand() * 0.66 + 0.47)
      ton.lerpColors(vert, or, rand() * 0.75)
      for (let k = 0; k < 4; k++) {
        const t = 2.4 * k + b
        const dx = Math.cos(t) * 0.00165, dz = Math.sin(t) * 0.00165
        positions.push(x - dx, 0, z - dz, x + dx, 0, z + dz, x + 3 * dz, h * (1 - k * 0.14), z - 3 * dx)
        couleurs.push(0.045, 0.063, 0.008, 0.064, 0.09, 0.012, ton.r, ton.g, ton.b)
      }
      if (!sec && j % (saison === 2 ? 3 : 7) === 0) {
        const s = 0.0028
        positions.push(x, h, z, x + s * 2, h + s, z - s * 2, x + s, h + s, z - s * 4)
        for (let k = 0; k < 3; k++) couleurs.push(teinte.r, teinte.g, teinte.b)
      }
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute("color", new THREE.Float32BufferAttribute(couleurs, 3))
  return geo
}

export function Paysage({ size, saison }: { size: number; saison: number }) {
  const relief = React.useMemo(() => coteaux(saison === 6), [saison])
  const bois = React.useMemo(() => bosquets(saison), [saison])
  const branches = React.useMemo(() => ramures(saison), [saison])
  const pre = React.useMemo(() => fleurs(saison), [saison])
  React.useEffect(() => () => {
    relief.dispose()
    bois.arbres.dispose()
    bois.contact.dispose()
    branches.dispose()
    pre.dispose()
  }, [relief, bois, branches, pre])
  return (
    <group scale={size}>
      <mesh geometry={relief}><meshLambertMaterial vertexColors side={THREE.DoubleSide} /></mesh>
      <mesh geometry={bois.arbres}>
        <meshBasicMaterial vertexColors map={branches} side={THREE.DoubleSide} alphaTest={0.35} />
      </mesh>
      <mesh geometry={bois.contact}>
        <meshBasicMaterial vertexColors transparent depthWrite={false} side={THREE.DoubleSide} forceSinglePass />
      </mesh>
      <mesh geometry={pre}><meshBasicMaterial vertexColors side={THREE.DoubleSide} /></mesh>
    </group>
  )
}
