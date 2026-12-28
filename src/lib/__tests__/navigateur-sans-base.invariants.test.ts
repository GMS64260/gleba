import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

/**
 * Un écran qui importe, même de loin, `src/lib/prisma.ts` embarque le client de la base
 * dans le navigateur. Y lire une propriété lève une erreur au chargement : les pages
 * Élevage et Verger entières ne s'ouvraient plus (essai du 2026-12-28), sans que les types
 * ni les essais ne le voient. Une règle partagée va dans un fichier sans base ; la
 * lecture en base, dans un fichier `.server.ts`.
 */
const SRC = join(process.cwd(), 'src')
const BASE = join(SRC, 'lib/prisma.ts')

const lister = (dossier: string): string[] => readdirSync(dossier, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? lister(join(dossier, e.name)) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [join(dossier, e.name)] : [])

function trouver(depuis: string, module: string): string | null {
  const base = module.startsWith('@/') ? join(SRC, module.slice(2)) : module.startsWith('.') ? resolve(dirname(depuis), module) : null
  if (!base) return null
  return [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find((f) => existsSync(f) && statSync(f).isFile()) ?? null
}

/** Ce que le fichier charge à l'exécution ; un import de types disparaît à la compilation. */
function lire(fichier: string) {
  const texte = readFileSync(fichier, 'utf8')
  const source = ts.createSourceFile(fichier, texte, ts.ScriptTarget.Latest, false)
  const directives: string[] = []
  for (const s of source.statements) {
    if (!ts.isExpressionStatement(s) || !ts.isStringLiteral(s.expression)) break
    directives.push(s.expression.text)
  }
  // Une action serveur est remplacée par un appel réseau.
  if (directives.includes('use server')) return { navigateur: false, charges: [] as string[] }
  const modules = source.statements.flatMap((s) => {
    if (ts.isImportDeclaration(s) && ts.isStringLiteral(s.moduleSpecifier)) {
      const c = s.importClause, noms = c?.namedBindings
      const queDesTypes = c?.isTypeOnly || (c && !c.name && noms && ts.isNamedImports(noms) && noms.elements.length > 0 && noms.elements.every((e) => e.isTypeOnly))
      return queDesTypes ? [] : [s.moduleSpecifier.text]
    }
    return ts.isExportDeclaration(s) && !s.isTypeOnly && s.moduleSpecifier && ts.isStringLiteral(s.moduleSpecifier) ? [s.moduleSpecifier.text] : []
  })
  const differes = [...texte.matchAll(/(?<!typeof )\bimport\(\s*['"]([^'"]+)['"]\s*\)(?!\s*\.\s*[A-Z])/g)].map((m) => m[1])
  return { navigateur: directives.includes('use client'), charges: [...modules, ...differes].flatMap((m) => trouver(fichier, m) ?? []) }
}

describe('écrans du navigateur', () => {
  it('aucun ne charge le client de la base de données', () => {
    const graphe = new Map(lister(SRC).map((f) => [f, lire(f)]))
    const depuis = new Map<string, string | null>([...graphe].flatMap(([f, g]) => g.navigateur ? [[f, null] as const] : []))
    expect(depuis.size).toBeGreaterThan(100)
    // Une `Map` se parcourt en incluant ce qu'on y ajoute en chemin.
    for (const [f] of depuis) for (const charge of graphe.get(f)?.charges ?? []) if (!depuis.has(charge)) depuis.set(charge, f)
    const chaine: string[] = []
    for (let f: string | null | undefined = depuis.has(BASE) ? BASE : null; f; f = depuis.get(f)) chaine.unshift(f.slice(SRC.length + 1))
    expect(chaine, 'écran → … → base').toEqual([])
  })
})
