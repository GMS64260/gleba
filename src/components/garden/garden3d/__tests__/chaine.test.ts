import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest"
import * as THREE from "three"
import { coderFondu } from "../fondu"
import { chargerGlb, creerCacheGlb, creerImages, empreinte, PannePassagere, PRIORITE, reduire, type GltfInstance, type Modele } from "../GltfModels"
import { Lot, poserPied, Regie, type Forme, type Plantation } from "../lots"
import type { Modele3D } from "../modeles"

const octets = (...valeurs: number[]) => new Uint8Array(valeurs).buffer

/** Laisse passer les promesses et les files d'attente en cours. */
const souffler = () => new Promise(r => setTimeout(r, 0))

function piece(nom = "Limbes", finesse = 1): Modele["parts"][number] {
  const geometry = new THREE.BoxGeometry(1, 1, 1, finesse, finesse, finesse).translate(0, 0.5, 0)
  return { geometry, material: new THREE.MeshStandardMaterial({ name: nom }) }
}
const modele = (finesse = 1): Modele => ({ parts: [piece("Limbes", finesse)], baseDim: 1, minY: 0, hauteur: 1, images: [], derives: new Map() })

describe("images partagées entre les modèles", () => {
  it("reconnaît deux fichiers identiques et rien d’autre", () => {
    const image = Array.from({ length: 1001 }, (_, i) => (i * 37) % 251)
    expect(empreinte(octets(...image))).toBe(empreinte(octets(...image)))
    const autre = [...image]
    autre[1000] ^= 1
    expect(empreinte(octets(...autre))).not.toBe(empreinte(octets(...image)))
    expect(empreinte(octets(0, 0))).not.toBe(empreinte(octets(0, 0, 0)))
  })

  it("décode une fois, garde jusqu’au dernier usage, puis ferme", async () => {
    const images = creerImages()
    const close = vi.fn(), decoder = vi.fn(async () => new THREE.Source({ width: 10, height: 10, close }))
    const [a, b] = await Promise.all([images.emprunter("x", decoder), images.emprunter("x", decoder)])
    expect(a).toBe(b)
    expect(decoder).toHaveBeenCalledTimes(1)
    expect(images.octets()).toBeGreaterThan(400)
    images.rendre("x")
    expect(images.nombre()).toBe(1)
    images.rendre("x")
    await souffler()
    expect(images.nombre()).toBe(0)
    expect(close).toHaveBeenCalledTimes(1)
  })

  it("oublie une image illisible, pour la relire au besoin", async () => {
    const images = creerImages()
    await expect(images.emprunter("x", async () => { throw new Error("illisible") })).rejects.toThrow("illisible")
    await souffler()
    expect(images.nombre()).toBe(0)
  })
})

describe("images allégées pour un téléphone", () => {
  const image = (width: number, height = width) => ({ width, height, close: vi.fn() })
  const decoupeur = (faire = (o: { resizeWidth: number; resizeHeight: number }) => image(o.resizeWidth, o.resizeHeight)) => {
    const f = vi.fn(async (_: unknown, o: { resizeWidth: number; resizeHeight: number }) => faire(o))
    vi.stubGlobal("createImageBitmap", f)
    return f
  }
  afterEach(() => { vi.unstubAllGlobals() })

  it("divise par deux chaque côté et rend l’image d’origine", async () => {
    decoupeur()
    const grande = image(1024, 512), source = await reduire(new THREE.Source(grande))
    expect([source.data.width, source.data.height]).toEqual([512, 256])
    expect(grande.close).toHaveBeenCalledTimes(1)
  })

  it("laisse les petites images, et tout ce que le navigateur ne sait pas réduire", async () => {
    const reduit = decoupeur()
    const petite = image(256)
    expect((await reduire(new THREE.Source(petite))).data).toBe(petite)
    expect(reduit).not.toHaveBeenCalled()
    for (const refus of [() => image(1024), () => { throw new Error("options inconnues") }]) {
      decoupeur(refus)
      const grande = image(1024)
      expect((await reduire(new THREE.Source(grande))).data).toBe(grande)
      expect(grande.close).not.toHaveBeenCalled()
    }
  })

  it("ne réduit rien sur un ordinateur", async () => {
    const reduit = decoupeur(), lire = async () => new THREE.Source(image(1024))
    expect((await creerImages().emprunter("x", lire)).data.width).toBe(1024)
    expect(reduit).not.toHaveBeenCalled()
    const legeres = creerImages(true)
    expect((await legeres.emprunter("x", lire)).data.width).toBe(512)
    await souffler()
    expect(legeres.octets("x")).toBe(512 * 512 * 9.4)
  })
})

