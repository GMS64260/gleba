// Modèle de registre phytosanitaire de la page /registre-phytosanitaire, en Excel et en PDF.
//   node scripts/vitrine/tableurs/registre-phyto.mjs
// Colonnes et formats : arrêté du 24 décembre 2025, annexe II, tableaux A à D.
// Dans les onglets de saisie, la première ligne porte les intitulés et chaque
// ligne suivante est un traitement : le fichier se lit par un programme.
import path from "node:path"
import { Classeur, jourExcel, lettre, STYLE, TON } from "./classeur.mjs"
import { BAS, Cahier } from "./papier.mjs"

const racine = path.resolve(import.meta.dirname, "../../..")
const dossier = path.join(racine, "public/registre-phytosanitaire")
const DATE = { format: "dd/mm/yyyy", align: "center" }
const TEXTE = { format: "@", align: "center" }
const HEURE = { format: "hh:mm", align: "center" }

const NOTICE = [
  ["texte", "Ce modèle reprend les informations et les formats de l'arrêté du 24 décembre 2025 sur le registre des produits phytopharmaceutiques."],
  ["section", "Comment vous en servir"],
  ["texte", "1. Remplissez l'onglet Exploitation : votre SIRET se recopie sur chaque ligne."],
  ["texte", "2. Écrivez une ligne par produit et par culture, le jour même. Surfaces pour les parcelles, les planches et les tunnels ; Locaux fermés pour une serre fermée ou un local de stockage."],
  ["texte", "3. Semences et plants sert si vous les traitez vous-même. Semis traités sert quand vous semez des semences achetées déjà traitées."],
  ["texte", "4. La dernière colonne vous dit ce qui manque. Laissez vides les colonnes marquées « si demandé » quand votre produit ne les exige pas."],
  ["section", "Situer la parcelle"],
  ["texte", "Parcelle déclarée à la PAC : numéro d'îlot, numéro de parcelle et code Insee de la commune. Sinon : les coordonnées GPS d'un point de la parcelle, comme 46.98765 , -1.32456."],
  ["section", "Délais par défaut"],
  ["texte", "Récolte : aucun traitement pendant les 3 jours qui la précèdent. Rentrée sur la parcelle : 6 heures, ou 8 heures en milieu fermé. L'autorisation du produit peut en décider autrement, sauf pour les 24 ou 48 heures de rentrée que certaines mentions de danger imposent."],
  ["section", "À garder cinq ans au moins"],
  ["texte", "Traitements de 2026 : le papier suffit. De 2027 à 2029 : fichier à jour avant le 31 janvier de l'année suivante. À partir de 2030 : dans les trente jours."],
  ["section", "Bon à savoir"],
  ["texte", "Le fichier numérique suit des intitulés fixés par le ministère : l'onglet Intitulés officiels les donne en face de nos colonnes."],
  ["texte", "Ce modèle n'est pas le fichier officiel : le ministère de l'Agriculture publie le sien. L'étiquette du produit et votre conseiller restent les références."],
  ["texte", "Vous pouvez le copier, le modifier et le partager. Explications et sources : https://gleba.fr/registre-phytosanitaire"],
]

