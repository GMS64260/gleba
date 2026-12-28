/**
 * Une écriture refusée parce que son exercice est clos (évolution E63) se dit : jamais « Erreur interne ».
 * La base la refuse où qu'elle se fasse ; chaque route qui peut écrire en comptabilité doit donc traduire ce refus.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = resolve(process.cwd(), 'src')
const ECRIT = /\b(venteManuelle|depenseManuelle|facture|reglement|dossierReglement|immobilisation|emprunt|echeanceEmprunt|inventaireStock|soldeTresorerie|ligneFacture|ligneVenteManuelle)\.(create|update|delete|upsert)/
const GARDE = 'refusExerciceClos('
/** Une route qui n'écrit rien en comptabilité, malgré ce que laissent croire ses importations, le dit en tête. */
const DISPENSE = /^\/\/ Exercice clos : /m

type Fichier = { texte: string; imports: string[] }
const lus = new Map<string, Fichier>()
function lire(chemin: string): Fichier {
  let lu = lus.get(chemin)
  if (!lu) {
    const texte = readFileSync(chemin, 'utf8')
    const imports = [...texte.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].flatMap(([, nom]) => {
      const base = nom.startsWith('@/') ? join(SRC, nom.slice(2)) : nom.startsWith('.') ? resolve(dirname(chemin), nom) : null
      return base ? ['.ts', '.tsx', '/index.ts', '/index.tsx'].map((e) => base + e).filter((f) => existsSync(f)).slice(0, 1) : []
    })
    lus.set(chemin, lu = { texte, imports })
  }
  return lu
}
function ecritEnComptabilite(route: string) {
  const vus = new Set([route]), pile = [route]
  while (pile.length) for (const f of lire(pile.pop()!).imports) if (!vus.has(f)) { vus.add(f); pile.push(f) }
  return [...vus].some((f) => ECRIT.test(lire(f).texte))
}

const routes = (readdirSync(join(SRC, 'app/api'), { recursive: true }) as string[]).filter((f) => f.endsWith('route.ts')).map((f) => join(SRC, 'app/api', f))
  .filter((f) => /export (async function|const) (POST|PUT|PATCH|DELETE)\b/.test(lire(f).texte) && !DISPENSE.test(lire(f).texte) && ecritEnComptabilite(f))

describe('exercice clos', () => {
  it('chaque route qui peut écrire en comptabilité dit le refus', () => {
    expect(routes.length).toBeGreaterThan(80)
    const oubliees = routes.filter((f) => !lire(f).texte.includes(GARDE) && !lire(f).imports.some((g) => lire(g).texte.includes(GARDE) && /http|reponses/.test(g)))
    expect(oubliees.map((f) => relative(SRC, f))).toEqual([])
  })

  it('aucun geste ne le répond en erreur 500', () => {
    const fautives = routes.flatMap((f) => {
      const { texte } = lire(f)
      return [...texte.matchAll(/catch(?: \(\w+(?:: \w+)?\))? \{/g)].flatMap((m) => {
        const avant = [...texte.slice(0, m.index).matchAll(/^(?:export )?(?:async )?function (\w+)|^(?:export )?const (\w+) =/gm)].at(-1)
        const suite = texte.slice(m.index! + m[0].length), corps = suite.slice(0, suite.search(/\n(export |async function |function |const )|catch(?: \(|\s*\{)|$(?![\s\S])/))
        return /status: 500/.test(corps) && !corps.includes(GARDE) && !['GET', 'HEAD'].includes(avant?.[1] ?? avant?.[2] ?? '') ? [`${relative(SRC, f)}:${texte.slice(0, m.index).split('\n').length}`] : []
      })
    })
    expect(fautives).toEqual([])
  })
})
