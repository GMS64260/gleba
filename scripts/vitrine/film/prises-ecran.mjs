// Prises d'écran du film principal : chaque geste est fait pour de vrai dans
// l'application, photographié en haute définition, et la place du doigt notée.
//   node prises-ecran.mjs <dossier> [ferme|registres …]
// STUDIO : dossier du studio (camera.mjs), une base jetable à l'heure du film.
// Écrit <dossier>/<prise>.png et <dossier>/ecrans.json (tailles, défilement, cibles).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"

const { BASE, navigateur, ouvrir } = await import(pathToFileURL(path.join(process.env.STUDIO, "camera.mjs")).href)
const [dossier, ...parties] = process.argv.slice(2)
mkdirSync(dossier, { recursive: true })
const fiche = path.join(dossier, "ecrans.json")
const prises = existsSync(fiche) ? JSON.parse(readFileSync(fiche, "utf8")) : {}
// 390 × 844 moins les 47 px de la barre d'état, dessinée au montage.
const TELEPHONE = { viewport: { width: 390, height: 797 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }
const BUREAU = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 }

const calme = async (page, ms = 500) => {
  await page.waitForLoadState("networkidle", { timeout: 9000 }).catch(() => {})
  await page.waitForFunction(() => ![...document.querySelectorAll(".animate-pulse,.animate-spin")].some((e) => { const r = e.getBoundingClientRect(); return r.width && r.top < innerHeight && r.bottom > 0 }), null, { timeout: 9000 }).catch(() => {})
  await page.waitForTimeout(ms)
}
const boite = async (cible) => { const b = await cible.boundingBox(); return b && { x: Math.round(b.x), y: Math.round(b.y), l: Math.round(b.width), h: Math.round(b.height) } }
/** Photographie la fenêtre (ou la page entière) et note la place des éléments utiles. */
async function prendre(page, nom, { cibles = {}, entiere = false, zone, attente = 350 } = {}) {
  await page.waitForTimeout(attente)
  const notees = {}
  for (const [cle, c] of Object.entries(cibles)) notees[cle] = await boite(c.first())
  const defile = await page.evaluate(() => Math.round(scrollY))
  await page.screenshot({ path: path.join(dossier, nom + ".png"), fullPage: entiere || !!zone, ...(zone ? { clip: zone } : {}) })
  const hauteur = zone ? zone.height : entiere ? await page.evaluate(() => document.documentElement.scrollHeight) : page.viewportSize().height
  prises[nom] = { l: page.viewportSize().width, h: hauteur, defile, cibles: notees }
  console.log(nom, JSON.stringify(notees))
}
const masquer = (page, css) => page.addStyleTag({ content: css })
/** Cache (ou rend) tout ce qui colle à la fenêtre : la page entière se photographie d'un seul tenant. */
const decoller = (page, cacher) => page.evaluate((c) => {
  if (c) window.colles = [...document.querySelectorAll("body *")].filter((e) => /sticky|fixed/.test(getComputedStyle(e).position))
  for (const e of window.colles) c ? e.style.setProperty("visibility", "hidden", "important") : e.style.removeProperty("visibility")
}, cacher)
/** Amène un élément à `y` px du haut de la fenêtre. */
const amener = async (page, cible, y) => { const b = await cible.boundingBox(); await page.evaluate((d) => scrollBy(0, d), Math.round(b.y - y)); await page.waitForTimeout(250) }

