/**
 * Reprise des fertilisations notées avant le 2026-12-31 : la migration est
 * rejouée, telle qu'elle est livrée, sur des tables d'avant posées dans un
 * schéma à part, puis tout est annulé.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import prisma from '@/lib/prisma'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

const ordres = readFileSync('prisma/migrations/20261231100000_intervention_fertilisant/migration.sql', 'utf8')
  .split('\n').filter((ligne) => !ligne.startsWith('--')).join('\n')
  .split(/;\s*(?:\n|$)/).map((ordre) => ordre.trim()).filter(Boolean)

class Annuler extends Error {}

const CATALOGUE = ['Compost maison', "Purin d'ortie", 'Purin d’ortie', 'Cendres', 'CENDRES']
/** [type, intrant noté, fertilisant attendu après la reprise]. */
const SAISIES: [string, string | null, string | null][] = [
  ['fertilisation', 'Compost maison', 'Compost maison'],
  ['fertilisation', '  compost MAISON ', 'Compost maison'],
  ['Fertilisation', 'Compost maison', 'Compost maison'],
  // L'apostrophe tapée désigne sa fiche, pas sa jumelle typographique.
  ['fertilisation', "Purin d'ortie", "Purin d'ortie"],
  ['fertilisation', 'Purin d’ortie', 'Purin d’ortie'],
  // Rien n'est deviné : nom partiel, nom inconnu, deux fiches pour un même nom.
  ['fertilisation', 'Compost', null],
  ['fertilisation', 'Compost du voisin', null],
  ['fertilisation', 'cendres', null],
  ['fertilisation', null, null],
  // Un autre type d'intervention n'épand pas de fertilisant.
  ['paillage', 'Compost maison', null],
]

describe.skipIf(!active)('Migration du lien fertilisation → catalogue, PostgreSQL', () => {
  let apres: { id: number; fertilisant_id: string | null; intrant_nom: string | null }[] = []
  let contrainte = ''

  beforeAll(async () => {
    const schema = `essai_${randomUUID().replace(/-/g, '')}`
    await prisma.$transaction(async (tx) => {
      const jouer = (sql: string, ...valeurs: unknown[]) => tx.$executeRawUnsafe(sql, ...valeurs)
      await jouer(`CREATE SCHEMA ${schema}`)
      await jouer(`SET LOCAL search_path TO ${schema}, public`)
      await jouer(`CREATE TABLE ${schema}.fertilisants (fertilisant TEXT PRIMARY KEY)`)
      await jouer(`CREATE TABLE ${schema}.interventions (id SERIAL PRIMARY KEY, type TEXT NOT NULL, intrant_nom TEXT)`)
      for (const nom of CATALOGUE) await jouer(`INSERT INTO ${schema}.fertilisants VALUES ($1)`, nom)
      for (const [type, intrant] of SAISIES) await jouer(`INSERT INTO ${schema}.interventions (type, intrant_nom) VALUES ($1, $2)`, type, intrant)

      for (const ordre of ordres) await jouer(ordre)
      apres = await tx.$queryRawUnsafe(`SELECT id, fertilisant_id, intrant_nom FROM ${schema}.interventions ORDER BY id`)
      const [regle] = await tx.$queryRawUnsafe<{ definition: string }[]>(
        `SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conname = 'interventions_fertilisant_id_fkey' AND connamespace = '${schema}'::regnamespace`)
      contrainte = regle?.definition ?? ''
      // Le rejeu ne doit rien relier de plus.
      await jouer(ordres[ordres.length - 1])
      const rejoue = await tx.$queryRawUnsafe<typeof apres>(`SELECT id, fertilisant_id, intrant_nom FROM ${schema}.interventions ORDER BY id`)
      expect(rejoue).toEqual(apres)
      throw new Annuler()
    }, { timeout: 30_000 }).catch((e) => { if (!(e instanceof Annuler)) throw e })
  })
  afterAll(() => prisma.$disconnect())

  it('relie une saisie quand son nom désigne une seule fiche, sans tenir compte de la casse ni des espaces', () => {
    expect(apres.map((ligne) => ligne.fertilisant_id)).toEqual(SAISIES.map(([, , attendu]) => attendu))
  })

  it('ne réécrit aucun nom saisi', () => {
    expect(apres.map((ligne) => ligne.intrant_nom)).toEqual(SAISIES.map(([, intrant]) => intrant))
  })

  it('pose une clé étrangère qui efface le lien, pas la saisie, quand la fiche disparaît', () => {
    expect(contrainte).toContain('REFERENCES fertilisants(fertilisant)')
    expect(contrainte).toContain('ON DELETE SET NULL')
  })
})
