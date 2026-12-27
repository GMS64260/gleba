// Résume les itinéraires techniques INRAE du dépôt pour les pages publiques.
//   node scripts/vitrine/calendrier-cultures.mjs
// Écrit src/lib/vitrine/calendrier-cultures.json. Semaines ISO, 1 à 52 ; une
// période [44, 3] passe le Nouvel An. Rien n'est inventé : une culture sans
// fenêtre publiée n'y figure pas.
import fs from "node:fs"
import path from "node:path"

const racine = path.resolve(import.meta.dirname, "../..")
const source = JSON.parse(fs.readFileSync(path.join(racine, "prisma/data/itp-inrae-mesclun-v1.1.json"), "utf8"))

const GROUPES = {
  "Légumes-fruits": ["Aubergine", "Concombre", "Cornichon", "Courge", "Courgette", "Maïs doux", "Melon", "Pastèque", "Piment", "Poivron", "Tomate ancienne", "Tomate cerise", "Tomate classique", "Fraise"],
  "Racines et tubercules": ["Betterave conservation", "Betterave frais", "Carotte conservation", "Carotte frais", "Céleri rave", "Cerfeuil tubéreux", "Crosne", "Navet conservation", "Navet frais", "Panais", "Patate douce", "PDT conservation", "PDT primeur", "Radis conservation", "Radis frais", "Rutabaga", "Salsifis", "Scorsonère", "Topinambour"],
  "Choux": ["Brocoli", "Chou cabus-pommé-pointu", "Chou chinois", "Chou de Bruxelles", "Chou de Milan - frisé pommé", "Chou kale-frisé non pommé", "Chou rave", "Chou Romanesco", "Chou-fleur"],
  "Salades et légumes-feuilles": ["Blette", "Cardon", "Céleri branche", "Chicorée frisée-scarole", "Endive", "Epinard", "Fenouil", "Laitue-salade", "Mâche", "Roquette"],
  "Bulbes et poireau": ["Ail conservation", "Ail frais", "Echalote", "Oignon ciboule-cébette", "Oignon conservation", "Oignon frais ou botte", "Poireau"],
  "Pois, fèves et haricots": ["Fève", "Haricot sec ou demi-sec", "Haricot vert", "Petit pois et mange tout"],
  "Aromatiques": ["Basilic", "Ciboulette", "Coriandre", "Persil"],
}
const NOMS = {
  "Betterave conservation": "Betterave de conservation", "Betterave frais": "Betterave primeur", "Carotte conservation": "Carotte de conservation", "Carotte frais": "Carotte primeur",
  "Navet conservation": "Navet de conservation", "Navet frais": "Navet primeur", "PDT conservation": "Pomme de terre de conservation", "PDT primeur": "Pomme de terre primeur",
  "Radis conservation": "Radis d'hiver", "Radis frais": "Radis rose", "Céleri rave": "Céleri-rave", "Chou cabus-pommé-pointu": "Chou cabus et chou pointu", "Chou de Milan - frisé pommé": "Chou de Milan",
  "Chou kale-frisé non pommé": "Chou kale", "Chou rave": "Chou-rave", "Chou Romanesco": "Chou romanesco", "Céleri branche": "Céleri-branche", "Chicorée frisée-scarole": "Chicorée frisée et scarole",
  "Epinard": "Épinard", "Laitue-salade": "Laitue", "Ail conservation": "Ail sec", "Ail frais": "Ail nouveau", "Echalote": "Échalote", "Oignon ciboule-cébette": "Cébette", "Oignon conservation": "Oignon de conservation",
  "Oignon frais ou botte": "Oignon botte", "Haricot sec ou demi-sec": "Haricot à écosser", "Petit pois et mange tout": "Petit pois et pois mange-tout", "Tomate classique": "Tomate ronde",
}

/** Réunit des fenêtres circulaires ; deux fenêtres à trois semaines ou moins se rejoignent. */
function reunir(fenetres) {
  const plein = new Array(53).fill(false)
  for (const [d, f] of fenetres) for (let s = d; ; s = (s % 52) + 1) { plein[Math.min(s, 52)] = true; if (s === f) break }
  for (let s = 1; s <= 52; s++) {
    if (plein[s] || !plein[s === 1 ? 52 : s - 1]) continue
    for (let n = 1; n <= 3; n++) {
      const t = ((s + n - 1) % 52) + 1
      if (plein[t]) { for (let k = 0; k < n; k++) plein[((s + k - 1) % 52) + 1] = true; break }
    }
  }
  if (plein.slice(1).every(Boolean)) return [[1, 52]]
  const debuts = []
  for (let s = 1; s <= 52; s++) if (plein[s] && !plein[s === 1 ? 52 : s - 1]) debuts.push(s)
  return debuts.map((d) => { let f = d; while (plein[(f % 52) + 1]) f = (f % 52) + 1; return [d, f] })
}

const parCulture = Map.groupBy(source.cycles.filter((c) => c.actif), (c) => c.cultureSource)
const borne = (s) => Math.min(52, s)
const groupes = Object.entries(GROUPES).map(([groupe, cles]) => ({
  groupe,
  cultures: cles.map((cle) => {
    const cycles = parCulture.get(cle)
    if (!cycles) throw new Error("culture absente : " + cle)
    const lieux = ["Plein champ", "Sous abri"].flatMap((lieu) => {
      const ici = cycles.filter((c) => c.typePlanche === lieu && c.semaineImplantationDebut)
      if (!ici.length) return []
      const modes = [...new Set(ici.map((c) => c.implantation).filter(Boolean))].flatMap((m) => m === "Semis et implantation" ? ["Semis", "Plantation"] : [m])
      const avecRecolte = ici.filter((c) => c.semaineRecolte)
      // Écart entre le début de la mise en place et le début de la récolte. La
      // `dureeCulture` publiée compte aussi une partie de la cueillette.
      const attentes = avecRecolte.map((c) => (c.semaineRecolte - c.semaineImplantationDebut + 52) % 52).filter((n) => n > 0)
      return [{
        lieu, cycles: ici.length,
        mode: [...new Set(modes)].sort().reverse(),
        pose: reunir(ici.map((c) => [borne(c.semaineImplantationDebut), borne(c.semaineImplantationFin ?? c.semaineImplantationDebut)])),
        recolte: avecRecolte.length ? reunir(avecRecolte.map((c) => [borne(c.semaineRecolte), borne(c.semaineRecolteFin ?? c.semaineRecolte)])) : [],
        attente: attentes.length ? [Math.min(...attentes), Math.max(...attentes)] : null,
      }]
    })
    return { nom: NOMS[cle] ?? cle, espece: source.speciesMap[cle], lieux }
  }).filter((c) => c.lieux.length),
}))
const { title, version, publisher, doi, url, licence } = source.metadata
const sortie = path.join(racine, "src/lib/vitrine/calendrier-cultures.json")
const lignes = groupes.map((g) => `    { "groupe": ${JSON.stringify(g.groupe)}, "cultures": [\n${g.cultures.map((c) => "      " + JSON.stringify(c)).join(",\n")}\n    ] }`)
fs.writeFileSync(sortie, `{\n  "source": ${JSON.stringify({ title, version, publisher, doi, url, licence })},\n  "groupes": [\n${lignes.join(",\n")}\n  ]\n}\n`)
console.log(groupes.reduce((n, g) => n + g.cultures.length, 0), "cultures,", fs.statSync(sortie).size, "octets")