const SIRET = { t: "Numéro SIRET détenteur", l: 18, siret: true }
const BENEFICIAIRE = { t: "Numéro SIRET bénéficiaire", aide: "si vous traitez pour un client", l: 18, texte: true }
const PRODUIT = { t: "Produit", aide: "nom commercial complet", l: 26, manque: "produit" }
const AMM = { t: "Numéro d'autorisation du produit", aide: "AMM, 7 chiffres", l: 14, texte: true, chiffres: 7, manque: "numéro d'autorisation sur 7 chiffres" }
const JOUR = { t: "Date d'utilisation", l: 12, date: true, manque: "date" }
const RENTREE = { t: "Délai de rentrée anticipée", aide: "si demandé, HH:MM", l: 12, heure: true }
const dose = (t, unites) => [{ t, l: 10, nombre: true, manque: "dose" }, { t: "Unité de la dose", l: 10, choix: unites, manque: "unité de la dose" }]
const CIBLE = { t: "Cible", aide: "facultatif", l: 18 }
const MODE = { t: "Mode d'application", aide: "facultatif", l: 16 }
const RPG = [
  { t: "RPG : numéro d'îlot", aide: "4 caractères", l: 10, texte: true, lieu: "rpg" },
  { t: "RPG : numéro de parcelle", aide: "3 caractères", l: 10, texte: true, lieu: "rpg" },
  { t: "RPG : code commune Insee", aide: "5 caractères", l: 11, texte: true, lieu: "rpg" },
]
const GPS = { t: "Localisation GPS (WGS84)", aide: "si hors RPG", l: 22, texte: true, lieu: "gps" }
const INSTALLATION = { t: "Localisation GPS de l'installation (WGS84)", l: 22, texte: true, manque: "localisation" }
const surface = (t, unites) => [{ t, l: 10, nombre: true, manque: t.toLowerCase() }, { t: `Unité : ${t.toLowerCase()}`, l: 10, choix: unites, manque: "son unité" }]
const CULTURE = { t: "Dénomination de la culture", aide: "code OEPP ou nom", l: 20, manque: "culture" }
const BBCH = { t: "Stade phénologique BBCH", aide: "si demandé, 2 chiffres", l: 12, texte: true }
const BIO = { t: "Conduite biologique", l: 11, choix: ["Oui", "Non"], manque: "conduite biologique" }
const LOT = { t: "Numéro de lot", l: 16, manque: "numéro de lot" }
const SUITE = [
  { t: "Délai avant récolte", aide: "jours ; 3 par défaut", l: 11, nombre: true, bonus: true, dar: true },
  { t: "Récolte possible dès le", l: 12, bonus: true, recolte: true },
  { t: "Fait par", l: 16, bonus: true },
]

const ONGLETS = [
  {
    nom: "Surfaces", lignes: 400,
    colonnes: [SIRET, BENEFICIAIRE, PRODUIT, AMM, JOUR,
      { t: "Horaire de début d'utilisation", aide: "si demandé", l: 11, heure: true }, { t: "Horaire de fin d'utilisation", aide: "si demandé", l: 11, heure: true }, RENTREE,
      ...dose("Dose de produit utilisée", ["L/ha", "kg/ha", "g/ha", "mL/m²", "g/m²"]), CIBLE, MODE, ...RPG, GPS,
      ...surface("Surface traitée", ["ha", "a", "m²"]), CULTURE, BBCH, BIO, ...SUITE],
    exemple: { "Produit": "Exemple, ligne à effacer", "Numéro d'autorisation du produit": "1234567", "Date d'utilisation": "2027-05-18", "Dose de produit utilisée": 2.5, "Unité de la dose": "kg/ha", "Cible": "Mildiou", "Mode d'application": "Pulvérisation", "RPG : numéro d'îlot": "0004", "RPG : numéro de parcelle": "002", "RPG : code commune Insee": "85025", "Surface traitée": 480, "Unité : surface traitée": "m²", "Dénomination de la culture": "Pomme de terre", "Conduite biologique": "Oui", "Délai avant récolte": 14, "Fait par": "Vous" },
  },
  {
    nom: "Locaux fermés", lignes: 100,
    colonnes: [SIRET, BENEFICIAIRE, PRODUIT, AMM, JOUR, RENTREE, ...dose("Dose de produit utilisée", ["mL/m³", "g/m³", "mL/m²", "g/m²"]), CIBLE, MODE, INSTALLATION,
      { t: "Numérotation de l'installation", aide: "numéro de la serre ou du local", l: 13, manque: "numéro de l'installation" },
      ...surface("Surface ou volume traité", ["m²", "m³"]), CULTURE, BBCH, BIO, ...SUITE],
  },
  {
    nom: "Semences et plants", lignes: 100,
    colonnes: [SIRET, BENEFICIAIRE, PRODUIT, AMM, JOUR, ...dose("Dose utilisée", ["mL/kg", "g/kg", "L/t", "kg/t", "mL/1000 plants"]), INSTALLATION,
      ...surface("Quantité traitée", ["kg", "t", "semences", "plants"]), CULTURE, LOT],
  },
  {
    nom: "Semis traités", lignes: 100,
    colonnes: [SIRET, BENEFICIAIRE, { ...PRODUIT, aide: "ayant servi à traiter les semences" }, { t: "Substances actives", l: 24, manque: "substances actives" }, { ...JOUR, t: "Date de semis" }, ...RPG, GPS,
      ...surface("Surface semée", ["ha", "a", "m²"]), { t: "Densité de semis", l: 10, nombre: true, manque: "densité de semis" }, { t: "Unité de densité", l: 13, choix: ["kg/ha", "graines/ha", "graines/m²"], manque: "unité de densité" }, CULTURE, LOT, BIO],
  },
]