/** Réserve dont chaque téléchargement se termine quand le test le décide. */
function reserveTenue({ finesse, tailles = {}, ...options }: { simultanes?: number; reserve?: number; finesse?: number; tailles?: Record<string, Partial<Modele>> } = {}) {
  const demandes: string[] = [], abandons: string[] = []
  const fins = new Map<string, { finir: () => void; echouer: (erreur?: Error) => void }>()
  const cache = creerCacheGlb({
    ...options,
    charger: (url, signal) => new Promise((finir, echouer) => {
      demandes.push(url)
      signal.addEventListener("abort", () => { if (fins.delete(url)) abandons.push(url); echouer(new Error("abandon")) })
      fins.set(url, { finir: () => { fins.delete(url); finir({ ...modele(finesse), ...tailles[url] }) }, echouer: (erreur = new Error("404")) => { fins.delete(url); echouer(erreur) } })
    }),
  })
  const finir = async (...urls: string[]) => { for (const u of urls) fins.get(u)!.finir(); await souffler() }
  const echouer = async (url: string, erreur?: Error) => { fins.get(url)!.echouer(erreur); await souffler() }
  return { cache, demandes, abandons, finir, echouer }
}

describe("réserve de modèles", () => {
  it("télécharge une fois pour tous les lots, le plus utile d’abord", async () => {
    const { cache, demandes, finir } = reserveTenue({ simultanes: 1 })
    cache.tenir("detail", 2)
    cache.tenir("cache", 1)
    cache.tenir("lointain", 3)
    cache.tenir("lointain", 3)
    await souffler()
    expect(demandes).toEqual(["lointain"])
    await finir("lointain")
    await finir("detail")
    expect(demandes).toEqual(["lointain", "detail", "cache"])
    expect(cache.lire("detail")).toBeDefined()
  })

  it("abandonne un téléchargement que plus personne n’attend, pas un modèle repris aussitôt", async () => {
    const { cache, demandes, abandons, finir } = reserveTenue()
    const quitter = cache.tenir("a"), changer = cache.tenir("b")
    await souffler()
    quitter()
    changer()
    cache.tenir("b")
    await souffler()
    expect(abandons).toEqual(["a"])
    await finir("b")
    expect(demandes).toEqual(["a", "b"])
    expect(cache.lire("b")).toBeDefined()
    expect(cache.lire("a")).toBeUndefined()
  })

  it("garde les stades parcourus dans la limite de la mémoire, le plus ancien part le premier", async () => {
    const poids = 24 * (12 + 12 + 8) + 36 * 2
    const { cache, finir } = reserveTenue({ reserve: 2.5 * poids })
    const parcourir = async (url: string, priorite?: number) => {
      const rendre = cache.tenir(url, priorite)
      await souffler()
      await finir(url)
      rendre()
      await souffler()
    }
    const gardes = (...urls: string[]) => urls.filter(url => cache.lire(url)).join("")
    await parcourir("a")
    await parcourir("b")
    // Ce qui est affiché n'entame pas la réserve.
    cache.tenir("affiche")
    await souffler()
    await finir("affiche")
    expect(gardes("a", "b")).toBe("ab")
    await parcourir("c")
    expect(gardes("a", "b", "c")).toBe("bc")
    // Un modèle détaillé, plus lourd, laisse sa place aux versions légères.
    await parcourir("d", PRIORITE.detail)
    expect(gardes("a", "b", "c", "d")).toBe("bc")
  })

  it("ne charge un stade voisin qu’une fois tout le reste arrivé", async () => {
    const { cache, demandes, finir } = reserveTenue({ simultanes: 1 })
    cache.prevoir("voisin")
    cache.tenir("affiche")
    cache.prevoir("affiche")
    await souffler()
    expect(demandes).toEqual(["affiche"])
    await finir("affiche")
    await finir("voisin")
    expect(demandes).toEqual(["affiche", "voisin"])
    expect(cache.lire("voisin")).toBeDefined()
  })

  it("ne libère jamais un modèle affiché", async () => {
    const { cache, finir } = reserveTenue({ reserve: 1 })
    const rendre = cache.tenir("a")
    await souffler()
    await finir("a")
    const { geometry } = cache.lire("a")!.parts[0], libere = vi.fn()
    geometry.addEventListener("dispose", libere)
    expect(cache.lire("a")).toBeDefined()
    expect(libere).not.toHaveBeenCalled()
    rendre()
    await souffler()
    expect(cache.lire("a")).toBeUndefined()
    expect(libere).toHaveBeenCalledTimes(1)
  })

  it("retient un échec tant qu’on l’affiche, puis accepte de réessayer", async () => {
    const { cache, demandes, echouer } = reserveTenue()
    const rendre = cache.tenir("a")
    await souffler()
    await echouer("a")
    expect(cache.enEchec("a")).toBe(true)
    cache.tenir("a")()
    await souffler()
    expect(demandes).toEqual(["a"])
    rendre()
    await souffler()
    cache.tenir("a")
    await souffler()
    expect(demandes).toEqual(["a", "a"])
  })
})

