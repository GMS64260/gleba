// Modèle de registre d'élevage de la page /registre-elevage, en Excel et en PDF.
//   node scripts/vitrine/tableurs/registre-elevage.mjs
import path from "node:path"
import { Classeur, jourExcel, lettre, STYLE, TON } from "./classeur.mjs"
import { BAS, Cahier, LARGE, M } from "./papier.mjs"
import { BANDE, ENCADREMENT, EQUIDES, EXPLOITATION, TABLEAUX } from "./registre-contenu.mjs"

const racine = path.resolve(import.meta.dirname, "../../..")
const dossier = path.join(racine, "public/registre-elevage")
const DATE = { format: "dd/mm/yyyy", align: "center" }

const NOTICE = [
  ["texte", "Le registre d'élevage est obligatoire dès que des animaux, leur viande, leur lait ou leurs œufs peuvent être cédés pour la consommation. Ce modèle suit les rubriques de l'arrêté du 5 juin 2000."],
  ["section", "Comment vous en servir"],
  ["texte", "1. Remplissez Exploitation et Encadrement une fois, puis à chaque changement."],
  ["texte", "2. Notez chaque naissance, entrée, mort ou sortie dans Mouvements, et chaque traitement dans Soins."],
  ["texte", "3. Imprimez Mouvements et Soins au moins une fois par trimestre, à chaque visite du vétérinaire et à chaque contrôle."],
  ["texte", "4. Imprimez Visites vétérinaires à l'avance : c'est l'intervenant qui la remplit et la signe."],
  ["texte", "5. Classez avec ces pages les ordonnances, analyses, bons d'équarrissage, bons de livraison et étiquettes d'aliments."],
  ["section", "Selon vos animaux"],
  ["texte", "Volailles : une fiche Bande de volailles par bande, sauf pour les pigeons et les autruches."],
  ["texte", "Chevaux, poneys, ânes : ajoutez Équidés présents et Déplacements des équidés."],
  ["texte", "Abeilles : classez les déclarations de ruches et notez les traitements dans Soins, avec les ruchers et la quantité par ruche."],
  ["section", "À garder"],
  ["texte", "Cinq ans au moins après l'année de la dernière information notée. Trois ans pour les volailles, sauf les ordonnances : cinq ans."],
  ["section", "Bon à savoir"],
  ["texte", "Ce modèle n'est pas un document officiel. Votre EDE, votre GDS ou votre vétérinaire vous diront ce que votre filière demande en plus."],
  ["texte", "Vous pouvez le copier, le modifier et le partager. Explications et sources : https://gleba.fr/registre-elevage"],
]

/* ── Classeur Excel ───────────────────────────────────────────────────── */

const classeur = new Classeur({ titre: "Registre d'élevage, modèle", sujet: "Arrêté du 5 juin 2000" })
const intitule = (c) => (c.aide ? `${c.t} (${c.aide})` : c.t)

const lire = classeur.feuille("À lire", { colonnes: [3, 96], paysage: false, onglet: TON.sauge, pied: "&LModèle gratuit de gleba.fr" })
lire.poser(2, 2, "Registre d'élevage", STYLE.titre).hauteur(2, 34)
NOTICE.forEach(([style, texte], i) => {
  lire.poser(2, 4 + i, texte, style === "section" ? STYLE.section : STYLE.texte)
  lire.hauteur(4 + i, style === "section" ? 34 : texte.length > 190 ? 48 : texte.length > 96 ? 33 : 18)
})

{
  const f = classeur.feuille(EXPLOITATION.nom, { colonnes: [44, 78], paysage: false, onglet: TON.paille })
  f.poser(1, 1, EXPLOITATION.titre, STYLE.titre).hauteur(1, 30)
  f.poser(1, 2, EXPLOITATION.repere, STYLE.soustitre).fusionner("A2", "B2")
  EXPLOITATION.champs.forEach(([nom, aide, lignes], i) => {
    f.poser(1, 4 + i, aide ? `${nom}\n${aide}` : nom, STYLE.libelle).poser(2, 4 + i, null, STYLE.saisieTexte)
    f.hauteur(4 + i, 22 + 20 * lignes)
  })
}
{
  const f = classeur.feuille(ENCADREMENT.nom, { colonnes: [44, 30, 30, 30, 30], onglet: TON.paille })
  f.poser(1, 1, ENCADREMENT.titre, STYLE.titre).hauteur(1, 30)
  f.poser(1, 2, ENCADREMENT.repere, STYLE.soustitre).fusionner("A2", "E2")
  ENCADREMENT.lignes.forEach((nom, i) => {
    f.poser(1, 4 + i, nom, STYLE.libelle)
    for (let c = 2; c <= 5; c++) f.poser(c, 4 + i, null, i ? STYLE.saisieTexte : { ...STYLE.saisie, gras: true, align: "center" })
    f.hauteur(4 + i, i ? 52 : 26)
  })
}

