// Images de partage du site (réseaux, messageries), 1200 × 630, d'après les images
// du film de l'accueil (`film/annee.mjs`) :
//   node scripts/vitrine/image-partage.mjs <dossier d'images> <dossier de polices>
// Le dossier de polices contient fraunces-latin.woff2 et geist.woff, comme pour `montage.mjs`.
// Écrit public/og-logiciel-micro-ferme.jpg et public/og-plan-3d.jpg. Les réseaux gardent une image à son
// adresse : si le dessin change, changer aussi le nom (`src/lib/seo/og.ts`).
import path from "node:path"

import { navigateur, servir } from "./film/studio.mjs"

const [images, polices] = process.argv.slice(2)
if (!images || !polices) throw new Error("usage : image-partage.mjs <dossier d'images> <dossier de polices>")
const racine = path.resolve(import.meta.dirname, "../..")

const STYLE = `
@font-face{font-family:Fraunces;font-weight:100 900;src:url(/polices/fraunces-latin.woff2)format("woff2")}
@font-face{font-family:Geist;font-weight:100 900;src:url(/polices/geist.woff)format("woff")}
*{box-sizing:border-box;margin:0}
body{position:relative;width:1200px;height:630px;overflow:hidden;background:#F3F1EB;color:#1F2A24;font-family:Geist}
.texte{position:absolute;left:64px;right:64px;top:48px;display:grid;gap:26px}
.marque{display:flex;align-items:center;gap:14px;font:600 42px/1 Fraunces;letter-spacing:-.02em;color:#27452F}
.marque img{width:50px;height:50px;border-radius:9px}
h1{font:500 70px/1.06 Fraunces;letter-spacing:-.02em;text-wrap:balance}
p{font-size:29px;line-height:1.35;font-weight:500}
.ferme{position:absolute;left:0;width:1200px;height:675px;background-size:1200px 675px}
`
const MARQUE = `<div class="marque"><img src="/icon-192.png" alt="">Gleba</div>`

/** La bannière de l'accueil : la ferme sort du papier sous le titre. */
const accueil = `
<div class="ferme" style="top:112px;background-image:url(/images/j194.jpg);-webkit-mask-image:linear-gradient(to bottom,transparent,rgb(0 0 0/.25) 110px,#000 250px)"></div>
<div class="texte">${MARQUE}<h1>Le logiciel de micro-ferme<br>qui remplace le carnet de notes</h1></div>`

/** Une seule vue, quatre saisons : chaque bande vient du même point de vue. */
const SAISONS = [["j014", "Janvier"], ["j112", "Avril"], ["j194", "Juillet"], ["j290", "Octobre"]]
const plan3d = `
<style>
.bande{position:absolute;top:0;bottom:0;width:300px;background-size:1200px 675px;background-repeat:no-repeat}
.bande+.bande{border-left:3px solid #F3F1EB}
.bande span{position:absolute;left:22px;bottom:20px;padding:7px 16px;border-radius:8px;background:#27452F;color:#fff;font:600 26px/1.2 Geist}
.fondu{position:absolute;inset:0;-webkit-mask-image:linear-gradient(to bottom,transparent 0,transparent 128px,rgb(0 0 0/.3) 205px,#000 300px)}
</style>
<div class="fondu">${SAISONS.map(([jour, nom], i) => `<div class="bande" style="left:${i * 300}px;background-image:url(/images/${jour}.jpg);background-position:${-i * 300 - (i ? 3 : 0)}px 62px"><span>${nom}</span></div>`).join("")}</div>
<div class="texte">${MARQUE}<h1>Votre ferme en 3D, toute l’année</h1></div>`

const { origine, fermer } = await servir({ "/images/": path.resolve(images), "/polices/": path.resolve(polices) })
const nav = await navigateur()
try {
  const page = await nav.newPage({ viewport: { width: 1200, height: 630 } })
  page.on("requestfailed", (r) => { throw new Error(`fichier absent : ${r.url()}`) })
  page.on("response", (r) => { if (r.status() >= 400) throw new Error(`fichier absent : ${r.url()}`) })
  for (const [nom, corps] of [["og-logiciel-micro-ferme", accueil], ["og-plan-3d", plan3d]]) {
    const html = `<!doctype html><html lang="fr"><meta charset="utf-8"><style>${STYLE}</style><body>${corps}</body></html>`
    await page.route(`${origine}/${nom}.html`, (r) => r.fulfill({ contentType: "text/html", body: html }))
    await page.goto(`${origine}/${nom}.html`, { waitUntil: "networkidle" })
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: path.join(racine, "public", `${nom}.jpg`), type: "jpeg", quality: 86 })
    console.log(`public/${nom}.jpg`)
  }
} finally {
  await nav.close()
  fermer()
}
