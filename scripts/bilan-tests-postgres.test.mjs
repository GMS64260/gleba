import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bilanPostgres } from './bilan-tests-postgres.mjs'

const nom = 'src/lib/verger/stock.integration.test.ts'
const controle = (status = 'passed', title = 'vente', suite = 'verger') => ({
  fullName: suite + ' ' + title, title, status,
})
const rapport = (cas, name = nom) => ({ success: true, testResults: [{ name, assertionResults: cas }] })
const ignore = controle('skipped')

test('une réussite sur une autre base doit viser le même fichier et le même scénario', () => {
  const commun = rapport([controle('passed', 'achat'), ignore])
  assert.deepEqual(bilanPostgres(commun, { verger: rapport([controle()]) }, true),
    { commun: 1, repris: 1, horsSchema: 0 })
  for (const dedies of [
    {},
    { autre: rapport([controle()], 'src/lib/autre/stock.integration.test.ts') },
    { verger: rapport([controle('passed', 'achat')]) },
    { verger: rapport([controle('passed', 'vente', 'pommes')]) },
  ]) assert.throws(() => bilanPostgres(commun, dedies, true), /sans résultat valide.*\n.*verger vente/)
})

test('deux cas paramétrés homonymes exigent deux réussites dans le même passage', () => {
  const commun = rapport([ignore, ignore])
  const partiel = rapport([controle()])
  assert.throws(() => bilanPostgres(commun, { un: partiel, deux: partiel }, true), /sans résultat valide/)
  assert.equal(bilanPostgres(commun, { verger: rapport([controle(), controle()]) }, true).repris, 2)
})

test('aucun rapport vide ou échoué, test sans nom ou résultat dédié ignoré ne passe', () => {
  for (const invalide of [undefined, { success: false }, { success: true, testResults: [] }, rapport([]), rapport([{}])]) {
    assert.throws(() => bilanPostgres(invalide, {}, true))
    assert.throws(() => bilanPostgres(rapport([controle()]), { vide: invalide }, true))
  }
  assert.throws(() => bilanPostgres(rapport([ignore]), { stock: rapport([ignore]) }, true), /non réussi/)
  assert.throws(() => bilanPostgres(rapport([controle('failed')]), { stock: rapport([controle()]) }, true), /sans résultat valide/)
})

test('les deux changements de TVA ne sont dispensés que sur le schéma public, une fois chacun', () => {
  const fichier = 'src/app/api/elevage/reservations/route.integration.test.ts'
  const bascule = (avant, apres) => controle('skipped',
    `vendue en ${avant}, annulée en ${apres} : l’annulation reprend le régime de la vente (revue du 2026-12-27)`)
  const a = bascule('reel-normal', 'franchise-293b')
  const b = bascule('franchise-293b', 'reel-normal')
  assert.equal(bilanPostgres(rapport([a, b], fichier), {}, false).horsSchema, 2)
  assert.throws(() => bilanPostgres(rapport([a], fichier), {}, true), /sans résultat valide/)
  for (const r of [rapport([a]), rapport([a, a], fichier), rapport([a, ignore], fichier)]) {
    assert.throws(() => bilanPostgres(r, {}, false), /sans résultat valide/)
  }
})
