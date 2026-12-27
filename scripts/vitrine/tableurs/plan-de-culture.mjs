// Tableur « plan de culture » de la page /planification-maraichage.
//   node scripts/vitrine/tableurs/plan-de-culture.mjs
// L'exemple est le plan de la ferme de démonstration, avancé d'un an. Chaque
// formule porte sa valeur : le fichier se lit même sans recalcul (aperçu de
// messagerie, mode protégé d'Excel).
import fs from "node:fs"
import path from "node:path"
import { Classeur, jourExcel, lettre, STYLE, TON } from "./classeur.mjs"

const racine = path.resolve(import.meta.dirname, "../../..")
const lire = (f) => JSON.parse(fs.readFileSync(path.join(racine, f), "utf8"))
const ferme = lire("src/lib/vitrine/ferme-demo.json")
const calendrier = lire("src/lib/vitrine/calendrier-cultures.json")
const inrae = lire("prisma/data/itp-inrae-mesclun-v1.1.json")

const ANNEE = ferme.annee + 1
const LIGNES_CULTURES = 200
const LIGNES_PLANCHES = 40
const avancer = (iso) => iso && `${Number(iso.slice(0, 4)) + 1}${iso.slice(4)}`
const jours = (a, b) => jourExcel(b) - jourExcel(a)

const classeur = new Classeur({ titre: "Plan de culture maraîcher", sujet: "Planches, cultures, occupation et semences" })
const DATE = { format: "dd/mm/yyyy", align: "center" }
const NOMBRE = { format: "#,##0", align: "center" }

/* ── Familles ─────────────────────────────────────────────────────────── */

const FAMILLES = new Map(inrae.families.map((f) => [f.id, { nom: f.nomFr.replace(/ \(.*\)$/, ""), retour: f.intervalle }]))
FAMILLES.set("Boraginaceae", { nom: "Boraginacées", retour: null })
const familleDe = new Map(inrae.speciesCatalog.map((e) => [e.id, e.familleId]))
for (const [nom, e] of Object.entries(ferme.especes)) if (e.famille) familleDe.set(nom, e.famille)

const legumes = new Map()
for (const { cultures } of calendrier.groupes) for (const c of cultures) legumes.set(c.nom, { famille: familleDe.get(c.espece), lieux: c.lieux })
for (const c of ferme.cultures) if (!legumes.has(c.espece)) legumes.set(c.espece, { famille: familleDe.get(c.espece), lieux: [] })
const sansFamille = [...legumes].filter(([, l]) => !l.famille).map(([n]) => n)
if (sansFamille.length) console.warn("sans famille :", sansFamille.join(", "))
const listeLegumes = [...legumes].sort((a, b) => a[0].localeCompare(b[0], "fr"))
const nomFamille = (espece) => FAMILLES.get(legumes.get(espece)?.famille)?.nom ?? ""

/* ── Données de l'exemple ─────────────────────────────────────────────── */

const ZONES = { A: "Serre", B: "Plein champ", C: "Tunnel" }
const planches = [...ferme.planches].sort((a, b) => a.nom.localeCompare(b.nom, "fr", { numeric: true }))
const cultures = ferme.cultures
  .map((c) => {
    const pose = c.plantation ?? c.semis
    const pepiniere = c.plantation && c.semis ? jours(c.semis, c.plantation) : 0
    const attente = jours(pose, c.recolte)
    const cueillette = jours(c.recolte, c.fin)
    const debut = jourExcel(avancer(pose))
    return {
      planche: c.planche, espece: c.espece, variete: c.variete ?? "", mode: c.plantation ? "Plantation" : "Semis en place",
      pepiniere, debut, semis: debut - pepiniere, attente, recolte: debut + attente, cueillette, fin: debut + attente + cueillette,
      longueur: c.longueur, rangs: c.rangs, espacement: c.espacement, plants: Math.floor((c.longueur * 100) / c.espacement + 1e-9) * c.rangs,
    }
  })
  .sort((a, b) => a.planche.localeCompare(b.planche, "fr", { numeric: true }) || a.debut - b.debut)

