// « Une journée à la ferme avec Gleba » : 68 secondes, sans voix.
// Les coupes tombent sur les mesures de la musique (2,4725 s). Le cadre ne
// bouge pas, les fenêtres sont entières ; une loupe agrandit la ligne utile.
import { Carton, centre, ecrans, Fenetre, Loupe, m, place, prise, src, Telephone } from "./acteurs.js"
import { adoucir, borne, el, entre, etats, Fond, lineaire, mix, poser, Sequence, Suite, suivre, Texte } from "./table.js"

export const duree = 68.02

/* ---------- L'aube, le téléphone, la boutique (mesures 0 à 11) ---------- */

const matin = new Sequence(0, m(11), { entree: 0, sortie: 0.6 })
const aube = new Suite(matin.boite, prise("aube"), { entiere: true })
const aubeFlou = new Fond(matin.boite)
const T = {
  ouverture: place(new Texte(matin.boite, "Un vendredi de juillet,<br>à la Ferme du Bois Joli", "clair"), { x: 120, y: 690, l: 1500, taille: 104 }),
  marche: place(new Texte(matin.boite, "Demain, c’est le marché.", "clair"), { x: 120, y: 802, l: 1500, taille: 104 }),
  liste: place(new Texte(matin.boite, "7&#8239;h&#8239;10. La liste du jour est prête.<small>Récoltes, arrosages, soins aux bêtes, factures&#8239;: classés par urgence.</small>", "clair"), { x: 120, y: 190, l: 860, taille: 92 }),
  rang: place(new Texte(matin.boite, "Les aubergines, notées depuis le rang.", "clair"), { x: 120, y: 190, l: 860, taille: 92 }),
  boutique: place(new Texte(matin.boite, "Les 14,5&#8239;kg passent en boutique.<small>La quantité vient de la récolte. Il reste à donner un nom et un prix.</small>", "clair"), { x: 110, y: 250, l: 600, taille: 78 }),
  cliente: place(new Texte(matin.boite, "Louise en réserve deux kilos.<small>Elle paiera en venant les chercher, mercredi soir.</small>", "clair"), { x: 110, y: 250, l: 600, taille: 78 }),
  arrivee: place(new Texte(matin.boite, "La commande arrive à la ferme.", "clair"), { x: 110, y: 250, l: 600, taille: 78 }),
}
const cliente = new Telephone(matin.boite), ferme = new Telephone(matin.boite)
const loupe = new Loupe(matin.boite), loupePoids = new Loupe(matin.boite), loupeCommande = new Loupe(matin.boite)

const BARRE = `path("M0 735H390V797H0Z M173 746a22 22 0 1 1 44 0a22 22 0 1 1 -44 0Z")`
const DEFILE_LISTE = ecrans["barre-basse"].defile, LIGNE = ecrans["liste-visee"].cibles.ligne
const recolter = { x: centre("liste-visee", "recolter").x, y: centre("liste-visee", "recolter").y + ecrans["liste-visee"].defile - DEFILE_LISTE }
const ligne = { x: LIGNE.x, y: LIGNE.y + ecrans["liste-visee"].defile - DEFILE_LISTE, l: LIGNE.l, h: LIGNE.h }
// Dans l'application, l'en-tête s'efface quand on descend et revient dès qu'on remonte.
const liste = (t) => [
  { src: src("liste-entiere"), haut: -suivre(t, [[m(2) + 1, 0], [m(2) + 2.3, DEFILE_LISTE + 22], [m(2) + 2.5, DEFILE_LISTE + 22], [m(2) + 2.8, DEFILE_LISTE]]) },
  { src: src("liste-repliee"), cle: "entete", haut: -66 * (entre(t, m(2) + 1.2, m(2) + 1.5) - entre(t, m(2) + 2.5, m(2) + 2.8)), coupe: "inset(0 0 733px 0)" },
  { src: src("barre-basse"), coupe: BARRE },
]
const un = (nom) => [{ src: src(nom) }]

