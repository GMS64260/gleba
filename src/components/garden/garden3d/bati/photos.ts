import * as THREE from "three"

/** Safari avant 17 et Firefox avant 98 ignorent le retournement demandé : les photos y seraient tête en bas. */
export function decodeAPart(agent: string) {
  const version = (motif: RegExp) => Number(agent.match(motif)?.[1] ?? 0)
  if (/firefox/i.test(agent)) return version(/Firefox\/(\d+)/i) >= 98
  return /^((?!chrome|android).)*safari/i.test(agent) ? version(/Version\/(\d+)/) >= 17 : true
}

/**
 * Photos décodées hors du fil principal : la page ne se fige pas à l'envoi vers la
 * carte graphique. `cote` les réduit au passage, pour un téléphone.
 */
class ChargeurPhotos extends THREE.Loader<THREE.Texture> {
  constructor(private readonly cote?: number) { super() }

  load(url: string, pret: (t: THREE.Texture) => void, _suivi?: unknown, echec?: (e: unknown) => void) {
    const ordinaire = () => { new THREE.TextureLoader().load(url, pret, undefined, echec) }
    if (typeof createImageBitmap === "undefined" || !decodeAPart(navigator.userAgent)) return ordinaire()
    const { cote } = this
    fetch(url)
      .then(r => r.ok ? r.blob() : Promise.reject(new Error(`${r.status} ${url}`)))
      .then(b => createImageBitmap(b, {
        imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none",
        ...(cote && { resizeWidth: cote, resizeHeight: cote, resizeQuality: "high" }),
      }))
      .then(image => {
        const t = new THREE.Texture(image as unknown as HTMLImageElement)
        t.flipY = false
        t.needsUpdate = true
        pret(t)
      })
      .catch(ordinaire)
  }
}

export const PLEINES = new ChargeurPhotos(), REDUITES = new ChargeurPhotos(512)

function unie(r: number, g: number, b: number, couleur = false) {
  const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1)
  if (couleur) t.colorSpace = THREE.SRGBColorSpace
  t.needsUpdate = true
  return t
}
/** Cartes d'un point pour les matières sans photo : elles partagent ainsi le programme des autres. */
export const BLANCHE = unie(255, 255, 255, true), PLEINE = unie(255, 255, 255), PLATE = unie(128, 128, 255)
