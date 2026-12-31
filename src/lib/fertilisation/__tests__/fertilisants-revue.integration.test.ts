/**
 * Défauts relevés par la contre-revue du lot « fertilisants par ferme »
 * (2026-12-31), sur PostgreSQL jetable : chaque essai rejoue le scénario du
 * relecteur et attend le comportement corrigé. Seule l'identité de session est
 * simulée.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, describe, expect, it, vi } from 'vitest'

const session = vi.hoisted(() => ({ userId: '', role: 'USER' }))
vi.mock('@/lib/auth-utils', async (original) => {
  const rendre = async () => ({
    error: null,
    session: { user: { id: session.userId, acteurId: session.userId, role: session.role, peutEcrireExploitation: true, estProprietaireExploitation: true } },
  })
  return { ...(await original<object>()), requireAuthApi: rendre }
})

import { PATCH, POST } from '@/app/api/stocks/fertilisants/route'
import { GET as exporter } from '@/app/api/export/route'
import { POST as importerFichier } from '@/app/api/import/route'
import { exportAccount, importAccount } from '@/lib/account-transfer'
import { nomEtCleReferentiel } from '@/lib/normalize'
import prisma from '@/lib/prisma'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const marque = randomUUID().slice(0, 8)
const comptes: string[] = []

async function membre() {
  const id = randomUUID()
  comptes.push(id)
  await prisma.user.create({ data: { id, email: `${id}@example.invalid`, name: 'Membre fictif' } })
  return id
}
const entrer = (userId: string, role = 'USER') => { session.userId = userId; session.role = role }
const requete = (chemin: string, method = 'GET', corps?: unknown) => new NextRequest(`http://localhost${chemin}`, {
  method, ...(corps === undefined ? {} : { body: JSON.stringify(corps), headers: { 'content-type': 'application/json' } }),
})
const F = '/api/stocks/fertilisants'
const lire = async (r: Response) => ({ statut: r.status, corps: await r.json() })
const importer = async (fichier: unknown) => {
  const form = new FormData()
  form.set('file', new File([JSON.stringify(fichier)], 'export.json', { type: 'application/json' }))
  return lire(await importerFichier(new NextRequest('http://localhost/api/import', { method: 'POST', body: form })))
}
const jour = (iso: string) => new Date(`${iso}T10:00:00.000Z`)
const champs = { nom: true, type: true, n: true, p: true, k: true, densite: true, userId: true, actif: true } as const

/** Une ferme avec une fiche à elle, citée par une ligne importée (clé RESTRICT). */
async function fermeAvecFiche(nom: string) {
  const id = await membre()
  const planche = await prisma.planche.create({ data: { userId: id, nom: 'Nord 1', largeur: 1, longueur: 10 } })
  const fiche = await prisma.fertilisant.create({ data: { userId: id, ...nomEtCleReferentiel(nom), n: 1 } })
  await prisma.fertilisation.create({ data: { userId: id, plancheId: planche.id, fertilisantId: fiche.id, date: jour('2026-02-01'), quantite: 12 } })
  return { id, planche, fiche }
}
/** Fiche du catalogue corrigée par la migration, et la même telle qu'un fichier d'avant le lot la porte : sans nom. */
async function purinCorrige(id: string) {
  await prisma.fertilisant.create({ data: { id, ...nomEtCleReferentiel(`Purin corrigé ${id}`), type: 'liquide', n: 0.08, p: 0.02, k: 0.15, densite: 1, nDisponiblePct: 60 } })
  return { id, type: 'Organique', n: 2, p: 0.5, k: 3, ca: null, mg: null, s: null, densite: null, prix: null, stock: null, dateStock: null, description: 'Stimulant' }
}

