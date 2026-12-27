// Captures d'écran de la vitrine (gleba.fr), prises dans l'application réelle
// sur la ferme de démonstration. À rejouer après chaque évolution visible.
//
//   node scripts/vitrine/captures-vitrine.mjs [BASE] [DOSSIER]
//     BASE     https://gleba.fr par défaut
//     DOSSIER  PNG bruts, audit/captures/vitrine-<date> par défaut
//   CAPTURES_SEULES=plan-bureau,meteo-bureau   n'en rejoue que certaines
//   DECALAGE_MS=…   horloge du serveur visé, s'il vit à une autre date
//   PLAYWRIGHT_DIR=…   dossier où Playwright est installé
//
// Compte de démonstration seulement (identifiants publics de LoginForm.tsx),
// aucune écriture. Les WebP publiés vont dans public/screenshots : relire
// chaque image avant de la committer, le dépôt est public.
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import sharp from "sharp";

const PLAYWRIGHT_DIR = process.env.PLAYWRIGHT_DIR ?? "/var/www/escalier";
const { chromium } = await import(pathToFileURL(`${PLAYWRIGHT_DIR}/node_modules/playwright/index.mjs`).href);

const BASE = process.argv[2] ?? "https://gleba.fr";
const DECALAGE = Number(process.env.DECALAGE_MS ?? 0);
const maintenant = new Date(Date.now() + DECALAGE);
const OUT = resolve(process.argv[3] ?? `audit/captures/vitrine-${maintenant.toISOString().slice(0, 10)}`);
const PUBLIC = resolve(import.meta.dirname, "../../public/screenshots");
const SEULES = process.env.CAPTURES_SEULES?.split(",").filter(Boolean);
mkdirSync(OUT, { recursive: true });

/** Emprise commune au plan à plat et à la vue 3D du ciel, en mètres du plan (film/prises3d.mjs). */
const EMPRISE = [-2, -0.6875, 102, 57.375];

const onglet = (nom) => async (page) => page.getByRole("tab", { name: nom }).or(page.getByRole("button", { name: nom })).first().click();
/** Remplace la page par le plan seul, recadré sur l'emprise commune. */
const planSeul = (page) =>
  page.evaluate(([x, y, l, h]) => {
    const c = document.querySelector("[data-selection-planche]").closest("svg").cloneNode(true);
    c.setAttribute("viewBox", `${x} ${y} ${l} ${h}`);
    c.removeAttribute("width");
    c.removeAttribute("height");
    c.style.cssText = "width:100vw;height:100vh;display:block";
    const b = document.createElement("div");
    b.style.cssText = "position:fixed;inset:0;z-index:2147483647;background:#eef4e6";
    b.append(c);
    document.body.append(b);
  }, EMPRISE);

/** Fait défiler jusqu'à un texte, posé à `haut` px du bord. */
const jusqua = (texte, haut = 130) => (page) =>
  page.evaluate(([t, h]) => {
    const x = [...document.querySelectorAll("h1,h2,h3,h4,p,span,label,input,button,[class*=font-semibold]")].find((e) => (e.placeholder ?? e.textContent ?? "").trim().startsWith(t));
    if (!x) throw new Error("texte absent : " + t);
    let boite = x.parentElement;
    while (boite && !(boite.scrollHeight > boite.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(boite).overflowY))) boite = boite.parentElement;
    const y = x.getBoundingClientRect().top - h;
    if (boite) boite.scrollTop += y;
    else scrollBy(0, y);
  }, [texte, haut]);

/** Attend que l'écran ait fini de charger : plus de squelette gris ni de roue. */
async function charge(page) {
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  await page.waitForFunction(() => {
    const visible = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top < innerHeight && r.bottom > 0; };
    return ![...document.querySelectorAll(".animate-pulse,.animate-spin,[aria-busy=true]")].some(visible);
  }, null, { timeout: 15000 }).catch(() => console.warn("  encore en chargement :", page.url()));
}

