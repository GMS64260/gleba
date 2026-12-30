import { Atelier, compter, nuance, poser } from "./atelier"
import { teinter, type Teinte } from "./matieres"

const FER: Teinte = [0.035, 0.034, 0.036]
const ZINC: Teinte = teinter("zinc", "#a3a9aa")

/** Vantail en planches, barres et écharpe. Origine en bas à gauche, face vue vers z. */
export function vantail(a: Atelier, l: number, h: number, teinte: Teinte, { lame = 0.13, droite = false, ferrures = true, cadre = false }: { lame?: number; droite?: boolean; ferrures?: boolean; cadre?: boolean } = {}) {
  if (l < 0.08 || h < 0.12) return
  const n = compter(l, lame, 1, 24), p = l / n, e = 0.028
  a.plan("bois", [[0, 0, -0.012], [l, 0, -0.012], [l, h, -0.012], [0, h, -0.012]], { teinte: nuance(teinte, 0.12) })
  for (let i = 0; i < n; i++) {
    const x = (i + 0.5) * p, k = a.alea(0.88, 1.1)
    // Deux tronçons : le bas des planches est plus sombre que le haut.
    a.barre("bois", [x, 0.012, 0], [x, h * 0.3, 0], p - 0.006, e, { teinte: nuance(teinte, k), sans: "dos bouts", ecart: 0 })
    a.barre("bois", [x, h * 0.3, 0], [x, h - 0.004, 0], p - 0.006, e, { teinte: nuance(teinte, k), sans: "dos bouts", ecart: 0 })
  }
  const z = e / 2 + 0.012, b = Math.min(0.12, h * 0.12), barres = h > 2.5 ? [0.09, 0.5, 0.91] : h > 1 ? [0.12, 0.86] : [0.2, 0.8]
  const g = cadre ? 0.055 : 0.03
  for (const y of barres) a.barre("bois", [g, y * h, z], [l - g, y * h, z], b, 0.026, { teinte: nuance(teinte, 0.96), sans: "dos" })
  if (cadre) for (const x of [b / 2, l - b / 2]) a.barre("bois", [x, 0.02, z + 0.001], [x, h - 0.01, z + 0.001], b, 0.028, { teinte, sans: "dos" })
  for (let i = 1; i < barres.length && l > 0.35; i++) {
    const y0 = barres[i - 1] * h + b / 2, y1 = barres[i] * h - b / 2, x0 = g + b * 0.45, x1 = l - g - b * 0.45
    const [xa, xb] = droite ? [x1, x0] : [x0, x1]
    a.barre("bois", [xa, y0, z - 0.002], [xb, y1, z - 0.002], b * 0.9, 0.022, { teinte: nuance(teinte, 0.93), sans: "dos bouts" })
  }
  if (!ferrures) return
  for (const y of barres) {
    const x = droite ? l : 0, s = droite ? -1 : 1, bout = x + s * Math.min(l * 0.72, 0.9)
    a.barre("zinc", [x - s * 0.02, y * h, z + 0.016], [bout, y * h, z + 0.016], Math.min(0.036, b * 0.4), 0.005, { teinte: FER, sans: "dos" })
    a.tige("zinc", [[x - s * 0.012, y * h - 0.04, z + 0.012], [x - s * 0.012, y * h + 0.04, z + 0.012]], 0.011, 6, { teinte: FER, lisse: true })
  }
  if (h > 1.2) {
    const x = droite ? 0.07 : l - 0.07
    a.barre("zinc", [x, h * 0.5 - 0.09, z + 0.004], [x, h * 0.5 + 0.09, z + 0.004], 0.035, 0.005, { teinte: FER, sans: "dos" })
    a.tige("zinc", [[x, h * 0.5 - 0.05, z + 0.006], [x, h * 0.5 - 0.045, z + 0.04], [x, h * 0.5 + 0.045, z + 0.04], [x, h * 0.5 + 0.05, z + 0.006]], 0.007, 5, { teinte: FER, lisse: true, bouts: false })
  }
}

/** Huisserie : deux montants et une traverse, à l'intérieur de la baie. */
export function dormant(a: Atelier, l: number, h: number, teinte: Teinte, s = 0.06, seuil = false) {
  a.barre("bois", [s / 2, 0, 0], [s / 2, h, 0], s, 0.07, { teinte, sans: "dos bouts" })
  a.barre("bois", [l - s / 2, 0, 0], [l - s / 2, h, 0], s, 0.07, { teinte, sans: "dos bouts" })
  a.barre("bois", [s, h - s / 2, 0], [l - s, h - s / 2, 0], s, 0.07, { teinte, sans: "dos bouts" })
  if (seuil) a.barre("bois", [s, s / 2, 0], [l - s, s / 2, 0], s, 0.07, { teinte, sans: "dos bouts" })
}

