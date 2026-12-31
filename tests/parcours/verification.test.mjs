import assert from 'node:assert/strict'
import test from 'node:test'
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
