import { describe, expect, it } from "vitest"
import * as THREE from "three"
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js"
import { triangles, type Modele } from "../GltfModels"
import { decouperHaie, placerHaie, tailler, type Coupe } from "../haie"
import { rnd } from "../procedural"

describe("haie du plan 3D", () => {
  it.each([
    [86, 1.5], [1.5, 55], [12, 2], [2, 12], [0.2, 4],
  ])("occupe le rectangle de %s × %s m autour du centre de l'objet", (largeur, longueur) => {
    const { instances, echelle, hauteurRelative } = placerHaie(largeur, longueur, 1.8)
    const [sx, sy, sz] = echelle
    const premier = instances[0], dernier = instances[instances.length - 1]
    expect(instances.length).toBeGreaterThan(1)
    for (const { x, z, size } of instances) {
      expect(largeur > longueur ? z : x).toBe(0)
      expect(size).toBe(Math.min(largeur, longueur))
      expect(size * 1.12 * hauteurRelative * sy).toBeCloseTo(1.8)
    }
    expect((premier.x - premier.size / 2) * sx).toBeCloseTo(-largeur / 2)
    expect((dernier.x + dernier.size / 2) * sx).toBeCloseTo(largeur / 2)
    expect((premier.z - premier.size / 2) * sz).toBeCloseTo(-longueur / 2)
    expect((dernier.z + dernier.size / 2) * sz).toBeCloseTo(longueur / 2)
  })

  it.each([[86, 1.5], [0.5, 300]])("garde un rang continu de 60 arbustes sur %s × %s m", (largeur, longueur) => {
    const { instances, echelle } = placerHaie(largeur, longueur, 1.5)
    expect(instances).toHaveLength(60)
    const axe = largeur > longueur ? "x" : "z"
    const facteur = axe === "x" ? echelle[0] : echelle[2]
    for (let i = 1; i < instances.length; i++) {
      const pas = (instances[i][axe] - instances[i - 1][axe]) * facteur
      expect(pas).toBeGreaterThan(0)
      expect(pas).toBeLessThan(instances[i].size * facteur)
    }
  })

  it("centre un seul arbuste pour une emprise carrée", () => {
    const { instances, echelle } = placerHaie(1.2, 1.2, 1.5)
    expect(instances).toHaveLength(1)
    expect(instances[0]).toMatchObject({ x: 0, z: 0, size: 1.2 })
    expect(echelle).toEqual([1, 1, 1])
  })
})

/** Un arbuste de synthèse : des rameaux plats de 34 cm en boule, quelques baies rondes, du bois. */
function arbuste(taille = 0.34): Modele {
  const rameaux = Array.from({ length: 300 }, (_, i) => new THREE.PlaneGeometry(taille, taille, 2, 2)
    .rotateX(rnd(i) * 6).rotateY(rnd(i + 0.5) * 6).translate(rnd(i * 2) * 2, 0.5 + rnd(i * 3) * 2, rnd(i * 5) * 2))
  const baies = Array.from({ length: 60 }, (_, i) => new THREE.SphereGeometry(0.02, 6, 4).translate(rnd(i), 1, rnd(i * 7)))
  const matiere = (name: string) => new THREE.MeshStandardMaterial({ name })
  return {
    parts: [
      { geometry: new THREE.CylinderGeometry(0.05, 0.05, 2), material: matiere("Bois • essai") },
      // Un modèle compressé a ses positions réduites et remises à l'échelle par la matrice.
      { geometry: mergeGeometries([...rameaux, ...baies]).scale(0.5, 0.5, 0.5), material: matiere("Limbes • essai"), matrix: new THREE.Matrix4().makeScale(2, 2, 2) },
    ],
    baseDim: 2, minY: 0, hauteur: 2.5, images: [], derives: new Map(),
  }
}