/** Semaine ISO d'un numéro de jour Excel. */
function semaineIso(serie) {
  const d = new Date(Date.UTC(1899, 11, 30) + serie * 86_400_000)
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7))
  return Math.ceil(((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86_400_000 + 1) / 7)
}

/* ── À lire ───────────────────────────────────────────────────────────── */

const lireMoi = classeur.feuille("À lire", { colonnes: [3, 96], paysage: false, onglet: TON.sauge, pied: "&LModèle gratuit de gleba.fr" })
lireMoi.poser(2, 2, "Plan de culture maraîcher", STYLE.titre).hauteur(2, 34)
const NOTICE = [
  ["texte", "Ce classeur contient un exemple complet : 23 planches et une année de cultures. Regardez comment il est rempli, puis remplacez l'exemple par votre jardin."],
  ["section", "Dans quel ordre le remplir"],
  ["texte", "1. Onglet Planches : effacez nos planches et saisissez les vôtres (cases jaunes)."],
  ["texte", "2. Onglet Cultures : effacez le contenu des cases jaunes, puis écrivez une ligne par culture. Les cases grises se calculent, ne les effacez pas."],
  ["texte", "3. Onglet Occupation : changez l'année en haut si besoin. La grille se remplit toute seule."],
  ["texte", "4. Onglet Semences et plants : une ligne par variété, le total se calcule à partir des cultures de l'année."],
  ["section", "Ce que veulent dire les cases"],
  ["texte", "Jaune : à remplir. Gris : calculé."],
  ["texte", "Pépinière (jours) : le temps entre le semis au chaud et la plantation. Laissez 0 pour un semis en place."],
  ["texte", "À vérifier : « Chevauchement » apparaît quand il ne reste pas assez de longueur libre sur la planche le jour de la mise en place."],
  ["texte", "Plants ou graines : longueur en centimètres divisée par l'espacement sur le rang, arrondie à l'entier inférieur, multipliée par le nombre de rangs."],
  ["section", "Les dates de l'onglet Légumes"],
  ["texte", "Elles viennent du jeu de données Pépinière-Mesclun v1.1 de l'INRAE (Licence Ouverte Etalab 2.0, DOI 10.57745/IQVM2I), pour le nord-ouest de la France. Comptez une semaine de plus dans le Bassin parisien, deux dans l'Est, quatre en montagne, et une de moins au bord de la Méditerranée."],
  ["section", "Vous pouvez"],
  ["texte", "Copier ce fichier, le modifier et le partager. Il ne contient aucune macro et n'envoie rien sur Internet."],
  ["texte", "Pour suivre la saison au champ, noter les récoltes et garder les rotations, Gleba fait la suite : https://gleba.fr/planification-maraichage"],
]
NOTICE.forEach(([style, texte], i) => {
  lireMoi.poser(2, 4 + i, texte, style === "section" ? STYLE.section : STYLE.texte)
  lireMoi.hauteur(4 + i, style === "section" ? 34 : texte.length > 200 ? 62 : texte.length > 100 ? 33 : 18)
})

/* ── Planches ─────────────────────────────────────────────────────────── */

