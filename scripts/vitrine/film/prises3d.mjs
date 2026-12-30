// Prises de vue 3D du film principal : la caméra se déplace, le jour est fixe.
//   node scripts/vitrine/film/prises3d.mjs <dossier> <prise> [prise…]
// Chaque prise écrit <dossier>/<prise>/0000.jpg… et reprend là où elle s'est
// arrêtée. SECONDES borne une tranche. ESSAI="0,0.5,1" ne dessine que ces
// instants (0 à 1), en petit, pour juger le cadre et la lumière. PLAGE="40-79"
// ne rend que ces images : une prise se partage entre plusieurs machines.
import fs from "node:fs"
import path from "node:path"
import { adoucir } from "../../../src/components/garden/garden3d/cadrage.ts"
import { EXPOSITION, interpolerCadrage, VUES } from "../../../src/components/vitrine/cadrages.ts"
import { ouvrirPlateau } from "./plateau.mjs"
import { ecrireDataUrl } from "./studio.mjs"

const [racine, ...voulues] = process.argv.slice(2)
const essai = process.env.ESSAI?.split(",").map(Number)
const largeur = essai ? 960 : 1920, hauteur = essai ? 540 : 1080
const [premiere, derniere] = process.env.PLAGE?.split("-").map(Number) ?? [0, Infinity]
const limite = Date.now() + Number(process.env.SECONDES ?? 150) * 1000
const MESURE = 2.4725, CADENCE = 30
const images = (mesures, fondu = 0.4) => Math.ceil((mesures * MESURE + fondu) * CADENCE)
const mix = (a, b, k) => a + (b - a) * k
/** Vitesse presque constante, sans à-coup aux deux bouts : pour un travelling coupé au montage. */
const glisse = (t) => mix(t, adoucir(t), 0.25)

/** Emprise commune au plan à plat et à la 3D vue du ciel : 102 × 57,375 m autour de (49, 28). */
export const EMPRISE = { x: -2, y: -0.6875, l: 102, h: 57.375 }
const CIEL = { x: 49, z: 28, hauteur: 0, recul: [0, 57.375 / 2 / Math.tan((10 * Math.PI) / 180), 0.02] }

const AUBE = {
  soleil: { couleur: "#ffbe82", force: 4.6 },
  ciel: { couleur: "#e8ecf6", sol: "#c9ab86", force: 1.75 },
  brume: { couleur: "#f3dcc0", pres: 55, loin: 520 },
}
const JOURNEE = {
  soleil: { couleur: "#fff4df", force: 3.2 },
  ciel: { couleur: "#eef6ff", sol: "#baa983", force: 1.85 },
  brume: { couleur: "#cbdfea", pres: 260, loin: 620 },
}
const APRES_MIDI = {
  soleil: { couleur: "#ffe2b8", force: 4 },
  ciel: { couleur: "#eaf0f6", sol: "#c2a980", force: 1.8 },
  brume: { couleur: "#e9e2d2", pres: 70, loin: 560 },
}
const SOIR = {
  soleil: { couleur: "#ffb06a", force: 5 },
  ciel: { couleur: "#e6e2f0", sol: "#c59f78", force: 1.6 },
  brume: { couleur: "#f2d0a8", pres: 70, loin: 560 },
}

