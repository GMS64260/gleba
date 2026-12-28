import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import * as ts from "typescript"
import { describe, expect, it } from "vitest"

/**
 * « 2.4 kg » se lit mal dans une application française, et « 1250.5 L » encore
 * plus. Un nombre montré à quelqu'un passe par `formatNombre` (écran, courriel,
 * message) ou `formatNombrePdf` (PDF). Recette du 2026-12-26 : deux cents
 * endroits environ écrivaient la valeur brute.
 *
 * Quatre signes d'une valeur brute : une unité écrite juste après (« kg »), une
 * unité variable juste après (`x.unite`), un arrondi `Math.round(x * 100) / 100`,
 * ou le nom d'un champ décimal du schéma. Le garde-fou ne voit pas une valeur
 * dont ni le nom ni la suite ne disent la grandeur.
 */
const UNITE = /^[\s\u00a0\u202f]?(kg|ha|m²|m³|L|t|UGB|mm|stères?|°C|Mo)(?![A-Za-zÀ-ÿ’'&])/
const uniteVariable = (n?: ts.Expression) => /unite\b|unite[A-Z]\w*|\bunit\b|symboleDevise|libelleUnite/i.test(n?.getText() ?? "") && !/<[A-Za-z]/.test(n!.getText())
const MIS_EN_FORME = /formatNombre|formatNombrePdf|formatQuantite|formatSurface|formatNumber|formatMontant|formatPrix|quantiteFormatee|toLocaleString|\.format\(|^Math\.(?:round|floor|ceil)\(.*\)$|\.length|toFixed\(0\)|replace\((?:"\."|'\.'|\/\\\.\/), ?(?:","|',')\)|\b(?:fr|nf|fmt|mm|kg|litres|nombre|quantite)\(|^[A-Z][A-Z0-9_]+$/
const ADMIS: Record<string, string> = {
  "app/api/comptabilite/export/fec/route.ts": "libellé d'une écriture déjà exportée : il ne change pas",
  "lib/api/etat-vu.ts": "empreinte comparée par le serveur, jamais affichée",
}
/** Champs décimaux dont le nom désigne aussi autre chose : coordonnée, clé, texte, entier. */
const NOMS_AMBIGUS = new Set(["n", "p", "k", "s", "b", "a", "total", "min", "max", "valeur", "prix", "montant", "scale", "lat", "lng", "gpsLat", "gpsLng", "centroidLat", "centroidLng", "rssi", "surface", "inventaire", "hauteur", "stock", "litres", "poids", "besoinN", "besoinEau"])

function champsDecimaux(schema: string): Set<string> {
  const noms = { decimaux: new Set<string>(), entiers: new Set<string>() }
  for (const l of schema.split("\n")) {
    const m = /^\s+(\w+)\s+(Float|Decimal|Int|BigInt)\??\s/.exec(l)
    if (m) (m[2] === "Float" || m[2] === "Decimal" ? noms.decimaux : noms.entiers).add(m[1])
  }
  return new Set([...noms.decimaux].filter((n) => !noms.entiers.has(n) && !NOMS_AMBIGUS.has(n)))
}
const DECIMAUX = champsDecimaux(readFileSync("prisma/schema.prisma", "utf8"))

/** Ce qui s'affiche vraiment : les deux branches d'un `?:`, les deux côtés d'un `??`. */
function valeurs(n: ts.Expression): ts.Expression[] {
  if (ts.isParenthesizedExpression(n) || ts.isNonNullExpression(n) || ts.isAsExpression(n)) return valeurs(n.expression)
  if (ts.isConditionalExpression(n)) return [...valeurs(n.whenTrue), ...valeurs(n.whenFalse)]
  if (ts.isBinaryExpression(n)) {
    const o = n.operatorToken.kind
    if (o === ts.SyntaxKind.QuestionQuestionToken || o === ts.SyntaxKind.BarBarToken) return [...valeurs(n.left), ...valeurs(n.right)]
    if (o === ts.SyntaxKind.AmpersandAmpersandToken) return valeurs(n.right)
  }
  return [n]
}
const nomDe = (n: ts.Expression) => (ts.isPropertyAccessExpression(n) ? n.name.text : ts.isIdentifier(n) ? n.text : null)
const estTexte = (n: ts.Expression) => ts.isStringLiteralLike(n) || ts.isNumericLiteral(n) || ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isTemplateExpression(n)
/** Devant une unité variable : un nom (« ${nom} ${unite} ») n'est pas une valeur. */
const PAS_UN_NOMBRE = /(?:nom|libelle|label|titre|type|texte|date|jour|annee|unite|mode|cle|id|code|signe|prefixe|symbole)\w*$/i
const peutEtreUnNombre = (n: ts.Expression) => (nomDe(n) !== null && !PAS_UN_NOMBRE.test(nomDe(n)!)) || ts.isBinaryExpression(n) || /^(?:Number|String|Math\.abs)\(|\.toFixed\(/.test(n.getText())

function nombresBruts(fichier: string, code: string): string[] {
  const source = ts.createSourceFile(fichier, code, ts.ScriptTarget.Latest, true, fichier.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const fautes: string[] = []
  const noter = (n: ts.Expression, suite: { unite: boolean; variable: boolean }) => valeurs(n).forEach((v) => {
    if (estTexte(v)) return
    const texte = v.getText().replace(/\s+/g, " ")
    const arrondi = ts.isBinaryExpression(v) && v.operatorToken.kind === ts.SyntaxKind.SlashToken && /Math\.(round|floor|ceil)\(/.test(texte)
    if (!arrondi && MIS_EN_FORME.test(texte)) return
    const nom = nomDe(v)
    if (suite.unite || arrondi || (nom && DECIMAUX.has(nom)) || (suite.variable && peutEtreUnNombre(v))) {
      fautes.push(`${fichier}:${source.getLineAndCharacterOfPosition(v.getStart()).line + 1} ${texte.slice(0, 80)}`)
    }
  })
  const voir = (n: ts.Node): void => {
    // Une adresse, une clé, un tracé, un style ou une trace du serveur ne se lisent pas.
    if (ts.isCallExpression(n) && n.expression.getText().startsWith("console.")) return
    if (ts.isPropertyAssignment(n) && /^(key|cle|id|href|url|actionUrl)$/.test(n.name.getText())) return
    if (ts.isJsxAttribute(n) && !/^(title|label|description|placeholder|detail|sub|sousTitre|hint|valeur|value|aria-label|aria-valuetext)$/.test(n.name.getText()) && !n.initializer?.getText().includes("=>")) return
    if (ts.isTemplateExpression(n) && !/^`(?:https?:|\/|#|rgb|hsl|calc|translate|[?&])/.test(n.getText())) {
      n.templateSpans.forEach((s, i) => {
        const suivante = n.templateSpans[i + 1]
        noter(s.expression, { unite: UNITE.test(s.literal.text), variable: Boolean(suivante) && /^[ \u00a0]$/.test(s.literal.text) && uniteVariable(suivante.expression) })
      })
    }
    if (ts.isJsxElement(n) || ts.isJsxFragment(n)) {
      const enfants = n.children.filter((c) => !(ts.isJsxText(c) && !c.text.trim()) && !(ts.isJsxExpression(c) && c.expression && ts.isStringLiteralLike(c.expression) && !c.expression.text.trim()))
      enfants.forEach((c, i) => {
        const suivant = enfants[i + 1]
        if (!ts.isJsxExpression(c) || !c.expression) return
        noter(c.expression, {
          unite: Boolean(suivant) && ts.isJsxText(suivant) && UNITE.test(suivant.text.replace(/^\s+/, " ")),
          variable: Boolean(suivant) && ts.isJsxExpression(suivant) && uniteVariable(suivant.expression),
        })
      })
    }
    ts.forEachChild(n, voir)
  }
  voir(source)
  return fautes
}

describe("nombres affichés à la française", () => {
  it("lit les champs décimaux dans le schéma", () => {
    expect(DECIMAUX.has("poidsKg")).toBe(true)
    expect(DECIMAUX.has("quantite"), "aussi un nombre de têtes ou d'œufs").toBe(false)
  })

  it("reconnaît une valeur brute, pas une valeur mise en forme", () => {
    const brutes = [
      "<p>{x.masse} kg</p>", "`${volume ?? 0} L`", "<p>{x.masse}{\" \"}kg</p>",
      "`${l.quantite} ${l.unite}`", "<p>{l.quantite} {l.unite}</p>",
      "<p>{Math.round(x * 100) / 100}</p>", "<dd>{pesee.poidsKg}</dd>", "`Poids : ${pesee.poidsKg}`",
    ]
    expect(brutes.filter((c) => nombresBruts("a.tsx", `const a = ${c}`).length !== 1)).toEqual([])
    const correctes = [
      "<p>{formatNombre(x.masse, 3)} kg</p>", "`${Math.round(volume)} L`", "`${n} lots`",
      "`${formatNombre(l.quantite, 3)} ${l.unite}`", "`${produit.nom} ${produit.unite}`", "<Champ value={pesee.poidsKg}>x</Champ> || <i key={`${p.poidsKg}`} />",
    ]
    expect(correctes.flatMap((c) => nombresBruts("a.tsx", `const a = ${c}`))).toEqual([])
  })

  it("aucun écran, courriel ou message n'écrit une valeur brute", () => {
    const fautes: string[] = []
    const lire = (dossier: string) => readdirSync(dossier, { withFileTypes: true }).forEach((f) => {
      const p = path.join(dossier, f.name)
      if (f.isDirectory()) return f.name === "__tests__" ? undefined : lire(p)
      const relatif = path.relative("src", p)
      if (!/\.tsx?$/.test(f.name) || /\.test\.tsx?$/.test(f.name) || relatif in ADMIS) return
      fautes.push(...nombresBruts(relatif, readFileSync(p, "utf8")))
    })
    lire("src")
    expect(fautes.join("\n"), "utilisez formatNombre(valeur, décimales)").toBe("")
  }, 60_000)
})