const fp = classeur.feuille("Planches", { colonnes: [14, 18, 14, 14, 14, 44], figer: [0, 5], titres: "$5:$5", onglet: TON.paille, paysage: false })
fp.poser(1, 1, "Planches", STYLE.titre).hauteur(1, 30)
fp.poser(1, 2, "Une ligne par planche. Le nom sert de repère dans tout le classeur : pas de doublon.", STYLE.soustitre).fusionner("A2", "F2")
fp.poser(1, 3, "Surface totale (m²)", { gras: true }).fusionner("A3", "B3")
fp.poser(3, 3, { f: `SUM(E6:E${5 + LIGNES_PLANCHES})`, v: Math.round(planches.reduce((s, p) => s + p.largeur * p.longueur, 0) * 10) / 10 }, { ...STYLE.calcul, format: "#,##0.0", align: "center", gras: true })
fp.rangee(5, ["Planche", "Zone", "Longueur (m)", "Largeur (m)", "Surface (m²)", "Notes"], STYLE.entete).hauteur(5, 24)
for (let i = 0; i < LIGNES_PLANCHES; i++) {
  const l = 6 + i, p = planches[i]
  fp.rangee(l, [p?.nom, p && ZONES[p.zone], p?.longueur, p?.largeur], [{ ...STYLE.saisie, gras: true, align: "center" }, STYLE.saisie, { ...STYLE.saisie, align: "center" }, { ...STYLE.saisie, align: "center" }])
  fp.poser(5, l, { f: `IF(A${l}="","",ROUND(C${l}*D${l},1))`, v: p ? Math.round(p.longueur * p.largeur * 10) / 10 : "" }, { ...STYLE.calcul, format: "#,##0.0", align: "center" })
  fp.poser(6, l, null, STYLE.saisie)
}
fp.liste(`B6:B${5 + LIGNES_PLANCHES}`, ["Plein champ", "Tunnel", "Serre"])

/* ── Cultures ─────────────────────────────────────────────────────────── */

const D = 6, F = D + LIGNES_CULTURES - 1
const COLONNES = [
  ["Planche", 10], ["Culture", 18], ["Variété", 26], ["Famille", 16], ["Mise en place par", 15], ["Pépinière (jours)", 11], ["Semis", 12], ["Mise en place au jardin", 13],
  ["Jours avant récolte", 11], ["Première récolte", 12], ["Récolte pendant (jours)", 12], ["Fin", 12], ["Longueur cultivée (m)", 11], ["Rangs", 8], ["Espacement sur le rang (cm)", 13],
  ["Plants ou graines", 11], ["Semaine", 10], ["À vérifier", 16],
]
const fc = classeur.feuille("Cultures", { colonnes: [...COLONNES.map((c) => c[1]), 0], figer: [2, 5], titres: "$5:$5", onglet: TON.paille, zoom: 90, papier: 8 })
fc.poser(1, 1, "Cultures", STYLE.titre).hauteur(1, 30)
fc.poser(1, 2, "Une ligne par culture et par planche. Remplissez le jaune, le gris se calcule.", STYLE.soustitre).fusionner("A2", "L2")
fc.rangee(5, COLONNES.map((c) => c[0]), STYLE.entete).hauteur(5, 46)