const L = { l: 1440, h: 900 }, M = { l: 1200, h: 750 };
// nom publié : { chemin, vue, coupe (px CSS), largeur publiée, attente en ms, avant(page), connecte }
const CAPTURES = {
  "aujourdhui-bureau": { chemin: "/aujourdhui", vue: { l: 1360, h: 765 }, largeur: 1920 },
  "aujourdhui-telephone": { chemin: "/aujourdhui", vue: { l: 390, h: 690, mobile: true }, largeur: 780 },
  "plan-a-plat": { chemin: "/jardin?date=PLAN", vue: { l: 1920, h: 1080 }, largeur: 1920, avant: planSeul, qualite: 84 },
  "planches-de-la-saison": { chemin: "/maraichage/planification/cultures-prevues/par-planches", vue: { l: 1312, h: 820 }, largeur: 1600 },
  "registre-de-la-ferme": { chemin: "/tracabilite", vue: L, coupe: { x: 200, y: 160, width: 1240, height: 588 }, largeur: 1600 },
  "boutique-de-la-ferme": { chemin: "/boutique/ferme-du-bois-joli", vue: M, largeur: 1600, connecte: false },
  "vitrine-plan-bureau": { chemin: "/jardin", vue: L, largeur: 1920, attente: 2000, avant: async (page) => { await page.getByRole("button", { name: "Plein écran" }).click(); await page.waitForTimeout(2500); } },
  "vitrine-plan-planche-bureau": { chemin: "/jardin", vue: L, largeur: 1920, attente: 2000, avant: (page) => page.getByRole("button", { name: /^Détails de la planche C3/ }).click({ force: true }) },
  "vitrine-arbres-bureau": { chemin: "/verger?tab=arbres", vue: M, largeur: 1920 },
  "vitrine-associations-bureau": { chemin: "/maraichage/planification/associations", vue: M, largeur: 1920, avant: (page) => page.locator("th", { hasText: "Bilan" }).locator("div").first().click() },
  "vitrine-verger-bureau": { chemin: "/verger", vue: M, largeur: 1920, avant: jusqua("Calendrier d'entretien par espèce", 90) },
  "vitrine-meteo-bureau": { chemin: "/meteo", vue: M, largeur: 1920 },
  "vitrine-elevage-bureau": { chemin: "/elevage?tab=dashboard", vue: M, largeur: 1920 },
  "vitrine-elevage-caprin-bureau": { chemin: "/elevage?tab=reproduction", vue: M, largeur: 1920 },
  "vitrine-elevage-ovin-bureau": { chemin: "/elevage/lots/30", vue: M, largeur: 1920 },
  "vitrine-elevage-volailles-bureau": { chemin: "/elevage?tab=production", vue: M, largeur: 1920 },
  "vitrine-elevage-lait-bureau": { chemin: "/elevage?tab=production&sub=lait", vue: M, largeur: 1920, avant: onglet("Fabrications") },
  "vitrine-registre-elevage-bureau": { chemin: "/tracabilite", vue: L, largeur: 1920, avant: onglet("Registre d'élevage") },
  "vitrine-comptabilite-bureau": { chemin: "/comptabilite", vue: M, largeur: 1920 },
  "vitrine-maraichage-bureau": { chemin: "/maraichage?tab=cultures", vue: M, largeur: 1920, avant: onglet("En récolte") },
  "vitrine-planification-bureau": { chemin: "/maraichage/planification/cultures-prevues/par-planches", vue: L, largeur: 1920 },
  "vitrine-rotations-bureau": { chemin: "/maraichage/rotations", vue: M, largeur: 1920 },
  "vitrine-calendrier-itp-bureau": { chemin: "/maraichage/itps/calendrier", vue: L, largeur: 1920, avant: async (page) => { await page.getByPlaceholder(/^Rechercher ITP/).fill("Tomate"); await page.waitForTimeout(1200); await jusqua("Rechercher ITP", 90)(page); } },
  "vitrine-tracabilite-bureau": { chemin: "/tracabilite", vue: L, largeur: 1920 },
  "vitrine-carnet-culture-bureau": { chemin: "/tracabilite", vue: L, largeur: 1920, avant: onglet("Registre de culture") },
};

