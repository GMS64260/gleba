import * as React from "react"
import * as THREE from "three"
import { contacts, type implantation } from "./implantation"
import { SOL } from "./Sol"

/** Intersection exacte de deux disques, illustrée au sol par des hachures
 * visibles à travers le couvert végétal, uniquement en mode analyse. */
export function Contacts({ lots }: { lots: ReturnType<typeof implantation> }) {
  const zones = React.useMemo(() => {
    const sommets: number[] = []
    for (const { a, b, distance } of contacts(lots)) {
      const angle = Math.atan2(b.z - a.z, b.x - a.x)
      const dx = Math.cos(angle),
        dz = Math.sin(angle)
      const r = a.size / 2,
        s = b.size / 2
      const min = Math.max(-r, distance - s),
        max = Math.min(r, distance + s)
      // Repère pour les tout premiers contacts encore inférieurs à un pixel.
      if (max - min < 0.02) {
        const cx = a.x + (dx * (min + max)) / 2,
          cz = a.z + (dz * (min + max)) / 2
        const cercle = (i: number, rayon: number) => {
          const t = (Math.PI * i) / 12
          sommets.push(cx + rayon * Math.cos(t), SOL + 0.02, cz + rayon * Math.sin(t))
        }
        for (let i = 0; i < 24; i++) {
          cercle(i, 0.05)
          cercle(i, 0.065)
          cercle(i + 1, 0.05)
          cercle(i, 0.065)
          cercle(i + 1, 0.065)
          cercle(i + 1, 0.05)
        }
      }
      function point(i: number, sens: number) {
        const x = min + ((max - min) * i) / 16
        const z = sens * Math.sqrt(Math.max(0, Math.min(r * r - x * x, s * s - (x - distance) ** 2)))
        sommets.push(a.x + x * dx - z * dz, SOL + 0.02, a.z + x * dz + z * dx)
      }
      for (let i = 0; i < 16; i++) {
        point(i, -1)
        point(i, 1)
        point(i + 1, 1)
        point(i, -1)
        point(i + 1, 1)
        point(i + 1, -1)
      }
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute("position", new THREE.Float32BufferAttribute(sommets, 3))
    return geo
  }, [lots])
  React.useEffect(() => () => zones.dispose(), [zones])
  if (!zones.attributes.position.count) return null
  return (
    <mesh geometry={zones} renderOrder={20}>
      <shaderMaterial
        transparent
        depthTest={false}
        depthWrite={false}
        side={THREE.DoubleSide}
        forceSinglePass
        vertexShader="void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }"
        fragmentShader="void main(){
          float bande = step(.58, fract((gl_FragCoord.x-gl_FragCoord.y)/10.));
          gl_FragColor=vec4(1.,.57,.12,.38+.53*bande);
        }"
      />
    </mesh>
  )
}