describe("panne de réseau", () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  it("distingue une coupure, où il faut revenir, d’un fichier absent", async () => {
    const { signal } = new AbortController(), images = creerImages()
    const essai = (reponse: () => Promise<unknown>) => {
      vi.stubGlobal("fetch", vi.fn(reponse))
      return chargerGlb("/a.glb", signal, images).catch(e => e instanceof PannePassagere)
    }
    expect(await essai(async () => { throw new TypeError("Failed to fetch") })).toBe(true)
    expect(await essai(async () => ({ ok: false, status: 503 }))).toBe(true)
    expect(await essai(async () => ({ ok: true, status: 200, arrayBuffer: async () => { throw new TypeError("network error") } }))).toBe(true)
    expect(await essai(async () => ({ ok: false, status: 404 }))).toBe(false)
  })

  it("redemande le fichier de plus en plus tard, puis renonce", async () => {
    vi.useFakeTimers()
    const { cache, demandes, echouer, finir } = reserveTenue()
    const attendre = (ms: number) => vi.advanceTimersByTimeAsync(ms)
    const couper = async (url: string) => { const e = echouer(url, new PannePassagere()); await attendre(1); await e }
    cache.tenir("a")
    cache.tenir("b")
    await attendre(0)
    await couper("a")
    expect(cache.enEchec("a")).toBe(false)
    await attendre(1600)
    expect(demandes).toEqual(["a", "b", "a"])
    const fin = finir("a")
    await attendre(1)
    await fin
    expect(cache.lire("a")).toBeDefined()
    for (const delai of [1600, 5100, 15_100, 45_100]) {
      await couper("b")
      expect(cache.enEchec("b")).toBe(false)
      await attendre(delai)
    }
    await couper("b")
    expect(cache.enEchec("b")).toBe(true)
    await attendre(120_000)
    expect(demandes.filter(u => u === "b")).toHaveLength(5)
  })

  it("n’insiste pas pour un modèle que plus rien n’affiche", async () => {
    vi.useFakeTimers()
    const { cache, demandes, echouer } = reserveTenue()
    const rendre = cache.tenir("a")
    await vi.advanceTimersByTimeAsync(0)
    const e = echouer("a", new PannePassagere())
    await vi.advanceTimersByTimeAsync(1)
    await e
    rendre()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(demandes).toEqual(["a"])
  })
})