/**
 * Carreau d'une baie de `l` × `h`, posé à peine de travers. Sa matière dessine la
 * pièce qui se trouve derrière : elle lit la place du carreau dans la baie et les
 * cotes de celle-ci.
 */
export function vitre(a: Atelier, l: number, h: number, x: number, y: number, dx: number, dy: number, z: number) {
  const n = [a.alea(-0.02, 0.02), a.alea(-0.02, 0.02), 1] as const, coins = [[x, y], [x + dx, y], [x + dx, y + dy], [x, y + dy]] as const
  a.face("verre", coins.map(([u, v]) => [u, v, z] as const), coins.map(([u, v]) => [u - l / 2, v] as const), [l, h, a.alea(0.85, 1.1)], n)
}

/** Fenêtre à petits bois, vitres légèrement déréglées pour que chacune reflète autre chose. Vue de dedans, elle s'en passe. */
export function fenetre(a: Atelier, l: number, h: number, teinte: Teinte, vitree = true) {
  if (l < 0.16 || h < 0.16) return
  const s = Math.min(0.055, l * 0.12)
  dormant(a, l, h, teinte, s, true)
  const nx = compter(l - 2 * s, 0.3, 1, 8) + (l > 0.5 && l < 0.62 ? 1 : 0), ny = compter(h - 2 * s, 0.34, 1, 6), v = 0.026
  const px = (l - 2 * s) / nx, py = (h - 2 * s) / ny
  if (vitree) for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      vitre(a, l, h, s + i * px, s + j * py, px, py, -0.018)
    }
  }
  const milieu = nx > 1 && nx % 2 === 0
  for (let i = 1; i < nx; i++) a.barre("bois", [s + i * px, s, -0.004], [s + i * px, h - s, -0.004], milieu && i === nx / 2 ? 0.07 : v, 0.032, { teinte, sans: "dos bouts" })
  for (let j = 1; j < ny; j++) a.barre("bois", [s, s + j * py, -0.007], [l - s, s + j * py, -0.007], v, 0.026, { teinte, sans: "dos bouts" })
}

/** Volet ouvert, rabattu sur le mur. */
export function volet(a: Atelier, l: number, h: number, teinte: Teinte, droite: boolean) {
  vantail(a, l, h, teinte, { lame: 0.12, droite, ferrures: true })
}

/** Porte coulissante de ferme : rail, galets, vantail à cadre. Origine en bas à gauche de la baie. */
export function coulissante(a: Atelier, l: number, h: number, teinte: Teinte, sens: number, place: number) {
  // Le rail file du côté où la porte s'efface, sans dépasser le mur.
  const file = Math.min(l * 1.02, place), xa = sens > 0 ? -0.12 : -file, xb = sens > 0 ? l + file : l + 0.12, y = h + 0.13
  a.barre("tole", [xa, y, 0.05], [xb, y, 0.05], 0.075, 0.055, { teinte: ZINC, vers: [0, 0, 1], sans: "dos" })
  // Le capot part du nu des couvre-joints : plus près du mur, il les traverserait.
  a.barre("tole", [xa, y + 0.075, 0.098], [xb, y + 0.075, 0.098], 0.13, 0.006, { teinte: nuance(ZINC, 0.9), vers: [0, 0.9, 0.45] })
  for (let i = 0, n = compter(xb - xa, 0.9, 2, 14); i <= n; i++) {
    const x = xa + (xb - xa) * (0.03 + 0.94 * i / n)
    a.barre("zinc", [x, y - 0.02, 0.05], [x, y + 0.09, 0.02], 0.04, 0.03, { teinte: nuance(ZINC, 0.7) })
  }
  a.dans(poser(-0.05, 0.03, 0.055), () => vantail(a, l + 0.1, h + 0.02, teinte, { lame: 0.18, cadre: true, ferrures: false, droite: sens < 0 }))
  for (const x of [l * 0.2, l * 0.8]) {
    a.barre("zinc", [x, h - 0.22, 0.1], [x, y + 0.02, 0.1], 0.05, 0.008, { teinte: nuance(ZINC, 0.8) })
    a.tige("zinc", [[x, y - 0.005, 0.085], [x, y - 0.005, 0.115]], 0.04, 10, { teinte: nuance(ZINC, 0.8) })
  }
  const poignee = sens > 0 ? 0.08 : l - 0.08
  a.tige("zinc", [[poignee, 0.95, 0.1], [poignee, 0.96, 0.15], [poignee, 1.24, 0.15], [poignee, 1.25, 0.1]], 0.011, 6, { teinte: FER, lisse: true, bouts: false })
}
