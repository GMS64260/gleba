import * as React from "react"
import * as THREE from "three"
import { rnd } from "./procedural"

const tour = Math.PI * 2
const eau = 0.021

/** La mare est dessinée en mètres. Même contour pour l'eau, la grève et les plantations. */
function mare(l: number, p: number) {
  let graine = 234
  const rand = () => rnd(++graine)
  const echelle = Math.min(1, l / 2.45, p / 2.45)

  function rive(a: number, r: number) {
    const d = 0.78 + 0.062 * Math.sin(3 * a) + 0.028 * Math.cos(5 * a + 1.2) + 0.013 * Math.sin(12 * a)
    return new THREE.Vector3(Math.cos(a) * d * r * l / 2, 0, Math.sin(a) * d * r * p / 2)
  }

  // Une passe pour l'eau et une seule pour tous les éléments solides.
  const positions: number[] = [], couleurs: number[] = [], indices: number[] = []
  const ton = new THREE.Color()
  function sommet(x: number, y: number, z: number, couleur: number, intensite = 1) {
    positions.push(x, y, z)
    ton.setHex(couleur).multiplyScalar(intensite)
    couleurs.push(ton.r, ton.g, ton.b)
  }
  function fermer() {
    const g = new THREE.BufferGeometry()
    g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
    g.setAttribute("color", new THREE.Float32BufferAttribute(couleurs, 3))
    g.setIndex(indices.slice())
    g.computeVertexNormals()
    positions.length = couleurs.length = indices.length = 0
    return g
  }

  const n = 96
  function couronne(r: number, y: number, couleur: number, bruit = 0) {
    const s = positions.length / 3
    for (let i = 0; i < n; i++) {
      const { x, z } = rive(i * tour / n, r + bruit * (rand() - 0.5))
      sommet(x, y + bruit * rand() * 0.23, z, couleur, 1 + (rand() - 0.5) * (bruit ? 0.33 : 0.024))
      const u = s + i, v = s + (i + 1) % n
      if (s === 1) indices.push(0, v, u)
      if (s >= n) indices.push(u - n, v - n, u, v - n, v, u)
    }
  }
  sommet(0, eau, 0, 0x104841)
  couronne(0.52, eau, 0x20564e)
  couronne(0.84, eau, 0x41695a)
  couronne(0.95, eau, 0x4d6350)
  couronne(1, eau, 0x242d23)
  const bassin = fermer()
  couronne(0.93, -0.01, 0x24261b)
  couronne(0.988, 0.026, 0x524732, 0.037)
  couronne(1.055, 0.028, 0x74664a, 0.068)
  couronne(1.11, -0.026, 0x55542f, 0.044)

  // Galets à flancs irréguliers. Le bas plus sombre simule la ligne humide.
  const pierres = [0x999483, 0x68665e, 0xb9ae9e, 0x8c8070, 0x827a69, 0x716d65]
  const compte = Math.ceil(27 * (l + p))
  for (let i = 0; i < compte; i++) {
    const a = i * tour / compte
    const grand = i % 3 === 0
    const { x, z } = rive(a, 1.01 + (rand() - 0.44) * (grand ? 0.058 : 0.18))
    const r = (grand ? 0.063 + rand() * 0.077 : 0.018 + rand() * 0.046) * echelle
    const h = r * (0.32 + rand() * 0.63)
    const couleur = pierres[Math.floor(rand() * pierres.length)]
    const angle = a + rand() * 1.4
    const s = positions.length / 3
    const cote = Math.cos(angle), face = Math.sin(angle)
    const v = 0.78 + rand() * 0.42
    for (let j = 0; j < 3; j++) {
      for (let k = 0; k < 7; k++) {
        const d = r * (j === 2 ? 0.66 : 1) * (0.81 + rand() * 0.31)
        const dx = Math.cos(tour * k / 7) * d * 0.74, dz = Math.sin(tour * k / 7) * d
        const y = j ? 0.025 + h * ((j - 1) * 0.58 + rand() * 0.22) : -0.01
        sommet(x + dx * cote - dz * face, y, z + dx * face + dz * cote, couleur, v * (j === 0 ? 0.19 : j === 1 ? 0.67 : 0.96))
        const b = s + j * 7 + k, c = s + j * 7 + (k + 1) % 7
        if (j) indices.push(b - 7, b, c - 7, c - 7, b, c)
        if (j === 2) indices.push(b, s + 21, c)
      }
    }
    sommet(x, 0.025 + h, z, couleur, v * 1.08)
  }

  // Rubans recourbés pour les feuilles d'iris et les pétales.
  function lame(x: number, y: number, z: number, a: number, h: number, port: number, largeur: number, couleur: number) {
    const s = positions.length / 3
    for (let j = 0; j <= 4; j++) {
      const t = j / 4
      const d = port * t * t
      const b = largeur * (j === 4 ? 0.015 : 0.45 + Math.sin(Math.PI * t) * 0.55)
      for (const sens of [-1, 1]) {
        sommet(x + Math.cos(a) * d + sens * b * Math.sin(a), y + h * t - d * 0.45,
          z + Math.sin(a) * d - sens * b * Math.cos(a), couleur, 0.38 + t * 0.74 + sens * 0.11)
      }
      const u = s + 2 * j
      if (j) indices.push(u - 2, u - 1, u, u, u - 1, u + 1)
    }
  }
  function tige(x: number, z: number, y: number, h: number, r: number, couleur: number) {
    const debut = positions.length / 3
    for (let j = 0; j < 6; j++) {
      const dx = r * Math.cos(j * tour / 6), dz = r * Math.sin(j * tour / 6)
      sommet(x + dx, y, z + dz, couleur, 0.63)
      sommet(x + dx, y + h, z + dz, couleur)
      const u = debut + j * 2, v = debut + ((j + 1) % 6) * 2
      indices.push(u, u + 1, v, v, u + 1, v + 1)
      if (j > 0 && j < 5) indices.push(debut + 1, v + 1, u + 1)
    }
  }
  for (const [a, taille, iris] of [[4.13, 0.69, 0], [4.71, 0.41, 1], [3.77, 0.49, 0], [2.41, 0.34, 1], [0.32, 0.28, 0]]) {
    for (let i = 0; i < 13; i++) {
      const { x, z } = rive(a + 0.31 * (rand() - 0.5), 0.85 + rand() * 0.12)
      const h = taille * (0.62 + rand() * 0.5) * echelle
      const couleur = [0x557328, 0x708e29, 0x546334, 0x809447][i % 4]
      for (let j = 0; j < 8; j++) {
        lame(x, 0, z, j * 2.4 + i, h * (0.58 + 0.4 * rand()), h * (0.08 + rand() * 0.58), iris ? 0.019 : 0.011, couleur)
      }
      if (i % 4 !== 0) continue
      tige(x, z, 0, h, 0.0045, couleur)
      if (iris) {
        for (let k = 0; k < 6; k++) {
          lame(x, h, z, k * tour / 6 + a, k % 2 ? 0.025 : 0.059, k % 2 ? 0.052 : 0.022, 0.016, 0xffc526)
        }
      } else {
        tige(x, z, h, 0.109 * echelle, 0.012, 0x603825)
        tige(x, z, h + 0.109 * echelle, 0.029, 0.002, 0x986c3c)
      }
    }
  }

  // Nénuphars avec échancrure, nervures et quelques fleurs blanches.
  for (const [a, d] of [[2.93, 0.53], [5.65, 0.61], [1.73, 0.68]]) {
    for (let j = 0; j < 6; j++) {
      const { x, z } = rive(a + 0.49 * (rand() - 0.5), d + 0.28 * (rand() - 0.5))
      const s = positions.length / 3
      const y = eau + 0.004 + j * 0.0016
      const r = (0.053 + rand() * 0.075) * echelle
      const azimut = rand() * tour
      const c = j % 3 ? 0x698d36 : 0x477441
      sommet(x, y, z, c, 0.56)
      for (let k = 0; k < 21; k++) {
        const t = azimut + k * (tour - 0.37) / 20
        sommet(x + r * Math.cos(t), y + rand() * 0.006, z + r * Math.sin(t) * 0.88, c, k % 2 ? 0.81 : 1.14)
        if (k) indices.push(s, s + k + 1, s + k)
      }
      if (j === 5 && d < 0.68) {
        for (let k = 0; k < 18; k++) {
          lame(x, y + 0.006, z, 2.4 * k, 0.048 + k * 0.0012, 0.064 - k * 0.0027, 0.014, k > 13 ? 0xffca53 : 0xfff0de)
        }
      }
    }
  }
  const berges = fermer()
  // Garder les extrémités des feuilles et des galets dans le gabarit du plan.
  berges.computeBoundingBox()
  const { min, max } = berges.boundingBox!
  const sx = Math.min(1, l / (2 * Math.max(max.x, -min.x)))
  const sz = Math.min(1, p / (2 * Math.max(max.z, -min.z)))
  berges.scale(sx, 1, sz)
  bassin.scale(sx, 1, sz)
  return { bassin, berges }
}

