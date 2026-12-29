/**
 * Reprise des fournisseurs d'avant le 2026-12-29 : la migration est rejouée,
 * telle qu'elle est livrée, sur des tables d'avant posées dans un schéma à part,
 * puis tout est annulé.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { normalizeReferentielKey } from '@/lib/normalize'
import prisma from '@/lib/prisma'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

const ordres = readFileSync('prisma/migrations/20261229220000_fournisseurs_par_ferme/migration.sql', 'utf8')
  .split('\n').filter((ligne) => !ligne.startsWith('--')).join('\n')
  .split(/;\s*(?:\n|$)/).map((ordre) => ordre.trim()).filter(Boolean)

type Fiche = { id: string; user_id: string | null; actif: boolean; contact: string | null; nom: string; nom_normalise: string }
class Annuler extends Error {}

/** Fiches d'avant : `extra` = colonnes qui la distinguent d'une fiche née d'une dépense. */
const AVANT: { id: string; extra?: Record<string, unknown> }[] = [
  { id: 'Voisin (foin)' }, { id: 'Ferme du Haut', extra: { contact: 'Ferme du Haut' } },
  { id: 'Super U' }, { id: 'Super-U' }, { id: '-' }, { id: '—' },
  { id: 'Gamm Vert' }, { id: 'Essai oublié' }, { id: 'Semencier typé', extra: { type: 'semences' } },
  { id: 'Fiche corrigée', extra: { version: 1 } }, { id: 'Avec téléphone', extra: { telephone: '0100000000' } },
  { id: 'Choisi pour ma variété' }, { id: 'Choisi pour mon aliment' }, { id: 'Cité au catalogue' },
  { id: 'Variété privée sans dépense' }, { id: "Variété d'une autre ferme" }, { id: "Fournil de l'Œuvre" },
]
const DEPENSES: [string, string][] = [
  ['Voisin (foin)', 'a'], ['Voisin (foin)', 'a'], ['Ferme du Haut', 'b'], ['Super U', 'a'], ['Super-U', 'a'], ['-', 'a'], ['—', 'a'],
  ['Gamm Vert', 'a'], ['Gamm Vert', 'b'], ['Semencier typé', 'a'], ['Fiche corrigée', 'a'], ['Avec téléphone', 'a'],
  ['Choisi pour ma variété', 'a'], ['Choisi pour mon aliment', 'b'], ['Cité au catalogue', 'a'], ["Variété d'une autre ferme", 'a'], ["Fournil de l'Œuvre", 'b'],
]
const VARIETES: [string, string | null][] = [['Choisi pour ma variété', 'a'], ['Cité au catalogue', null], ['Variété privée sans dépense', 'a'], ["Variété d'une autre ferme", 'b']]

describe.skipIf(!active)('Migration des fournisseurs par ferme, PostgreSQL', () => {
  let apres = new Map<string, Fiche>()

  beforeAll(async () => {
    const schema = `essai_${randomUUID().replace(/-/g, '')}`
    await prisma.$transaction(async (tx) => {
      const jouer = (sql: string, ...valeurs: unknown[]) => tx.$executeRawUnsafe(sql, ...valeurs)
      await jouer(`CREATE SCHEMA ${schema}`)
      await jouer(`SET LOCAL search_path TO ${schema}, public`)
      await jouer(`CREATE TABLE ${schema}.users (id TEXT PRIMARY KEY)`)
      await jouer(`CREATE TABLE ${schema}.fournisseurs (LIKE public.fournisseurs INCLUDING DEFAULTS)`)
      await jouer(`ALTER TABLE ${schema}.fournisseurs DROP COLUMN nom, DROP COLUMN nom_normalise, DROP COLUMN user_id, ADD PRIMARY KEY (fournisseur)`)
      await jouer(`CREATE TABLE ${schema}.depenses_manuelles (fournisseur_id TEXT, user_id TEXT NOT NULL)`)
      await jouer(`CREATE TABLE ${schema}.varietes (fournisseur TEXT, user_id TEXT)`)
      await jouer(`CREATE TABLE ${schema}.aliments (fournisseur TEXT, owner_user_id TEXT)`)
      await jouer(`INSERT INTO ${schema}.users VALUES ('a'), ('b')`)
      for (const { id, extra = {} } of AVANT) {
        const colonnes = ['fournisseur', ...Object.keys(extra)]
        await jouer(`INSERT INTO ${schema}.fournisseurs (${colonnes.join(', ')}) VALUES (${colonnes.map((_, i) => `$${i + 1}`).join(', ')})`, id, ...Object.values(extra))
      }
      for (const [f, u] of DEPENSES) await jouer(`INSERT INTO ${schema}.depenses_manuelles VALUES ($1, $2)`, f, u)
      for (const [f, u] of VARIETES) await jouer(`INSERT INTO ${schema}.varietes VALUES ($1, $2)`, f, u)
      await jouer(`INSERT INTO ${schema}.aliments VALUES ('Choisi pour mon aliment', 'b'), (NULL, NULL)`)

      for (const ordre of ordres) await jouer(ordre)
      const fiches = await tx.$queryRawUnsafe<Fiche[]>(`SELECT fournisseur AS id, user_id, actif, contact, nom, nom_normalise FROM ${schema}.fournisseurs`)
      apres = new Map(fiches.map((f) => [f.id, f]))
      throw new Annuler()
    }, { timeout: 30_000 }).catch((e) => { if (!(e instanceof Annuler)) throw e })
  })
  afterAll(() => prisma.$disconnect())

  const aQui = (id: string) => apres.get(id)?.user_id

  it('ne perd aucune fiche, garde les identifiants et reprend le nom', () => {
    expect([...apres.keys()].sort()).toEqual(AVANT.map((f) => f.id).sort())
    for (const f of apres.values()) expect(f.nom).toBe(f.id)
  })

  it("rend à sa ferme la fiche née de ses seules dépenses, même choisie ensuite pour sa variété ou son aliment", () => {
    expect(['Voisin (foin)', 'Super U', 'Super-U', '-', '—', 'Choisi pour ma variété'].map(aQui)).toEqual(Array(6).fill('a'))
    expect(['Ferme du Haut', 'Choisi pour mon aliment', "Fournil de l'Œuvre"].map(aQui)).toEqual(['b', 'b', 'b'])
    // Le contact recopié du nom par la reprise de mai disparaît.
    expect(apres.get('Ferme du Haut')?.contact).toBeNull()
  })

  it('laisse au catalogue ce qui sert à plusieurs fermes, au catalogue, ou porte une saisie', () => {
    for (const id of ['Gamm Vert', 'Semencier typé', 'Fiche corrigée', 'Avec téléphone', 'Cité au catalogue', 'Variété privée sans dépense', "Variété d'une autre ferme"]) {
      expect(apres.get(id), id).toMatchObject({ user_id: null, actif: true })
    }
  })

  it('désactive seulement la fiche citée par rien', () => {
    expect([...apres.values()].filter((f) => !f.actif).map((f) => f.id)).toEqual(['Essai oublié'])
  })

  it("distingue deux graphies du même nom, et calcule la même clé que l'application", () => {
    const cles = [...apres.values()].filter((f) => f.user_id).map((f) => `${f.user_id} ${f.nom_normalise}`)
    expect(new Set(cles).size).toBe(cles.length)
    for (const f of apres.values()) expect(f.nom_normalise.replace(/ #\d+$/, ''), f.id).toBe(normalizeReferentielKey(f.nom))
  })
})
