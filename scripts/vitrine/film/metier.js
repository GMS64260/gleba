// Montage type des films par métier : un plan 3D, des gestes filmés dans
// l'application, un carton. 35,9 secondes, la durée de la musique.
import { Carton, Fenetre, Loupe, m, place, src, Telephone } from "./acteurs.js"
import { borne, entre, etats, Fond, lineaire, mix, poser, Sequence, Suite, Texte } from "./table.js"

const POSE = { telephone: { x: 1236, y: 51, l: 452 }, fenetre: { x: 620, y: 160, l: 1220 } }
const COLONNE = { telephone: { x: 120, y: 190, l: 900, taille: 88 }, fenetre: { x: 90, y: 250, l: 480, taille: 66 } }

/**
 * `ouverture` : { suite, images, cadence, fin, textes: [[html, debut, fin, place?]], flou }
 * `chapitres` : [{ debut, fin, sur: "telephone" | "fenetre", texte, heure, suite: [[instant, captures]], gestes, loupes }]
 * `fermeture` : { debut, suite, images, flou, phrase }
 */
export function monter({ duree, ouverture, chapitres, fermeture }) {
  const scene = new Sequence(0, duree + 1, { entree: 0 })
  const plan = new Suite(scene.boite, ouverture.suite, { entiere: !ouverture.fondu })
  const flouAvant = new Fond(scene.boite), fin = new Suite(scene.boite, fermeture.suite, { entiere: true }), flouApres = new Fond(scene.boite)
  const titres = ouverture.textes.map(([html, a, b, ou = {}]) => ({ a, b, vue: place(new Texte(scene.boite, html, "clair"), { x: 120, y: 850, l: 1600, taille: 104, ...ou }) }))
  const premier = chapitres[0].debut
  const joues = chapitres.map((c) => ({
    ...c,
    vue: c.sur === "telephone" ? new Telephone(scene.boite) : new Fenetre(scene.boite),
    mot: place(new Texte(scene.boite, c.texte, "clair"), { ...COLONNE[c.sur], ...c.place }),
    loupes: (c.loupes ?? []).map((l) => ({ ...l, vue: new Loupe(scene.boite) })),
  }))
  const carton = new Carton(scene.boite, { phrase: fermeture.phrase, ...fermeture.carton })

  async function aller(t) {
    scene.jouer(t)
    const derniere = ouverture.images - 1, k = borne((t - (ouverture.debut ?? 0)) / (ouverture.fin - (ouverture.debut ?? 0))) * derniere
    const versSoir = entre(t, fermeture.debut - 0.7, fermeture.debut - 0.2, lineaire)
    if (versSoir < 1) await plan.montrer(ouverture.fondu ? k : Math.round(k))
    const flou = entre(t, premier - 0.3, premier + 0.4, lineaire)
    flouAvant.boite.style.opacity = flou
    if (flou && versSoir < 1) await flouAvant.montrer(ouverture.flou)
    for (const x of titres) x.vue.jouer(t, x.a, x.b)

    fin.boite.style.opacity = versSoir
    flouApres.boite.style.opacity = versSoir * (1 - entre(t, fermeture.debut - 0.2, fermeture.debut + 0.6, lineaire))
    if (versSoir) {
      await fin.montrer(Math.min(fermeture.images - 1, Math.max(0, Math.round((t - fermeture.debut + 0.2) * 30))))
      await flouApres.montrer(fermeture.flou)
    }

    for (const [i, c] of joues.entries()) {
      const suivant = joues[i + 1], sortie = suivant?.debut ?? fermeture.debut - 0.15
      c.mot.jouer(t, c.debut + 0.2, sortie - 0.02)
      // Un même support d'un chapitre à l'autre ne bouge pas : seul l'écran change.
      const reste = suivant?.sur === c.sur, deja = joues[i - 1]?.sur === c.sur
      const venue = deja ? (t >= c.debut ? 1 : 0) : entre(t, c.debut, c.debut + 0.75, poser)
      const depart = reste ? (t >= sortie ? 1 : 0) : entre(t, sortie - 0.05, sortie + 0.45, (x) => x * x)
      const visible = venue > 0 && depart < 1, pose = { ...POSE[c.sur], ...c.pose }
      const y = mix(pose.y + 1080, pose.y, venue) + (reste ? 0 : depart * 1080)
      const couches = etats(t, c.suite)
      if (c.sur === "telephone") {
        c.vue.boite.style.visibility = visible ? "visible" : "hidden"
        c.vue.placer({ ...pose, y, heure: c.heure, fond: c.fond })
        if (visible) { await c.vue.ecran.montrer(couches); c.vue.ecran.toucher(t, c.gestes ?? []) }
      } else {
        await c.vue.jouer({ ...pose, y, opacite: visible ? 1 : 0, couches })
        if (visible) c.vue.ecran.toucher(t, c.gestes ?? [], 0.6)
      }
      const rect = (z) => (c.sur === "telephone" ? c.vue.rect(z) : { x: pose.x + z.x * (pose.l / 1280), y: pose.y + z.y * (pose.l / 1280), l: z.l * (pose.l / 1280) })
      for (const l of c.loupes) await l.vue.jouer(t, { nom: l.nom, zone: l.zone, largeur: c.sur === "telephone" ? 390 : 1280, de: rect(l.zone), vers: { x: 120, y: 640, l: 800, ...l.vers }, debut: l.debut, fin: l.fin })
    }
    carton.jouer(t, fermeture.debut + 0.35, duree)
  }
  return { duree, aller }
}

export { m, src }