describe("pose d’un pied", () => {
  const source = { unite: 2, bas: 0, haut: 1 }
  const boite = (p: GltfInstance, regulier: boolean) => new THREE.Box3(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 4, 1))
    .applyMatrix4(poserPied(p, source, 0.1, regulier, new THREE.Matrix4()))

  it("respecte exactement le diamètre demandé et le pied au sol d’un sujet régulier", () => {
    const { min, max } = boite({ x: 3, z: -2, size: 0.5, rotY: 0 }, true)
    expect([min.x, max.x, min.y, max.y, min.z].map(v => +v.toFixed(6))).toEqual([2.75, 3.25, 0.1, 1.1, -2.25])
  })

  it("tient à la hauteur demandée au-dessus du sol du lot", () => {
    const { min, max } = boite({ x: 0, y: 0.7, z: 0, size: 0.5, rotY: 0 }, true)
    expect([min.y, max.y].map(v => +v.toFixed(6))).toEqual([0.8, 1.8])
  })

  it("incline chaque pied de trois degrés au plus, autour du collet", () => {
    const penches = Array.from({ length: 200 }, (_, i) => {
      const m = poserPied({ x: i * 0.37, z: i * 0.11, size: 1, rotY: i }, source, 0, false, new THREE.Matrix4())
      const collet = new THREE.Vector3().applyMatrix4(m)
      expect(collet.distanceTo(new THREE.Vector3(i * 0.37, 0, i * 0.11))).toBeLessThan(1e-6)
      return new THREE.Vector3(0, 1, 0).transformDirection(m).angleTo(new THREE.Vector3(0, 1, 0)) * 180 / Math.PI
    })
    expect(Math.max(...penches)).toBeLessThanOrEqual(3.001)
    expect(Math.max(...penches)).toBeGreaterThan(2.5)
    expect(new Set(penches.map(p => p.toFixed(3))).size).toBeGreaterThan(150)
  })
})

describe("fondu d’un modèle à l’autre", () => {
  it("n’altère pas la teinte d’un pied entier et reste lisible dans un flottant", () => {
    expect(coderFondu(1, true)).toBe(0)
    for (const arrive of [true, false]) for (const presence of [0, 0.25, 0.5, 0.99]) {
      const teinte = Math.fround(0.93 + coderFondu(presence, arrive))
      const code = Math.floor(teinte / 4)
      expect(code).toBeGreaterThan(0)
      expect(teinte - 4 * code).toBeCloseTo(0.93, 4)
      expect(code > 64).toBe(!arrive)
    }
  })

  it("partage exactement les pixels entre celui qui arrive et celui qui part", () => {
    for (const presence of [0.1, 0.2, 0.5, 0.9]) {
      const arrive = (coderFondu(presence, true) / 4 - 1) / 63, part = (coderFondu(1 - presence, false) / 4 - 65) / 63
      expect(part).toBeCloseTo(arrive, 6)
    }
  })
})

/** Une scène sans carte graphique : la régie, une caméra et un seul lot. */
function scene(plan: Partial<Plantation>, options: { budget?: number; finesse?: number; reserve?: number; avance?: number; tailles?: Record<string, Partial<Modele>> } = {}) {
  // Définition du lot, arrivages asynchrones et images partagent la même horloge.
  let heure = 1000
  const horloge = vi.spyOn(performance, "now").mockImplementation(() => heure)
  onTestFinished(() => { horloge.mockRestore() })
  const { cache, demandes, finir, echouer } = reserveTenue(options)
  const images = vi.fn()
  const regie = new Regie(cache, options.budget ?? 1e6, options.avance)
  regie.brancher(images)
  const lot = new Lot()
  const forme = (detail: boolean): Forme => ({ cle: "local/" + detail, parts: [piece("Locale")], tenir: () => () => {} })
  const instances = plan.instances ?? [{ x: 0, z: 0, size: 1, rotY: 0 }]
  const definir = (p: Partial<Plantation>) => lot.definir({ instances, baseY: 0, forme, ...p })
  definir(plan)
  const retirer = regie.ajouter(lot)
  const camera = new THREE.PerspectiveCamera(42, 1, 0.05, 1000)
  /** Dessine une image, la caméra à `distance` mètres devant l'origine. */
  const image = (distance: number, ms = 1000) => {
    camera.position.set(0, 0.5, distance)
    camera.lookAt(0, 0.5, 0)
    heure += ms
    regie.image(camera, 900, heure)
  }
  /** Assez d'images pour que tout fondu soit fini. */
  const poser = (distance: number) => { for (let i = 0; i < 5; i++) image(distance) }
  const affiche = () => lot.groupe.children.filter(m => m.visible)
    .map(m => ({ geometrie: (m as THREE.InstancedMesh).geometry, nombre: (m as THREE.InstancedMesh).count }))
  const montre = (url: string) => affiche().find(a => a.geometrie === cache.lire(url)?.parts[0].geometry)?.nombre ?? 0
  const locaux = () => affiche().filter(a => !demandes.some(url => cache.lire(url)?.parts[0].geometry === a.geometrie)).reduce((n, a) => n + a.nombre, 0)
  const maintenant = () => heure
  return { maintenant, lot, regie, cache, demandes, finir, echouer, definir, image, poser, montre, locaux, affiche, retirer }
}
const plante = (url: string, loin?: string): Modele3D => ({ url, loin, diametre: 1, hauteur: 1, reference: 1 })

