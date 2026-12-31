/**
 * Repères de fumure des espèces : la migration est rejouée, telle qu'elle est
 * livrée, sur une table d'avant posée dans un schéma à part, puis tout est
 * annulé. Ses valeurs sont aussi comparées à la table du jeu de départ.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { REPERES_ESPECES } from '@/lib/fertilisation/reperes-especes'
import prisma from '@/lib/prisma'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

const sql = readFileSync('prisma/migrations/20261231120000_besoins_especes/migration.sql', 'utf8')
const ordres = sql.split('\n').filter((ligne) => !ligne.trimStart().startsWith('--')).join('\n')
  .split(/;\s*(?:\n|$)/).map((ordre) => ordre.trim()).filter(Boolean)

type Ligne = { id: string; user_id: string | null; n: number | null; p2o5: number | null; k2o: number | null; rendement: number | null; note_n: number | null; note_p: number | null; note_k: number | null }
class Annuler extends Error {}

/** [clé, type, propriétaire, notes N/P/K de 1 à 5] */
const AVANT: [string, string, string | null, (number | null)[]][] = [
  ['Tomate', 'legume', null, [4, 4, 5]],
  ['Crosne', 'legume', null, [null, null, null]],
  ['Moutarde', 'engrais_vert', null, [2, 2, 2]],
  ['Cassissier', 'petit_fruit', null, [40, 15, 50]],
  ['Kiwi', 'liane', null, [3, 2, 4]],
  // Espèce d'une ferme : la migration ne la touche pas, même si elle s'appelle comme une espèce du catalogue.
  ['cmferme0000000000000tomate', 'legume', 'a', [5, 5, 5]],
  ['cmferme00000000000moutarde', 'engrais_vert', 'a', [1, 1, 1]],
]

describe('repères de fumure : migration et jeu de départ', () => {
  it('portent les mêmes valeurs, espèce par espèce', () => {
    const lignes = [...sql.matchAll(/^\s+\('((?:[^']|'')+)', ([\d.]+), ([\d.]+), ([\d.]+), ([\d.]+)\),?$/gm)]
      .map((m) => [m[1].replace(/''/g, "'"), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])])
    expect(lignes).toEqual(REPERES_ESPECES.map((r) => [...r]))
    expect(lignes).toHaveLength(79)
  })

  it('restent des ordres de grandeur plausibles : ni négatifs, ni démesurés, rendement de référence positif', () => {
    for (const [espece, n, p2o5, k2o, rendement] of REPERES_ESPECES) {
      expect(n, espece).toBeGreaterThanOrEqual(0)
      expect(n, espece).toBeLessThanOrEqual(300)
      expect(p2o5, espece).toBeLessThanOrEqual(150)
      expect(k2o, espece).toBeLessThanOrEqual(500)
      expect(rendement, espece).toBeGreaterThan(0)
    }
    expect(new Set(REPERES_ESPECES.map(([espece]) => espece)).size).toBe(REPERES_ESPECES.length)
  })
})

describe.skipIf(!active)('Migration des repères de fumure, PostgreSQL', () => {
  let apres = new Map<string, Ligne>()
  let rejouee = new Map<string, Ligne>()

  beforeAll(async () => {
    const schema = `essai_${randomUUID().replace(/-/g, '')}`
    await prisma.$transaction(async (tx) => {
      const jouer = (ordre: string, ...valeurs: unknown[]) => tx.$executeRawUnsafe(ordre, ...valeurs)
      const lire = async () => new Map((await tx.$queryRawUnsafe<Ligne[]>(
        `SELECT espece AS id, user_id, besoin_n_kg_ha AS n, besoin_p2o5_kg_ha AS p2o5, besoin_k2o_kg_ha AS k2o, besoin_rendement_ref AS rendement, besoin_n AS note_n, besoin_p AS note_p, besoin_k AS note_k FROM ${schema}.especes`)).map((l) => [l.id, l]))
      await jouer(`CREATE SCHEMA ${schema}`)
      await jouer(`SET LOCAL search_path TO ${schema}, public`)
      await jouer(`CREATE TABLE ${schema}.especes (LIKE public.especes INCLUDING DEFAULTS)`)
      await jouer(`ALTER TABLE ${schema}.especes DROP COLUMN besoin_n_kg_ha, DROP COLUMN besoin_p2o5_kg_ha, DROP COLUMN besoin_k2o_kg_ha, DROP COLUMN besoin_rendement_ref`)
      for (const [id, type, proprietaire, [n, p, k]] of AVANT) {
        await jouer(`INSERT INTO ${schema}.especes (espece, type, user_id, besoin_n, besoin_p, besoin_k) VALUES ($1, $2, $3, $4, $5, $6)`, id, type, proprietaire, n, p, k)
      }
      for (const ordre of ordres) await jouer(ordre)
      apres = await lire()

      // Rejouée après une correction de l'équipe (hors de l'ALTER, déjà fait) : la valeur corrigée reste.
      await jouer(`UPDATE ${schema}.especes SET besoin_n_kg_ha = 95 WHERE espece = 'Tomate'`)
      for (const ordre of ordres.filter((o) => !o.startsWith('ALTER'))) await jouer(ordre)
      rejouee = await lire()
      throw new Annuler()
    }, { timeout: 30_000 }).catch((e) => { if (!(e instanceof Annuler)) throw e })
  })
  afterAll(() => prisma.$disconnect())

  it('pose les repères sur les espèces du catalogue, et laisse inconnue celle qui n’en a pas', () => {
    expect(apres.get('Tomate')).toMatchObject({ n: 110, p2o5: 30, k2o: 160, rendement: 5, note_n: 4, note_p: 4, note_k: 5 })
    expect(apres.get('Crosne')).toMatchObject({ n: null, p2o5: null, k2o: null, rendement: null })
  })

  it('donne un besoin nul aux engrais verts : zéro, pas « inconnu »', () => {
    expect(apres.get('Moutarde')).toMatchObject({ n: 0, p2o5: 0, k2o: 0, rendement: null })
  })

  it('ne touche à aucune espèce d’une ferme', () => {
    expect(apres.get('cmferme0000000000000tomate')).toMatchObject({ n: null, p2o5: null, k2o: null, note_n: 5 })
    expect(apres.get('cmferme00000000000moutarde')).toMatchObject({ n: null, p2o5: null, k2o: null })
  })

  it('remet sur l’échelle de 1 à 5 les notes où des kilos avaient été saisis, sans toucher une note juste', () => {
    expect(apres.get('Cassissier')).toMatchObject({ note_n: 3, note_p: 2, note_k: 3 })
    expect(apres.get('Kiwi')).toMatchObject({ note_n: 3, note_p: 2, note_k: 4 })
  })

  it('rejouée, ne réécrit pas une valeur corrigée entre-temps', () => {
    expect(rejouee.get('Tomate')).toMatchObject({ n: 95, p2o5: 30, k2o: 160 })
    expect(rejouee.get('Moutarde')).toMatchObject({ n: 0 })
  })
})