/* ── Classeur Excel ───────────────────────────────────────────────────── */

const classeur = new Classeur({ titre: "Registre phytosanitaire, modèle", sujet: "Arrêté du 24 décembre 2025, annexe II" })

/**
 * Intitulés standards de la notice du ministère (22 septembre 2026) : le fichier
 * numérique transmis doit pouvoir nommer chaque champ ainsi.
 */
const INTITULES_OFFICIELS = [
  ["Numéro SIRET détenteur", "siretApplicateur"],
  ["Numéro SIRET bénéficiaire", "siretBeneficiaire"],
  ["Produit", "nomProduit"],
  ["Numéro d'autorisation du produit", "numeroAMMProduit"],
  ["Date d'utilisation", "dateIntervention"],
  ["Horaire de début d'utilisation", "heureDebut"],
  ["Horaire de fin d'utilisation", "heureFin"],
  ["Délai de rentrée anticipée", "delaiRentree"],
  ["Dose de produit utilisée", "doseProduitValeur"],
  ["Unité de la dose", "doseProduitUnite"],
  ["Cible", "usageCible"],
  ["Mode d'application", "modeApplication"],
  ["RPG : numéro d'îlot", "numIlot"],
  ["RPG : numéro de parcelle", "numParcelle"],
  ["RPG : code commune Insee", "codeCommuneInsee"],
  ["Localisation GPS (WGS84)", "coordonneesGps"],
  ["Surface traitée", "surfaceTraitee"],
  ["Unité : surface traitée", "surfaceUnite"],
  ["Dénomination de la culture", "cultureOepp"],
  ["Stade phénologique BBCH", "codeBbch"],
  ["Conduite biologique", "modeDeConduite"],
]
for (const [t] of INTITULES_OFFICIELS) if (!ONGLETS[0].colonnes.some((c) => c.t === t)) throw new Error(`colonne inconnue : ${t}`)

const lire = classeur.feuille("À lire", { colonnes: [3, 96], paysage: false, onglet: TON.sauge, pied: "&LModèle gratuit de gleba.fr" })
lire.poser(2, 2, "Registre phytosanitaire", STYLE.titre).hauteur(2, 34)
NOTICE.forEach(([style, texte], i) => {
  lire.poser(2, 4 + i, texte, style === "section" ? STYLE.section : STYLE.texte)
  lire.hauteur(4 + i, style === "section" ? 34 : texte.length > 190 ? 48 : texte.length > 96 ? 33 : 18)
})

const EXPLOITATION = [["Numéro SIRET", "14 chiffres, sans espace"], ["Nom de l'exploitation", ""], ["Adresse", ""], ["Personnes qui traitent", "Nom et numéro de Certiphyto"]]
const exp = classeur.feuille("Exploitation", { colonnes: [40, 60], paysage: false, onglet: TON.paille })
exp.poser(1, 1, "Exploitation", STYLE.titre).hauteur(1, 30)
EXPLOITATION.forEach(([nom, aide], i) => {
  exp.poser(1, 3 + i, aide ? `${nom}\n${aide}` : nom, STYLE.libelle)
  exp.poser(2, 3 + i, null, i ? STYLE.saisieTexte : { ...STYLE.saisie, format: "@", align: "left", gras: true })
  exp.hauteur(3 + i, i === 3 ? 70 : 38)
})
exp.condition("B3", 'AND(B3<>"",LEN(B3)<>14)', { couleur: TON.alerte, gras: true })

