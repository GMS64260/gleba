import { PRIORITE, type CacheGlb } from "../garden3d/GltfModels"

/** Attente (ms) pendant laquelle l'image précédente reste, avant de montrer la version légère. */
const PATIENCE = 220

type Reserve = Pick<CacheGlb, "lire" | "enEchec" | "tenir" | "ecouter">

/** Vrai quand tous ces modèles sont là ; faux si l'un d'eux ne viendra pas, ou si l'on n'en veut plus. */
function attendre(reserve: Reserve, urls: readonly string[], signal: AbortSignal): Promise<boolean> {
  return new Promise(rendre => {
    const finir = (la: boolean) => { taire(); signal.removeEventListener("abort", abandon); rendre(la) }
    const abandon = () => finir(false)
    const voir = () => {
      if (urls.some(reserve.enEchec)) finir(false)
      else if (urls.every(reserve.lire)) finir(true)
    }
    const taire = reserve.ecouter(voir)
    signal.addEventListener("abort", abandon)
    if (signal.aborted) abandon()
    else voir()
  })
}

/**
 * Fait venir un montage et le donne à dessiner : en détail s'il arrive vite, sinon en
 * version légère d'abord. Une panne du détail laisse la version légère en place.
 * `poser` peut donc être appelé deux fois. Rend ce qui est affiché, ou nul si rien n'est venu
 * ou si `signal` a renoncé entre-temps.
 */
export async function livrer(
  reserve: Reserve, { fines, legeres }: { fines: readonly string[]; legeres: readonly string[] },
  signal: AbortSignal, poser: (version: "fine" | "legere") => void,
): Promise<"fine" | "legere" | null> {
  const prises = [...legeres.map(url => reserve.tenir(url, PRIORITE.leger)), ...fines.map(url => reserve.tenir(url, PRIORITE.detail))]
  try {
    const detail = attendre(reserve, fines, signal), esquisse = attendre(reserve, legeres, signal)
    let affichee: "legere" | null = null
    const esquisser = () => {
      if (signal.aborted || affichee || !legeres.every(reserve.lire)) return
      affichee = "legere"
      poser(affichee)
    }
    let minuterie: ReturnType<typeof setTimeout> | undefined
    const presse = await Promise.race([detail, new Promise<undefined>(f => { minuterie = setTimeout(f, PATIENCE, undefined) })])
    clearTimeout(minuterie)
    if (!presse) {
      await Promise.race([detail, esquisse])
      if (!fines.every(reserve.lire)) esquisser()
    }
    if (await detail) {
      if (signal.aborted) return null
      poser("fine")
      return "fine"
    }
    await esquisse
    esquisser()
    return signal.aborted ? null : affichee
  } finally {
    prises.forEach(rendre => rendre())
  }
}