const JOUR = 190 // 10 juillet : la veille du marché, à un jour près.
const PRISES = {
  /** Lever du jour, au ras des rangs. */
  aube: {
    n: images(2),
    vue: (t) => ({
      jour: JOUR, heure: 6.7,
      cadrage: interpolerCadrage(
        { x: 57, z: 21, hauteur: 0.6, recul: [5.5, 3.6, 27] },
        { x: 57, z: 14, hauteur: 0.6, recul: [3.2, 2.5, 22] }, glisse(t)),
    }),
    options: () => ({ champ: 38, exposition: 1.5, lumiere: AUBE }),
  },
  /** Le plan vu du ciel bascule et devient une ferme. */
  leve: {
    n: images(3),
    vue: (t) => {
      // Un temps à plat pour reconnaître le plan, puis la bascule.
      const k = adoucir(Math.min(1, Math.max(0, (t - 0.06) / 0.94)))
      return { jour: JOUR, heure: 14, cadrage: interpolerCadrage(CIEL, VUES.ferme.cadrage, k), etiquettes: false }
    },
    options: (t) => {
      const k = adoucir(Math.min(1, Math.max(0, (t - 0.06) / 0.94)))
      return { champ: mix(20, 42, k), proche: 1, exposition: EXPOSITION, lumiere: JOURNEE }
    },
  },
  /** Image d'attente de la visite publique : date, heure et vue de la scène au départ. */
  attente: {
    n: 1,
    vue: () => ({ jour: 194, heure: 14, cadrage: VUES.ferme.cadrage }),
    options: () => ({ champ: 42, exposition: EXPOSITION }),
  },
  /** Verger en juillet, à hauteur d'échelle. */
  verger: {
    n: images(1.5),
    vue: (t) => ({
      jour: JOUR, heure: 16.4,
      cadrage: interpolerCadrage(
        { x: 14.2, z: 6, hauteur: 1.5, recul: [0.9, 1.3, 23] },
        { x: 13.4, z: 6, hauteur: 1.7, recul: [-0.4, 1, 14.5] }, glisse(t)),
    }),
    options: () => ({ champ: 44, exposition: 1.4, lumiere: APRES_MIDI }),
  },
  /** Le soir : la caméra recule et prend de la hauteur, la ferme tient dans l'image. */
  soir: {
    n: images(2.6),
    vue: (t) => ({
      jour: JOUR, heure: 17.5,
      cadrage: interpolerCadrage(
        { x: 50, z: 20, hauteur: 0, recul: [-15, 9, 27] },
        { x: 47, z: 17, hauteur: 0, recul: [-26, 16, 31] }, glisse(t)),
    }),
    options: () => ({ champ: 42, exposition: 1.45, lumiere: SOIR }),
  },
}

for (const nom of voulues) if (!PRISES[nom]) throw new Error("prise inconnue : " + nom)
const reste = []
for (const nom of voulues) {
  const { n } = PRISES[nom], dossier = path.join(racine, essai ? "essais" : nom)
  fs.mkdirSync(dossier, { recursive: true })
  const liste = essai
    ? essai.map((t) => ({ nom, t, fichier: path.join(dossier, `${nom}-${String(Math.round(t * 100)).padStart(3, "0")}.jpg`) }))
    : Array.from({ length: n }, (_, i) => ({ nom, t: n > 1 ? i / (n - 1) : 0, fichier: path.join(dossier, String(i).padStart(4, "0") + ".jpg") })).slice(premiere, derniere + 1)
  reste.push(...liste.filter((x) => essai || !fs.existsSync(x.fichier)))
}
if (!reste.length) { console.log("terminé"); process.exit(0) }
const { page, fermer } = await ouvrirPlateau({ travail: racine, largeur, hauteur })
let faites = 0, precedente = null
const debut = Date.now()
for (const { nom, t, fichier } of reste) {
  if (Date.now() > limite) break
  const p = PRISES[nom]
  // Soleil fixe pendant une prise : les ombres ne se calculent qu'à la première image.
  const image = await page.evaluate(([v, o]) => window.film.image(v, o), [p.vue(t), { qualite: 0.94, ...p.options(t), ombres: nom !== precedente }])
  precedente = nom
  if (process.env.MESURER) console.log(fichier.slice(-9), await page.evaluate(() => window.film.temps.join(" + ") + " ms, " + window.film.triangles() + " triangles"))
  ecrireDataUrl(fichier + ".part", image)
  fs.renameSync(fichier + ".part", fichier)
  faites++
}
await fermer()
console.log(`${faites} images en ${Math.round((Date.now() - debut) / 1000)} s, il en reste ${reste.length - faites}`)