describe("niveaux de détail", () => {
  it("montre la version lointaine partout et le détail seulement de près", async () => {
    const s = scene({ modele: plante("pres", "loin") })
    s.poser(60)
    await souffler()
    expect(s.demandes).toEqual(["loin"])
    expect(s.affiche()).toEqual([])
    await s.finir("loin")
    s.poser(60)
    expect([s.montre("loin"), s.locaux()]).toEqual([1, 0])
    s.poser(3)
    await souffler()
    expect(s.demandes).toEqual(["loin", "pres"])
    // La version lointaine reste en place pendant le téléchargement.
    expect([s.montre("loin"), s.locaux()]).toEqual([1, 0])
    await s.finir("pres")
    s.poser(3)
    expect([s.montre("pres"), s.montre("loin")]).toEqual([1, 0])
  })

  it("ne demande rien pour un pied de quelques pixels tant que rien ne l’exige", async () => {
    const s = scene({ modele: plante("pres", "loin"), instances: [{ x: 0, z: 0, size: 0.1, rotY: 0 }] })
    s.poser(900)
    await souffler()
    expect(s.montre("pres")).toBe(0)
    expect(s.demandes).not.toContain("pres")
  })

  it("n’hésite pas autour du seuil", async () => {
    const s = scene({ modele: plante("pres", "loin") })
    s.poser(3)
    await souffler()
    await s.finir("loin", "pres")
    s.poser(3)
    // Distance à laquelle le détail s'arrête en s'éloignant, puis reprend en revenant.
    let d = 3
    while (s.montre("pres") && d < 200) s.poser(d += 0.5)
    const depart = d
    while (!s.montre("pres") && d > 1) s.poser(d -= 0.5)
    expect(depart).toBeLessThan(200)
    expect(d).toBeLessThan(depart - 1)
  })

  it("détaille d’abord les pieds les plus proches quand la scène est chargée", async () => {
    const instances = Array.from({ length: 40 }, (_, i) => ({ x: 0, z: -i, size: 1, rotY: i }))
    const triangles = 12 * 30 ** 2
    const s = scene({ modele: plante("pres", "loin"), instances }, { budget: 5 * triangles, finesse: 30 })
    s.poser(4)
    await souffler()
    await s.finir("loin", "pres")
    s.poser(4)
    s.poser(4)
    expect(s.montre("pres")).toBeGreaterThan(0)
    expect(s.montre("pres")).toBeLessThanOrEqual(5)
    expect(s.montre("pres") + s.montre("loin")).toBe(40)
  })

  it("donne à la version légère la même emprise qu’au modèle détaillé", async () => {
    // Fichiers réels : 1,37 × 2,5 m de près, 2,32 × 3,19 m de loin, pour un jeune sujet d'un arbre de 6 m.
    const s = scene({ modele: { url: "pres", loin: "loin", diametre: 1.37, hauteur: 2.5, reference: 2.74 }, regulier: true },
      { tailles: { pres: { baseDim: 1.37, hauteur: 2.5 }, loin: { baseDim: 2.32, hauteur: 3.19 } } })
    const emprise = (url: string, large: number, haut: number) => {
      const mesh = s.lot.groupe.children.find(m => m.visible && (m as THREE.InstancedMesh).geometry === s.cache.lire(url)!.parts[0].geometry) as THREE.InstancedMesh
      const e = mesh.instanceMatrix.array
      return [e[0] * large, e[5] * haut]
    }
    s.poser(60)
    await souffler()
    await s.finir("loin")
    s.poser(60)
    const loin = emprise("loin", 2.32, 3.19)
    s.poser(3)
    await souffler()
    await s.finir("pres")
    s.poser(3)
    const pres = emprise("pres", 1.37, 2.5)
    expect(loin[0]).toBeCloseTo(pres[0], 5)
    expect(loin[1]).toBeCloseTo(pres[1], 5)
    expect(pres[0]).toBeCloseTo(0.5, 5)
  })

  it("se contente du premier catalogue, sans version lointaine", async () => {
    const s = scene({ modele: plante("pres") })
    s.poser(60)
    await souffler()
    expect([s.demandes.length, s.locaux()]).toEqual([0, 1])
    s.poser(3)
    await souffler()
    await s.finir("pres")
    s.poser(3)
    expect([s.montre("pres"), s.locaux()]).toEqual([1, 0])
  })

  it("garde ce qu’il a quand un fichier manque", async () => {
    const s = scene({ modele: plante("pres", "loin") })
    s.poser(3)
    await souffler()
    await s.echouer("loin")
    // De loin, il n'y a plus rien à attendre ; de près, le détail arrive.
    s.poser(3)
    expect(s.affiche()).toEqual([])
    await s.finir("pres")
    s.poser(3)
    expect(s.montre("pres")).toBe(1)
    const t = scene({ modele: plante("pres", "loin") })
    t.poser(3)
    await souffler()
    await t.finir("loin")
    await t.echouer("pres")
    t.poser(3)
    expect([t.montre("loin"), t.locaux()]).toEqual([1, 0])
    const u = scene({ modele: plante("pres", "loin") })
    u.poser(60)
    await souffler()
    await u.echouer("loin")
    u.poser(60)
    expect(u.locaux()).toBe(1)
  })
})