const styleSaisie = (c) => c.calcul ? { ...STYLE.calcul, ...DATE } : c.date ? { ...STYLE.saisie, ...DATE } : c.nombre ? { ...STYLE.saisie, align: "center" } : { ...STYLE.saisie, renvoi: true }

function tableau(def, options = {}) {
  const n = def.colonnes.length
  const f = classeur.feuille(def.nom, { colonnes: def.colonnes.map((c) => c.l), figer: [0, 4], titres: "$4:$4", onglet: options.onglet ?? TON.sauge })
  f.poser(1, 1, def.titre, STYLE.titre).hauteur(1, 30)
  f.poser(1, 2, def.repere, STYLE.soustitre).fusionner("A2", `${lettre(n)}2`).hauteur(2, 20)
  f.rangee(4, def.colonnes.map(intitule), STYLE.entete).hauteur(4, 62)
  const D = 5, F = D + def.lignes - 1
  for (let i = 0; i < def.lignes; i++) {
    const l = D + i, exemple = i === 0 && def.exemple
    def.colonnes.forEach((c, k) => {
      let v = exemple ? exemple[k] : null
      if (c.date && v) v = jourExcel(v)
      if (c.calcul) {
        // Même règle que Gleba : le dernier jour d'attente reste interdit.
        const jours = `${lettre(k)}${l}`
        v = { f: `IF(OR(B${l}="",${jours}=""),"",B${l}+${jours}+1)`, v: exemple ? jourExcel(exemple[1]) + exemple[k - 1] + 1 : "" }
      }
      f.poser(k + 1, l, v, exemple && !c.calcul ? { ...styleSaisie(c), italique: true, couleur: TON.ardoise } : styleSaisie(c))
    })
    if (def.haut) f.hauteur(l, def.haut)
  }
  def.colonnes.forEach((c, k) => { if (c.choix) f.liste(`${lettre(k + 1)}${D}:${lettre(k + 1)}${F}`, c.choix) })
  return f
}
for (const def of TABLEAUX) tableau(def)

{
  const f = classeur.feuille(BANDE.nom, { colonnes: BANDE.colonnes.map((c) => c.l), figer: [0, 9], onglet: TON.lin })
  f.poser(1, 1, BANDE.titre, STYLE.titre).hauteur(1, 30)
  f.poser(1, 2, BANDE.repere, STYLE.soustitre).fusionner("A2", "H2").hauteur(2, 32)
  BANDE.champs.forEach((nom, i) => {
    const l = 4 + (i % 3), gauche = i < 3
    f.poser(gauche ? 1 : 5, l, nom, STYLE.libelle).fusionner(gauche ? `A${l}` : `E${l}`, gauche ? `B${l}` : `F${l}`)
    f.poser(gauche ? 2 : 6, l, null, STYLE.libelle)
    const s = nom.startsWith("Date") ? { ...STYLE.saisie, ...DATE } : { ...STYLE.saisie, align: nom.startsWith("Nombre") ? "center" : "left" }
    f.poser(gauche ? 3 : 7, l, null, s).poser(gauche ? 4 : 8, l, null, s).fusionner(gauche ? `C${l}` : `G${l}`, gauche ? `D${l}` : `H${l}`)
    f.hauteur(l, 24)
  })
  // Nombre mis en place : deuxième champ de la colonne de droite.
  const effectif = "$G$5"
  f.rangee(9, BANDE.colonnes.map(intitule), STYLE.entete).hauteur(9, 48)
  const D = 10, F = D + BANDE.semaines - 1
  for (let i = 0; i < BANDE.semaines; i++) {
    const l = D + i
    f.rangee(l, [i + 1, null,
      { f: `IF(B${l}="","",SUM(B$${D}:B${l}))`, v: "" },
      { f: `IF(OR(B${l}="",${effectif}=""),"",${effectif}-SUM(B$${D}:B${l})-SUMIF($A$${F + 4}:$A$${F + 11},"<="&($G$4+7*A${l}),$C$${F + 4}:$C$${F + 11}))`, v: "" },
      null, null, null, null],
    [{ ...STYLE.libelle, align: "center" }, { ...STYLE.saisie, align: "center" }, { ...STYLE.calcul, align: "center" }, { ...STYLE.calcul, align: "center" }, STYLE.saisie, STYLE.saisie, { ...STYLE.saisie, align: "center" }, { ...STYLE.saisie, renvoi: true }])
  }
  const e = F + 3
  f.poser(1, e - 1, "Enlèvements", STYLE.section)
  const fusions = [["A", "B", 1], ["C", "C", 3], ["D", "G", 4], ["H", "H", 8]]
  fusions.forEach(([a, b, col], k) => {
    for (let l = e; l <= e + 8; l++) {
      const titre = l === e
      const s = titre ? STYLE.entete : k === 0 ? { ...STYLE.saisie, ...DATE } : k === 1 ? { ...STYLE.saisie, align: "center" } : { ...STYLE.saisie, renvoi: true }
      for (let c = col; lettre(c) <= b; c++) f.poser(c, l, c === col && titre ? BANDE.enlevements[k].t : null, s)
      if (a !== b) f.fusionner(`${a}${l}`, `${b}${l}`)
    }
  })
  f.hauteur(e, 32)
}
for (const def of EQUIDES) tableau(def, { onglet: TON.lin })