const longueurDe = new Map(planches.map((p) => [p.nom, p.longueur]))
for (let i = 0; i < LIGNES_CULTURES; i++) {
  const l = D + i, c = cultures[i]
  const s = { ...STYLE.saisie, align: "center" }, k = { ...STYLE.calcul, align: "center" }
  // L'occupation ne grimpe qu'à une mise en place : la vérifier à ces dates-là
  // suffit, et trois cultures qui se relaient ne s'additionnent pas à tort.
  const chevauche = c && cultures.filter((o) => o.planche === c.planche && o.debut <= c.debut && o.fin > c.debut).reduce((t, o) => t + o.longueur, 0) > longueurDe.get(c.planche) + 0.01
  if (chevauche) console.warn("chevauchement dans l'exemple :", c.planche, c.espece)
  fc.rangee(l, [
    c?.planche, c?.espece, c?.variete,
    { f: `IF(B${l}="","",IFERROR(VLOOKUP(B${l},'Légumes'!$A$6:$B$${5 + listeLegumes.length + 30},2,FALSE),""))`, v: c ? nomFamille(c.espece) : "" },
    c?.mode, c?.pepiniere,
    { f: `IF(H${l}="","",H${l}-F${l})`, v: c ? c.semis : "" },
    c?.debut, c?.attente,
    { f: `IF(OR(H${l}="",I${l}=""),"",H${l}+I${l})`, v: c ? c.recolte : "" },
    c?.cueillette,
    { f: `IF(J${l}="","",J${l}+K${l})`, v: c ? c.fin : "" },
    c?.longueur, c?.rangs, c?.espacement,
    { f: `IF(OR(M${l}="",N${l}="",O${l}=""),"",INT(ROUND(M${l}*100/O${l},6))*N${l})`, v: c ? c.plants : "" },
    { f: `IF(H${l}="","",WEEKNUM(H${l},21))`, v: c ? semaineIso(c.debut) : "" },
    { f: `IF(OR(A${l}="",H${l}="",L${l}=""),"",IF(SUMPRODUCT(($A$${D}:$A$${F}=A${l})*($H$${D}:$H$${F}<=H${l})*($L$${D}:$L$${F}>H${l}),$M$${D}:$M$${F})>IFERROR(VLOOKUP(A${l},Planches!$A$6:$C$${5 + LIGNES_PLANCHES},3,FALSE),0)+0.01,"Chevauchement",""))`, v: chevauche ? "Chevauchement" : "" },
    // Colonne cachée : numéro de ligne, lu par l'onglet Occupation.
    { f: "ROW()", v: l },
  ], [
    { ...s, gras: true }, { ...STYLE.saisie, gras: true }, STYLE.saisie, STYLE.calcul, STYLE.saisie, s, { ...k, ...DATE }, { ...s, ...DATE },
    s, { ...k, ...DATE }, s, { ...k, ...DATE }, s, s, s, { ...k, ...NOMBRE }, k, { ...k, gras: true, couleur: TON.alerte }, {},
  ])
}
fc.liste(`A${D}:A${F}`, `Planches!$A$6:$A$${5 + LIGNES_PLANCHES}`, { titre: "Planche inconnue", message: "Ajoutez d'abord cette planche dans l'onglet Planches.", bloquer: true })
fc.liste(`B${D}:B${F}`, `'Légumes'!$A$6:$A$${5 + listeLegumes.length + 30}`)
fc.liste(`E${D}:E${F}`, ["Plantation", "Semis en place"])
fc.condition(`R${D}:R${F}`, `R${D}="Chevauchement"`, { fond: "F4DCD6", couleur: TON.alerte, gras: true })

/* ── Occupation ───────────────────────────────────────────────────────── */

const lundi1 = (() => {
  const d = new Date(Date.UTC(ANNEE, 0, 4))
  return jourExcel(`${ANNEE}-01-04`) - ((d.getUTCDay() || 7) - 1)
})()
const fo = classeur.feuille("Occupation", { colonnes: [11, ...Array(52).fill(8.5)], figer: [1, 5], titres: "$A:$A", onglet: TON.sauge, zoom: 80, papier: 8 })
fo.poser(1, 1, "Occupation des planches, semaine par semaine", STYLE.titre).hauteur(1, 30)
fo.poser(1, 3, "Année", { gras: true })
fo.poser(2, 3, ANNEE, { ...STYLE.saisie, gras: true, align: "center" })
fo.poser(3, 3, "Une case vide est une planche libre. Si deux cultures partagent la planche, la plus basse dans l'onglet Cultures s'affiche.", { couleur: TON.ardoise })
fo.poser(1, 4, "Semaine", STYLE.entete)
fo.poser(1, 5, "Lundi", STYLE.entete)
for (let s = 1; s <= 52; s++) {
  const col = lettre(s + 1)
  fo.poser(s + 1, 4, s, STYLE.entete)
  fo.poser(s + 1, 5, s === 1
    ? { f: "DATE($B$3,1,4)-WEEKDAY(DATE($B$3,1,4),2)+1", v: lundi1 }
    : { f: `${lettre(s)}$5+7`, v: lundi1 + (s - 1) * 7 }, { ...STYLE.calcul, format: "dd/mm", align: "center", taille: 9 })
  for (let i = 0; i < LIGNES_PLANCHES; i++) {
    const l = 6 + i, p = planches[i], lundi = lundi1 + (s - 1) * 7
    const derniere = p && cultures.findLast((c) => c.planche === p.nom && c.debut <= lundi + 6 && c.fin >= lundi)
    fo.poser(s + 1, l, {
      f: `INDEX(Cultures!$B$1:$B$${F},SUMPRODUCT(MAX(1,(Cultures!$A$${D}:$A$${F}=$A${l})*(Cultures!$A$${D}:$A$${F}<>"")*(Cultures!$H$${D}:$H$${F}<=${col}$5+6)*(Cultures!$L$${D}:$L$${F}>=${col}$5)*Cultures!$S$${D}:$S$${F})))`,
      v: derniere ? derniere.espece : 0,
    }, { format: "General;;;@", taille: 9, bord: "tout", couleurBord: "E6E2D8", align: "left" })
  }
}
for (let i = 0; i < LIGNES_PLANCHES; i++) {
  const l = 6 + i
  fo.poser(1, l, { f: `IF(Planches!A${l}="","",Planches!A${l})`, v: planches[i]?.nom ?? "" }, { ...STYLE.calcul, gras: true, align: "center" })
}
// Une couleur par famille : une rotation trop courte se voit d'un coup d'œil.
const COULEURS = { "Solanacées": "F2C9BC", "Cucurbitacées": "F6DFA4", "Brassicacées": "CFE0C3", "Fabacées": "D7E8E4", "Alliacées": "E3D6E8", "Apiacées": "F9D9B0", "Astéracées": "DDEBB4", "Amaranthacées": "E9C6D2", "Valérianacées": "C9DDD3", "Lamiacées": "D3D9EE" }
const zone = `B6:BA${5 + LIGNES_PLANCHES}`
for (const [famille, fond] of Object.entries(COULEURS)) {
  fo.condition(zone, `IFERROR(VLOOKUP(B6,'Légumes'!$A$6:$B$${5 + listeLegumes.length + 30},2,FALSE),"")="${famille}"`, { fond })
}
fo.condition(zone, "ISTEXT(B6)", { fond: "E3ECE2" })
Object.entries(COULEURS).forEach(([famille, fond], i) => fo.poser(2 + i * 3, 7 + LIGNES_PLANCHES, famille, { fond, taille: 9, align: "center", bord: "tout" }).fusionner(`${lettre(2 + i * 3)}${7 + LIGNES_PLANCHES}`, `${lettre(4 + i * 3)}${7 + LIGNES_PLANCHES}`))

