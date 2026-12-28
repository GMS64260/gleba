import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

// Contrôle de types de l'image (Dockerfile), découpé en processus successifs : ni un fichier ni
// une erreur ne doit passer entre deux lots.
const script = join(process.cwd(), 'scripts/verifier-types-par-lots.mjs')
let dossier: string
const ecrire = (nom: string, texte: string) => writeFileSync(join(dossier, nom), texte)
const lancer = (lots: number, ...suite: string[]) => {
  const r = spawnSync(process.execPath, [script, join(dossier, 'tsconfig.json'), String(lots), ...suite], { encoding: 'utf8' })
  return { code: r.status, sortie: r.stdout + r.stderr }
}

beforeEach(() => {
  dossier = mkdtempSync(join(tmpdir(), 'types-lots-'))
  ecrire('tsconfig.json', JSON.stringify({ compilerOptions: { strict: true, noEmit: true, skipLibCheck: true, types: [], lib: ['es2022'], module: 'esnext', moduleResolution: 'bundler' }, include: ['*.ts'], exclude: ['*.test.ts'] }))
  for (const n of ['a', 'b', 'c', 'd', 'e', 'f', 'g']) ecrire(`${n}.ts`, `export const ${n}: number = 1\n`)
})
afterEach(() => rmSync(dossier, { recursive: true, force: true }))

describe('contrôle des types par lots', () => {
  it('se partage tous les fichiers, sans oubli ni doublon', () => {
    const { code, sortie } = lancer(3)
    expect(sortie.match(/lot \d\/3 : (\d+) fichiers sur 7, 0 erreur/g)).toHaveLength(3)
    expect([...sortie.matchAll(/: (\d+) fichiers sur 7/g)].reduce((n, m) => n + Number(m[1]), 0)).toBe(7)
    expect(code).toBe(0)
  }, 60_000)

  it('refuse une erreur où qu’elle soit, et la nomme', () => {
    for (const n of ['a', 'd', 'g']) {
      ecrire(`${n}.ts`, `export const ${n}: number = 'texte'\n`)
      const { code, sortie } = lancer(3)
      expect(code).not.toBe(0); expect(sortie).toContain(`${n}.ts(1,14): error TS2322`)
      ecrire(`${n}.ts`, `export const ${n}: number = 1\n`)
    }
  }, 120_000)

  it('refuse aussi une option inconnue, un import introuvable et un nombre de lots absurde', () => {
    ecrire('c.ts', `import { x } from './absent'\nexport const c = x\n`)
    expect(lancer(2).sortie).toContain('error TS2307')
    expect(lancer(0).code).not.toBe(0)
    ecrire('c.ts', 'export const c = 1\n')
    ecrire('tsconfig.json', JSON.stringify({ compilerOptions: { strict: true, inconnue: true }, include: ['*.ts'] }))
    expect(lancer(2).sortie).toContain('error TS5023')
  }, 120_000)

  it('l’image l’appelle sur tsconfig.image.json, avant la compilation', () => {
    const dockerfile = readFileSync(join(process.cwd(), 'Dockerfile'), 'utf8')
    const controle = dockerfile.indexOf('node scripts/verifier-types-par-lots.mjs tsconfig.image.json')
    expect(controle).toBeGreaterThan(0)
    expect(dockerfile.indexOf('GLEBA_TYPECHECK_PREALABLE=1')).toBeGreaterThan(controle)
  })
})
