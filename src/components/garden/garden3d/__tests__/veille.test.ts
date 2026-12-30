import { describe, expect, it } from "vitest"
import * as THREE from "three"
import { creerVeille } from "../veille"

const maille = (...m: THREE.Material[]) => new THREE.Mesh(new THREE.BufferGeometry(), m.length > 1 ? m : m[0])

describe("veille des matières à préparer", () => {
  it("signale une seule fois chaque matière nouvelle, même cachée ou partagée", () => {
    const veille = creerVeille(), scene = new THREE.Scene(), bois = new THREE.MeshBasicMaterial(), feuille = new THREE.MeshBasicMaterial()
    const tronc = maille(bois)
    scene.add(tronc)
    expect(veille(scene)).toEqual([scene])
    expect(veille(scene)).toEqual([])

    scene.add(maille(bois))
    expect(veille(scene)).toEqual([])

    const arbre = maille(bois, feuille), groupe = new THREE.Group().add(arbre)
    groupe.visible = false
    scene.add(groupe)
    expect(veille(scene)).toEqual([arbre])
    expect(veille(scene)).toEqual([])
  })

  it("refait toute la scène quand les ombres ou les reflets changent", () => {
    const veille = creerVeille(), scene = new THREE.Scene(), soleil = new THREE.DirectionalLight()
    scene.add(maille(new THREE.MeshBasicMaterial()), soleil)
    veille(scene)
    soleil.castShadow = true
    expect(veille(scene)).toEqual([scene])
    scene.environment = new THREE.Texture()
    expect(veille(scene)).toEqual([scene])
    expect(veille(scene)).toEqual([])
  })
})