/* ── Semences et plants ───────────────────────────────────────────────── */

const fs2 = classeur.feuille("Semences et plants", { colonnes: [20, 32, 16, 11, 14, 14, 14, 26], figer: [0, 5], titres: "$5:$5", onglet: TON.sauge })
fs2.poser(1, 1, "Semences et plants à prévoir", STYLE.titre).hauteur(1, 30)
fs2.poser(1, 2, "Total des cultures mises en place dans l'année indiquée dans l'onglet Occupation. Une ligne par variété, orthographiée comme dans l'onglet Cultures.", STYLE.soustitre).fusionner("A2", "H2").hauteur(2, 32)
fs2.rangee(5, ["Culture", "Variété", "Plants ou graines", "Marge (%)", "Total à prévoir", "Déjà en stock", "À commander", "Fournisseur"], STYLE.entete).hauteur(5, 32)
const [an1, an2] = [jourExcel(`${ANNEE}-01-01`), jourExcel(`${ANNEE}-12-31`)]
const varietes = [...new Map(cultures.filter((c) => c.debut >= an1 && c.debut <= an2).map((c) => [`${c.espece}|${c.variete}`, c])).values()]
  .sort((a, b) => a.espece.localeCompare(b.espece, "fr") || a.variete.localeCompare(b.variete, "fr"))
