/**
 * La police des PDF (Helvetica, codage WinAnsi) n'a ni emoji ni flèche : pdfkit
 * n'échoue pas, il imprime un autre signe à la place. « ⚠ Regarnissage planifié »
 * sortait « & Regarnissage planifié » dans le dossier de plantation.
 */
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import ts from "typescript"
import { describe, expect, it } from "vitest"

const RACINE = path.join(process.cwd(), "src")
/** Imprimables hors Latin-1, et la marque d'ordre des octets, écrite seulement en tête d'un CSV. */
const HORS_LATIN1 = "\ufeff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ"
const imprimable = (signe: string) => {
  const code = signe.codePointAt(0)!
  return code < 0x7f || (code >= 0xa0 && code <= 0xff) || HORS_LATIN1.includes(signe)
}
/** Signes d'un CSV écrit par le même fichier que le PDF. */
const EXEMPTES: Record<string, string> = { "app/api/registre-phyto/export/route.ts": "→" }

const quiEcriventUnPdf = readdirSync(RACINE, { recursive: true, encoding: "utf8" })
  .filter((f) => f.endsWith(".ts") && !f.includes(".test."))
  .map((f) => ({ fichier: f, source: readFileSync(path.join(RACINE, f), "utf8") }))
  .filter(({ source }) => /from ["'](?:pdfkit|[^"']*pdf-table)["']/.test(source))

function signesPerdus(fichier: string, source: string): string[] {
  const trouves: string[] = []
  const arbre = ts.createSourceFile(fichier, source, ts.ScriptTarget.Latest, true)
  const visiter = (noeud: ts.Node) => {
    if (ts.isStringLiteralLike(noeud) || ts.isTemplateHead(noeud) || ts.isTemplateMiddleOrTemplateTail(noeud)) {
      const perdus = [...noeud.text].filter((s) => !imprimable(s) && !(EXEMPTES[fichier] ?? "").includes(s))
      if (perdus.length) trouves.push(`${fichier} : ${perdus.join("")} dans « ${noeud.text.slice(0, 60)} »`)
    }
    ts.forEachChild(noeud, visiter)
  }
  visiter(arbre)
  return trouves
}

describe("textes écrits dans un PDF", () => {
  it("aucun signe absent de la police", () => {
    expect(quiEcriventUnPdf.length).toBeGreaterThan(5)
    expect(quiEcriventUnPdf.flatMap(({ fichier, source }) => signesPerdus(fichier, source))).toEqual([])
  })

  it("le contrôle voit l'emoji, l'espace fine et la flèche, pas les accents ni le tiret", () => {
    expect(signesPerdus("x.ts", "doc.text(`⚠ ${a} → b`)")).toHaveLength(2)
    expect(signesPerdus("x.ts", 'doc.text("1\u202f200 kg")')).toHaveLength(1)
    expect(signesPerdus("x.ts", 'doc.text("Récolté à l’été, 12 € : œuf « N°\u00a02 » …") // ⚠ →')).toEqual([])
  })
})