describe.skipIf(!active)('Fertilisants par ferme : défauts de la contre-revue, PostgreSQL', () => {
  afterAll(async () => {
    try {
      await prisma.fertilisation.deleteMany({ where: { userId: { in: comptes } } })
      await prisma.user.deleteMany({ where: { id: { in: comptes } } })
      await prisma.fertilisant.deleteMany({ where: { OR: [{ nom: { contains: marque } }, { id: { contains: marque } }] } })
    } finally { await prisma.$disconnect() }
  })

  it('un administrateur qui restaure une sauvegarde d’avant le lot ne défait pas le catalogue corrigé', async () => {
    const id = `Purin restauré ${marque}`
    const ancienne = await purinCorrige(id)
    const inconnue = `Engrais d’avant ${marque}`
    const admin = await membre()
    const sauvegarde = await exportAccount(admin)
    sauvegarde.data = { Fertilisant: [ancienne, { id: 'Farine de sang', type: 'Organique', n: 12 }, { id: inconnue, type: 'Organique', n: 3 }] }
    try {
      await importAccount(admin, JSON.parse(JSON.stringify(sauvegarde)), { isAdmin: true })
      // La fiche présente garde le nom et les teneurs remis d'aplomb.
      expect(await prisma.fertilisant.findUnique({ where: { id }, select: champs })).toMatchObject({
        nom: `Purin corrigé ${id}`, type: 'liquide', n: 0.08, p: 0.02, k: 0.15, densite: 1, userId: null, actif: true,
      })
      // Un doublon historique absent revient retiré des listes ; une fiche inconnue du catalogue revient telle quelle.
      expect(await prisma.fertilisant.findUnique({ where: { id: 'Farine de sang' }, select: champs })).toMatchObject({ actif: false, userId: null })
      expect(await prisma.fertilisant.findUnique({ where: { id: inconnue }, select: champs })).toMatchObject({ nom: inconnue, n: 3, actif: true, userId: null })
    } finally {
      await prisma.fertilisant.deleteMany({ where: { id: 'Farine de sang' } })
    }
  })

  it('de même par l’import JSON : la fiche d’un fichier d’avant le lot ne réécrit pas celle du catalogue', async () => {
    const id = `Purin importé ${marque}`
    const ancienne = await purinCorrige(id)
    entrer(await membre(), 'ADMIN')
    const r = await importer({ version: '1.0', fertilisants: [ancienne, { id: `Sac d’avant ${marque}`, type: 'Organique', n: 4 }] })
    expect(r.statut, JSON.stringify(r.corps)).toBe(200)
    expect(await prisma.fertilisant.findUnique({ where: { id }, select: champs })).toMatchObject({ type: 'liquide', n: 0.08, k: 0.15, densite: 1 })
    // Absente d'ici, la fiche d'avant est créée ; la ligne écartée compte comme ignorée, pas comme importée.
    expect(await prisma.fertilisant.findUnique({ where: { id: `Sac d’avant ${marque}` }, select: champs })).toMatchObject({ n: 4, userId: null, actif: true })
    expect(r.corps.stats.fertilisants).toBe(1)
    expect(r.corps.ignores).toBe(1)
    // Un fichier d'après le lot, lui, met bien le catalogue à jour.
    const maj = await importer({ version: '1.3', fertilisants: [{ ...ancienne, nom: `Purin revu ${marque}`, userId: null, n: 0.1 }] })
    expect(maj.statut).toBe(200)
    expect(await prisma.fertilisant.findUnique({ where: { id }, select: champs })).toMatchObject({ nom: `Purin revu ${marque}`, n: 0.1 })
  })

  it('restaurée ailleurs par un membre, une fertilisation qui cite une fiche du catalogue absente la retrouve en fiche de la ferme', async () => {
    const nom = `Ajout de l’équipe ${marque}`
    const commune = await prisma.fertilisant.create({ data: { ...nomEtCleReferentiel(nom), type: 'engrais_organique', n: 3, nDisponiblePct: 65 } })
    const source = await membre()
    const planche = await prisma.planche.create({ data: { userId: source, nom: 'Nord 1', largeur: 1, longueur: 10 } })
    await prisma.fertilisation.create({ data: { userId: source, plancheId: planche.id, fertilisantId: commune.id, date: jour('2026-02-01'), quantite: 12 } })
    await prisma.intervention.create({ data: { userId: source, plancheId: planche.id, type: 'fertilisation', date: jour('2026-02-02'), fertilisantId: commune.id, intrantNom: nom, intrantQuantite: 5, intrantUnite: 'kg' } })
    const sauvegarde = JSON.parse(JSON.stringify(await exportAccount(source)))
    // L'autre installation n'a pas cette fiche.
    await prisma.fertilisation.deleteMany({ where: { userId: source } })
    await prisma.fertilisant.delete({ where: { id: commune.id } })

    const cible = await membre()
    const bilan = await importAccount(cible, sauvegarde)
    const copie = await prisma.fertilisant.findFirstOrThrow({ where: { userId: cible }, select: { id: true, nom: true, n: true, nDisponiblePct: true, type: true } })
    expect(copie).toMatchObject({ nom, n: 3, nDisponiblePct: 65, type: 'engrais_organique' })
    expect(await prisma.fertilisation.findMany({ where: { userId: cible }, select: { fertilisantId: true, quantite: true } })).toEqual([{ fertilisantId: copie.id, quantite: 12 }])
    expect(await prisma.intervention.findMany({ where: { userId: cible, type: 'fertilisation' }, select: { fertilisantId: true } })).toEqual([{ fertilisantId: copie.id }])
    expect(bilan.skipped.Fertilisation ?? 0).toBe(0)
    expect(bilan.warnings.join(' ')).not.toContain('plutôt que perdues')
  })

  it('un administrateur qui a recréé sa fiche sous le même nom retrouve ses fertilisations à la restauration, comme un membre', async () => {
    for (const isAdmin of [false, true]) {
      const nom = `Compost recréé ${isAdmin} ${marque}`
      const { id, planche, fiche } = await fermeAvecFiche(nom)
      const sauvegarde = JSON.parse(JSON.stringify(await exportAccount(id)))
      sauvegarde.data = { Fertilisant: sauvegarde.data.Fertilisant, Planche: sauvegarde.data.Planche, Fertilisation: sauvegarde.data.Fertilisation }
      // Il vide sa ferme, efface la fiche, puis la recrée sous le même nom, et restaure.
      await prisma.fertilisation.deleteMany({ where: { userId: id } })
      await prisma.planche.delete({ where: { id: planche.id } })
      await prisma.fertilisant.delete({ where: { id: fiche.id } })
      const recreee = await prisma.fertilisant.create({ data: { userId: id, ...nomEtCleReferentiel(nom), n: 1 } })
      const bilan = await importAccount(id, sauvegarde, { isAdmin })
      expect(await prisma.fertilisation.findMany({ where: { userId: id }, select: { fertilisantId: true } }), `admin=${isAdmin}`).toEqual([{ fertilisantId: recreee.id }])
      expect(bilan.warnings.filter((w) => /ertilisant/.test(w)), `admin=${isAdmin}`).toEqual([])
      expect(await prisma.fertilisant.count({ where: { userId: id } })).toBe(1)
    }
  })

  it('une ligne abîmée de la liste des fertilisants est écartée sans faire échouer l’import', async () => {
    const bon = { version: '1.0', planches: [{ id: 'p', nom: `Planche abîmée ${marque}`, largeur: 1, longueur: 2 }] }
    const essais: Record<string, unknown[]> = { nul: [null], nomNombre: [{ id: 'x', nom: 12, userId: 'moi' }], sansId: [{ nom: 'Sac', userId: 'moi' }], texte: ['compost'] }
    for (const [cas, fertilisants] of Object.entries(essais)) {
      const compte = await membre()
      entrer(compte)
      const r = await importer({ ...bon, fertilisants })
      expect(r.statut, `${cas} : ${JSON.stringify(r.corps).slice(0, 200)}`).toBe(200)
      expect(await prisma.planche.count({ where: { userId: compte } }), cas).toBe(1)
    }
    // Un nom qui n'est pas du texte : la fiche de la ferme revient sous son identifiant, sans rien casser.
    expect(await prisma.fertilisant.count({ where: { userId: { in: comptes }, nom: 'x' } })).toBe(1)
  })

  it('« inconnu ≠ 0 » : une teneur faite d’espaces reste inconnue, par l’écran comme par un fichier', async () => {
    entrer(await membre())
    const r = await lire(await POST(requete(F, 'POST', { nom: `Sac d’espaces ${marque}`, n: ' ', p: '', k: '\u00a0', densite: '  ' })))
    expect(r.statut).toBe(201)
    expect(r.corps.data).toMatchObject({ n: null, p: null, k: null, densite: null })
    // Par l'import : même règle pour la fiche relue d'un fichier.
    const compte = await membre()
    entrer(compte)
    await importer({ version: '1.3', fertilisants: [{ id: 'f1', nom: `Fiche d’espaces ${marque}`, userId: 'ailleurs', n: ' ', p: 2 }] })
    expect(await prisma.fertilisant.findFirst({ where: { userId: compte }, select: { n: true, p: true } })).toEqual({ n: null, p: 2 })
  })

  it('une fiche du CATALOGUE d’un fichier, retrouvée par son nom, se relie à celle du catalogue d’ici, pas à l’homonyme de la ferme', async () => {
    const nom = `Bouchons homonymes ${marque}`
    const catalogue = await prisma.fertilisant.create({ data: { ...nomEtCleReferentiel(nom), n: 6 } })
    const ferme = await membre()
    const mienne = await prisma.fertilisant.create({ data: { userId: ferme, ...nomEtCleReferentiel(nom), n: 2 } })
    entrer(ferme)
    const fichier = (userId: string | null, plancheNom: string) => ({
      version: '1.3', planches: [{ id: 'p', nom: plancheNom, largeur: 1, longueur: 2 }],
      fertilisants: [{ id: `ailleurs-${marque}`, nom, userId, n: 6 }],
      fertilisations: [{ id: 1, plancheId: 'p', fertilisantId: `ailleurs-${marque}`, date: '2026-02-01T00:00:00.000Z', quantite: 10 }],
    })
    expect((await importer(fichier(null, 'Nord 1'))).statut).toBe(200)
    expect(await prisma.fertilisation.findMany({ where: { userId: ferme }, select: { fertilisantId: true } })).toEqual([{ fertilisantId: catalogue.id }])
    // Une fiche de FERME du fichier, elle, se retrouve parmi celles de la ferme.
    expect((await importer(fichier('ailleurs', 'Nord 2'))).statut).toBe(200)
    expect((await prisma.fertilisation.findMany({ where: { userId: ferme }, select: { fertilisantId: true }, orderBy: { id: 'asc' } })).map((f) => f.fertilisantId)).toEqual([catalogue.id, mienne.id])
  })

  it('l’équipe ne remet pas dans les listes un doublon du catalogue : deux fiches actives du même nom rendraient ce nom ambigu', async () => {
    const nom = `Cendres en double ${marque}`
    const active1 = await prisma.fertilisant.create({ data: { ...nomEtCleReferentiel(nom) } })
    const retiree = await prisma.fertilisant.create({ data: { ...nomEtCleReferentiel(nom), actif: false } })
    entrer(await membre(), 'ADMIN')
    const refus = await lire(await PATCH(requete(F, 'PATCH', { id: retiree.id, actif: true })))
    expect(refus).toMatchObject({ statut: 409, corps: { conflit: active1.id } })
    expect(await prisma.fertilisant.count({ where: { userId: null, nom, actif: true } })).toBe(1)
    // Renommée d'abord, elle peut revenir.
    const renommee = await lire(await PATCH(requete(F, 'PATCH', { id: retiree.id, nom: `Cendres tamisées ${marque}`, actif: true })))
    expect(renommee.statut).toBe(200)
    // Une ferme, elle, remet la sienne sans obstacle : son carnet n'a qu'une fiche par nom.
    const ferme = await membre()
    const mienne = await prisma.fertilisant.create({ data: { userId: ferme, ...nomEtCleReferentiel(nom), actif: false } })
    entrer(ferme)
    expect((await lire(await PATCH(requete(F, 'PATCH', { id: mienne.id, actif: true })))).statut).toBe(200)
  })

  it('le message d’un nom déjà pris par une fiche retirée dit où la remettre, même lu depuis une intervention', async () => {
    const ferme = await membre()
    const nom = `Sac retiré ${marque}`
    await prisma.fertilisant.create({ data: { userId: ferme, ...nomEtCleReferentiel(nom), actif: false } })
    entrer(ferme)
    const r = await lire(await POST(requete(F, 'POST', { nom })))
    expect(r.statut).toBe(409)
    expect(r.corps.error).toContain('page « Mes fertilisants », case « Afficher les fiches retirées »')
  })

  it('un administrateur relit son propre export complet sans rien perdre ni dupliquer', async () => {
    const { id } = await fermeAvecFiche(`Compost de l’équipe ${marque}`)
    entrer(id, 'ADMIN')
    const fichier = JSON.parse(await (await exporter(requete('/api/export?format=json'))).text())
    const r = await importer(fichier)
    expect(r.statut, JSON.stringify(r.corps).slice(0, 300)).toBe(200)
    expect(r.corps.ignores).toBeGreaterThanOrEqual(0)
    expect(await prisma.fertilisant.count({ where: { userId: id } })).toBe(1)
    expect(await prisma.fertilisation.count({ where: { userId: id } })).toBe(1)
  })
})
