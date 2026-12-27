/**
 * Instantané public de la ferme de démonstration pour le plan 3D de la vitrine.
 *
 * Le site montre la Ferme du Bois Joli sans connexion : il lui faut des
 * données figées, sans identifiant de compte. Deux sources :
 *  - le seed (`prisma/demo`) pour la place des planches, objets et arbres, car
 *    les visiteurs du compte de démonstration déplacent les éléments du plan ;
 *  - un export de `/api/cultures?annee=` du compte de démonstration, pour deux
 *    campagnes consécutives : les cultures d'hiver chevauchent le 1er janvier.
 *
 * Usage (lecture seule, aucune connexion à la base) :
 *   npx tsx scripts/vitrine/instantane-ferme.ts <cultures.json> <planches.json> <annee>
 * `cultures.json` : tableau des cultures des deux campagnes ; `planches.json` :
 * réponse de `/api/jardin` (seul l'appariement identifiant → nom est repris).
 */
import fs from "node:fs"
import path from "node:path"

import { OBJETS, PLANCHES } from "../../prisma/demo/terrain"
import { ARBRES } from "../../prisma/demo/verger"

const [cheminCultures, cheminPlanches, anneeTexte] = process.argv.slice(2)
if (!cheminCultures || !cheminPlanches || !anneeTexte) throw new Error("Préciser cultures.json, planches.json et l'année")
const annee = Number(anneeTexte)

interface CultureApi {
  especeId: string
  varieteId?: string | null
  variete?: { id?: string; nom?: string } | null
  plancheId: string
  dateSemis: string | null
  datePlantation: string | null
  dateRecolte: string | null
  finRecolte: string | null
  longueur: number | null
  nbRangs: number | null
  espacement: number | null
  espece: { couleur: string | null; etalement: number | null; vivace: boolean | null; famille?: { id: string; couleur: string | null } | null }
  itp?: { dureeCulture: number | null; dureeRecolte: number | null; espacementRangs: number | null; espacement: number | null } | null
}

const lire = <T,>(f: string): T => JSON.parse(fs.readFileSync(f, "utf8"))
const cultures = lire<CultureApi[]>(cheminCultures)
const noms = new Map(lire<Array<{ id: string; nom: string }>>(cheminPlanches).map((p) => [p.id, p.nom]))
const jour = (d: string | null) => (d ? d.slice(0, 10) : null)

const debutAnnee = `${annee}-01-01`
const finAnnee = `${annee}-12-31`
const especes: Record<string, { couleur: string | null; etalement: number | null; famille: string | null }> = {}

const retenues = cultures
  .filter((c) => {
    const debut = jour(c.datePlantation) ?? jour(c.dateSemis)
    const fin = jour(c.finRecolte)
    return debut !== null && fin !== null && debut <= finAnnee && fin >= debutAnnee
  })
  .map((c) => {
    const planche = noms.get(c.plancheId)
    if (!planche || !PLANCHES.some(([nom]) => nom === planche)) throw new Error(`Planche inconnue pour ${c.especeId}`)
    especes[c.especeId] = { couleur: c.espece.couleur, etalement: c.espece.etalement, famille: c.espece.famille?.id ?? null }
    return {
      planche,
      espece: c.especeId,
      variete: c.variete?.nom ?? c.varieteId ?? null,
      semis: jour(c.dateSemis),
      plantation: jour(c.datePlantation),
      recolte: jour(c.dateRecolte),
      fin: jour(c.finRecolte),
      longueur: c.longueur,
      rangs: c.nbRangs,
      espacement: c.espacement,
      espacementRangs: c.itp?.espacementRangs ?? null,
      dureeCulture: c.itp?.dureeCulture ?? null,
      dureeRecolte: c.itp?.dureeRecolte ?? null,
    }
  })
  .sort((a, b) => a.planche.localeCompare(b.planche, "fr", { numeric: true }) || (a.plantation ?? a.semis ?? "").localeCompare(b.plantation ?? b.semis ?? ""))

const instantane = {
  annee,
  planches: PLANCHES.map(([nom, x, y, largeur, longueur, zone, type]) => ({ nom, x, y, largeur, longueur, zone, type })),
  objets: OBJETS.map(([nom, type, x, y, largeur, longueur, , couleur]) => ({ nom, type, x, y, largeur, longueur, couleur })),
  arbres: ARBRES.map((a) => ({
    nom: a.nom, espece: a.espece, variete: a.variete, x: a.x, y: a.y, envergure: a.env, envergureAdulte: a.envA,
    plantation: `${a.plante[0]}-${String(a.plante[1]).padStart(2, "0")}-${String(a.plante[2]).padStart(2, "0")}`,
    recolte: [Math.min(...a.passages), Math.max(...a.passages) - Math.min(...a.passages) + 1], couleur: a.couleur,
  })),
  especes: Object.fromEntries(Object.entries(especes).sort(([a], [b]) => a.localeCompare(b, "fr"))),
  cultures: retenues,
}

// Une ligne par élément : l'historique du dépôt reste lisible.
const lignes = (tableau: unknown[]) => `[\n${tableau.map((e) => `  ${JSON.stringify(e)}`).join(",\n")}\n ]`
const corps = Object.entries(instantane).map(([cle, valeur]) =>
  ` ${JSON.stringify(cle)}: ${Array.isArray(valeur) ? lignes(valeur) : JSON.stringify(valeur)}`)
const texte = `{\n${corps.join(",\n")}\n}`
if (/"(userId|id)"|\bcm[a-z0-9]{20,}|@/.test(texte)) throw new Error("Identifiant de compte détecté dans l'instantané")
const sortie = path.join(import.meta.dirname ?? __dirname, "../../src/lib/vitrine/ferme-demo.json")
fs.writeFileSync(sortie, texte + "\n")
console.log(`${instantane.planches.length} planches, ${instantane.objets.length} objets, ${instantane.arbres.length} arbres, ${retenues.length} cultures → ${sortie} (${(texte.length / 1024).toFixed(1)} Ko)`)
process.exit(0)
