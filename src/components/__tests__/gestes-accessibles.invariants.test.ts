/**
 * Deux familles de défauts que la recette signalait écran par écran :
 *  - un bouton réduit à une icône ou à un signe, sans nom : au lecteur d'écran, « bouton » ;
 *  - une zone cliquable posée sur un `<div>` ou une ligne : sans souris, le
 *    geste n'existe pas (FB-37MBXB, FB-Y82UNE, FB-SDKOQN).
 * Lus dans le code de tous les écrans, pour ne pas les laisser revenir.
 */
import { readFileSync, readdirSync } from "node:fs"
import { join, relative } from "node:path"
import ts from "typescript"
import { describe, expect, it } from "vitest"

const SRC = join(process.cwd(), "src")
const NON_INTERACTIVES = new Set([
  "div", "span", "li", "tr", "td", "th", "p", "img", "section", "article", "header", "h1", "h2", "h3", "h4", "g", "rect", "svg", "path", "circle",
  "Card", "CardHeader", "CardContent", "CardTitle", "TableRow", "TableCell", "TableHead", "Badge",
])

/** Zones cliquables admises : le même geste a déjà un bouton ou un lien atteignable au clavier. */
const ZONES_ADMISES: Record<string, { nombre: number; raison: string }> = {
  "app/comptabilite/couts-production/page.tsx": { nombre: 1, raison: "bouton « Détail » dans la ligne" },
  "app/elevage/lots/[id]/page.tsx": { nombre: 1, raison: "lien vers la fiche dans la ligne" },
  "app/interventions/page.tsx": { nombre: 1, raison: "bouton « Détail » dans la ligne" },
  "components/carte/ParcelleList.tsx": { nombre: 1, raison: "bouton du nom de la parcelle" },
  "components/chat/ChatPanel.tsx": { nombre: 1, raison: "bouton du titre de la conversation" },
  "components/elevage/AnimauxTab.tsx": { nombre: 2, raison: "liens vers la fiche dans la ligne" },
  "components/garden/GardenView.tsx": { nombre: 1, raison: "fond du plan : désélectionne" },
  "components/global-search.tsx": { nombre: 1, raison: "fond de la palette : la touche Échap ferme" },
  "components/itps/GanttRow.tsx": { nombre: 1, raison: "bouton « Modifier » dans la ligne" },
  "components/meteo/IrrigationAdvisor.tsx": { nombre: 1, raison: "bouton de repli dans l'en-tête" },
  "components/tables/DataTable.tsx": { nombre: 1, raison: "bouton d'ouverture dans la ligne" },
  "components/verger/PlantationsTab.tsx": { nombre: 1, raison: "bouton du nom de la plantation" },
  "components/verger/TreeCareGantt.tsx": { nombre: 1, raison: "bouton de dépliage dans la ligne" },
}

type Balise = ts.JsxOpeningElement | ts.JsxSelfClosingElement
const ecrans = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((f) => f.endsWith(".tsx"))
  .map((f) => ({ fichier: relative(SRC, join(SRC, f)), source: ts.createSourceFile(f, readFileSync(join(SRC, f), "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX) }))

function attributs(balise: Balise, source: ts.SourceFile) {
  const lus = new Map<string, string>()
  for (const a of balise.attributes.properties) {
    if (ts.isJsxAttribute(a)) lus.set(a.name.getText(source), a.initializer?.getText(source) ?? "true")
    else lus.set("...", a.getText(source))
  }
  return lus
}

/** Vrai si l'élément porte un texte, ou un enfant qui se nomme lui-même. */
function porteUnNom(element: ts.JsxElement, source: ts.SourceFile): boolean {
  const lireExpression = (e: ts.Expression): boolean => {
    if (ts.isParenthesizedExpression(e)) return lireExpression(e.expression)
    if (ts.isConditionalExpression(e)) return lireExpression(e.whenTrue) || lireExpression(e.whenFalse)
    if (ts.isBinaryExpression(e)) return lireExpression(e.right)
    if (ts.isJsxElement(e) || ts.isJsxFragment(e) || ts.isJsxSelfClosingElement(e)) return lire(e)
    // Une chaîne, une variable, un appel : du texte. `null` et `false` : rien.
    return e.kind !== ts.SyntaxKind.NullKeyword && e.kind !== ts.SyntaxKind.FalseKeyword
  }
  const lire = (n: ts.JsxChild | ts.JsxElement): boolean => {
    // « × », « + » ou « … » seuls ne disent pas le geste.
    if (ts.isJsxText(n)) return /[\p{L}\p{N}]/u.test(n.text)
    if (ts.isJsxExpression(n)) return n.expression ? lireExpression(n.expression) : false
    if (ts.isJsxFragment(n)) return n.children.some(lire)
    if (ts.isJsxSelfClosingElement(n)) return attributs(n, source).has("aria-label")
    return attributs(n.openingElement, source).has("aria-label") || n.children.some(lire)
  }
  return element.children.some(lire)
}

function parcourir(noeud: ts.Node, voir: (n: ts.Node) => void) {
  voir(noeud)
  ts.forEachChild(noeud, (enfant) => parcourir(enfant, voir))
}

describe("gestes atteignables et nommés", () => {
  it("lit bien tous les écrans", () => expect(ecrans.length).toBeGreaterThan(300))

  it("aucun bouton réduit à une icône sans nom", () => {
    const muets: string[] = []
    for (const { fichier, source } of ecrans) {
      parcourir(source, (n) => {
        if (!ts.isJsxElement(n) || !["button", "Button"].includes(n.openingElement.tagName.getText(source))) return
        const a = attributs(n.openingElement, source)
        if (["aria-label", "aria-labelledby", "title", "..."].some((nom) => a.has(nom)) || porteUnNom(n, source)) return
        muets.push(`${fichier}:${source.getLineAndCharacterOfPosition(n.getStart(source)).line + 1}`)
      })
    }
    expect(muets, "ajoutez un aria-label qui dit le geste et la ligne visée").toEqual([])
  })

  it("aucune zone cliquable à la souris seulement", () => {
    const enTrop: string[] = []
    for (const { fichier, source } of ecrans) {
      const zones: number[] = []
      parcourir(source, (n) => {
        if (!(ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) || !NON_INTERACTIVES.has(n.tagName.getText(source))) return
        const a = attributs(n, source)
        const clic = a.get("onClick")
        if (!clic || a.has("tabIndex") || a.has("role") || /=> \w+\.stopPropagation\(\)\}$/.test(clic)) return
        zones.push(source.getLineAndCharacterOfPosition(n.getStart(source)).line + 1)
      })
      if (zones.length > (ZONES_ADMISES[fichier]?.nombre ?? 0)) enTrop.push(`${fichier}:${zones.join(",")}`)
    }
    expect(enTrop, "utilisez un <button>, ou `actionnable` de @/lib/clavier").toEqual([])
  })
})
