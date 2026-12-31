import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { groupesParcours, verifierBanc, verifierProjet } from './garde.mjs'

const id = 'a'.repeat(16)
const local = 'http://127.0.0.1:31425'
const base = `postgresql://postgres:${'b'.repeat(48)}@127.0.0.1:31426/gleba_parcours_qa_${id}?connection_limit=5`
const env = { GLEBA_PARCOURS_ID: id, GLEBA_PARCOURS_URL: local, DATABASE_URL: base }

test('le navigateur et la base tournent sur leurs ports locaux de test', () => {
  assert.equal(verifierBanc(env).origin, local)
  for (const url of ['https://example.invalid', local + '/login', local + '@example.invalid', '', 'http://127.0.0.1:0', 'http://127.0.0.1:31426']) {
    assert.throws(() => verifierBanc({ ...env, GLEBA_PARCOURS_URL: url }))
  }
})

test('le lanceur refuse une base étrangère, un autre essai ou une surcharge de connexion', () => {
  assert.throws(() => verifierBanc({}))
  assert.throws(() => verifierBanc({ ...env, GLEBA_PARCOURS_ID: 'c'.repeat(16) }))
  for (const url of [
    base.replace('127.0.0.1', 'example.invalid'),
    base.replace('gleba_parcours_qa_' + id, 'gleba'),
    base.replace(':31426', ''),
    base + '&host=example.invalid',
    base + '#fragment',
    base.replace('postgresql:', 'https:'),
  ]) {
    assert.throws(() => verifierBanc({ ...env, DATABASE_URL: url }))
  }
})

test('un fichier local de configuration empêche le démarrage avant tout accès', t => {
  const projet = mkdtempSync(join(tmpdir(), 'gleba-test-garde-'))
  t.after(() => rmSync(projet, { recursive: true, force: true }))
  mkdirSync(join(projet, 'prisma'))
  mkdirSync(join(projet, 'node_modules/.prisma/client'), { recursive: true })
  writeFileSync(join(projet, 'node_modules/.prisma/client/index.js'), '')
  writeFileSync(join(projet, '.env.example'), '')
  verifierProjet(projet)
  for (const nom of ['.env', '.env.local', '.env.production', 'prisma/.env']) {
    writeFileSync(join(projet, nom), '')
    assert.throws(() => verifierProjet(projet), /sans fichier \.env/)
    rmSync(join(projet, nom))
  }
})

test('chaque groupe est joué sans dépendre de l’ordre du disque', () => {
  assert.deepEqual(groupesParcours(['setup.ts', 'verger.spec.ts', 'campagne-2.spec.ts']), ['campagne-2', 'verger'])
  assert.throws(() => groupesParcours([]), /Aucun parcours/)
  for (const nom of ['manuel.spec.ts', 'tous.spec.ts', 'marche local.spec.ts']) {
    assert.throws(() => groupesParcours(['rapide.spec.ts', nom]), /Nom de parcours/)
  }
})
