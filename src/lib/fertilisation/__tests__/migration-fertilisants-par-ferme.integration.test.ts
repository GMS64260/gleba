/**
 * Reprise des fertilisants d'avant le 2026-12-31 : la migration est rejouée,
 * telle qu'elle est livrée, sur des tables d'avant posées dans un schéma à part,
 * puis tout est annulé. La base de test, née des migrations seules, dit aussi
 * ce que reçoit une instance neuve.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { IDS_NATURES } from '@/lib/fertilisation/natures'
import { normalizeReferentielKey } from '@/lib/normalize'
import prisma from '@/lib/prisma'
import { sansChamps } from '@/lib/sans-champs'
import { fertilisants as catalogueDeDepart } from '../../../../prisma/seed-data'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

const ordres = readFileSync('prisma/migrations/20261231110000_fertilisants_par_ferme/migration.sql', 'utf8')
  .split('\n').filter((ligne) => !ligne.trimStart().startsWith('--')).join('\n')
  .split(/;\s*(?:\n|$)/).map((ordre) => ordre.trim()).filter(Boolean)

type Fiche = {
  id: string; nom: string; nom_normalise: string; user_id: string | null; actif: boolean; type: string | null
  n: number | null; p: number | null; k: number | null; densite: number | null; n_disponible_pct: number | null
  prix: number | null; stock: number | null; ca: number | null; description: string | null
}
class Annuler extends Error {}

/** Fiches d'avant : la table commune, son nom pour clé, ses anciennes natures et teneurs. */
const AVANT: { id: string; extra?: Record<string, unknown> }[] = [
  { id: 'Compost maison', extra: { type: 'Organique', n: 1.5, p: 0.8, k: 1.2, description: 'Compost de déchets verts et cuisine', prix: 0.05, stock: 100, ca: 2 } },
  { id: "Purin d'ortie", extra: { type: 'Organique', n: 2, p: 0.5, k: 3 } },
  { id: 'Purin d’ortie', extra: { type: 'liquide', n: 2 } },
  { id: 'Cendre de bois', extra: { type: 'Minéral', k: 8 } },
  { id: 'Cendres de bois', extra: { type: 'Minéral', p: 2, k: 8, ca: 25 } },
  { id: 'Sang séché', extra: { type: 'Organique', n: 12, p: 1, k: 0 } },
  { id: 'Lombricompost', extra: { description: 'Note de la ferme pilote' } },
  { id: 'BRF', extra: { type: 'Organique', n: 0.5 } },
  { id: 'Fiente de poules séchées', extra: { type: 'Organique', n: 4 } },
  { id: 'Crottin d’ânes', extra: { n: 0.7 } },
  // Inconnues du catalogue livré : elles restent telles quelles.
  { id: 'Engrais du voisin', extra: { type: 'Organique', n: 3, p: 2, k: 1 } },
  { id: 'COMPOST MAISON', extra: { n: 9 } },
]
/** Fertilisations du journal : [type, nom noté, lien déjà posé]. */
const SAISIES: [string, string | null, string | null][] = [
  ['fertilisation', 'Sang  SÉCHÉ', null],
  ['Fertilisation', 'purin d’ortie', null],
  ['fertilisation', 'compost maison', null],
  ['arrosage', 'Sang séché', null],
  ['fertilisation', 'Cendre de bois', 'Cendre de bois'],
  ['fertilisation', 'Poudre inconnue', null],
  ['fertilisation', null, null],
  // Notées sous l'ANCIENNE clé de fiches renommées depuis, sans accent ou avec l'apostrophe droite.
  ['fertilisation', 'Fiente de poules sechees', null],
  ['fertilisation', "crottin d'ânes", null],
  // Et sous leur nouveau nom.
  ['fertilisation', 'fientes de poules séchées', null],
]