for (const { nom, colonnes, lignes, exemple } of ONGLETS) {
  const n = colonnes.length, col = (test) => lettre(colonnes.findIndex(test) + 1)
  // Avant-dernière colonne, cachée : la liste de ce qui manque.
  const f = classeur.feuille(nom, { colonnes: [...colonnes.map((c) => c.l), 0, 44], figer: [0, 1], titres: "$1:$1", onglet: TON.sauge })
  f.rangee(1, [...colonnes.map((c) => (c.aide ? `${c.t} (${c.aide})` : c.t)), "Liste", "À compléter"],
    [...colonnes.map((c) => (c.bonus ? { ...STYLE.entete, fond: TON.ardoise } : STYLE.entete)), STYLE.entete, { ...STYLE.entete, fond: TON.ardoise }]).hauteur(1, 62)
  for (let l = 2; l < 2 + lignes; l++) {
    const e = l === 2 ? exemple : null
    const vide = `COUNTA(B${l}:${lettre(n)}${l})${colonnes.some((c) => c.recolte) ? "=1" : "=0"}`
    colonnes.forEach((c, k) => {
      let v = e?.[c.t] ?? null
      let style = c.date ? { ...STYLE.saisie, ...DATE } : c.heure ? { ...STYLE.saisie, ...HEURE } : c.texte ? { ...STYLE.saisie, ...TEXTE } : c.nombre || c.choix ? { ...STYLE.saisie, align: "center" } : { ...STYLE.saisie, renvoi: true }
      if (c.date && v) v = jourExcel(v)
      if (c.siret) { v = { f: `IF(${vide},"",Exploitation!$B$3&"")`, v: "" }; style = { ...STYLE.calcul, ...TEXTE } }
      if (c.recolte) {
        const [jour, dar] = [`${col((x) => x.date)}${l}`, `${col((x) => x.dar)}${l}`]
        v = { f: `IF(OR(${jour}="",${dar}=""),"",${jour}+${dar})`, v: e ? jourExcel(e["Date d'utilisation"]) + e["Délai avant récolte"] : "" }
        style = { ...STYLE.calcul, ...DATE }
      }
      f.poser(k + 1, l, v, e && !c.siret && !c.recolte ? { ...style, italique: true, couleur: TON.ardoise } : style)
    })
    const manques = colonnes.flatMap((c, k) => {
      const r = `${lettre(k + 1)}${l}`
      if (c.siret) return [`IF(LEN(${r})<>14,"SIRET, ","")`]
      if (!c.manque) return []
      return [`IF(${c.chiffres ? `LEN(${r})<>${c.chiffres}` : `${r}=""`},"${c.manque}, ","")`]
    })
    if (colonnes.some((c) => c.lieu === "rpg")) {
      const rpg = colonnes.flatMap((c, k) => (c.lieu === "rpg" ? [`${lettre(k + 1)}${l}=""`] : []))
      manques.push(`IF(AND(${col((c) => c.lieu === "gps")}${l}="",OR(${rpg.join(",")})),"localisation, ","")`)
    }
    const cache = `${lettre(n + 1)}${l}`
    f.poser(n + 1, l, { f: `IF(${vide},"",${manques.join("&")})`, v: e ? "SIRET, " : "" })
    f.poser(n + 2, l, { f: `IF(${vide},"",IF(${cache}="","Complet","Manque : "&LEFT(${cache},LEN(${cache})-2)))`, v: e ? "Manque : SIRET" : "" }, { ...STYLE.calcul, renvoi: true })
  }
  colonnes.forEach((c, k) => { if (c.choix) f.liste(`${lettre(k + 1)}2:${lettre(k + 1)}${lignes + 1}`, c.choix) })
  f.condition(`${lettre(n + 2)}2:${lettre(n + 2)}${lignes + 1}`, `LEFT(${lettre(n + 2)}2,6)="Manque"`, { couleur: TON.alerte, gras: true })
}