const xlsx = path.join(dossier, "registre-elevage-modele.xlsx")
const { octets } = classeur.ecrire(xlsx)
console.log(`${path.relative(racine, xlsx)} : ${classeur.feuilles.length} onglets, ${Math.round(octets / 1024)} Ko`)

/* ── PDF à imprimer ───────────────────────────────────────────────────── */

const pdf = path.join(dossier, "registre-elevage-modele.pdf")
const cahier = new Cahier(pdf, { titre: "Registre d'élevage : modèle à imprimer", sujet: "Rubriques de l'arrêté du 5 juin 2000", nom: "Registre d'élevage", adresse: "gleba.fr/registre-elevage" })
{
  const y = cahier.page("Registre d'élevage", "Modèle à imprimer, selon les rubriques de l'arrêté du 5 juin 2000. Imprimez seulement les pages de vos espèces, autant de fois que nécessaire.", "Notice")
  cahier.notice(y + 6, NOTICE.map(([style, texte]) => [style, texte.replace("Remplissez Exploitation et Encadrement", "Remplissez les pages Exploitation et Encadrement")]))
}
{
  const y = cahier.page(EXPLOITATION.titre, EXPLOITATION.repere, EXPLOITATION.nom)
  const total = EXPLOITATION.champs.reduce((s, c) => s + 1 + c[2], 0)
  cahier.champs(y, EXPLOITATION.champs.map(([nom, aide, n]) => ({ nom, aide, hauteur: ((BAS - y - 6) * (1 + n)) / total })), 235)
}
{
  const y = cahier.page(ENCADREMENT.titre, ENCADREMENT.repere, ENCADREMENT.nom)
  const h = (BAS - y - 6 - 30) / (ENCADREMENT.lignes.length - 1)
  cahier.champs(y, ENCADREMENT.lignes.map((nom, i) => ({ nom, hauteur: i ? h : 30, colonnes: 4 })), 235)
}
function pagesTableau(def) {
  for (let p = 1; p <= def.pages; p++) {
    const numero = def.nom.startsWith("Visites") ? `, page ${p}` : ""
    const y = cahier.page(def.titre, def.reperePdf ?? def.repere, def.nom + numero)
    const hauteur = def.haut ? 62 : 25
    cahier.grille(y, def.colonnes, Math.floor((BAS - y - 34) / hauteur), hauteur)
  }
}
TABLEAUX.forEach(pagesTableau)
{
  let y = cahier.page(BANDE.titre, BANDE.repere.replace("copiez l'onglet, ou imprimez la page, à chaque mise en place. Notez les traitements dans « Soins ».", "imprimez cette page à chaque mise en place. Les traitements se notent dans « Soins et médicaments »."), BANDE.nom)
  const moitie = LARGE / 2
  BANDE.champs.forEach((nom, i) => cahier.case(M + (i < 3 ? 0 : moitie), y + (i % 3) * 20, moitie, 20, nom, 150))
  y = cahier.grille(y + 68, BANDE.colonnes, BANDE.semainesPdf, 17, (i) => String(i + 1))
  cahier.grille(y + 8, BANDE.enlevements, Math.floor((BAS - y - 36) / 18), 18)
}
EQUIDES.forEach(pagesTableau)
console.log(`${path.relative(racine, pdf)} : ${await cahier.fermer()} pages`)
