// Ouvre chaque page publique dans un vrai navigateur, à 390 et 1440 px, la
// photographie et relève ce qui cloche.
//   node scripts/vitrine/controle-pages.mjs <origine> <dossier> [/page…]
// Sans page nommée : tout le plan du site, dont FICHES (8) fiches du référentiel.
// CANAL=chrome utilise le Chrome installé, qui lit les films (H.264).
// Les modèles 3D viennent de gleba.fr : Caddy les sert, pas l'application.
import fs from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"

const [origine, dossier, ...choisies] = process.argv.slice(2)
fs.mkdirSync(dossier, { recursive: true })
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE ?? "/var/www/escalier/node_modules/playwright/index.mjs").href)
const nav = await chromium.launch({
  channel: process.env.CANAL || undefined,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"],
})

const lire = async (chemin) => { const r = await fetch(origine + chemin, { redirect: "manual" }); return { statut: r.status, type: r.headers.get("content-type") ?? "", vers: r.headers.get("location"), texte: await r.text() } }
const plan = await lire("/sitemap.xml")
const adresses = [...plan.texte.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1].replace(/&amp;/g, "&")).pathname)
const estFiche = (a) => a.startsWith("/referentiel/vegetaux/")
const fiches = adresses.filter(estFiche)
const pas = Math.max(1, Math.floor(fiches.length / Number(process.env.FICHES ?? 8)))
const pages = choisies.length ? choisies : [...adresses.filter((a) => !estFiche(a)), ...fiches.filter((_, i) => i % pas === 0)]
console.log(`${adresses.length} adresses au plan du site, ${pages.length} pages à ouvrir`)

const VUES = [{ nom: "bureau", width: 1440, height: 900, ratio: 1 }, { nom: "telephone", width: 390, height: 844, ratio: 2, mobile: true }]
const rapport = { pages: [], liens: {}, fichiers: {} }
const liens = new Map() // adresse → pages qui y mènent

/** Tout ce qui se lit dans la page une fois affichée. */
function relever() {
  const texte = (e) => (e?.textContent ?? "").replace(/\s+/g, " ").trim()
  const meta = (n) => document.querySelector(`meta[name="${n}"],meta[property="${n}"]`)?.content ?? null
  const large = document.documentElement.clientWidth
  const dansUnCadreQuiDefile = (e) => { for (let p = e.parentElement; p; p = p.parentElement) if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(p).overflowX)) return true; return false }
  const titres = [...document.querySelectorAll("h1,h2,h3,h4")].filter((h) => h.checkVisibility()).map((h) => [Number(h.tagName[1]), texte(h)])
  const sauts = titres.flatMap(([n, t], i) => (i && n > titres[i - 1][0] + 1 ? [t] : []))
  const donnees = [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => { try { const j = JSON.parse(s.textContent); return [j].flat().flatMap((x) => x["@graph"] ?? x).map((x) => x["@type"]).flat().join("+") } catch (e) { return "ILLISIBLE " + e.message } })
  const nomAccessible = (e) => e.getAttribute("aria-label") || texte(e) || e.querySelector("img[alt]:not([alt=''])")?.alt || e.title || (e.id && texte(document.querySelector(`label[for="${CSS.escape(e.id)}"]`))) || texte(e.closest("label"))
  return {
    titre: document.title, description: meta("description"), robots: meta("robots"), canonique: document.querySelector('link[rel="canonical"]')?.href ?? null,
    image: meta("og:image"), titrePartage: meta("og:title"), langue: document.documentElement.lang,
    h1: titres.filter(([n]) => n === 1).map(([, t]) => t), sauts, donnees,
    mots: texte(document.querySelector("main") ?? document.body).split(" ").length,
    debord: document.documentElement.scrollWidth - large,
    coupables: document.documentElement.scrollWidth > large ? [...document.querySelectorAll("body *")].filter((e) => e.getBoundingClientRect().right > large + 1 && !dansUnCadreQuiDefile(e)).slice(0, 5).map((e) => `${e.tagName.toLowerCase()}.${String(e.className).slice(0, 60)} « ${texte(e).slice(0, 40)} »`) : [],
    imagesCassees: [...document.images].filter((i) => i.complete && !i.naturalWidth && i.checkVisibility()).map((i) => i.currentSrc || i.src),
    imagesSansAlt: [...document.images].filter((i) => !i.hasAttribute("alt")).map((i) => i.src),
    muets: [...document.querySelectorAll("a[href],button,input,select,textarea")].filter((e) => e.checkVisibility() && e.type !== "hidden" && !nomAccessible(e)).map((e) => e.outerHTML.slice(0, 120)),
    petits: innerWidth < 500 ? [...document.querySelectorAll("a[href],button,select,summary")].filter((e) => { const r = e.getBoundingClientRect(); return e.checkVisibility() && r.height > 1 && r.height < 24 && !e.closest("p,li,dd,td,th,figcaption,label") }).map((e) => texte(e).slice(0, 40)) : [],
    liens: [...document.querySelectorAll("a[href]")].map((a) => a.href),
    ancres: [...document.querySelectorAll('a[href^="#"]')].map((a) => a.getAttribute("href").slice(1)).filter((id) => id && !document.getElementById(decodeURIComponent(id))),
    glissement: Math.round((window.__cls ?? 0) * 1000) / 1000, rebuts: (document.body.innerText.match(/undefined|\[object|NaN|&nbsp;|&apos;|\{[a-zA-Z.]+\}/g) ?? []),
  }
}

