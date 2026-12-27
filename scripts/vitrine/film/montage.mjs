// Monte un film à partir des prises de vue.
//   node scripts/vitrine/film/montage.mjs <film.js> <dossier de travail>
// PRISES : dossier des captures et des images 3D, servi sous /prises/.
// POLICES : dossier des polices, servi sous /polices/.
// PLANCHE="0.5,3,8" : ne rend que ces instants, en JPEG, pour relecture.
// VTT=fichier : n'écrit que les sous-titres, tirés des textes du film.
// SECONDES borne une tranche : les tronçons déjà rendus sont gardés, relancer
// jusqu'à « terminé ». MUSIQUE : piste sonore ajoutée à l'assemblage final.
// Le débit est borné : 15 Mo pour 68 s, lisible sans coupure sur un téléphone.
import { spawn } from "node:child_process"
import { once } from "node:events"
import fs from "node:fs"
import path from "node:path"
import { navigateur, servir } from "./studio.mjs"

const [film, travail] = process.argv.slice(2)
const CADENCE = 30, TRONCON = 5
const limite = Date.now() + Number(process.env.SECONDES ?? 150) * 1000
fs.mkdirSync(travail, { recursive: true })
const { origine, fermer } = await servir({
  "/plateau/": import.meta.dirname,
  "/prises/": path.resolve(process.env.PRISES),
  "/polices/": path.resolve(process.env.POLICES),
})
const nav = await navigateur({ args: ["--force-color-profile=srgb", "--hide-scrollbars", "--disable-dev-shm-usage"] })
const page = await nav.newPage({ viewport: { width: 1920, height: 1080 } })
page.on("pageerror", (e) => console.log("ERREUR", e.message))
page.on("console", (m) => { if (m.type() === "error") console.log("console:", m.text().slice(0, 200)) })
await page.goto(`${origine}/plateau/montage.html?film=${encodeURIComponent(film)}`)
await page.waitForFunction(() => window.montage?.pret, null, { timeout: 60000 })
const duree = await page.evaluate(() => window.montage.duree)
const cdp = await page.context().newCDPSession(page)
async function photographier(t, format = { format: "jpeg", quality: 97 }) {
  await page.evaluate((x) => window.montage.aller(x), t)
  const { data } = await cdp.send("Page.captureScreenshot", { ...format, optimizeForSpeed: true })
  return Buffer.from(data, "base64")
}

if (process.env.VTT) {
  for (let t = 0; t < duree; t += 0.5) await page.evaluate((x) => window.montage.aller(x), t)
  const horodater = (s) => new Date(Math.max(0, s) * 1000).toISOString().slice(11, 23)
  const reperes = (await page.evaluate(() => window.montage.paroles())).map((p) => `${horodater(p.debut)} --> ${horodater(Math.min(p.fin, duree))}\n${p.texte}`)
  fs.writeFileSync(process.env.VTT, ["WEBVTT", "Language: fr", "", "NOTE Film sans voix : musique instrumentale du début à la fin.", "", reperes.join("\n\n"), ""].join("\n"))
  console.log("sous-titres écrits")
} else if (process.env.PLANCHE) {
  for (const t of process.env.PLANCHE.split(",").map(Number)) {
    fs.writeFileSync(path.join(travail, `t${t.toFixed(2).padStart(6, "0")}.jpg`), await photographier(t, { format: "jpeg", quality: 88 }))
  }
  console.log("planche écrite")
} else {
  const total = Math.round(duree * CADENCE), n = Math.ceil(total / (TRONCON * CADENCE))
  const nom = (i) => path.join(travail, `troncon-${String(i).padStart(2, "0")}.mkv`)
  let faits = 0
  for (let i = 0; i < n; i++) {
    if (fs.existsSync(nom(i))) { faits++; continue }
    if (Date.now() > limite) break
    const tampon = nom(i) + ".part.mkv"
    const ff = spawn("ffmpeg", ["-v", "error", "-y", "-f", "image2pipe", "-framerate", String(CADENCE), "-c:v", "mjpeg", "-i", "-", "-c:v", "libx264", "-preset", "ultrafast", "-qp", "6", "-pix_fmt", "yuv444p", tampon], { stdio: ["pipe", "inherit", "inherit"] })
    for (let f = i * TRONCON * CADENCE; f < Math.min(total, (i + 1) * TRONCON * CADENCE); f++) {
      if (!ff.stdin.write(await photographier(f / CADENCE))) await once(ff.stdin, "drain")
    }
    ff.stdin.end()
    const [code] = await once(ff, "close")
    if (code) throw new Error("ffmpeg : " + code)
    fs.renameSync(tampon, nom(i))
    faits++
    console.log(`tronçon ${i + 1}/${n}`)
  }
  if (faits === n) {
    fs.writeFileSync(path.join(travail, "liste.txt"), Array.from({ length: n }, (_, i) => `file '${nom(i)}'`).join("\n"))
    const musique = process.env.MUSIQUE
    const son = musique ? ["-i", musique, "-map", "0:v", "-map", "1:a", "-c:a", "aac", "-b:a", "128k", "-shortest"] : ["-an"]
    const ff = spawn("ffmpeg", ["-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", path.join(travail, "liste.txt"), ...son,
      "-c:v", "libx264", "-preset", "medium", "-crf", process.env.CRF ?? "28", "-maxrate", "2200k", "-bufsize", "4400k", "-pix_fmt", "yuv420p", "-profile:v", "high", "-g", "60",
      "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", "-movflags", "+faststart", path.join(travail, path.basename(film, ".js") + ".mp4")], { stdio: "inherit" })
    const [code] = await once(ff, "close")
    if (code) throw new Error("assemblage : " + code)
    console.log("terminé")
  } else console.log(`${faits}/${n} tronçons`)
}
await nav.close()
fermer()
