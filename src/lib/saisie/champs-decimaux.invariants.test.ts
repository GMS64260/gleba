import { readFileSync, readdirSync } from "node:fs"
import { join, relative } from "node:path"
import { describe, expect, it } from "vitest"

/**
 * Champs à décimales signalés par l'équipe debug (« 2,50 » enregistré 250) :
 * un `<input type="number">` suit la langue du navigateur et avale la virgule.
 * Ces champs passent par `ChampDecimal` ; ce test empêche leur retour en
 * champ numérique natif. Chaque entrée : fichier, puis l'état ou le nom du
 * champ tel qu'il apparaît dans la balise.
 */
const CHAMPS: [fichier: string, reperes: string[]][] = [
  ["components/elevage/LivraisonLaitSubTab.tsx", ["paieForm.litres", "paieForm.prixBaseMille", "livForm.litres", "livForm.tb", "livForm.tp"]],
  ["app/interventions/page.tsx", ['name="doseAppliquee"', 'name="surfaceTraitee"', 'name="coutMainOeuvre"', 'name="intrantQuantite"', 'name="intrantCout"']],
  ["components/elevage/ProductionTab.tsx", ["formData.prixUnitaire", "formData.poidsVif", "formData.poidsCarcasse", "formData.prixVente"]],
  ["app/maraichage/especes/[id]/page.tsx", ['id="rendement-ferme"', 'id="objectif-ferme"']],
  ["app/parametres/page.tsx", ['id="jardin-defaultPlancheLargeur"', 'id="jardin-defaultPlancheLongueur"']],
  ["components/elevage/AffinageSubTab.tsx", ["form.poidsKg", "form.prixUnitaire"]],
  ["app/maraichage/recoltes/[id]/page.tsx", ["field.value"]],
  ["components/elevage/ReservationsSubTab.tsx", ["form.acompte", "form.montant"]],
  ["components/commercial/FormulaireDocument.tsx", ["-quantite`} name=", "-prixUnitaire`} name="]],
  ["app/comptabilite/factures/page.tsx", ["ligne.prixAffiche ?? ligne.prixUnitaire"]],
  ["components/elevage/EspecesTab.tsx", ["formData.poidsAdulte", "formData.rendementCarcasse", "formData.consommationJour", "formData.prixAchat"]],
  ["app/onboarding/page.tsx", ["s.plancheLongueur", "s.plancheLargeur"]],
]

/** Balises JSX ouvrantes d'un fichier dont le texte contient le repère. */
function balises(source: string, repere: string): string[] {
  return [...source.matchAll(/<(Input|input|ChampDecimal|ChampDecimalNombre)\b[\s\S]*?\/>/g)]
    .map((m) => m[0])
    .filter((balise) => balise.includes(`value={${repere}}`) || balise.includes(repere))
}

describe("champs décimaux : pas de champ numérique natif (D360 à D432)", () => {
  for (const [fichier, reperes] of CHAMPS) {
    it(fichier, () => {
      const source = readFileSync(join(process.cwd(), "src", fichier), "utf8")
      for (const repere of reperes) {
        const trouvees = balises(source, repere).filter((b) => b.includes(`value={${repere}}`) || /name=|id=/.test(repere))
        expect(trouvees.length, `${fichier} : champ ${repere} introuvable`).toBeGreaterThan(0)
        for (const balise of trouvees) {
          expect(balise, `${fichier} : ${repere}`).not.toMatch(/type="number"/)
          expect(balise, `${fichier} : ${repere}`).toMatch(/^<ChampDecimal/)
        }
      }
    })
  }
})

/**
 * Règle générale depuis le lot 16 : plus aucun champ de saisie numérique natif
 * dans l'application. Un nombre se saisit par `ChampDecimal`,
 * `ChampDecimalNombre` ou `ChampNombre` (remplaçant direct, mêmes props). Les
 * seules balises qui gardent `type="number"` ne sont pas des champs natifs.
 */
const BALISES_ADMISES = new Set([
  // Axes de graphique (recharts) : `type` y désigne l'échelle.
  "XAxis",
  "YAxis",
  // Champ maison, qui rend un `ChampNombre` pour ce type.
  "InlineEditField",
])

function fichiersTsx(dossier: string): string[] {
  return readdirSync(dossier, { withFileTypes: true }).flatMap((e) => {
    const chemin = join(dossier, e.name)
    if (e.isDirectory()) return fichiersTsx(chemin)
    return /\.tsx$/.test(e.name) && !/\.test\.tsx$/.test(e.name) ? [chemin] : []
  })
}

describe("aucun champ numérique natif dans l'application", () => {
  const racine = join(process.cwd(), "src")
  it("aucune balise de saisie ne porte type=\"number\"", () => {
    const fautes: string[] = []
    for (const chemin of fichiersTsx(racine)) {
      // Sans les commentaires, qui citent volontiers la balise interdite ; les
      // sauts de ligne sont gardés pour que les numéros de ligne restent justes.
      const blanchir = (texte: string) => texte.replace(/[^\n]/g, " ")
      const source = readFileSync(chemin, "utf8")
        .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}|^\s*\/\*[\s\S]*?\*\//gm, blanchir)
        .replace(/^\s*\/\/.*$/gm, blanchir)
      // `type="number"`, `type={'number'}`, ou un type conditionnel dont une branche vaut "number".
      for (const m of source.matchAll(/\btype=(?:["']number["']|\{[^}\n]*["'`]number["'`][^}\n]*\})/g)) {
        const avant = source.slice(0, m.index)
        const balise = [...avant.matchAll(/<([A-Za-z][\w.]*)/g)].pop()?.[1] ?? "?"
        if (BALISES_ADMISES.has(balise)) continue
        fautes.push(`${relative(racine, chemin)}:${avant.split("\n").length} <${balise}>`)
      }
    }
    expect(fautes, "champ numérique natif : utiliser ChampNombre ou ChampDecimal").toEqual([])
  })
})


/**
 * Un pas grossier avec un minimum refuse des valeurs justes : minimum 0,01 et
 * pas 0,1 n'admettent que 0,11, 0,21… et « 0,75 m » ou « 9,715 kg » ne passaient
 * pas. Le pas ne sert qu'aux flèches : `step="any"`.
 */
describe("pas de saisie qui refuse une valeur juste", () => {
  const racine = join(process.cwd(), "src")
  it("aucun champ ne combine un minimum et un pas de 0,05, 0,1, 0,25 ou 0,5", () => {
    const fautes: string[] = []
    for (const chemin of fichiersTsx(racine)) {
      const source = readFileSync(chemin, "utf8")
      for (const m of source.matchAll(/<(?:ChampNombre|ChampDecimal|ChampDecimalNombre|Input)\b[\s\S]*?\/>/g)) {
        const pas = m[0].match(/\bstep=(?:"|\{)(0\.(?:05|1|25|5))(?:"|\})/)?.[1]
        if (pas && /\bmin=/.test(m[0])) fautes.push(`${relative(racine, chemin)}:${source.slice(0, m.index).split("\n").length} pas ${pas}`)
      }
    }
    expect(fautes, 'utilisez step="any"').toEqual([])
  })
})