// Hors sujet sur une image de présentation : bulles d'aide, annonces, bandeau des cookies.
const CSS = `button[aria-label="Envoyer un feedback"],button[aria-label="Assistant IA"],[role="region"][aria-label*="cookie" i]{display:none!important}
*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}`;

async function ouvrir(nav, { l, h, mobile }, connecte) {
  const ctx = await nav.newContext({ viewport: { width: l, height: h }, deviceScaleFactor: 2, isMobile: !!mobile, hasTouch: !!mobile, locale: "fr-FR", timezoneId: "Europe/Paris" });
  await ctx.addInitScript(({ d, css }) => {
    const V = Date;
    if (d) {
      class Decalee extends V {
        constructor(...a) { if (a.length) super(...a); else super(V.now() + d); }
        static now() { return V.now() + d; }
      }
      window.Date = Decalee;
    }
    try {
      localStorage.setItem("gleba-banner-pluie-v1", "1"); // annonce déjà lue
      localStorage.setItem("gleba-cookie-consent", JSON.stringify({ essentiel: true, analytics: false, marketing: false, personnalisation: false, date: new Date().toISOString() }));
    } catch {}
    addEventListener("DOMContentLoaded", () => {
      const s = document.createElement("style");
      s.textContent = css;
      document.head.append(s);
    });
  }, { d: DECALAGE, css: CSS });
  if (connecte) {
    const { csrfToken } = await (await ctx.request.get(`${BASE}/api/auth/csrf`)).json();
    await ctx.request.post(`${BASE}/api/auth/callback/credentials`, { form: { csrfToken, email: "demo@gleba.fr", password: "demo2026", callbackUrl: BASE, json: "true" }, maxRedirects: 0 });
  }
  ctx.setDefaultTimeout(8000);
  return { ctx, page: await ctx.newPage() };
}

const jourDuPlan = process.env.JOUR_DU_PLAN ?? maintenant.toISOString().slice(0, 10);
const aFaire = Object.entries(CAPTURES).filter(([nom]) => !SEULES || SEULES.includes(nom));
const nav = await chromium.launch({ args: ["--disable-dev-shm-usage", "--lang=fr-FR"], env: { ...process.env, LANGUAGE: "fr_FR", LANG: "fr_FR.UTF-8" } });
let echecs = 0;
try {
  // Une session par taille de fenêtre : les captures de même vue s'enchaînent dans le même onglet.
  const groupes = Map.groupBy(aFaire, ([, c]) => JSON.stringify([c.vue, c.connecte ?? true]));
  const file = [...groupes];
  await Promise.all(Array.from({ length: 2 }, async () => {
    for (let g; (g = file.shift()); ) await photographier(...g);
  }));
  async function photographier(cle, captures) {
    const [vue, connecte] = JSON.parse(cle);
    const { ctx, page } = await ouvrir(nav, vue, connecte);
    for (const [nom, { chemin, coupe, largeur, attente = 900, avant, qualite = 80 }] of captures) {
      try {
        await page.goto(BASE + chemin.replace("PLAN", jourDuPlan), { waitUntil: "domcontentloaded" });
        await charge(page);
        await page.waitForTimeout(attente);
        if (avant) {
          await avant(page);
          await charge(page);
          await page.waitForTimeout(900);
        }
        const png = `${OUT}/${nom}.png`;
        await page.screenshot({ path: png, timeout: 60000, ...(coupe ? { clip: coupe } : {}) });
        const { width, height } = await sharp(png).resize({ width: largeur }).webp({ quality: qualite, effort: 6 }).toFile(`${PUBLIC}/${nom}.webp`);
        console.log(`${nom} ${width}×${height} ← ${chemin}`);
      } catch (e) {
        // Un écran en échec ne bloque pas les autres ; l'ancienne image reste.
        echecs++;
        console.error(`ÉCHEC ${nom} ← ${chemin} : ${e.message.split("\n")[0]}`);
      }
    }
    await ctx.close();
  }
} finally {
  await nav.close();
}
process.exitCode = echecs ? 1 : 0;