describe.skipIf(!active)('Migration des fertilisants par ferme, PostgreSQL', () => {
  let apres = new Map<string, Fiche>()
  let liens: (string | null)[] = []
  let index = ''

  beforeAll(async () => {
    const schema = `essai_${randomUUID().replace(/-/g, '')}`
    await prisma.$transaction(async (tx) => {
      const jouer = (sql: string, ...valeurs: unknown[]) => tx.$executeRawUnsafe(sql, ...valeurs)
      await jouer(`CREATE SCHEMA ${schema}`)
      await jouer(`SET LOCAL search_path TO ${schema}, public`)
      await jouer(`CREATE TABLE ${schema}.users (id TEXT PRIMARY KEY)`)
      await jouer(`CREATE TABLE ${schema}.fertilisants (LIKE public.fertilisants INCLUDING DEFAULTS)`)
      await jouer(`ALTER TABLE ${schema}.fertilisants DROP COLUMN nom, DROP COLUMN nom_normalise, DROP COLUMN user_id, DROP COLUMN n_disponible_pct, DROP COLUMN actif, ADD PRIMARY KEY (fertilisant)`)
      await jouer(`CREATE TABLE ${schema}.interventions (id SERIAL PRIMARY KEY, type TEXT NOT NULL, intrant_nom TEXT, fertilisant_id TEXT)`)
      for (const { id, extra = {} } of AVANT) {
        const colonnes = ['fertilisant', ...Object.keys(extra)]
        await jouer(`INSERT INTO ${schema}.fertilisants (${colonnes.join(', ')}) VALUES (${colonnes.map((_, i) => `$${i + 1}`).join(', ')})`, id, ...Object.values(extra))
      }
      for (const saisie of SAISIES) await jouer(`INSERT INTO ${schema}.interventions (type, intrant_nom, fertilisant_id) VALUES ($1, $2, $3)`, ...saisie)

      for (const ordre of ordres) await jouer(ordre)

      const fiches = await tx.$queryRawUnsafe<Fiche[]>(
        `SELECT fertilisant AS id, nom, nom_normalise, user_id, actif, type, n, p, k, densite, n_disponible_pct, prix, stock, ca, description FROM ${schema}.fertilisants`)
      apres = new Map(fiches.map((f) => [f.id, f]))
      liens = (await tx.$queryRawUnsafe<{ fertilisant_id: string | null }[]>(`SELECT fertilisant_id FROM ${schema}.interventions ORDER BY id`)).map((l) => l.fertilisant_id)
      index = (await tx.$queryRawUnsafe<{ indexdef: string }[]>(
        `SELECT indexdef FROM pg_indexes WHERE schemaname = $1 AND indexname = 'fertilisants_user_nomnorm_key'`, schema))[0]?.indexdef ?? ''
      throw new Annuler()
    }, { timeout: 30_000 }).catch((e) => { if (!(e instanceof Annuler)) throw e })
  })
  afterAll(() => prisma.$disconnect())

  it('ne perd aucune fiche et garde leurs clés : apports, stocks et interventions ne sont pas réécrits', () => {
    for (const { id } of AVANT) expect(apres.has(id), id).toBe(true)
    for (const f of apres.values()) expect(f.user_id, f.id).toBeNull()
  })

  it('corrige les fiches du catalogue : nature, teneurs sur produit brut, densité, azote disponible', () => {
    expect(apres.get('Compost maison')).toMatchObject({
      nom: 'Compost maison', type: 'amendement_organique', n: 0.8, p: 0.4, k: 0.8, densite: 0.6, n_disponible_pct: 10, actif: true,
      // Ce que la ferme pilote avait noté à côté n'est pas touché.
      prix: 0.05, stock: 100, ca: 2,
    })
    // Les purins portaient des grammes par litre lus comme des pour cent.
    expect(apres.get("Purin d'ortie")).toMatchObject({ nom: 'Purin d’ortie', type: 'liquide', n: 0.08, p: 0.02, k: 0.15, densite: 1, n_disponible_pct: 60 })
    expect(apres.get('BRF')).toMatchObject({ nom: 'BRF (bois raméal fragmenté)', type: 'paillage', n_disponible_pct: 0 })
    // Une description du catalogue remplace l'ancienne ; sans description livrée, celle d'avant reste.
    expect(apres.get('Compost maison')?.description).toBe('Compost de jardin mûr')
    expect(apres.get('Lombricompost')?.description).toBe('Note de la ferme pilote')
  })

  it('sort les doublons des listes sans les effacer, et ne les crée pas là où ils manquaient', () => {
    expect(apres.get('Cendre de bois')).toMatchObject({ actif: false, nom: 'Cendres de bois' })
    expect(apres.get('Purin d’ortie')).toMatchObject({ actif: false })
    expect(apres.get('Cendres de bois')).toMatchObject({ actif: true, ca: 25, k: 6 })
    expect(apres.has('Farine de sang')).toBe(false)
    expect(apres.get('Sang séché')).toMatchObject({ actif: true, n_disponible_pct: 85 })
  })

  it("laisse telle quelle une fiche que le catalogue livré ne connaît pas", () => {
    expect(apres.get('Engrais du voisin')).toMatchObject({ nom: 'Engrais du voisin', type: 'Organique', n: 3, p: 2, k: 1, actif: true, n_disponible_pct: null })
  })

  it('ajoute les fiches nouvelles du catalogue', () => {
    for (const id of ['Farine de plumes', 'Bouchons de luzerne', 'Sulfate de potasse', 'Compost de déchets verts mûr', 'Vinasse de betterave']) {
      expect(apres.get(id), id).toMatchObject({ actif: true, user_id: null })
    }
  })

  it("calcule la même clé de comparaison que l'application, et ne range les fiches livrées que sous les six natures", () => {
    for (const f of apres.values()) expect(f.nom_normalise, f.id).toBe(normalizeReferentielKey(f.nom))
    const livrees = [...apres.values()].filter((f) => !['Engrais du voisin', 'COMPOST MAISON'].includes(f.id))
    for (const f of livrees) expect(IDS_NATURES as readonly string[], f.id).toContain(f.type)
  })

  it('relie une fertilisation notée à la main à sa fiche, quand un seul nom du catalogue lui correspond', () => {
    expect(liens).toEqual([
      'Sang séché',        // casse, accents et espaces ignorés
      "Purin d'ortie",     // apostrophe typographique : la fiche encore proposée, pas son doublon
      null,                // « compost maison » : deux fiches actives portent ce nom, on ne choisit pas
      null,                // un arrosage n'épand rien
      'Cendre de bois',    // lien déjà posé : pas réécrit
      null,                // produit inconnu du catalogue
      null,                // rien de noté
      'Fiente de poules séchées', // ancienne clé, sans accent
      'Crottin d’ânes',           // ancienne clé, apostrophe droite
      'Fiente de poules séchées', // nouveau nom affiché
    ])
  })

  it("pose l'unicité du nom par ferme, et pas sur le catalogue", () => {
    expect(index).toContain('UNIQUE INDEX')
    expect(index).toContain('(user_id, nom_normalise)')
    expect(index).toContain('WHERE (user_id IS NOT NULL)')
  })

  it("donne à une instance neuve le catalogue du jeu de départ, sans les doublons d'avant", async () => {
    const enBase = await prisma.fertilisant.findMany({
      where: { userId: null, id: { in: catalogueDeDepart.map((f) => f.id) } },
      select: { id: true, nom: true, nomNormalise: true, type: true, n: true, p: true, k: true, densite: true, nDisponiblePct: true, description: true, actif: true },
    })
    const parCle = new Map(enBase.map((f) => [f.id, f]))
    expect(catalogueDeDepart).toHaveLength(37)
    for (const ligne of catalogueDeDepart) {
      // `ca` (calcium) n'est pas posé par la migration : il ne se compare pas.
      const fiche = sansChamps(ligne, 'ca')
      expect(parCle.get(fiche.id), fiche.id).toEqual({ ...fiche, nomNormalise: normalizeReferentielKey(fiche.nom), actif: true })
    }
    expect(await prisma.fertilisant.count({ where: { id: { in: ['Cendre de bois', 'Farine de sang', 'Purin d’ortie'] } } })).toBe(0)
  })
})