for (let i = 0; i < varietes.length + 25; i++) {
  const l = 6 + i, v = varietes[i]
  const total = v ? cultures.filter((c) => c.espece === v.espece && c.variete === v.variete && c.debut >= an1 && c.debut <= an2).reduce((s, c) => s + c.plants, 0) : ""
  const prevoir = v ? Math.ceil(total * 1.1 - 1e-9) : ""
  fs2.rangee(l, [
    v?.espece, v?.variete,
    { f: `IF(A${l}="","",SUMPRODUCT((Cultures!$B$${D}:$B$${F}=A${l})*(Cultures!$C$${D}:$C$${F}=B${l})*(Cultures!$H$${D}:$H$${F}>=DATE(Occupation!$B$3,1,1))*(Cultures!$H$${D}:$H$${F}<=DATE(Occupation!$B$3,12,31)),Cultures!$P$${D}:$P$${F}))`, v: total },
    v ? 10 : null,
    { f: `IF(A${l}="","",ROUNDUP(ROUND(C${l}*(1+D${l}/100),6),0))`, v: prevoir },
    null,
    { f: `IF(A${l}="","",MAX(0,E${l}-F${l}))`, v: prevoir },
    null,
  ], [{ ...STYLE.saisie, gras: true }, STYLE.saisie, { ...STYLE.calcul, ...NOMBRE }, { ...STYLE.saisie, align: "center" }, { ...STYLE.calcul, ...NOMBRE }, { ...STYLE.saisie, ...NOMBRE }, { ...STYLE.calcul, ...NOMBRE, gras: true }, STYLE.saisie])
}

/* ── Légumes ──────────────────────────────────────────────────────────── */

const MOIS = ["janv.", "févr.", "mars", "avril", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."]
const moment = (s) => {
  const d = new Date(Date.UTC(2026, 0, 1 + (s - 1) * 7))
  return `${d.getUTCDate() <= 10 ? "début" : d.getUTCDate() <= 20 ? "mi" : "fin"} ${MOIS[d.getUTCMonth()]}`
}
const enMots = (ps) => ps.map(([a, b]) => (a === 1 && b === 52 ? "toute l'année" : moment(a) === moment(b) ? moment(a) : `${moment(a)} à ${moment(b)}`)).join(" ; ")
const fl = classeur.feuille("Légumes", { colonnes: [30, 17, 13, 30, 30, 12, 30, 30, 12], figer: [1, 5], titres: "$4:$5", onglet: TON.lin, papier: 8 })
fl.poser(1, 1, "Légumes : familles et dates", STYLE.titre).hauteur(1, 30)
fl.poser(1, 2, "Ajoutez vos espèces en bas de liste, avec leur famille : elles apparaîtront dans l'onglet Cultures. Dates INRAE pour le nord-ouest de la France.", STYLE.soustitre).fusionner("A2", "I2").hauteur(2, 20)
fl.poser(4, 4, "Plein champ", STYLE.entete).fusionner("D4", "F4").poser(5, 4, null, STYLE.entete).poser(6, 4, null, STYLE.entete)
fl.poser(7, 4, "Sous abri", STYLE.entete).fusionner("G4", "I4").poser(8, 4, null, STYLE.entete).poser(9, 4, null, STYLE.entete)
fl.rangee(5, ["Légume", "Famille", "Retour sur la planche (ans)", "Mise en place", "Récolte", "Jours avant récolte", "Mise en place", "Récolte", "Jours avant récolte"], STYLE.entete).hauteur(5, 46)
for (let i = 0; i < listeLegumes.length + 30; i++) {
  const l = 6 + i, [nom, e] = listeLegumes[i] ?? []
  const lieu = (n) => {
    const v = e?.lieux.find((x) => x.lieu === n)
    return v ? [enMots(v.pose), v.recolte.length ? enMots(v.recolte) : "années suivantes", v.attente ? [...new Set(v.attente.map((s) => s * 7))].join(" à ") : null] : [null, null, null]
  }
  const famille = FAMILLES.get(e?.famille)
  const t = { ...STYLE.texte, vertical: "center", bord: "tout", couleurBord: "E6E2D8" }
  fl.rangee(l, [nom, famille?.nom, famille?.retour, ...lieu("Plein champ"), ...lieu("Sous abri")], [{ ...STYLE.saisie, gras: true }, STYLE.saisie, { ...STYLE.saisie, align: "center" }, t, t, { ...t, align: "center" }, t, t, { ...t, align: "center" }])
}

const sortie = path.join(racine, "public/planification-maraichage/plan-de-culture-maraicher.xlsx")
const { octets } = classeur.ecrire(sortie)
console.log(`${sortie} : ${Math.round(octets / 1024)} Ko, ${cultures.length} cultures, ${varietes.length} variétés, ${listeLegumes.length} légumes`)