/** L'éclat dépend de l'angle de vue, sans seconde caméra pour les reflets. */
const reflets: THREE.MeshPhongMaterial["onBeforeCompile"] = shader => {
  shader.vertexShader = "varying vec2 mareUV;\n" + shader.vertexShader.replace(
    "#include <begin_vertex>", "#include <begin_vertex>\n mareUV = position.xz;"
  )
  shader.fragmentShader = "varying vec2 mareUV;\n" + shader.fragmentShader
    .replace("#include <normal_fragment_maps>", `
      #include <normal_fragment_maps>
      vec2 p = mareUV;
      float vent = sin(p.y * 19. + sin(p.x * 9.)) + sin(p.x * 31. + p.y * 38.);
      vec2 onde = p - vec2(.15, .12);
      float r = length(onde);
      float ride = sin(r * 126.) * (1. - smoothstep(.08, .36, r));
      vec2 pente = vec2(sin(29. * p.x + vent), sin(75. * p.y + vent * 2.));
      pente += .68 * vec2(sin(94. * p.y + p.x * 72.), cos(153. * p.y + vent));
      pente += 1.5 * ride * onde / max(.001, r);
      normal = normalize(normal + mat3(viewMatrix) * vec3(pente.x, 0., pente.y) * .044);
    `)
    .replace("#include <opaque_fragment>", `
      vec3 vue = normalize(vViewPosition);
      float fresnel = .029 + .8 * pow(1. - clamp(dot(normal, vue), 0., 1.), 3.2);
      vec3 reflet = inverseTransformDirection(reflect(-vue, normal), viewMatrix);
      float arbres = .23 + .08 * sin(reflet.x * 36.0 + reflet.z * 14.0) + .05 * sin(reflet.z * 63.);
      vec3 ciel = mix(vec3(.045,.109,.066), vec3(.54,.77,.96), smoothstep(arbres, arbres + .24, reflet.y));
      outgoingLight = mix(outgoingLight, ciel, fresnel);
      #include <opaque_fragment>
    `)
}

export function Mare({ l, p }: { l: number; p: number }) {
  const { bassin, berges } = React.useMemo(() => mare(l, p), [l, p])
  React.useEffect(() => () => { bassin.dispose(); berges.dispose() }, [bassin, berges])
  return (
    <>
      <mesh geometry={bassin} receiveShadow>
        <meshPhongMaterial vertexColors shininess={115} specular="#a4c7cd" onBeforeCompile={reflets} />
      </mesh>
      <mesh geometry={berges} castShadow receiveShadow>
        <meshStandardMaterial vertexColors roughness={0.88} side={THREE.DoubleSide} />
      </mesh>
    </>
  )
}
