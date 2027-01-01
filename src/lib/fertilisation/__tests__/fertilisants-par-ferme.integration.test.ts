/**
 * Fertilisants propres à chaque ferme (2026-12-31), sur PostgreSQL jetable :
 * une ferme lit le catalogue Gleba et ses fiches, jamais celles d'une autre,
 * par aucune des portes qui citent un fertilisant. Ses fiches la suivent dans
 * un export et une sauvegarde, et partent avec son compte. Seule l'identité de
 * session est simulée.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const session = vi.hoisted(() => ({ userId: '', role: 'USER' }))
vi.mock('@/lib/auth-utils', async (original) => {
  const rendre = async () => ({
    error: null,
    session: { user: { id: session.userId, acteurId: session.userId, role: session.role, peutEcrireExploitation: true, estProprietaireExploitation: true } },
  })
  return { ...(await original<object>()), requireAuthApi: rendre }
})

import { DELETE, GET, PATCH, POST } from '@/app/api/stocks/fertilisants/route'
import { GET as lireStocks, PATCH as noterStock } from '@/app/api/stocks/route'
import { computeStocksUnifies } from '@/lib/comptabilite/stocks-unifies'
import { PATCH as modifierIntervention, POST as creerIntervention } from '@/app/api/interventions/route'
import { GET as exporter } from '@/app/api/export/route'
import { POST as importerFichier } from '@/app/api/import/route'
import { exportAccount, importAccount } from '@/lib/account-transfer'
import { exporterDonneesTabulaires } from '@/lib/export-tabulaire'
import { chargerApports } from '@/lib/fertilisation/charger-apports'
import { nomEtCleReferentiel } from '@/lib/normalize'
import prisma from '@/lib/prisma'
import { sansChamps } from '@/lib/sans-champs'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

const marque = randomUUID().slice(0, 8)
const comptes: string[] = []
/** Fiche du catalogue Gleba posée pour l'essai. */
const CATALOGUE = `Compost normé ${marque}`
const jour = (iso: string) => new Date(`${iso}T10:00:00.000Z`)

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
type Fiche = { id: string; nom: string; personnel: boolean; actif: boolean; n: number | null; p: number | null; k: number | null; type: string | null }
const lire = async (reponse: Response) => ({ statut: reponse.status, corps: await reponse.json() })
const creer = async (corps: Record<string, unknown>) => lire(await POST(requete(F, 'POST', corps)))
const modifier = async (corps: Record<string, unknown>) => lire(await PATCH(requete(F, 'PATCH', corps)))
const retirer = async (id: string) => lire(await DELETE(requete(`${F}?id=${encodeURIComponent(id)}`, 'DELETE')))
async function lister(parametres = '') {
  const reponse = await GET(requete(`${F}${parametres}`))
  expect(reponse.status).toBe(200)
  return ((await reponse.json()).data as Fiche[]).filter((f) => f.nom.includes(marque))
}
const noter = async (corps: Record<string, unknown>) => lire(await creerIntervention(requete('/api/interventions', 'POST', {
  type: 'fertilisation', date: '2026-03-10', fait: true, dureeMinutes: 20, intrantQuantite: 10, intrantUnite: 'kg', ...corps,
})))

