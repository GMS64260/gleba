/**
 * Un contrôle différé de la base parle à la validation de la transaction, là où Prisma 5
 * tait son erreur : l'écran disait « enregistré » alors que tout était annulé (2026-12-28).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import prisma from '@/lib/prisma'
import { estBaseTestJetable } from './helpers/base-test-jetable'

const url = process.env.DATABASE_URL
const base = url && estBaseTestJetable(url, process.env.TEST_DATABASE_URL) ? new URL(url) : null
const BASE_JETABLE = base?.pathname === '/gleba_tests' && ['localhost', '127.0.0.1'].includes(base.hostname)

describe.skipIf(!BASE_JETABLE)('transactions interactives : un refus différé se voit', () => {
  const retirer = async () => {
    await prisma.$executeRaw`DROP TABLE IF EXISTS essai_refus_au_commit`
    await prisma.$executeRaw`DROP FUNCTION IF EXISTS essai_refus_au_commit()`
  }
  beforeAll(async () => {
    await retirer()
    await prisma.$executeRaw`CREATE TABLE essai_refus_au_commit (n INTEGER UNIQUE DEFERRABLE INITIALLY DEFERRED)`
    // Au plus deux lignes, comptées une fois la transaction finie.
    await prisma.$executeRaw`CREATE FUNCTION essai_refus_au_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (SELECT count(*) FROM essai_refus_au_commit) > 2 THEN RAISE EXCEPTION 'TROP_DE_LIGNES'; END IF; RETURN NULL; END $$`
    await prisma.$executeRaw`CREATE CONSTRAINT TRIGGER au_plus_deux AFTER INSERT ON essai_refus_au_commit DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION essai_refus_au_commit()`
  })
  afterAll(async () => { await retirer(); await prisma.$disconnect() })
  beforeEach(async () => { await prisma.$executeRaw`DELETE FROM essai_refus_au_commit` })
  const lignes = () => prisma.$queryRaw<{ n: number }[]>`SELECT n FROM essai_refus_au_commit ORDER BY n`

  it('un contrôle écrit dans la base fait échouer la transaction, au lieu de rendre un succès', async () => {
    await expect(prisma.$transaction(async (tx) => {
      await tx.$executeRaw`INSERT INTO essai_refus_au_commit VALUES (1), (2), (3)`
      return 'enregistré'
    })).rejects.toThrow(/TROP_DE_LIGNES/)
    expect(await lignes()).toEqual([])
  })

  it('un dépassement passager, corrigé avant la fin, reste permis', async () => {
    expect(await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`INSERT INTO essai_refus_au_commit VALUES (1), (2), (3)`
      await tx.$executeRaw`DELETE FROM essai_refus_au_commit WHERE n > 1`
      return 'enregistré'
    })).toBe('enregistré')
    expect(await lignes()).toEqual([{ n: 1 }])
  })

  it('un doublon garde le code que les routes connaissent', async () => {
    await prisma.$executeRaw`INSERT INTO essai_refus_au_commit VALUES (1)`
    await expect(prisma.$transaction(async (tx) => { await tx.$executeRaw`INSERT INTO essai_refus_au_commit VALUES (1)` })).rejects.toMatchObject({ code: 'P2002' })
    expect(await lignes()).toEqual([{ n: 1 }])
  })

  it('un échec rattrapé dans la transaction rend toujours la réponse choisie, sans rien écrire', async () => {
    await prisma.$executeRaw`INSERT INTO essai_refus_au_commit VALUES (1)`
    expect(await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`INSERT INTO essai_refus_au_commit VALUES (9)`
      try { await tx.$executeRaw`SELECT 1 / 0` } catch { return 'refusé' }
      return 'enregistré'
    })).toBe('refusé')
    expect(await lignes()).toEqual([{ n: 1 }])
  })

  it('une liste de requêtes et les options passent comme avant', async () => {
    await expect(prisma.$transaction([prisma.$executeRaw`INSERT INTO essai_refus_au_commit VALUES (4), (5), (6)`])).rejects.toThrow(/TROP_DE_LIGNES/)
    expect(await lignes()).toEqual([])
    expect(await prisma.$transaction(async (tx) => (await tx.$queryRaw<{ niveau: string }[]>`SELECT current_setting('transaction_isolation') AS niveau`)[0].niveau, { isolationLevel: 'RepeatableRead' })).toBe('repeatable read')
  })
})