describe("haie taillée dans un modèle", () => {
  const essai = arbuste()
  const coupe = (c: Partial<Coupe> = {}): Coupe => ({ longueur: 1.8, epaisseur: 0.8, hauteur: 1.5, bouts: [false, false], garniture: 1, marcescent: false, ...c })
  const boite = (g: THREE.BufferGeometry) => new THREE.Box3().setFromBufferAttribute(g.attributes.position as THREE.BufferAttribute)

  it.each([[86, 1.5], [1.5, 55], [0.6, 8], [2, 2], [0.2, 0.3]])("découpe %s × %s m en tronçons jointifs, un bout libre à chaque extrémité", (largeur, longueur) => {
    const emprise = new THREE.Box3(), aires: number[] = [], libres: THREE.Vector3[] = []
    for (const { troncon: { longueur: l, epaisseur: e, hauteur: h, bouts }, instances } of decouperHaie(largeur, longueur, 1.5)) {
      expect(h).toBe(1.5)
      for (const { x, z, rotY } of instances) {
        const pose = new THREE.Matrix4().makeRotationY(rotY).setPosition(x, 0, z)
        const b = new THREE.Box3(new THREE.Vector3(-l / 2, 0, -e / 2), new THREE.Vector3(l / 2, h, e / 2)).applyMatrix4(pose)
        emprise.union(b)
        aires.push(l * e)
        bouts.forEach((libre, i) => { if (libre) libres.push(new THREE.Vector3(i ? l / 2 : -l / 2, 0, 0).applyMatrix4(pose)) })
      }
    }
    expect([emprise.min.x, emprise.max.x, emprise.min.z, emprise.max.z].map(v => +v.toFixed(6))).toEqual([-largeur / 2, largeur / 2, -longueur / 2, longueur / 2])
    expect(aires.reduce((a, b) => a + b, 0)).toBeCloseTo(largeur * longueur, 6)
    const axe = largeur > longueur ? "x" : "z"
    expect(libres.map(p => +p[axe].toFixed(6)).sort((a, b) => a - b)).toEqual([-Math.max(largeur, longueur) / 2, Math.max(largeur, longueur) / 2])
  })

  it.each([
    coupe(), coupe({ bouts: [true, true] }), coupe({ epaisseur: 0.2, hauteur: 0.3, bouts: [true, false] }),
    coupe({ longueur: 1, epaisseur: 3, hauteur: 4, bouts: [true, true] }), coupe({ longueur: 0.05, epaisseur: 0.01, bouts: [true, true] }),
  ])("tient dans $longueur × $epaisseur × $hauteur m, de près comme de loin", c => {
    for (const proche of [true, false]) {
      const [feuilles, coeur] = tailler(essai, c, proche)
      const { min, max } = boite(feuilles.geometry)
      const jeu = 0.041
      expect(min.y).toBeGreaterThanOrEqual(0)
      expect(max.y).toBeLessThan(c.hauteur + jeu)
      expect(Math.max(-min.z, max.z)).toBeLessThan(c.epaisseur / 2 + jeu)
      // La coupe est au ras des dimensions demandées, pas en retrait.
      expect(max.y).toBeGreaterThan(c.hauteur * 0.9)
      if (c.bouts[1]) expect(max.x).toBeLessThan(c.longueur / 2 + jeu)
      const dedans = boite(coeur.geometry)
      expect(dedans.max.y).toBeLessThan(c.hauteur)
      expect(dedans.max.z).toBeLessThan(Math.max(0.0101, c.epaisseur / 2))
      for (const nom of ["position", "normal", "uv", "color"]) {
        expect((feuilles.geometry.attributes[nom].array as Float32Array).every(Number.isFinite), nom).toBe(true)
      }
    }
  })

  it("couvre toute la surface sans trou notable, coutures comprises", () => {
    const { geometry } = tailler(essai, coupe(), true)[0]
    const { position } = geometry.attributes, index = geometry.index!.array
    // Aire de feuillage tournée vers +z, par cases de 30 cm, tronçon voisin compris.
    const cases = new Float32Array(6 * 5), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
    for (let i = 0; i < index.length; i += 3) {
      a.fromBufferAttribute(position, index[i]); b.fromBufferAttribute(position, index[i + 1]); c.fromBufferAttribute(position, index[i + 2])
      const milieu = a.clone().add(b).add(c).divideScalar(3)
      if (milieu.z < 0.2) continue
      const x = ((milieu.x + 0.9) % 1.8 + 1.8) % 1.8
      cases[Math.min(5, Math.floor(x / 0.3)) + 6 * Math.min(4, Math.floor(milieu.y / 0.3))] += Math.abs(b.sub(a).cross(c.sub(a)).z) / 2
    }
    expect(Math.min(...cases) / 0.09).toBeGreaterThan(1.5)
  })

  it("reste léger de loin, laisse les baies de côté et se refait à l’identique", () => {
    const [pres, loin] = [true, false].map(p => tailler(essai, coupe(), p))
    expect(triangles(pres)).toBeLessThan(9000)
    expect(triangles(loin)).toBeLessThan(2000)
    expect(triangles(loin)).toBeLessThan(triangles(pres) / 3)
    // Que des rameaux de huit triangles et de neuf sommets.
    expect((triangles(pres) - 12) % 8).toBe(0)
    expect(pres[0].geometry.attributes.position.count / 9 * 8).toBe(triangles(pres) - 12)
    expect(tailler(essai, coupe(), true)[0].geometry.attributes.position.array).toEqual(pres[0].geometry.attributes.position.array)
  })

  it("éclaircit et brunit la haie d’hiver, sans toucher au modèle", () => {
    const ete = tailler(essai, coupe(), true), hiver = tailler(essai, coupe({ garniture: 0.5, marcescent: true }), true)
    expect(triangles(hiver)).toBeLessThan(0.7 * triangles(ete))
    const teinte = (p: typeof ete) => (p[0].material as THREE.MeshStandardMaterial).color.getHexString()
    expect(teinte(hiver)).not.toBe(teinte(ete))
    // Le rouge des feuilles d'automne n'est pas renforcé : de loin, la haie passerait pour un mur de briques.
    const { r, g, b } = (hiver[0].material as THREE.MeshStandardMaterial).color
    expect(r).toBeLessThanOrEqual(g)
    expect(b).toBeGreaterThan(g)
    expect(essai.parts[1].material).not.toBe(ete[0].material)
    expect((essai.parts[1].material as THREE.MeshStandardMaterial).color.getHexString()).toBe("ffffff")
  })

  it("renonce si le modèle n’a pas de feuillage", () => {
    const nu = { ...arbuste(), parts: essai.parts.slice(0, 1) }
    expect(tailler(nu, coupe(), true)).toEqual([])
  })
})