const TAP = {
  recolter: m(4) - 0.35, noter: m(5) + 0.62,
  depuis: m(6) + 0.95, lot: m(7) - 0.45, publier: m(7) + 0.75,
  crottin: m(8) + 0.35, ajouter: m(9) - 0.75, panier: m(9) + 0.62, passer: m(10) - 0.75, valider: m(10) + 0.55,
}
const POIDS = [["recolte-1", 0.75], ["recolte-2", 0.98], ["recolte-3", 1.21], ["recolte-4", 1.44]].map(([nom, d]) => [m(4) + d, un(nom)])
const COTE_FERME = [
  [0, liste],
  [TAP.recolter + 0.14, un("recolte-0")],
  ...POIDS,
  [TAP.noter + 0.16, un("recolte-notee")],
  [m(6) + 0.1, un("vente-produits")],
  [TAP.depuis + 0.14, un("vente-lots")],
  [TAP.lot + 0.14, un("vente-fiche")],
  [TAP.publier + 0.2, un("vente-publiee")],
  [TAP.valider + 0.45, un("commande-recue")],
]
const GESTES_FERME = [
  { a: TAP.recolter, ...recolter },
  { a: TAP.noter, ...centre("recolte-4", "noter") },
  { a: TAP.depuis, ...centre("vente-produits", "depuis") },
  { a: TAP.lot, ...centre("vente-lots", "lot") },
  { a: TAP.publier, ...centre("vente-fiche", "publier") },
]
const CROTTIN = ecrans["boutique-crottin"], VISEE = ecrans["boutique-visee"]
const vitrine = (t) => [
  { src: src(t < TAP.crottin + 0.12 ? "boutique-avant" : "boutique-entiere"), haut: -suivre(t, [[m(7.5) + 0.75, 0], [m(8) + 0.05, CROTTIN.defile], [TAP.crottin + 0.4, CROTTIN.defile], [m(9) - 1.15, VISEE.defile]]) },
  { src: src(t < TAP.crottin + 0.12 ? "boutique-haut" : "boutique-visee"), cle: "entete", coupe: "inset(0 0 736px 0)" },
]
const COTE_CLIENTE = [
  [0, vitrine],
  [TAP.ajouter + 0.12, un("boutique-1kg")],
  [TAP.ajouter + 0.75, un("boutique-2kg")],
  [TAP.panier + 0.14, un("panier")],
  [TAP.passer + 0.14, un("commande-haut")],
  [TAP.passer + 0.75, un("commande-bas")],
]
const GESTES_CLIENTE = [
  { a: TAP.crottin, ...centre("boutique-crottin", "ajouter") },
  { a: TAP.ajouter, ...centre("boutique-visee", "ajouter") },
  { a: TAP.panier, ...centre("boutique-2kg", "panier") },
  { a: TAP.passer, ...centre("panier", "passer") },
  { a: TAP.valider, ...centre("commande-bas", "valider") },
]
const COMMANDE = ecrans["commande-recue"].cibles.commande