for (const vue of VUES) {
  const contexte = await nav.newContext({ viewport: { width: vue.width, height: vue.height }, deviceScaleFactor: vue.ratio, isMobile: !!vue.mobile, hasTouch: !!vue.mobile, locale: "fr-FR", timezoneId: "Europe/Paris" })
  await contexte.addInitScript(() => { window.__cls = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value }).observe({ type: "layout-shift", buffered: true }) })
  await contexte.route("**/dl/**", async (r) => {
    try { await r.fulfill({ response: await r.fetch({ url: "https://gleba.fr" + new URL(r.request().url()).pathname }) }) } catch { await r.abort().catch(() => {}) }
  })
  for (const adresse of pages) {
    const page = await contexte.newPage()
    const erreurs = [], refus = []
    page.on("pageerror", (e) => erreurs.push(e.message.slice(0, 300)))
    page.on("console", (m) => { if (m.type() === "error") erreurs.push(m.text().slice(0, 300)) })
    page.on("response", (r) => { if (r.status() >= 400) refus.push(`${r.status()} ${r.url().replace(origine, "")}`) })
    const nom = `${adresse === "/" ? "accueil" : decodeURIComponent(adresse).slice(1).replace(/[^\p{L}\p{N}]+/gu, "-")}-${vue.nom}`
    const etat = { adresse, vue: vue.nom, erreurs, refus }
    try {
      const reponse = await page.goto(origine + adresse, { waitUntil: "load", timeout: 60000 })
      etat.statut = reponse.status()
      etat.html = (await reponse.text()).length
      await page.evaluate(() => document.fonts.ready)
      // Parcourir la page : les images différées se chargent, puis on remonte.
      await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 700) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)) } scrollTo(0, 0) })
      await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {})
      Object.assign(etat, await page.evaluate(relever))
      const hauteur = await page.evaluate(() => document.documentElement.scrollHeight)
      // Chrome recopie le haut de page au-delà de 8 192 pixels de haut.
      const tranche = vue.mobile ? 4000 : 5000
      for (let y = 0, i = 0; y < hauteur && i < 10; y += tranche, i++) {
        await page.screenshot({ path: path.join(dossier, `${nom}-${i}.jpg`), type: "jpeg", quality: 72, fullPage: true, animations: "disabled", clip: { x: 0, y, width: vue.width, height: Math.min(tranche, hauteur - y) } })
      }
      for (const l of new Set(etat.liens)) {
        const u = new URL(l)
        if (u.origin === origine || u.origin === "https://gleba.fr") { const c = u.pathname + u.search; liens.set(c, new Set([...(liens.get(c) ?? []), adresse])) }
      }
      delete etat.liens
    } catch (e) { etat.echec = e.message.slice(0, 300) }
    rapport.pages.push(etat)
    await page.close()
  }

  // La visite 3D, jouée : attendre la ferme, changer de vue, ouvrir une planche, lancer l'année.
  if (!choisies.length || choisies.includes("/plan-3d")) {
    const page = await contexte.newPage(), visite = { vue: vue.nom, erreurs: [] }
    page.on("pageerror", (e) => visite.erreurs.push(e.message.slice(0, 300)))
    const photo = (n) => page.screenshot({ path: path.join(dossier, `visite-3d-${vue.nom}-${n}.jpg`), type: "jpeg", quality: 80 })
    try {
      const debut = Date.now()
      await page.goto(origine + "/plan-3d", { waitUntil: "load" })
      const lancer = page.getByRole("button", { name: "Explorer la ferme en 3D" })
      if (vue.mobile) await lancer.click()
      await page.getByText("Cette semaine à la ferme").waitFor({ timeout: 120000 })
      visite.pretEnSecondes = Math.round((Date.now() - debut) / 100) / 10
      await page.waitForTimeout(4000); await photo("1-ferme")
      await page.getByRole("group", { name: "Point de vue" }).getByRole("button").nth(1).click()
      await page.waitForTimeout(6000); await photo("2-vue")
      await page.getByLabel("Aller à une planche").selectOption({ index: 1 })
      await page.waitForTimeout(6000); await photo("3-planche")
      visite.fiche = (await page.getByText(/^Planche /).first().textContent().catch(() => null))
      const avant = await page.getByLabel("Jour de l'année").inputValue()
      await page.getByRole("button", { name: "Lire l'année" }).click()
      await page.waitForTimeout(5000)
      await page.getByRole("button", { name: "Arrêter la lecture de l'année" }).click()
      visite.jours = [avant, await page.getByLabel("Jour de l'année").inputValue()]
      await photo("4-annee")
      if (vue.mobile) { await page.getByRole("button", { name: "Quitter le plein écran" }).click(); await page.waitForTimeout(500); await photo("5-fermee") }
    } catch (e) { visite.echec = e.message.slice(0, 400); await photo("echec").catch(() => {}) }
    rapport[`visite-${vue.nom}`] = visite
    await page.close()
  }

  // Le film de l'année, en tête de l'accueil : il doit partir seul et suivre la règle.
  if (!choisies.length || choisies.includes("/")) {
    const page = await contexte.newPage()
    await page.goto(origine + "/", { waitUntil: "load" })
    await page.waitForTimeout(6000)
    rapport[`annee-${vue.nom}`] = await page.evaluate(() => { const v = document.querySelector("video"); return v && { source: v.currentSrc.replace(location.origin, ""), arrete: v.paused, instant: v.currentTime, duree: v.duration, erreur: v.error?.message ?? null, jour: document.querySelector("#jour-accueil")?.getAttribute("aria-valuetext") } })
    await page.screenshot({ path: path.join(dossier, `annee-${vue.nom}.jpg`), type: "jpeg", quality: 80 })
    await page.close()
  }
  await contexte.close()
}
await nav.close()