const PARTIES = {
  async ferme(nav) {
    // 1. À la ferme : la liste du jour, la récolte notée, la mise en vente.
    const { ctx, page } = await ouvrir(nav, TELEPHONE)
    ctx.setDefaultTimeout(9000)
    await page.goto(`${BASE}/aujourdhui`, { waitUntil: "domcontentloaded" })
    await page.getByRole("listitem").first().waitFor()
    await calme(page, 1200)
    const suite = page.getByRole("button", { name: /^Voir (la dernière|les \d+ autres)/ }).first()
    await prendre(page, "liste-repliee", { cibles: { suite } })
    await suite.click()
    const ligne = page.getByRole("listitem").filter({ hasText: /Récolter Aubergine/ }).first()
    const recolter = ligne.getByRole("button")
    await amener(page, ligne, 330)
    await prendre(page, "liste-visee", { cibles: { recolter, ligne } })
    await decoller(page, true)
    await prendre(page, "liste-entiere", { entiere: true, cibles: { recolter } })
    await decoller(page, false)
    const barre = await masquer(page, "main,header{visibility:hidden!important}")
    await prendre(page, "barre-basse")
    await barre.evaluate((e) => e.remove())
    await recolter.click()
    const poids = page.locator("#accueil-recolte-quantite"), noter = page.getByRole("button", { name: "Noter la récolte" })
    await poids.waitFor()
    const dialogue = page.getByRole("dialog")
    for (const [i, v] of ["", "1", "14", "14,", "14,5"].entries()) { await poids.fill(v); await prendre(page, `recolte-${i}`, { cibles: { poids, noter, dialogue }, attente: i ? 120 : 500 }) }
    await noter.click()
    await prendre(page, "recolte-notee", { attente: 900, cibles: { ligne: page.getByRole("listitem").filter({ hasText: /Récolter Aubergine/ }) } })

    await page.goto(`${BASE}/boutique?tab=produits`, { waitUntil: "domcontentloaded" })
    await calme(page)
    const depuis = page.getByRole("button", { name: /Depuis une récolte/ }).first()
    await amener(page, depuis, 520)
    await prendre(page, "vente-produits", { cibles: { depuis } })
    await depuis.click()
    const lot = page.getByRole("dialog").getByRole("button").filter({ hasText: /^Aubergine/ })
    await lot.first().waitFor()
    await page.evaluate(() => document.activeElement?.blur())
    await page.mouse.move(4, 4)
    await prendre(page, "vente-lots", { cibles: { lot }, attente: 700 })
    await lot.first().click()
    const nomProduit = page.getByRole("textbox", { name: /^Nom affiché/ }), publier = page.getByRole("dialog").getByRole("button", { name: "Mettre en vente" })
    await nomProduit.waitFor()
    await nomProduit.fill("Aubergine de Barbentane")
    await page.getByRole("dialog").locator("input[name=tauxTVA]").fill("5.5")
    await page.evaluate(() => document.activeElement?.blur())
    await prendre(page, "vente-fiche", { cibles: { publier, prix: page.getByRole("dialog").locator("input[id$=-prix]") }, attente: 500 })
    await publier.click()
    await prendre(page, "vente-publiee", { attente: 1600, cibles: { produit: page.getByText("Aubergine de Barbentane") } })
    await ctx.close()

    // 2. Chez une cliente, sans compte.
    const { ctx: chez, page: vitrine } = await ouvrir(nav, TELEPHONE, { connecte: false })
    chez.setDefaultTimeout(9000)
    await vitrine.goto(`${BASE}/boutique/ferme-du-bois-joli`, { waitUntil: "domcontentloaded" })
    await calme(vitrine, 1500)
    await prendre(vitrine, "boutique-haut", {})
    const crottin = vitrine.getByRole("button", { name: /Ajouter Crottin de chèvre frais/ }).first()
    await amener(vitrine, crottin, 560)
    await vitrine.mouse.move(2, 2)
    await prendre(vitrine, "boutique-crottin", { cibles: { ajouter: crottin } })
    await decoller(vitrine, true)
    await prendre(vitrine, "boutique-avant", { entiere: true })
    await decoller(vitrine, false)
    await crottin.click()
    const ajouter = vitrine.getByRole("button", { name: /Ajouter Aubergine de Barbentane/ }).first()
    await ajouter.scrollIntoViewIfNeeded()
    await amener(vitrine, ajouter, 560)
    await vitrine.mouse.move(2, 2)
    await prendre(vitrine, "boutique-visee", { cibles: { ajouter } })
    await decoller(vitrine, true)
    await prendre(vitrine, "boutique-entiere", { entiere: true, cibles: { ajouter } })
    await decoller(vitrine, false)
    const y = prises["boutique-visee"].defile
    const revenir = async () => { await vitrine.mouse.move(2, 2); await vitrine.evaluate((v) => { document.activeElement?.blur(); scrollTo(0, v) }, y) }
    await ajouter.click()
    await revenir()
    const quantite = vitrine.getByRole("spinbutton", { name: /^Quantité de Aubergine/ }).or(vitrine.getByLabel(/^Quantité de Aubergine/)).first(), panier = vitrine.getByRole("button", { name: /^Panier/ }).first()
    await prendre(vitrine, "boutique-1kg", { cibles: { quantite, panier } })
    await quantite.fill("2")
    await revenir()
    await prendre(vitrine, "boutique-2kg", { cibles: { quantite, panier } })
    await panier.click()
    const passer = vitrine.getByRole("button", { name: "Passer commande" })
    await prendre(vitrine, "panier", { cibles: { passer }, attente: 700 })
    await passer.click()
    await vitrine.locator("input[name=name]").waitFor()
    for (const [champ, v] of [["name", "Louise Renaud"], ["email", "louise.renaud@example.com"], ["tel", "06 39 98 41 27"], ["modeLivraison", "Retrait à la ferme"]]) await vitrine.locator(`[name=${champ}]`).fill(v)
    await vitrine.locator("[name=dateRetraitSouhaitee]").fill("2027-07-14")
    await vitrine.getByRole("dialog").getByRole("checkbox").or(vitrine.getByRole("dialog").locator("input[type=checkbox]")).first().check()
    await vitrine.evaluate(() => { document.activeElement?.blur(); document.querySelector("[role=dialog]").scrollTop = 0 })
    const valider = vitrine.getByRole("button", { name: "Valider la commande" })
    await prendre(vitrine, "commande-haut", {})
    await valider.scrollIntoViewIfNeeded()
    await prendre(vitrine, "commande-bas", { cibles: { valider } })
    await valider.click()
    await vitrine.getByText(/^Commande CMD-/).first().waitFor()
    await chez.close()

    // 3. Retour à la ferme : la commande et le stock.
    const { ctx: soir, page: retour } = await ouvrir(nav, TELEPHONE)
    soir.setDefaultTimeout(9000)
    await retour.goto(`${BASE}/boutique?tab=commandes`, { waitUntil: "domcontentloaded" })
    await calme(retour, 900)
    const commande = retour.getByText(/Louise Renaud/).first()
    await amener(retour, commande, 210)
    await prendre(retour, "commande-recue", { cibles: { commande } })
    await soir.close()
  },
  async registres(nav) {
    const { ctx, page } = await ouvrir(nav, BUREAU)
    ctx.setDefaultTimeout(9000)
    const onglet = (n) => page.getByRole("tab", { name: n }).or(page.getByRole("button", { name: n })).first().click()
    await page.goto(`${BASE}/tracabilite`, { waitUntil: "domcontentloaded" })
    await calme(page, 900)
    await prendre(page, "registre-phyto")
    await onglet("Registre de culture")
    await calme(page)
    await page.getByText("Aubergine Barbentane").first().click()
    await page.waitForTimeout(500)
    // La fiche dépliée de l'aubergine, du semis à la récolte du matin.
    const culture = page.getByText("Aubergine Barbentane").first()
    const haut = Math.max(0, Math.round((await culture.boundingBox()).y + (await page.evaluate(() => scrollY)) - 190))
    await prendre(page, "registre-culture", { zone: { x: 0, y: haut, width: 1280, height: 1500 }, cibles: { culture } })
    prises["registre-culture"].haut = haut
    prises["registre-culture"].recoltes = await page.getByText(/14,5\s*kg/).evaluateAll((e, h) => e.map((x) => { const r = x.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y + scrollY - h), l: Math.round(r.width), h: Math.round(r.height), t: x.textContent.trim().slice(0, 60) } }), haut)
    console.log(JSON.stringify(prises["registre-culture"].recoltes))
    await onglet("Registre d'élevage")
    await calme(page)
    await prendre(page, "registre-elevage")
    await page.goto(`${BASE}/elevage?tab=production&sub=lait`, { waitUntil: "domcontentloaded" })
    await calme(page, 900)
    await prendre(page, "traite", { cibles: { titre: page.getByText("Calendrier de collecte") } })
    await onglet("Fabrications")
    await calme(page, 900)
    await prendre(page, "fromages", { cibles: { titre: page.getByText("Fabrications de fromage") } })
    await page.goto(`${BASE}/elevage?tab=production&sub=ruche`, { waitUntil: "domcontentloaded" })
    await calme(page, 900)
    await prendre(page, "miel", { cibles: { titre: page.getByText("Produits de la ruche") } })
    await ctx.close()
  },
}

const nav = await navigateur()
try {
  for (const p of parties.length ? parties : Object.keys(PARTIES)) await PARTIES[p](nav)
  console.log("terminé")
} finally {
  writeFileSync(fiche, JSON.stringify(prises, null, 1))
  await nav.close()
}