describe("premier affichage", () => {
  it("laisse la planche nue le temps du chargement, puis montre le modèle entier d’un coup", async () => {
    const s = scene({ modele: plante("pres", "loin") })
    s.image(60, 100)
    expect([s.affiche().length, s.regie.garnie()]).toEqual([0, false])
    await souffler()
    await s.finir("loin")
    s.image(60, 16)
    expect(s.regie.garnie()).toBe(true)
    // Une trame de points sur la terre nue se verrait comme un défaut.
    expect((s.lot.groupe.children[0] as THREE.InstancedMesh).instanceColor!.array[0]).toBeLessThan(4)
    expect([s.montre("loin"), s.locaux()]).toEqual([1, 0])
  })

  it("se contente de la forme locale quand l’attente dure, et la remplace ensuite", async () => {
    const s = scene({ modele: plante("pres", "loin") })
    s.image(60, 100)
    await souffler()
    s.image(60, 11_000)
    expect(s.affiche()).toEqual([])
    s.lot.recomposer()
    s.image(60, 1100)
    expect([s.locaux(), s.regie.garnie()]).toEqual([1, true])
    await s.finir("loin")
    s.poser(60)
    expect([s.montre("loin"), s.locaux()]).toEqual([1, 0])
  })

  it("patiente encore tant que d’autres modèles arrivent, mais pas sans fin", async () => {
    const s = scene({ modele: plante("pres", "loin") })
    const jusqua = async (ms: number) => { s.lot.recomposer(); s.image(60, ms); await souffler() }
    await jusqua(100)
    for (let i = 0; i < 2; i++) {
      await jusqua(10_000)
      s.regie.arrivage = s.maintenant()
    }
    await jusqua(5000)
    expect(s.affiche()).toEqual([])
    await jusqua(6000)
    expect(s.locaux()).toBe(1)
  })

  it("attend aussi le catalogue, mais pas une espèce qui n’y est pas", () => {
    const s = scene({ attente: true })
    s.poser(3)
    expect([s.affiche().length, s.regie.garnie()]).toEqual([0, false])
    s.definir({ attente: false })
    s.poser(3)
    expect([s.locaux(), s.regie.garnie()]).toEqual([1, true])
  })

  it("réveille la scène au bout de l’attente, sans oublier une échéance plus proche", () => {
    vi.useFakeTimers()
    const cache = creerCacheGlb({ charger: () => new Promise(() => {}) }), regie = new Regie(cache, 1), images = vi.fn()
    const debrancher = regie.brancher(images)
    regie.reveiller(12_000)
    regie.reveiller(600)
    regie.reveiller(900)
    vi.advanceTimersByTime(700)
    expect(images).toHaveBeenCalledTimes(1)
    regie.reveiller(12_000)
    vi.advanceTimersByTime(12_100)
    expect(images).toHaveBeenCalledTimes(2)
    regie.reveiller(500)
    debrancher()
    vi.advanceTimersByTime(1000)
    expect(images).toHaveBeenCalledTimes(2)
    vi.useRealTimers()
  })
})