// Chaque lien interne mène quelque part ; chaque fichier à télécharger a le bon type.
const liste = [...liens.keys()]
for (let i = 0; i < liste.length; i += 8) {
  await Promise.all(liste.slice(i, i + 8).map(async (c) => {
    const r = await fetch(origine + c, { redirect: "manual" }).catch((e) => ({ status: e.message }))
    if (r.status !== 200) rapport.liens[c] = { statut: r.status, vers: r.headers?.get("location"), depuis: [...liens.get(c)].slice(0, 4) }
    await r.body?.cancel()
  }))
}
for (const f of ["/robots.txt", "/llms.txt", "/sitemap.xml"]) { const r = await lire(f); rapport.fichiers[f] = { statut: r.statut, type: r.type, octets: r.texte.length } }
rapport.plan = adresses
fs.writeFileSync(path.join(dossier, "rapport.json"), JSON.stringify(rapport, null, 1))

const anomalies = []
const dire = (p, quoi) => anomalies.push(`${p.adresse} (${p.vue}) : ${quoi}`)
for (const p of rapport.pages) {
  if (p.echec) { dire(p, "ÉCHEC " + p.echec); continue }
  if (p.statut !== 200) dire(p, "statut " + p.statut)
  if (p.h1.length !== 1) dire(p, `${p.h1.length} titres de niveau 1`)
  if (p.debord > 0) dire(p, `déborde de ${p.debord} px : ${p.coupables.join(" | ")}`)
  if (!p.canonique) dire(p, "pas d'adresse canonique")
  for (const [cle, nom] of [["erreurs", "erreur"], ["refus", "refus"], ["imagesCassees", "image cassée"], ["imagesSansAlt", "image sans texte"], ["muets", "commande sans nom"], ["ancres", "ancre absente"], ["sauts", "niveau de titre sauté avant"], ["rebuts", "texte brut"], ["petits", "cible trop petite"]]) if (p[cle].length) dire(p, `${nom} : ${[...new Set(p[cle])].slice(0, 4).join(" | ")}`)
  if (p.donnees.some((d) => d.startsWith("ILLISIBLE"))) dire(p, "données structurées illisibles")
  if (p.glissement > 0.1) dire(p, `la page bouge au chargement (${p.glissement})`)
  if (p.vue === "bureau" && (p.titre.length > 65 || !p.description || p.description.length < 70 || p.description.length > 165)) dire(p, `titre ${p.titre.length}, description ${p.description?.length ?? 0} signes`)
}
const doubles = (cle) => Object.entries(Object.groupBy(rapport.pages.filter((p) => p.vue === "bureau" && p[cle]), (p) => p[cle])).filter(([, l]) => l.length > 1).map(([t, l]) => `${cle} en double « ${t.slice(0, 70)} » : ${l.map((p) => p.adresse).join(", ")}`)
anomalies.push(...doubles("titre"), ...doubles("description"))
for (const [c, l] of Object.entries(rapport.liens)) anomalies.push(`lien ${c} → ${l.statut}${l.vers ? " vers " + l.vers : ""}, depuis ${l.depuis.join(", ")}`)
for (const cle of Object.keys(rapport).filter((k) => /^(visite|annee)-/.test(k))) console.log(cle, JSON.stringify(rapport[cle]))
fs.writeFileSync(path.join(dossier, "anomalies.txt"), anomalies.join("\n") + "\n")
console.log(anomalies.length ? `${anomalies.length} points à regarder\n` + anomalies.join("\n") : "rien à signaler")
