/**
 * Fournisseurs propres à chaque ferme (2026-12-29), sur PostgreSQL jetable :
 * une ferme lit le catalogue partagé et ses fiches, jamais celles d'une autre,
 * par aucune des portes qui citent un fournisseur. Seule l'identité de session
 * est simulée.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const session = vi.hoisted(() => ({ userId: '', role: 'USER' }))
vi.mock('@/lib/auth-utils', async (original) => {
  const rendre = async () => ({ error: null, session: { user: { id: session.userId, role: session.role, estProprietaireExploitation: true } } })
  return { ...(await original<object>()), requireAuthApi: rendre }
})

import { DELETE, GET, PATCH, POST } from '@/app/api/comptabilite/fournisseurs/route'
import { PATCH as modifierDepense, POST as creerDepense } from '@/app/api/comptabilite/depenses-manuelles/route'
import { GET as listerAliments, POST as creerAliment } from '@/app/api/elevage/aliments/route'
import { GET as listerVarietes, POST as creerVariete } from '@/app/api/varietes/route'
import { PUT as modifierVariete } from '@/app/api/varietes/[id]/route'
import { GET as lireEspece } from '@/app/api/especes/[id]/route'
import { GET as exporterDonnees } from '@/app/api/export/route'
import { exportAccount, importAccount } from '@/lib/account-transfer'
import { exporterDonneesTabulaires } from '@/lib/export-tabulaire'
import { nomEtCleReferentiel, normalizeReferentielKey } from '@/lib/normalize'
import prisma from '@/lib/prisma'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

const marque = randomUUID().slice(0, 8)
const comptes: string[] = []
const PARTAGE = `Graines ${marque}`
let especeId = ''
let a = '', b = '', admin = ''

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
const F = '/api/comptabilite/fournisseurs'
async function creer(corps: Record<string, unknown>) {
  const reponse = await POST(requete(F, 'POST', corps))
  return { statut: reponse.status, corps: await reponse.json() }
}
async function lister(parametres = '') {
  const reponse = await GET(requete(`${F}${parametres}`))
  expect(reponse.status).toBe(200)
  const json = await reponse.json()
  return { ...json, data: (json.data as { id: string; nom: string; personnel: boolean; iban?: string; actif: boolean }[]).filter((f) => f.nom.includes(marque)) }
}
const depense = (extra: Record<string, unknown>) => creerDepense(requete('/api/comptabilite/depenses-manuelles', 'POST', {
  date: '2026-06-01', categorie: 'semences', description: `Achat fictif ${marque}`, montant: 12, tauxTVA: 20, ...extra,
}))

describe.skipIf(!active)('Fournisseurs propres à chaque ferme, PostgreSQL', () => {
  let ficheA = '', ficheB = ''

  beforeAll(async () => {
    ;[a, b, admin] = [await membre(), await membre(), await membre()]
    await prisma.fournisseur.create({ data: { id: PARTAGE, ...nomEtCleReferentiel(PARTAGE), iban: 'FR7630006000011234567890189' } })
    const nom = `Espèce ${marque}`
    especeId = (await prisma.espece.create({ data: { nom, nomNormalise: normalizeReferentielKey(nom) } })).id
  })
  afterAll(async () => {
    try {
      await prisma.user.deleteMany({ where: { id: { in: comptes } } })
      await prisma.variete.deleteMany({ where: { especeId } })
      await prisma.espece.deleteMany({ where: { id: especeId } })
      await prisma.fournisseur.deleteMany({ where: { nom: { contains: marque } } })
    } finally { await prisma.$disconnect() }
  })

  it('chaque ferme crée le même nom de son côté, sans voir la fiche de l’autre', async () => {
    entrer(a)
    const deA = await creer({ nom: `Voisin ${marque}`, telephone: '0100000001', iban: 'FR7630006000011234567890189' })
    expect(deA.statut).toBe(201)
    expect(deA.corps.data).toMatchObject({ nom: `Voisin ${marque}`, personnel: true, iban: 'FR7630006000011234567890189' })
    expect(deA.corps.data).not.toHaveProperty('userId')
    ficheA = deA.corps.data.id

    entrer(b)
    const deB = await creer({ nom: `Voisin ${marque}`, telephone: '0100000002' })
    expect(deB.statut).toBe(201)
    ficheB = deB.corps.data.id

    const vueB = await lister()
    expect(vueB.data.map((f: { nom: string; personnel: boolean }) => [f.nom, f.personnel])).toEqual([[`Voisin ${marque}`, true], [PARTAGE, false]])
    expect(vueB.stats.personnels).toBe(1)
    expect(JSON.stringify(vueB)).not.toContain('0100000001')
    // Le catalogue se lit sans son bloc bancaire.
    expect(vueB.data[1]).not.toHaveProperty('iban')
  })

  it('refuse deux fois le même nom dans une ferme, même écrit autrement ou au même instant', async () => {
    entrer(a)
    expect(await creer({ nom: ` VOISIN  ${marque} ` })).toMatchObject({ statut: 409, corps: { conflit: ficheA } })
    const ensemble = await Promise.all([creer({ nom: `Double ${marque}` }), creer({ nom: `double ${marque}` })])
    expect(ensemble.map((r) => r.statut).sort()).toEqual([201, 409])
  })

  it('la fiche d’une autre ferme répond comme absente ; celle du catalogue se refuse avec un motif', async () => {
    entrer(b)
    expect((await PATCH(requete(F, 'PATCH', { id: ficheA, notes: 'intrusion' }))).status).toBe(404)
    expect((await DELETE(requete(`${F}?id=${ficheA}`, 'DELETE'))).status).toBe(404)
    const partagee = (await lister()).data.find((f: { personnel: boolean }) => !f.personnel)!
    expect((await PATCH(requete(F, 'PATCH', { id: partagee.id, notes: 'intrusion' }))).status).toBe(403)
    expect((await DELETE(requete(`${F}?id=${partagee.id}`, 'DELETE'))).status).toBe(403)
    expect(await prisma.fournisseur.count({ where: { notes: 'intrusion' } })).toBe(0)
  })

  it('seul un administrateur écrit au catalogue, et seulement s’il le demande', async () => {
    entrer(a)
    expect((await creer({ nom: `Commun ${marque}`, partage: true })).statut).toBe(403)
    entrer(admin, 'ADMIN')
    expect((await creer({ nom: `Commun ${marque}`, partage: true })).corps.data.personnel).toBe(false)
    expect((await creer({ nom: `Ferme de l'admin ${marque}` })).corps.data.personnel).toBe(true)
    // L'administration lit le catalogue, pas les carnets des fermes.
    const noms = (await lister()).data.map((f: { nom: string }) => f.nom)
    expect(noms).toContain(`Commun ${marque}`)
    expect(noms).not.toContain(`Voisin ${marque}`)
    expect((await PATCH(requete(F, 'PATCH', { id: ficheA, notes: 'intrusion' }))).status).toBe(404)
  })

  it('une dépense ne cite qu’une fiche visible, et garde le nom écrit', async () => {
    entrer(b)
    expect((await depense({ fournisseurId: ficheA })).status).toBe(400)
    entrer(a)
    const parFiche = await (await depense({ fournisseurId: ficheA })).json()
    const parNom = await (await depense({ fournisseurNom: `voisin ${marque}` })).json()
    const inconnu = await (await depense({ fournisseurNom: `Inconnu ${marque}` })).json()
    const lignes = await prisma.depenseManuelle.findMany({ where: { userId: a }, orderBy: { id: 'asc' }, select: { fournisseurId: true, fournisseurNom: true } })
    expect([parFiche, parNom, inconnu].every((r) => !r.error)).toBe(true)
    expect(lignes).toEqual([
      { fournisseurId: ficheA, fournisseurNom: `Voisin ${marque}` },
      { fournisseurId: ficheA, fournisseurNom: `voisin ${marque}` },
      { fournisseurId: null, fournisseurNom: `Inconnu ${marque}` },
    ])
    expect(await prisma.fournisseur.count({ where: { nom: `Inconnu ${marque}` } })).toBe(0)
  })

  it('le nom changé sur une dépense change aussi la fiche citée', async () => {
    entrer(a)
    const ligne = await prisma.depenseManuelle.findFirstOrThrow({ where: { userId: a, fournisseurId: ficheA }, orderBy: { id: 'desc' } })
    const corriger = async (fournisseurNom: string) => {
      expect((await modifierDepense(requete('/api/comptabilite/depenses-manuelles', 'PATCH', { id: ligne.id, fournisseurNom }))).status).toBe(200)
      return (await prisma.depenseManuelle.findUniqueOrThrow({ where: { id: ligne.id } })).fournisseurId
    }
    expect(await corriger(`Inconnu ${marque}`)).toBeNull()
    expect(await corriger(`Voisin ${marque}`)).toBe(ficheA)
  })

  it('une variété partagée ne laisse pas sortir le fournisseur de son auteur', async () => {
    entrer(a)
    const creee = await creerVariete(requete('/api/varietes', 'POST', { id: `Variété ${marque}`, especeId, fournisseurId: ficheA }))
    expect(creee.status).toBe(201)
    const { id } = await prisma.variete.findFirstOrThrow({ where: { userId: a, especeId } })
    await prisma.variete.update({ where: { id }, data: { partageCommunaute: true } })

    const vue = async () => {
      const liste = await (await listerVarietes(requete(`/api/varietes?especeId=${especeId}`))).json()
      const espece = await (await lireEspece(requete(`/api/especes/${especeId}`), { params: Promise.resolve({ id: especeId }) } as never)).json()
      return [liste, espece.data ?? espece].map((r) => (r.data ?? r.varietes).find((v: { id: string }) => v.id === id))
    }
    for (const v of await vue()) expect(v.fournisseur.nom).toBe(`Voisin ${marque}`)
    entrer(b)
    for (const v of await vue()) {
      expect(v).toMatchObject({ id, fournisseurId: null, fournisseur: null })
      expect(JSON.stringify(v)).not.toContain(ficheA)
    }
    // Ni filtrer par cette fiche, ni la citer sur sa propre variété.
    expect((await (await listerVarietes(requete(`/api/varietes?fournisseurId=${ficheA}`))).json()).data).toEqual([])
    expect((await creerVariete(requete('/api/varietes', 'POST', { id: `Autre ${marque}`, especeId, fournisseurId: ficheA }))).status).toBe(400)

    // L'administrateur corrige la variété sans voir ce fournisseur : il ne le détache pas.
    entrer(admin, 'ADMIN')
    const corrige = await modifierVariete(requete(`/api/varietes/${id}`, 'PUT', { fournisseurId: null, bio: true }), { params: Promise.resolve({ id }) } as never)
    expect(corrige.status).toBe(200)
    expect(JSON.stringify(await corrige.json())).not.toContain(ficheA)
    expect(await prisma.variete.findUniqueOrThrow({ where: { id } })).toMatchObject({ fournisseurId: ficheA, bio: true })
  })

  it('un aliment ne cite qu’une fiche visible', async () => {
    entrer(b)
    expect((await creerAliment(requete('/api/elevage/aliments', 'POST', { id: `Foin ${marque}`, nom: `Foin ${marque}`, type: 'fourrage', fournisseurId: ficheA }))).status).toBe(400)
    const cree = await creerAliment(requete('/api/elevage/aliments', 'POST', { id: `Foin ${marque}`, nom: `Foin ${marque}`, type: 'fourrage', fournisseurId: ficheB }))
    expect(cree.status, JSON.stringify(await cree.clone().json())).toBeLessThan(300)
    expect(JSON.stringify(await (await listerAliments(requete('/api/elevage/aliments'))).json())).toContain(`Voisin ${marque}`)
    entrer(a)
    expect(JSON.stringify(await (await listerAliments(requete('/api/elevage/aliments'))).json())).not.toContain(ficheB)
  })

  it('renommer garde les liens ; retirer désactive la fiche citée et efface l’autre', async () => {
    entrer(a)
    expect((await PATCH(requete(F, 'PATCH', { id: ficheA, nom: `Voisin du bas ${marque}` }))).status).toBe(200)
    expect((await prisma.depenseManuelle.count({ where: { userId: a, fournisseurId: ficheA } }))).toBeGreaterThan(0)
    expect(await (await DELETE(requete(`${F}?id=${ficheA}`, 'DELETE'))).json()).toMatchObject({ supprime: false })
    expect((await lister('?actif=true')).data.map((f: { nom: string }) => f.nom)).not.toContain(`Voisin du bas ${marque}`)
    // Recréer le nom d'une fiche désactivée renvoie vers elle.
    const recree = await creer({ nom: `Voisin du bas ${marque}` })
    expect(recree).toMatchObject({ statut: 409, corps: { error: expect.stringContaining('Afficher les désactivés') } })
    expect((await PATCH(requete(F, 'PATCH', { id: ficheA, actif: true }))).status).toBe(200)

    const double = (await lister()).data.find((f: { nom: string }) => normalizeReferentielKey(f.nom) === normalizeReferentielKey(`Double ${marque}`))!
    expect(await (await DELETE(requete(`${F}?id=${double.id}`, 'DELETE'))).json()).toMatchObject({ supprime: true })
    expect(await prisma.fournisseur.findUnique({ where: { id: double.id } })).toBeNull()
  })

  it('la sauvegarde n’emporte que ses fiches et le catalogue ; restaurée ailleurs, elle les recrée sans toucher à l’original', async () => {
    const sauvegarde = JSON.parse(JSON.stringify(await exportAccount(a)))
    const emportes = (sauvegarde.data.Fournisseur as { nom: string; userId: string | null; iban?: string }[]).filter((f) => f.nom.includes(marque))
    expect(emportes.some((f) => f.userId === b)).toBe(false)
    expect(emportes.find((f) => f.userId === a)).toMatchObject({ nom: `Voisin du bas ${marque}`, iban: 'FR7630006000011234567890189' })
    expect(emportes.find((f) => f.nom === PARTAGE)).not.toHaveProperty('iban')

    const cible = await membre()
    await importAccount(cible, sauvegarde)
    const [copie] = await prisma.fournisseur.findMany({ where: { userId: cible } })
    expect(copie).toMatchObject({ nom: `Voisin du bas ${marque}`, telephone: '0100000001' })
    expect(copie.id).not.toBe(ficheA)
    // Les dépenses restaurées citent la copie, jamais la fiche de l'autre compte.
    const liens = await prisma.depenseManuelle.findMany({ where: { userId: cible }, select: { fournisseurId: true } })
    expect(liens).toHaveLength(3)
    expect(liens.filter((l) => l.fournisseurId === copie.id)).toHaveLength(2)
    expect(liens.filter((l) => l.fournisseurId === ficheA)).toHaveLength(0)
    expect(await prisma.fournisseur.findUniqueOrThrow({ where: { id: ficheA } })).toMatchObject({ userId: a })
  })

  it('les exports d’une autre ferme portent la variété partagée, sans le fournisseur de son auteur', async () => {
    // Avant le 2026-12-29 l'identifiant était le nom : c'est lui qui sortirait.
    const nom = `Jean Fictif, foin ${marque}`
    await prisma.fournisseur.create({ data: { id: nom, ...nomEtCleReferentiel(nom), userId: a } })
    const { id } = await prisma.variete.findFirstOrThrow({ where: { userId: a, especeId } })
    await prisma.variete.update({ where: { id }, data: { fournisseurId: nom } })
    entrer(b)
    const sauvegarde = await exportAccount(b)
    expect((sauvegarde.data.Variete as { id: string }[]).find((v) => v.id === id)).toMatchObject({ fournisseurId: null })
    expect(JSON.stringify(sauvegarde)).not.toContain(nom)
    const donnees = await (await exporterDonnees(requete('/api/export'))).text()
    expect(donnees).toContain(`Variété ${marque}`)
    expect(donnees).not.toContain(nom)
    // Son auteur, lui, le garde.
    expect((await exportAccount(a)).data.Variete.find((v) => v.id === id)).toMatchObject({ fournisseurId: nom })
    await prisma.variete.update({ where: { id }, data: { fournisseurId: ficheA } })
    await prisma.fournisseur.delete({ where: { id: nom } })
  })

  it('l’export en tableur contient le carnet de la ferme, pas le catalogue', async () => {
    const { fichiers } = await exporterDonneesTabulaires(a)
    expect(fichiers.find((f) => f.modele === 'Fournisseur')).toMatchObject({ fichier: 'fournisseurs.csv', lignes: await prisma.fournisseur.count({ where: { userId: a } }) })
  })

  it('restaure deux fournisseurs dont le nom n’est qu’un signe', async () => {
    const sauvegarde = JSON.parse(JSON.stringify(await exportAccount(b)))
    const [fiche] = sauvegarde.data.Fournisseur.filter((f: { userId: string | null }) => f.userId === b)
    sauvegarde.data.Fournisseur = ['-', '—'].map((nom) => ({ ...fiche, id: `${nom}${marque}`, nom, nomNormalise: '' }))
    sauvegarde.data.Aliment = []
    const cible = await membre()
    sauvegarde.data.DepenseManuelle = []
    sauvegarde.data.Variete = [{ ...sauvegarde.data.Variete[0], id: `perso-${marque}`, nom: `Perso ${marque}`, nomNormalise: `perso ${marque}`, userId: b, partageCommunaute: false, fournisseurId: `-${marque}` },
      { ...sauvegarde.data.Variete[0], id: `perso2-${marque}`, nom: `Perso2 ${marque}`, nomNormalise: `perso2 ${marque}`, userId: b, partageCommunaute: false, fournisseurId: `—${marque}` }]
    await expect(importAccount(cible, sauvegarde)).resolves.toBeTruthy()
    const noms = (await prisma.fournisseur.findMany({ where: { userId: cible } })).map((f) => f.nom).sort()
    expect(noms).toEqual(['-', '—'].sort())
  })

  it('lit une sauvegarde d’avant les fiches par ferme (sans nom ni propriétaire), sans rien ajouter au catalogue', async () => {
    const sauvegarde = JSON.parse(JSON.stringify(await exportAccount(a)))
    const ancienne = `Ancien ${marque}`
    sauvegarde.data.Fournisseur = [{ id: PARTAGE, contact: null }, { id: ancienne, contact: ancienne }]
    sauvegarde.data.Variete = []
    sauvegarde.data.Culture = []
    sauvegarde.data.DepenseManuelle = sauvegarde.data.DepenseManuelle.slice(0, 2).map((d: object, i: number) => ({
      ...d, fournisseurId: i ? ancienne : PARTAGE, fournisseurNom: i ? ancienne : PARTAGE,
    }))
    const cible = await membre()
    await importAccount(cible, sauvegarde)
    const lignes = await prisma.depenseManuelle.findMany({ where: { userId: cible }, orderBy: { id: 'asc' }, select: { fournisseurId: true, fournisseurNom: true } })
    expect(lignes).toEqual([{ fournisseurId: PARTAGE, fournisseurNom: PARTAGE }, { fournisseurId: null, fournisseurNom: ancienne }])
    // Le nom absent du catalogue reste écrit sur la dépense, sans devenir commun.
    expect(await prisma.fournisseur.count({ where: { userId: null, nom: ancienne } })).toBe(0)
  })

  it('le compte supprimé emporte ses fiches, pas celles des autres', async () => {
    await prisma.user.delete({ where: { id: a } })
    expect(await prisma.fournisseur.count({ where: { userId: a } })).toBe(0)
    expect(await prisma.fournisseur.findUnique({ where: { id: ficheB } })).not.toBeNull()
    expect(await prisma.fournisseur.count({ where: { userId: null, nom: PARTAGE } })).toBe(1)
  })
})