async function jouerMatin(t) {
  if (!matin.jouer(t)) return
  await aube.montrer(Math.min(160, Math.round(t * 30)))
  const flou = entre(t, m(2) - 0.2, m(2) + 0.55, lineaire)
  aubeFlou.boite.style.opacity = flou
  if (flou) await aubeFlou.montrer("/prises/fonds/aube-flou.jpg")
  T.ouverture.jouer(t, 0.55, m(1) + 0.15)
  T.marche.jouer(t, m(1) + 0.2, m(2) - 0.02)
  T.liste.jouer(t, m(2) + 0.35, m(4) - 0.05)
  T.rang.jouer(t, m(4) + 0.05, m(6) - 0.05)
  T.boutique.jouer(t, m(6) + 0.35, m(7.5) + 0.35)
  T.cliente.jouer(t, m(7.5) + 0.4, TAP.valider + 0.4)
  T.arrivee.jouer(t, TAP.valider + 0.45, m(11) + 0.4)

  const monte = entre(t, m(2) + 0.05, m(2) + 0.95, poser), glisse = entre(t, m(6), m(6) + 0.75)
  const pose = { x: mix(1236, 800, glisse), y: mix(51, 64, glisse) + (1 - monte) * 1060, l: mix(452, 440, glisse) }
  ferme.boite.style.visibility = monte > 0 ? "visible" : "hidden"
  ferme.placer({ ...pose, heure: t < m(6) ? "7:10" : t < m(7.5) ? "7:14" : t < TAP.valider + 0.45 ? "8:46" : "8:47" })
  if (monte > 0) {
    await ferme.ecran.montrer(etats(t, COTE_FERME))
    ferme.ecran.toucher(t, GESTES_FERME)
  }
  const venue = entre(t, m(7.5), m(7.5) + 0.8, poser)
  cliente.boite.style.visibility = venue > 0 ? "visible" : "hidden"
  cliente.placer({ x: 1350 + (1 - venue) * 640, y: 64, l: 440, heure: "8:46", fond: "#FFFEFA" })
  if (venue > 0) {
    await cliente.ecran.montrer(etats(t, COTE_CLIENTE))
    cliente.ecran.toucher(t, GESTES_CLIENTE)
  }
  await loupe.jouer(t, { nom: "liste-visee", zone: { ...LIGNE, x: LIGNE.x + 1, l: LIGNE.l - 2 }, de: ferme.rect(ligne), vers: { x: 120, y: 690, l: 800 }, debut: m(3) + 0.55, fin: TAP.recolter + 0.25 })
  const saisie = { x: 14, y: 322, l: 362, h: 152 }
  await loupePoids.jouer(t, {
    nom: (t) => (t < TAP.noter + 0.16 ? ["recolte-0", ...POIDS.filter(([a]) => t >= a).map((_, i) => `recolte-${i + 1}`)].pop() : "recolte-notee"),
    zone: t < TAP.noter + 0.16 ? saisie : { x: 17, y: 17, l: 356, h: 72 },
    de: ferme.rect(saisie), vers: { x: 120, y: 600, l: 800 }, debut: m(4) + 0.2, fin: m(6) - 0.05,
  })
  const bon = { x: COMMANDE.x - 14, y: COMMANDE.y - 16, l: 334, h: 236 }
  await loupeCommande.jouer(t, { nom: "commande-recue", zone: bon, de: ferme.rect(bon), vers: { x: 110, y: 560, l: 600 }, debut: TAP.valider + 0.85, fin: m(11) + 0.5 })
}

/* ---------- Le plan devient la ferme, puis l'année défile (11 à 18) ---------- */

const plan = new Sequence(m(11), m(15), { entree: 0.4, sortie: 0.4 })
const leve = new Suite(plan.boite, prise("leve"), { entiere: true })
const aPlat = new Fond(plan.boite), trait = el("balayage", plan.boite)
Object.assign(T, {
  plan: place(new Texte(plan.boite, "Le plan de la ferme, au mètre près.", "fonce"), { x: 1010, y: 912, l: 860, taille: 66 }),
  relief: place(new Texte(plan.boite, "Et la voilà en relief.", "clair"), { x: 110, y: 872, l: 1400, taille: 104 }),
  taille: place(new Texte(plan.boite, "Chaque culture à sa place,<br>à la taille du jour.", "clair"), { x: 110, y: 770, l: 1400, taille: 104 }),
})
async function jouerPlan(t) {
  if (!plan.jouer(t)) return
  const passe = entre(t, m(12) - 0.35, m(12) + 0.95, adoucir)
  await leve.montrer(Math.min(234, Math.max(0, Math.round((t - m(12)) * 30))))
  if (passe < 1) await aPlat.montrer("/prises/fonds/plan-a-plat.png")
  aPlat.boite.style.clipPath = `inset(0 0 0 ${passe * 100}%)`
  Object.assign(trait.style, { left: passe * 1920 - 2 + "px", opacity: passe > 0 && passe < 1 ? 1 : 0 })
  T.plan.jouer(t, m(11) + 0.45, m(12) + 0.3)
  T.relief.jouer(t, m(12) + 1.5, m(13) + 1.55)
  T.taille.jouer(t, m(13) + 1.65, m(15) - 0.05)
}

