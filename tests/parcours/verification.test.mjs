import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Verification from './verification.mjs'

function bilan(cas, status = 'passed') {
  const controle = new Verification()
  controle.onBegin({}, { allTests: () => cas })
  return controle.onEnd({ status })
}

const vert = { title: 'essai', expectedStatus: 'passed', results: [{ status: 'passed' }] }

test('le résultat est conservé si chaque parcours passe du premier coup', async () => {
  assert.equal(await bilan([vert]), undefined)
  // Les échecs et interruptions du moteur doivent remonter inchangés.
  assert.equal(await bilan([], 'failed'), undefined)
  assert.equal(await bilan([], 'interrupted'), undefined)
})

test('un fichier vide, ignoré, rejoué ou marqué en échec attendu ne valide pas la campagne', async t => {
  t.mock.method(console, 'error', () => {})
  const echecs = [
    [],
    [vert, { ...vert, expectedStatus: 'skipped', results: [] }],
    [vert, { ...vert, results: [{ status: 'skipped' }] }],
    [{ ...vert, results: [{ status: 'failed' }, { status: 'passed' }] }],
    [{ ...vert, expectedStatus: 'failed', results: [{ status: 'failed' }] }],
    [{ ...vert, results: [] }],
  ]
  for (const cas of echecs) assert.deepEqual(await bilan(cas), { status: 'failed' })
})

test('chaque groupe réussi laisse un bilan des seuls parcours validés', async t => {
  const dossier = mkdtempSync(join(tmpdir(), 'gleba-controle-'))
  t.after(() => rmSync(dossier, { recursive: true, force: true }))
  const options = { dossier, groupe: 'champ', moteur: 'webkit' }
  const controle = new Verification(options)
  const cas = { ...vert, id: 'cas', results: [{ status: 'passed', duration: 417, stdout: ['contenu privé'] }] }
  controle.onBegin({}, { allTests: () => [cas] })
  await controle.onEnd({ status: 'failed' })
  assert.deepEqual(readdirSync(dossier), [])
  assert.equal(await controle.onEnd({ status: 'passed' }), undefined)
  assert.deepEqual(JSON.parse(readFileSync(join(dossier, 'champ.json'), 'utf8')), {
    groupe: 'champ', moteur: 'webkit', parcours: [{ id: 'cas', titre: 'essai', dureeMs: 417 }],
  })
  t.mock.method(console, 'error', () => {})
  assert.deepEqual(await controle.onEnd({ status: 'passed' }), { status: 'failed' })
})