describe.skipIf(!active)('Fertilisants propres à chaque ferme, PostgreSQL', () => {
  let a = '', b = '', admin = ''
  let plancheA = '', plancheB = ''
  let ficheA = '', ficheB = ''

  beforeAll(async () => {
    ;[a, b, admin] = [await membre(), await membre(), await membre()]
    await prisma.fertilisant.create({ data: { id: CATALOGUE, ...nomEtCleReferentiel(CATALOGUE), type: 'amendement_organique', n: 1, p: 0.5, k: 0.8 } })
    plancheA = (await prisma.planche.create({ data: { userId: a, nom: 'Nord 1', largeur: 1, longueur: 10 } })).id
    plancheB = (await prisma.planche.create({ data: { userId: b, nom: 'Nord 1', largeur: 1, longueur: 10 } })).id
  })
  afterAll(async () => {
    try {
      await prisma.user.deleteMany({ where: { id: { in: comptes } } })
      await prisma.fertilisant.deleteMany({ where: { nom: { contains: marque } } })
    } finally { await prisma.$disconnect() }
  })

  // Fiche du 2027-01-01 : fiche ouverte au bureau, azote corrigé au téléphone, puis note enregistrée au bureau.
  // Fiche du 2027-01-01 : 1 kg en alerte ; compté à zéro, le fertilisant disparaissait des stocks et des alertes.
  it('épuisé, un fertilisant reste en alerte jusqu’au réassort ; jamais compté ou retiré des listes, il n’y est pas', async () => {
    const userId = await membre(); entrer(userId)
    const [compte, jamais, retire] = await Promise.all(['Compté fictif', 'Jamais compté', 'Retiré fictif'].map(async (nom) => (await creer({ nom, n: 1 })).corps.data as Fiche))
    await prisma.userStockFertilisant.create({ data: { userId, fertilisantId: jamais.id, stockMin: 5 } })
    const compter = async (id: string, stock: number) => expect((await noterStock(requete('/api/stocks', 'PATCH', { type: 'fertilisant', id, stock }))).status).toBe(200)
    const lignes = async () => (await computeStocksUnifies(userId)).data.filter((x) => x.categorie === 'Fertilisants').map((x) => [x.nom, x.stock, x.alerteBas])
    await compter(retire.id, 0)
    await modifier({ id: retire.id, actif: false })
    await compter(compte.id, 1)
    expect(await lignes()).toEqual([['Compté fictif', 1, true]])
    await compter(compte.id, 0)
    expect(await lignes()).toEqual([['Compté fictif', 0, true]])
    await compter(compte.id, 10)
    expect(await lignes()).toEqual([['Compté fictif', 10, false]])
  })

  it('une note corrigée ne ramène pas l’azote corrigé ailleurs ; le même champ corrigé deux fois se refuse', async () => {
    entrer(await membre())
    const { corps: { data: f } } = await creer({ nom: 'Purin fictif', type: 'liquide', n: 4, p: 2, k: 3, densite: 1.25, nDisponiblePct: 50 })
    const relire = async () => prisma.fertilisant.findUniqueOrThrow({ where: { id: f.id }, select: { n: true, p: true, description: true } })
    expect((await modifier({ id: f.id, n: '8', lues: { n: 4 } })).statut).toBe(200)
    expect((await modifier({ id: f.id, description: 'Bidon bleu', lues: { description: null } })).statut).toBe(200)
    expect(await relire()).toEqual({ n: 8, p: 2, description: 'Bidon bleu' })
    // Une seconde correction de l'azote, partie de 4 % : refusée, avec la fiche du moment.
    const refus = await modifier({ id: f.id, n: '5', p: '1', lues: { n: 4, p: 2 } })
    expect(refus).toMatchObject({ statut: 409, corps: { code: 'FICHE_CHANGEE', data: { n: 8, p: 2, description: 'Bidon bleu' } } })
    expect(refus.corps.data).not.toHaveProperty('nomNormalise')
    expect(await relire()).toEqual({ n: 8, p: 2, description: 'Bidon bleu' })
    // Deux corrections du même champ au même instant : une seule passe.
    const ensemble = await Promise.all(['6', '7'].map((n) => modifier({ id: f.id, n, lues: { n: 8 } })))
    expect(ensemble.map((r) => r.statut).sort()).toEqual([200, 409])
    // Réponse perdue puis renvoyée, ou même correction sur deux appareils : la fiche vaut déjà cela, rien à refuser.
    const { n: actuel } = await relire()
    expect((await modifier({ id: f.id, n: String(actuel), lues: { n: 8 } })).statut).toBe(200)
    // Une note vide et une note absente sont la même ; une ancienne nature en texte libre se corrige.
    await prisma.fertilisant.update({ where: { id: f.id }, data: { description: '', type: 'Organique' } })
    expect((await modifier({ id: f.id, description: 'Cuve neuve', type: 'liquide', lues: { description: null, type: 'Organique' } })).statut).toBe(200)
    // Sans valeur lue (assistant, écran d'avant) : comme avant.
    expect((await modifier({ id: f.id, n: '4' })).statut).toBe(200)
  })

  it('chaque ferme crée le même nom de son côté, sans voir la fiche de l’autre', async () => {
    entrer(a)
    const deA = await creer({ nom: `Mon compost ${marque}`, type: 'amendement_organique', n: '1,2', p: 0.6, k: 1, densite: 0.6, nDisponiblePct: 10 })
    expect(deA.statut, JSON.stringify(deA.corps)).toBe(201)
    expect(deA.corps.data).toMatchObject({ nom: `Mon compost ${marque}`, personnel: true, actif: true, n: 1.2, densite: 0.6, nDisponiblePct: 10 })
    expect(deA.corps.data).not.toHaveProperty('userId')
    expect(deA.corps.data).not.toHaveProperty('nomNormalise')
    ficheA = deA.corps.data.id

    entrer(b)
    const deB = await creer({ nom: `Mon compost ${marque}`, n: 3 })
    expect(deB.statut).toBe(201)
    ficheB = deB.corps.data.id
    expect(ficheB).not.toBe(ficheA)

    // Les siennes d'abord, puis le catalogue ; rien de la ferme voisine.
    expect((await lister()).map((f) => [f.nom, f.personnel, f.n])).toEqual([[`Mon compost ${marque}`, true, 3], [CATALOGUE, false, 1]])
    entrer(a)
    expect((await lister()).map((f) => [f.id, f.personnel])).toEqual([[ficheA, true], [CATALOGUE, false]])
  })

  it('refuse deux fois le même nom dans une ferme, même écrit autrement ou au même instant', async () => {
    entrer(a)
    expect(await creer({ nom: ` MON  compost ${marque} ` })).toMatchObject({ statut: 409, corps: { conflit: ficheA, champ: 'nom' } })
    const ensemble = await Promise.all([creer({ nom: `Double ${marque}` }), creer({ nom: `double ${marque}` })])
    expect(ensemble.map((r) => r.statut).sort()).toEqual([201, 409])
    await retirer(ensemble.find((r) => r.statut === 201)!.corps.data.id)
    // Reprendre à son compte le nom d'une fiche du catalogue est permis : c'est « Ajouter aux miens ».
    const copie = await creer({ nom: CATALOGUE, n: 1.4 })
    expect(copie.statut).toBe(201)
    expect((await lister()).filter((f) => f.nom === CATALOGUE).map((f) => [f.personnel, f.n])).toEqual([[true, 1.4], [false, 1]])
    await retirer(copie.corps.data.id)
  })

  it('la fiche d’une autre ferme répond comme une fiche inexistante, celle du catalogue se refuse', async () => {
    entrer(a)
    expect((await modifier({ id: ficheB, n: 9 })).statut).toBe(404)
    expect((await retirer(ficheB)).statut).toBe(404)
    expect((await modifier({ id: 'jamais-vue', n: 9 })).statut).toBe(404)
    expect((await modifier({ id: CATALOGUE, n: 9 })).statut).toBe(403)
    expect((await retirer(CATALOGUE)).statut).toBe(403)
    expect((await creer({ nom: `Pour tous ${marque}`, partage: true })).statut).toBe(403)
    expect(await prisma.fertilisant.findUnique({ where: { id: ficheB }, select: { n: true } })).toEqual({ n: 3 })
    expect(await prisma.fertilisant.findUnique({ where: { id: CATALOGUE }, select: { n: true, actif: true } })).toEqual({ n: 1, actif: true })
  })

  it('modifie sa fiche champ par champ : un champ absent ne bouge pas, un champ vidé redevient inconnu', async () => {
    entrer(a)
    const apres = await modifier({ id: ficheA, k: '', description: '  tas de 2025 ' })
    expect(apres.statut, JSON.stringify(apres.corps)).toBe(200)
    expect(apres.corps.data).toMatchObject({ n: 1.2, p: 0.6, k: null, densite: 0.6, description: 'tas de 2025', personnel: true })
    // Renommer vers un nom déjà pris chez soi est refusé ; renommer vers le sien est sans effet.
    const autre = await creer({ nom: `Sac de la coop ${marque}` })
    expect((await modifier({ id: autre.corps.data.id, nom: `mon compost ${marque}` })).statut).toBe(409)
    expect((await modifier({ id: ficheA, nom: `Mon compost ${marque}`, k: 1 })).statut).toBe(200)
    expect((await modifier({ id: ficheA, n: 60, p: 30, k: 20 })).statut).toBe(400)
    await retirer(autre.corps.data.id)
  })

  it('une fertilisation ne cite que les fiches de sa ferme et du catalogue', async () => {
    entrer(a)
    expect(await noter({ plancheId: plancheA, fertilisantId: ficheB })).toMatchObject({ statut: 400, corps: { champ: 'fertilisantId' } })
    const mienne = await noter({ plancheId: plancheA, fertilisantId: ficheA })
    expect(mienne.statut, JSON.stringify(mienne.corps)).toBe(201)
    const commune = await noter({ plancheId: plancheA, fertilisantId: CATALOGUE, date: '2026-03-11' })
    expect(commune.statut).toBe(201)
    // Le nom recopié est celui de la fiche, pas son identifiant technique.
    const lignes = await prisma.intervention.findMany({ where: { userId: a, type: 'fertilisation' }, select: { fertilisantId: true, intrantNom: true }, orderBy: { date: 'asc' } })
    expect(lignes).toEqual([{ fertilisantId: ficheA, intrantNom: `Mon compost ${marque}` }, { fertilisantId: CATALOGUE, intrantNom: CATALOGUE }])

    const apports = await chargerApports(prisma, a, { annee: 2026 })
    expect(apports.map((x) => [x.libelle, x.kg])).toEqual([[CATALOGUE, 10], [`Mon compost ${marque}`, 10]])
    expect(apports[1].n).toBeCloseTo(0.12, 10)
  })

  it('retire une fiche citée sans rien perdre : elle sort des listes, ses apports restent comptés', async () => {
    entrer(a)
    expect(await retirer(ficheA)).toMatchObject({ statut: 200, corps: { success: true, supprime: false } })
    expect((await lister()).map((f) => f.id)).toEqual([CATALOGUE])
    expect((await lister('?inactifs=1')).map((f) => [f.id, f.actif])).toEqual([[ficheA, false], [CATALOGUE, true]])
    const [, apport] = await chargerApports(prisma, a, { annee: 2026 })
    expect(apport).toMatchObject({ libelle: `Mon compost ${marque}`, fertilisantId: ficheA, kg: 10, nonCalcule: null })

    // Une fiche retirée ne se choisit plus pour une nouvelle fertilisation…
    expect(await noter({ plancheId: plancheA, fertilisantId: ficheA, date: '2026-04-01' })).toMatchObject({ statut: 400, corps: { champ: 'fertilisantId' } })
    // … mais corriger la quantité d'une fertilisation déjà reliée ne casse pas son lien.
    const ligne = await prisma.intervention.findFirstOrThrow({ where: { userId: a, fertilisantId: ficheA }, select: { id: true, version: true } })
    const corrigee = await lire(await modifierIntervention(requete('/api/interventions', 'PATCH', { id: ligne.id, version: ligne.version, intrantQuantite: 12 })))
    expect(corrigee.statut, JSON.stringify(corrigee.corps)).toBe(200)
    expect(await prisma.intervention.findUnique({ where: { id: ligne.id }, select: { fertilisantId: true, intrantQuantite: true } })).toEqual({ fertilisantId: ficheA, intrantQuantite: 12 })

    // La remettre dans les listes la rend de nouveau disponible.
    expect((await modifier({ id: ficheA, actif: true })).statut).toBe(200)
    expect((await lister()).map((f) => f.id)).toEqual([ficheA, CATALOGUE])
  })

  it('efface une fiche que rien ne cite', async () => {
    entrer(b)
    const essai = await creer({ nom: `Essai ${marque}` })
    expect(await retirer(essai.corps.data.id)).toMatchObject({ statut: 200, corps: { supprime: true } })
    expect(await prisma.fertilisant.count({ where: { id: essai.corps.data.id } })).toBe(0)
  })

  it('le stock d’une ferme ne porte que sur ses fiches et le catalogue', async () => {
    entrer(a)
    const refus = await noterStock(requete('/api/stocks', 'PATCH', { type: 'fertilisant', id: ficheB, stock: 40 }))
    expect(refus.status).toBe(404)
    expect(await prisma.userStockFertilisant.count({ where: { fertilisantId: ficheB } })).toBe(0)
    expect((await noterStock(requete('/api/stocks', 'PATCH', { type: 'fertilisant', id: ficheA, stock: 40 }))).status).toBe(200)

    const stocks = (await (await lireStocks(requete('/api/stocks?type=fertilisants'))).json()).data as { id: string; nom: string; personnel: boolean; stock: number | null }[]
    expect(stocks.filter((s) => s.nom.includes(marque)).map((s) => [s.id, s.personnel, s.stock])).toEqual([[ficheA, true, 40], [CATALOGUE, false, null]])
    expect(JSON.stringify(stocks)).not.toContain(ficheB)
    // Une fiche en stock ne s'efface pas : elle est retirée des listes, et reste montrée avec son stock.
    expect((await retirer(ficheA)).corps).toMatchObject({ supprime: false })
    const apres = (await (await lireStocks(requete('/api/stocks?type=fertilisants'))).json()).data as { id: string; actif: boolean }[]
    expect(apres.find((s) => s.id === ficheA)).toMatchObject({ actif: false })
    await modifier({ id: ficheA, actif: true })
  })

  it("l'export JSON n'emporte que ses fiches et le catalogue ; importé ailleurs, il les recrée avec leurs apports", async () => {
    await prisma.fertilisation.create({ data: { userId: a, plancheId: plancheA, fertilisantId: ficheA, date: jour('2026-02-01'), quantite: 30 } })
    await prisma.fertilisation.create({ data: { userId: a, plancheId: plancheA, fertilisantId: CATALOGUE, date: jour('2026-02-02'), quantite: 5 } })
    entrer(a)
    const reponse = await exporter(requete('/api/export?format=json'))
    expect(reponse.status).toBe(200)
    const fichier = JSON.parse(await reponse.text())
    const duFichier = (fichier.fertilisants as { id: string; nom: string; userId: string | null }[]).filter((f) => f.nom.includes(marque))
    expect(duFichier.map((f) => [f.id, f.userId]).sort()).toEqual([[CATALOGUE, null], [ficheA, a]].sort())
    expect(JSON.stringify(fichier.fertilisants)).not.toContain(ficheB)
    expect(fichier.fertilisants[0]).not.toHaveProperty('nomNormalise')

    const cible = await membre()
    entrer(cible)
    const envoyer = async (suffixe = '') => {
      const form = new FormData()
      form.set('file', new File([JSON.stringify(fichier)], 'export.json', { type: 'application/json' }))
      return lire(await importerFichier(new NextRequest(`http://localhost/api/import${suffixe}`, { method: 'POST', body: form })))
    }
    const apercu = await envoyer('?apercu=1')
    expect(apercu.statut, JSON.stringify(apercu.corps)).toBe(200)
    expect(apercu.corps).toMatchObject({ apercu: true, ignores: 0 })
    expect(await prisma.fertilisant.count({ where: { userId: cible } })).toBe(0)

    const fait = await envoyer()
    expect(fait.statut, JSON.stringify(fait.corps)).toBe(200)
    const reprises = await prisma.fertilisant.findMany({ where: { userId: cible }, select: { id: true, nom: true, n: true, densite: true, nDisponiblePct: true } })
    expect(reprises).toEqual([{ id: expect.not.stringMatching(ficheA), nom: `Mon compost ${marque}`, n: 1.2, densite: 0.6, nDisponiblePct: 10 }])
    const apports = await prisma.fertilisation.findMany({ where: { userId: cible }, select: { fertilisantId: true, quantite: true }, orderBy: { date: 'asc' } })
    expect(apports).toEqual([{ fertilisantId: reprises[0].id, quantite: 30 }, { fertilisantId: CATALOGUE, quantite: 5 }])
    // Un second import ne double ni la fiche ni les apports.
    const encore = await envoyer()
    expect(encore.corps).toMatchObject({ ignores: 0 })
    expect(await prisma.fertilisant.count({ where: { userId: cible } })).toBe(1)
    expect(await prisma.fertilisation.count({ where: { userId: cible } })).toBe(2)
    // La fiche de la ferme d'origine n'a pas bougé.
    expect(await prisma.fertilisant.findUnique({ where: { id: ficheA }, select: { userId: true } })).toEqual({ userId: a })
  })

  it('la sauvegarde complète emporte ses fiches ; restaurée sur un autre compte, elles y sont recréées avec leurs liens', async () => {
    const sauvegarde = await exportAccount(a)
    const fiches = (sauvegarde.data.Fertilisant ?? []).filter((f) => String(f.nom).includes(marque))
    expect(fiches.map((f) => [f.id, f.userId]).sort()).toEqual([[CATALOGUE, null], [ficheA, a]].sort())
    expect(JSON.stringify(sauvegarde.data.Fertilisant)).not.toContain(ficheB)

    // Export en tableaux : les fiches de la ferme voyagent, le catalogue non.
    const { fichiers } = await exporterDonneesTabulaires(a)
    const tableau = fichiers.find((f) => f.modele === 'Fertilisant')
    expect(tableau).toMatchObject({ lignes: 1 })

    const cible = await membre()
    const bilan = await importAccount(cible, sauvegarde)
    expect(bilan.imported.Fertilisant).toBe(1)
    const copie = await prisma.fertilisant.findFirstOrThrow({ where: { userId: cible }, select: { id: true, nom: true, n: true } })
    expect(copie).toMatchObject({ nom: `Mon compost ${marque}`, n: 1.2 })
    expect(copie.id).not.toBe(ficheA)
    const liens = await prisma.intervention.findMany({ where: { userId: cible, type: 'fertilisation' }, select: { fertilisantId: true }, orderBy: { date: 'asc' } })
    expect(liens.map((l) => l.fertilisantId)).toEqual([copie.id, CATALOGUE])
    expect(await prisma.userStockFertilisant.findMany({ where: { userId: cible }, select: { fertilisantId: true, stock: true } })).toEqual([{ fertilisantId: copie.id, stock: 40 }])
    expect((await prisma.fertilisation.findMany({ where: { userId: cible }, select: { fertilisantId: true }, orderBy: { date: 'asc' } })).map((f) => f.fertilisantId)).toEqual([copie.id, CATALOGUE])
  })

  it("une sauvegarde d'avant le 2026-12-31, sans nom de fiche, se restaure : l'identifiant en tenait lieu", async () => {
    const sauvegarde = await exportAccount(a)
    // Telle qu'elle sortait avant : ni nom, ni propriétaire, ni drapeau.
    sauvegarde.data.Fertilisant = (sauvegarde.data.Fertilisant ?? [])
      .filter((f) => f.id === CATALOGUE)
      .map((f) => sansChamps(f, 'nom', 'nomNormalise', 'userId', 'actif', 'nDisponiblePct'))
    sauvegarde.data.Intervention = (sauvegarde.data.Intervention ?? []).filter((i) => i.fertilisantId !== ficheA)
    sauvegarde.data.Fertilisation = (sauvegarde.data.Fertilisation ?? []).filter((f) => f.fertilisantId === CATALOGUE)
    sauvegarde.data.UserStockFertilisant = []
    const cible = await membre()
    await importAccount(cible, sauvegarde)
    expect((await prisma.fertilisation.findMany({ where: { userId: cible }, select: { fertilisantId: true } }))).toEqual([{ fertilisantId: CATALOGUE }])
    expect(await prisma.fertilisant.findUnique({ where: { id: CATALOGUE }, select: { nom: true, userId: true } })).toEqual({ nom: CATALOGUE, userId: null })
  })

  it("l'équipe Gleba tient le catalogue : elle y ajoute une fiche, la corrige et la retire pour tous", async () => {
    entrer(admin, 'ADMIN')
    const commune = await creer({ nom: `Nouveau au catalogue ${marque}`, partage: true, n: 4 })
    expect(commune.statut).toBe(201)
    expect(commune.corps.data).toMatchObject({ personnel: false })
    expect((await modifier({ id: commune.corps.data.id, n: 5 })).statut).toBe(200)
    entrer(a)
    expect((await lister()).map((f) => [f.nom, f.n])).toContainEqual([`Nouveau au catalogue ${marque}`, 5])
    expect((await noter({ plancheId: plancheA, fertilisantId: commune.corps.data.id, date: '2026-05-05' })).statut).toBe(201)

    // Citée par une ferme : la retirer la désactive pour tous, sans effacer l'apport.
    entrer(admin, 'ADMIN')
    expect((await retirer(commune.corps.data.id)).corps).toMatchObject({ supprime: false })
    // Même citée par rien, une fiche du catalogue n'est pas effacée : le jeu de départ la recréerait.
    const essai = await creer({ nom: `Essai du catalogue ${marque}`, partage: true })
    expect((await retirer(essai.corps.data.id)).corps).toMatchObject({ supprime: false })
    expect(await prisma.fertilisant.findUnique({ where: { id: essai.corps.data.id }, select: { actif: true, userId: true } })).toEqual({ actif: false, userId: null })
    expect((await lister('?inactifs=1')).map((f) => [f.nom, f.actif])).toContainEqual([`Nouveau au catalogue ${marque}`, false])
    entrer(a)
    // Une ferme ne voit plus la fiche retirée du catalogue, même avec les siennes retirées.
    expect((await lister('?inactifs=1')).map((f) => f.nom)).not.toContain(`Nouveau au catalogue ${marque}`)
    expect((await chargerApports(prisma, a, { annee: 2026 })).map((x) => x.libelle)).toContain(`Nouveau au catalogue ${marque}`)
  })

  it('supprimer un compte emporte ses fiches, même citées par ses fertilisations, et rien de la ferme voisine', async () => {
    // La ferme B cite sa fiche par les trois portes : journal, import (clé RESTRICT) et stock.
    entrer(b)
    expect((await noter({ plancheId: plancheB, fertilisantId: ficheB })).statut).toBe(201)
    await prisma.fertilisation.create({ data: { userId: b, plancheId: plancheB, fertilisantId: ficheB, date: jour('2026-02-01'), quantite: 12 } })
    expect((await noterStock(requete('/api/stocks', 'PATCH', { type: 'fertilisant', id: ficheB, stock: 5 }))).status).toBe(200)

    await prisma.user.delete({ where: { id: b } })

    expect(await prisma.fertilisant.count({ where: { id: ficheB } })).toBe(0)
    expect(await prisma.fertilisation.count({ where: { userId: b } })).toBe(0)
    expect(await prisma.userStockFertilisant.count({ where: { fertilisantId: ficheB } })).toBe(0)
    // Le catalogue et la ferme A sont intacts.
    expect(await prisma.fertilisant.count({ where: { id: { in: [CATALOGUE, ficheA] } } })).toBe(2)
    expect(await prisma.intervention.count({ where: { userId: a, fertilisantId: ficheA } })).toBe(1)
  })

  it("la base elle-même refuse un second nom identique dans une ferme, et laisse le catalogue à ses doublons d'avant", async () => {
    const cle = nomEtCleReferentiel(`Mon compost ${marque}`)
    await expect(prisma.fertilisant.create({ data: { ...cle, userId: a } })).rejects.toMatchObject({ code: 'P2002' })
    // Le catalogue n'a pas d'index unique : ses doublons historiques y restent, désactivés.
    const doublon = await prisma.fertilisant.create({ data: { id: `Doublon ${marque}`, ...nomEtCleReferentiel(CATALOGUE), actif: false } })
    expect(doublon.userId).toBeNull()
  })
})