const officiels = classeur.feuille("Intitulés officiels", { colonnes: [44, 34], paysage: false, onglet: TON.paille })
officiels.poser(1, 1, "Intitulés officiels", STYLE.titre).hauteur(1, 30)
officiels.poser(1, 2, "La notice du ministère du 22 septembre 2026 donne un nom à chaque information. Pour rendre un fichier CSV, remplacez les titres de l'onglet Surfaces par ceux de droite.", STYLE.soustitre).fusionner("A2", "B2").hauteur(2, 48)
officiels.rangee(4, ["Colonne de l'onglet Surfaces", "Intitulé officiel"], [STYLE.entete, STYLE.entete])
INTITULES_OFFICIELS.forEach(([t, cle], i) => officiels.poser(1, 5 + i, t, STYLE.texte).poser(2, 5 + i, cle, STYLE.texte).hauteur(5 + i, 20))

const xlsx = path.join(dossier, "registre-phytosanitaire-modele.xlsx")
const { octets } = classeur.ecrire(xlsx)
console.log(`${path.relative(racine, xlsx)} : ${classeur.feuilles.length} onglets, ${Math.round(octets / 1024)} Ko`)

/* ── PDF à imprimer ───────────────────────────────────────────────────── */

const LIEU = { t: "Parcelle", aide: "îlot, parcelle et code commune, ou GPS", l: 20 }
const PAGES = [
  {
    nom: "Traitements", titre: "Traitements des cultures", repere: "Une ligne par produit et par culture. Notez la dose et la surface avec leur unité.",
    colonnes: [{ t: "Date", l: 10 }, { t: "Horaires", aide: "si demandé", l: 9 }, { t: "Produit", aide: "nom commercial", l: 20 }, { t: "N° d'AMM", aide: "7 chiffres", l: 11 }, { t: "Dose", l: 10 }, { t: "Cible et mode", aide: "facultatif", l: 14 },
      { t: "Culture", aide: "et stade BBCH si demandé", l: 16 }, LIEU, { t: "Surface", l: 9 }, { t: "Bio", aide: "oui, non", l: 6 }, { t: "Délai avant récolte", aide: "jours", l: 8 }, { t: "Récolte possible le", l: 10 }, { t: "Fait par", l: 11 }],
  },
  {
    nom: "Semences et plants", titre: "Semences et plants traités", repere: "Une ligne si vous traitez vous-même des semences ou des plants, ou si vous semez des semences achetées déjà traitées.",
    colonnes: [{ t: "Date", aide: "du traitement ou du semis", l: 11 }, { t: "Traitement ou semis", l: 11 }, { t: "Produit", l: 18 }, { t: "N° d'AMM ou substances actives", l: 18 }, { t: "Dose, ou densité de semis", l: 13 }, { t: "Culture", l: 14 },
      { t: "N° de lot", l: 11 }, { t: "Quantité traitée ou surface semée", l: 13 }, { ...LIEU, t: "Lieu" }, { t: "Bio", aide: "oui, non", l: 6 }, { t: "Fait par", l: 11 }],
  },
]
const pdf = path.join(dossier, "registre-phytosanitaire-modele.pdf")
const cahier = new Cahier(pdf, { titre: "Registre phytosanitaire : modèle à imprimer", sujet: "Arrêté du 24 décembre 2025, annexe I", nom: "Registre phytosanitaire", adresse: "gleba.fr/registre-phytosanitaire" })
{
  const y = cahier.page("Registre phytosanitaire", "Modèle à imprimer, d'après l'arrêté du 24 décembre 2025. Imprimez les pages Traitements autant de fois que nécessaire.", "Notice")
  const fin = cahier.champs(y + 2, EXPLOITATION.map(([nom, aide], i) => ({ nom, aide, hauteur: i === 3 ? 40 : 27 })), 235)
  cahier.notice(fin + 6, [
    ...NOTICE.slice(1, 2),
    ["texte", "Notez chaque traitement le jour même. Laissez vides les colonnes « si demandé » quand l'autorisation du produit ne les exige pas. Si vous traitez pour un client, ajoutez son SIRET sous le produit et remettez-lui une copie."],
    // Sur papier, pas d'onglet à consulter.
    ...NOTICE.slice(6).filter(([, texte]) => !texte.includes("l'onglet Intitulés officiels")),
  ])
}
for (const p of PAGES) {
  const y = cahier.page(p.titre, p.repere, p.nom)
  cahier.grille(y, p.colonnes, Math.floor((BAS - y - 34) / 25), 25)
}
console.log(`${path.relative(racine, pdf)} : ${await cahier.fermer()} pages`)