describe("passage d’un stade à l’autre", () => {
  const ouvrir = async () => {
    const s = scene({ modele: plante("pres-1", "loin-1") })
    s.poser(3)
    await souffler()
    await s.finir("loin-1", "pres-1")
    s.poser(3)
    expect(s.montre("pres-1")).toBe(1)
    return s
  }

  it("garde l’ancien stade jusqu’à l’arrivée du suivant, sans jamais revenir à la forme locale", async () => {
    const s = await ouvrir()
    s.definir({ modele: plante("pres-2", "loin-2") })
    for (let i = 0; i < 6; i++) {
      s.image(3, 60)
      expect([s.montre("pres-1"), s.locaux()]).toEqual([1, 0])
    }
    await souffler()
    await s.finir("loin-2")
    // Passé le délai, la version légère du nouveau stade suffit.
    s.poser(3)
    expect([s.montre("loin-2"), s.montre("pres-1"), s.locaux()]).toEqual([1, 0, 0])
    await s.finir("pres-2")
    s.poser(3)
    expect([s.montre("pres-2"), s.montre("loin-2")]).toEqual([1, 0])
  })

  it("passe de l’un à l’autre en fondu, les deux présents le temps du passage", async () => {
    const s = await ouvrir()
    s.definir({ modele: plante("pres-2", "loin-2") })
    s.image(3, 16)
    await souffler()
    await s.finir("loin-2", "pres-2")
    s.image(3, 16)
    s.image(3, 60)
    expect([s.montre("pres-1"), s.montre("pres-2")]).toEqual([1, 1])
    s.poser(3)
    expect([s.montre("pres-1"), s.montre("pres-2")]).toEqual([0, 1])
  })

  it("prépare les stades voisins une seule fois, même s’ils ne tiennent pas en mémoire", async () => {
    const s = scene({ modele: plante("pres", "loin"), voisins: ["avant", "apres", "lointain"] }, { reserve: 1, avance: 2 })
    s.poser(60)
    await souffler()
    expect(s.demandes).toEqual(["loin"])
    await s.finir("loin")
    s.poser(60)
    await souffler()
    expect(s.demandes).toEqual(["loin", "avant", "apres"])
    await s.finir("avant", "apres")
    // La caméra bouge, rien n'est redemandé.
    for (const d of [60, 50, 40, 60]) s.poser(d)
    await souffler()
    expect(s.demandes).toEqual(["loin", "avant", "apres"])
  })

  it("rend tout en quittant la scène, et peut y revenir", async () => {
    const s = await ouvrir()
    s.retirer()
    await souffler()
    expect(s.lot.groupe.children).toHaveLength(0)
    s.cache.liberer()
    expect([s.cache.octets(), s.cache.images.nombre()]).toEqual([0, 0])
  })

  it("suit un changement du nombre de pieds", async () => {
    const s = await ouvrir()
    const rangee = (n: number) => Array.from({ length: n }, (_, i) => ({ x: i * 0.2, z: 0, size: 1, rotY: i }))
    for (const n of [5, 2, 0, 3]) {
      s.definir({ modele: plante("pres-1", "loin-1"), instances: rangee(n) })
      s.poser(3)
      expect(s.affiche().reduce((t, a) => t + a.nombre, 0)).toBe(n)
    }
  })
})