const annee = new Sequence(m(15), m(18), { entree: 0.4, sortie: 0.4 })
const jours = new Suite(annee.boite, (i) => `/prises/annee/j${String(Math.min(182, Math.max(0, i)) * 2).padStart(3, "0")}.jpg`)
Object.assign(T, {
  annee: place(new Texte(annee.boite, "Faites défiler l’année avant même de semer.", "fonce"), { x: 110, y: 74, l: 1700, taille: 74 }),
  jour: place(new Texte(annee.boite, "", "clair"), { x: 110, y: 812, l: 900, taille: 128 }),
})
T.jour.boite.style.fontVariantNumeric = "tabular-nums"
const regle = el("annees", annee.boite)
Object.assign(regle.style, { left: "120px", width: "1680px", top: "990px" })
const MOIS = ["janv.", "févr.", "mars", "avril", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."]
MOIS.forEach((n, i) => { const s = el("", regle, "span"); s.textContent = n; s.style.left = ((Date.UTC(2027, i, 15) - Date.UTC(2027, 0, 1)) / 864e5 / 365) * 100 + "%" })
const curseur = el("", regle, "em")
async function jouerAnnee(t) {
  if (!annee.jouer(t)) return
  const k = borne((t - m(15) - 0.15) / (m(3) - 0.1))
  await jours.montrer(k * 182)
  const jour = Math.min(364, Math.round(k * 364)), date = new Date(Date.UTC(2027, 0, 1 + jour))
  T.annee.jouer(t, m(15) + 0.3, m(18) + 0.3)
  T.jour.boite.textContent = (date.getUTCDate() === 1 ? "1er" : date.getUTCDate()) + " " + date.toLocaleDateString("fr-FR", { month: "long", timeZone: "UTC" })
  T.jour.jouer(t, m(15) + 0.15, m(18) + 0.5)
  curseur.style.left = (jour / 365) * 100 + "%"
}

/* ---------- Le verger, les chèvres, les ruches (18 à 22) ---------- */

const ateliers = new Sequence(m(18), m(22), { entree: 0.4, sortie: 0.4 })
const verger = new Suite(ateliers.boite, prise("verger"), { entiere: true }), vergerFlou = new Fond(ateliers.boite)
Object.assign(T, {
  verger: place(new Texte(ateliers.boite, "Chaque arbre a son carnet.", "clair"), { x: 110, y: 872, l: 1500, taille: 104 }),
  traite: place(new Texte(ateliers.boite, "Les chèvres, traite par traite.", "clair"), { x: 90, y: 370, l: 480, taille: 74 }),
  fromages: place(new Texte(ateliers.boite, "Les fromages, lot par lot.", "clair"), { x: 90, y: 370, l: 480, taille: 74 }),
  miel: place(new Texte(ateliers.boite, "Le miel, de la ruche au stock.", "clair"), { x: 90, y: 370, l: 480, taille: 74 }),
})
const PILE = [["traite", m(19.6)], ["fromages", m(20.4)], ["miel", m(21.2)]].map(([nom, a]) => ({ nom, a, vue: new Fenetre(ateliers.boite, nom) }))
async function jouerAteliers(t) {
  if (!ateliers.jouer(t)) return
  await verger.montrer(Math.min(122, Math.max(0, Math.round((t - m(18)) * 30))))
  const flou = entre(t, PILE[0].a - 0.25, PILE[0].a + 0.4, lineaire)
  vergerFlou.boite.style.opacity = flou
  if (flou) await vergerFlou.montrer("/prises/fonds/verger-flou.jpg")
  T.verger.jouer(t, m(18) + 0.4, PILE[0].a - 0.1)
  for (const [i, f] of PILE.entries()) {
    T[f.nom].jouer(t, f.a + 0.1, PILE[i + 1]?.a ?? m(22) + 0.3)
    const venue = entre(t, f.a, f.a + 0.65, poser)
    // Chaque fenêtre qui arrive repousse les précédentes d'un cran, vers le haut.
    const recul = PILE.slice(i + 1).reduce((s, g) => s + entre(t, g.a, g.a + 0.65, poser), 0)
    await f.vue.jouer({ x: 620 + recul * 26, y: 190 - recul * 44 + (1 - venue) * 960, l: 1220 - recul * 52, opacite: venue > 0 ? 1 : 0, sombre: recul * 0.1 })
  }
}

/* ---------- Les registres, puis le soir (22 à la fin) ---------- */

const soir = new Sequence(m(22), duree + 1, { entree: 0.4 })
const crepuscule = new Suite(soir.boite, prise("soir"), { entiere: true }), soirFlou = new Fond(soir.boite)
Object.assign(T, {
  registres: place(new Texte(soir.boite, "Ce que vous notez remplit les registres.<small>Les 14,5&#8239;kg du matin y sont déjà.</small>", "clair"), { x: 90, y: 300, l: 480, taille: 70 }),
  phyto: place(new Texte(soir.boite, "Cultures, traitements, élevage&#8239;: à jour, prêts à imprimer.", "clair"), { x: 90, y: 300, l: 480, taille: 70 }),
})
const culture = new Fenetre(soir.boite, "registre-culture"), phyto = new Fenetre(soir.boite, "registre-phyto"), betail = new Fenetre(soir.boite, "registre-elevage")
const surligne = [0, 1].map(() => el("surligneur", culture.ecran.dedans))
const carton = new Carton(soir.boite, { phrase: "Le carnet de toute la ferme." })

async function jouerSoir(t) {
  if (!soir.jouer(t)) return
  await crepuscule.montrer(Math.min(204, Math.max(0, Math.round((t - m(25) + 0.3) * 30))))
  const flou = 1 - entre(t, m(25) - 0.3, m(25) + 0.5, lineaire)
  soirFlou.boite.style.opacity = flou
  if (flou) await soirFlou.montrer("/prises/fonds/soir-flou.jpg")
  T.registres.jouer(t, m(22) + 0.35, m(23.5) + 0.05)
  T.phyto.jouer(t, m(23.5) + 0.1, m(25) - 0.1)
  const part = entre(t, m(25) - 0.35, m(25) + 0.35, (x) => x * x), bas = part * 1000
  const v1 = entre(t, m(22) + 0.05, m(22) + 0.7, poser), v2 = entre(t, m(23.5), m(23.5) + 0.65, poser), v3 = entre(t, m(24.25), m(24.25) + 0.65, poser)
  const recolte = ecrans["registre-culture"].recoltes
  const defile = suivre(t, [[m(22) + 0.8, 0], [m(22) + 1.7, Math.max(0, recolte[1].y - 560)]])
  await culture.jouer({ x: 620 + (v2 + v3) * 26, y: 190 - (v2 + v3) * 44 + (1 - v1) * 960 + bas, l: 1220 - (v2 + v3) * 52, opacite: v1 > 0 && part < 1 ? 1 : 0, sombre: (v2 + v3) * 0.1, defile })
  for (const [i, s] of surligne.entries()) {
    const r = recolte[i], k = entre(t, m(22) + 1.75 + i * 0.3, m(22) + 2.15 + i * 0.3, poser)
    Object.assign(s.style, { left: r.x - 5 + "px", top: r.y - defile - 3 + "px", width: (i ? 104 : r.l + 10) + "px", height: r.h + 6 + "px", transform: `scaleX(${k})`, zIndex: 20 })
  }
  await phyto.jouer({ x: 620 + v3 * 26, y: 190 - v3 * 44 + (1 - v2) * 960 + bas, l: 1220 - v3 * 52, opacite: v2 > 0 && part < 1 ? 1 : 0, sombre: v3 * 0.1 })
  await betail.jouer({ x: 620, y: 190 + (1 - v3) * 960 + bas, l: 1220, opacite: v3 > 0 && part < 1 ? 1 : 0 })
  carton.jouer(t, m(25) + 0.45, duree)
}

export async function aller(t) {
  await jouerMatin(t)
  await jouerPlan(t)
  await jouerAnnee(t)
  await jouerAteliers(t)
  await jouerSoir(t)
}
