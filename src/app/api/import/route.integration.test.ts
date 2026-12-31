/**
 * Export JSON puis import, sur PostgreSQL (FB-9HDSM6, FB-RFW8YY, FB-IYNLL0) :
 * chaque valeur exportée revient, un second import n'ajoute rien, l'aperçu
 * n'écrit rien, et un arbre qui revient après un vidage reprend sa dépense.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId, acteurId: identite.userId, role: 'USER', peutEcrireExploitation: true, estProprietaireExploitation: true } } }),
}))

import prisma from '@/lib/prisma'
import { GET as exporter } from '@/app/api/export/route'
import { LISTES_PARTIELLES } from '@/lib/import/listes-partielles'
import { POST } from './route'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const jour = (texte: string) => new Date(`${texte}T00:00:00.000Z`)

const compte = async () => {
  const id = randomUUID()
  await prisma.user.create({ data: { id, email: `${id}@example.invalid` } })
  return id
}
const lireExport = async (userId: string) => {
  identite.userId = userId
  const reponse = await exporter(new NextRequest('http://localhost/api/export?format=json'))
  expect(reponse.status).toBe(200)
  return JSON.parse(await reponse.text())
}
const importer = async (userId: string, fichier: unknown, suffixe = '') => {
  identite.userId = userId
  const form = new FormData()
  form.set('file', new File([JSON.stringify(fichier)], 'export.json', { type: 'application/json' }))
  const reponse = await POST(new NextRequest(`http://localhost/api/import${suffixe}`, { method: 'POST', body: form }))
  return { status: reponse.status, corps: await reponse.json() }
}
const compter = async (userId: string) => ({
  planches: await prisma.planche.count({ where: { userId } }),
  cultures: await prisma.culture.count({ where: { userId } }),
  recoltes: await prisma.recolte.count({ where: { userId } }),
  fertilisations: await prisma.fertilisation.count({ where: { userId } }),
  analyses: await prisma.analyseSol.count({ where: { userId } }),
  objetsJardin: await prisma.objetJardin.count({ where: { userId } }),
  arbres: await prisma.arbre.count({ where: { userId } }),
})
/** Une ligne sans ce qui change d'un compte à l'autre. */
const sans = (ligne: Record<string, unknown>, ...champs: string[]) => {
  const reste = { ...ligne }
  for (const champ of ['id', 'userId', 'updatedAt', 'version', 'parcelleGeoId', 'zoneId', 'plancheId', 'cultureId', 'recolteOrigineId', ...champs]) delete reste[champ]
  return reste
}

/** Fiche de fertilisant d'essai : depuis le 2026-12-31 une fiche porte un nom distinct de sa clé. */
const ficheNommee = (id: string) => ({ id, nom: id, nomNormalise: id.toLowerCase() })

describe.skipIf(!active)('export JSON puis import sur PostgreSQL', () => {
  const marque = randomUUID().slice(0, 8)
  const especeId = `Espèce fictive ${marque}`
  const fertilisantId = `Compost fictif ${marque}`
  let source = ''

  beforeAll(async () => {
    await prisma.espece.create({ data: { id: especeId, type: 'legume' } })
    await prisma.fertilisant.create({ data: { ...ficheNommee(fertilisantId), prix: 2 } })
  })
  afterAll(async () => { await prisma.$disconnect() })

  beforeEach(async () => {
    source = await compte()
    const parcelle = await prisma.parcelleGeo.create({ data: { userId: source, nom: 'Grand pré', geometry: '{}' } })
    const zone = await prisma.zoneVerger.create({ data: { userId: source, nom: 'Haut' } })
    const planche = await prisma.planche.create({ data: {
      userId: source, nom: 'P1', largeur: 0.75, longueur: 10, surface: 7.5, parcelleGeoId: parcelle.id, argile: 22, phSol: 6.4,
      statutBio: 'C2', dateDebutConversion: jour('2025-04-01'), certificateur: 'Organisme fictif',
    } })
    const culture = await prisma.culture.create({ data: {
      userId: source, especeId, plancheId: planche.id, annee: 2026, dateSemis: jour('2026-03-12'), dateSemisPlan: jour('2026-04-02'), semisFait: true, quantite: 40,
    } })
    const saisie = await prisma.recolte.create({ data: { userId: source, especeId, cultureId: culture.id, date: jour('2026-06-20'), quantite: 6, unite: 'kg', statutBioSnapshot: 'C2', datePeremption: jour('2026-06-30') } })
    const lot = { userId: source, especeId, cultureId: culture.id, date: saisie.date, createdAt: saisie.createdAt, unite: 'kg', recolteOrigineId: saisie.id }
    await prisma.recolte.create({ data: { ...lot, quantite: 4, statut: 'vendu', dateVente: jour('2026-06-22'), prixKg: 3, prixTotal: 12, clientNom: 'Client fictif' } })
    await prisma.recolte.create({ data: { ...lot, quantite: 1, statut: 'perte', dateSortie: jour('2026-06-25') } })
    await prisma.fertilisation.create({ data: { userId: source, plancheId: planche.id, fertilisantId, date: jour('2026-02-10'), quantite: 5 } })
    await prisma.analyseSol.create({ data: { userId: source, nom: 'Analyse fictive', plancheId: planche.id, ph: 6.4 } })
    await prisma.objetJardin.create({ data: { userId: source, type: 'serre', nom: 'Tunnel', largeur: 8, longueur: 20, posX: 3, posY: 4, parcelleGeoId: parcelle.id } })
    await prisma.arbre.create({ data: {
      userId: source, nom: 'Pommier', type: 'fruitier', espece: 'Pommier', posX: 1, posY: 2, productif: false, gpsLat: 43.123456, gpsLng: -0.654321,
      circonferenceCm: 18.5, prixAchat: 27.5, dateAchat: jour('2024-11-20'), anneeProduction: 2028, rendementMoyen: 45, autofertile: true, parcelleGeoId: parcelle.id, zoneId: zone.id,
    } })
    // Un second arbre du même nom : deux arbres distincts.
    await prisma.arbre.create({ data: { userId: source, nom: 'Pommier', type: 'fruitier', espece: 'Pommier', posX: 1, posY: 2 } })
  })

  it("l'export nomme toutes ses listes : aucune ne part sans être annoncée à l'écran", async () => {
    const fichier = await lireExport(source)
    const referentiels = ['familles', 'fournisseurs', 'especes', 'varietes', 'itps', 'rotations', 'rotationDetails', 'fertilisants', 'associations', 'associationDetails']
    const listes = Object.keys(fichier).filter((cle) => Array.isArray(fichier[cle]) && !referentiels.includes(cle))
    expect(listes.sort()).toEqual(Object.keys(LISTES_PARTIELLES).sort())
  })

  it('un autre compte reçoit chaque valeur, rattachée à sa parcelle et à sa zone du même nom', async () => {
    const fichier = await lireExport(source)
    const cible = await compte()
    const parcelle = await prisma.parcelleGeo.create({ data: { userId: cible, nom: 'Grand pré', geometry: '{}' } })
    await prisma.zoneVerger.create({ data: { userId: cible, nom: 'Bas' } })
    const zone = await prisma.zoneVerger.create({ data: { userId: cible, nom: 'Haut' } })

    const apercu = await importer(cible, fichier, '?apercu=1')
    expect(apercu.status, JSON.stringify(apercu.corps)).toBe(200)
    expect(apercu.corps).toMatchObject({ apercu: true, crees: 10, dejaPresents: 0, ignores: 0 })
    expect(apercu.corps.contenu).toEqual(['1 planche', '1 culture', '3 récoltes', '1 fertilisation', '1 analyse de sol', '1 objet du plan', '2 arbres du verger, dont 1 avec position GPS'])
    expect(await compter(cible)).toEqual({ planches: 0, cultures: 0, recoltes: 0, fertilisations: 0, analyses: 0, objetsJardin: 0, arbres: 0 })
    expect(await prisma.depenseManuelle.count({ where: { userId: cible } })).toBe(0)

    const { status, corps } = await importer(cible, fichier)
    expect(status, JSON.stringify(corps)).toBe(200)
    expect(corps.message).toBe('10 enregistrements importés')
    expect(corps.avertissements).toEqual(apercu.corps.avertissements)

    // Arbres : toutes les colonnes, dont « non productif », GPS, prix et rendement.
    const arbres = async (userId: string) => (await prisma.arbre.findMany({ where: { userId }, orderBy: { id: 'asc' } })).map((a) => sans(a))
    expect(await arbres(cible)).toEqual(await arbres(source))
    expect(await prisma.arbre.findFirst({ where: { userId: cible, productif: false } })).toMatchObject({ parcelleGeoId: parcelle.id, zoneId: zone.id, prixAchat: 27.5, anneeProduction: 2028 })
    // Son prix est aussi une dépense, à sa date d'achat, comme à la création d'un arbre.
    expect(await prisma.depenseManuelle.findMany({ where: { userId: cible, sourceType: 'achat_arbre' }, select: { montant: true, date: true } })).toEqual([{ montant: 27.5, date: jour('2024-11-20') }])

    const planche = await prisma.planche.findFirstOrThrow({ where: { userId: cible } })
    expect(sans(planche)).toEqual(sans(await prisma.planche.findFirstOrThrow({ where: { userId: source } })))
    expect(planche.parcelleGeoId).toBe(parcelle.id)
    const culture = await prisma.culture.findFirstOrThrow({ where: { userId: cible } })
    expect(sans(culture)).toEqual(sans(await prisma.culture.findFirstOrThrow({ where: { userId: source } })))
    expect(culture.plancheId).toBe(planche.id)
    expect((await prisma.objetJardin.findFirstOrThrow({ where: { userId: cible } })).parcelleGeoId).toBe(parcelle.id)

    // Récoltes : la vendue et la perdue ne reviennent pas en stock ; la vente reste en comptabilité.
    const recoltes = await prisma.recolte.findMany({ where: { userId: cible }, orderBy: { quantite: 'desc' } })
    expect(recoltes.map((r) => [r.quantite, r.statut, r.prixTotal, r.clientNom])).toEqual([[6, 'en_stock', null, null], [4, 'vendu', null, 'Client fictif'], [1, 'perte', null, null]])
    expect(recoltes.slice(1).every((r) => r.recolteOrigineId === recoltes[0].id && r.cultureId === culture.id)).toBe(true)
    expect(recoltes[0]).toMatchObject({ statutBioSnapshot: 'C2', datePeremption: jour('2026-06-30') })
    expect(await prisma.venteManuelle.count({ where: { userId: cible } })).toBe(0)
    expect(corps.avertissements.join(' ')).toContain('1 récolte vendue revient hors du stock')
  })

  it("le même fichier importé une seconde fois n'ajoute rien, même après une correction", async () => {
    const fichier = await lireExport(source)
    const cible = await compte()
    await importer(cible, fichier)
    const avant = await compter(cible)
    const arbre = await prisma.arbre.findFirstOrThrow({ where: { userId: cible, productif: false } })
    await prisma.arbre.update({ where: { id: arbre.id }, data: { hauteur: 2.4 } })

    const { corps } = await importer(cible, fichier)
    expect(corps).toMatchObject({ crees: 0, dejaPresents: 10, ignores: 0 })
    expect(corps.message).toBe('0 enregistrement importé, 10 déjà présents et laissés tels quels')
    expect(await compter(cible)).toEqual(avant)
    expect((await prisma.arbre.findUniqueOrThrow({ where: { id: arbre.id } })).hauteur).toBe(2.4)
    expect(await prisma.depenseManuelle.count({ where: { userId: cible, sourceType: 'achat_arbre' } })).toBe(1)
  })

  it('un fichier exporté avant la date de création ne crée pas non plus de doublon', async () => {
    const fichier = await lireExport(source)
    for (const liste of Object.keys(LISTES_PARTIELLES)) for (const ligne of fichier[liste]) { delete ligne.createdAt; delete ligne.parcelleNom; delete ligne.zoneNom }
    const cible = await compte()
    const premier = await importer(cible, fichier)
    expect(premier.corps).toMatchObject({ crees: 10, dejaPresents: 0 })
    expect(premier.corps.avertissements).toContain('3 lignes reviennent sans parcelle : aucune parcelle de ce compte ne porte ce nom. Rattachez-les depuis le plan.')
    expect((await importer(cible, fichier)).corps).toMatchObject({ crees: 0, dejaPresents: 10 })
  })

  it('des lignes nouvelles du même fichier se rattachent à la culture déjà là', async () => {
    const fichier = await lireExport(source)
    const cible = await compte()
    await importer(cible, { ...fichier, recoltes: fichier.recoltes.slice(0, 1) })
    const { corps } = await importer(cible, fichier)
    expect(corps).toMatchObject({ crees: 2, stats: { recoltes: 2, cultures: 0 } })
    const cultures = await prisma.culture.findMany({ where: { userId: cible }, include: { recoltes: true } })
    expect(cultures.map((c) => c.recoltes.length)).toEqual([3])
  })

  it('un lot vendu en partie et une planche renommée depuis le fichier ne reviennent pas en double', async () => {
    const lot = await prisma.recolte.findFirstOrThrow({ where: { userId: source, statut: 'en_stock' } })
    const fichier = await lireExport(source)
    await prisma.recolte.update({ where: { id: lot.id }, data: { quantite: 2, statut: 'vendu' } })
    await prisma.recolte.create({ data: { userId: source, especeId, cultureId: lot.cultureId, date: lot.date, createdAt: lot.createdAt, unite: 'kg', quantite: 4, recolteOrigineId: lot.id } })
    await prisma.planche.updateMany({ where: { userId: source }, data: { nom: 'P1 bis' } })
    const avant = await compter(source)

    const { corps } = await importer(source, fichier)
    expect(corps, JSON.stringify(corps)).toMatchObject({ crees: 0, dejaPresents: 10, ignores: 0, avertissements: [] })
    expect(await compter(source)).toEqual(avant)
    expect((await prisma.planche.findFirstOrThrow({ where: { userId: source } })).nom).toBe('P1 bis')
    expect((await prisma.recolte.aggregate({ where: { userId: source, statut: 'en_stock' }, _sum: { quantite: true } }))._sum.quantite).toBe(4)
  })

  it('un traitement gardé au registre ne contrôle plus la culture ni l’arbre revenus : l’import le dit', async () => {
    const culture = await prisma.culture.findFirstOrThrow({ where: { userId: source } })
    const traitement = { userId: source, type: 'traitement_phyto', fait: true, date: jour('2026-06-19'), dar: 7, produitPhyto: 'Produit fictif' }
    await prisma.intervention.create({ data: { ...traitement, cultureId: culture.id } })
    await prisma.intervention.create({ data: { ...traitement, plancheId: culture.plancheId } })
    const arbre = await prisma.arbre.findFirstOrThrow({ where: { userId: source } })
    await prisma.intervention.create({ data: { ...traitement, arbreId: arbre.id } })
    const fichier = await lireExport(source)
    expect((await importer(source, fichier)).corps.avertissements).toEqual([])
    for (const table of [prisma.recolte, prisma.culture, prisma.fertilisation, prisma.planche, prisma.arbre] as { deleteMany(a: object): Promise<unknown> }[]) await table.deleteMany({ where: { userId: source } })
    const { corps } = await importer(source, fichier)
    expect(corps.avertissements.join(' ')).toContain('3 traitements déjà faits ne sont plus reliés à leur culture, à leur planche ou à leur arbre')
  })

  it("un arbre issu d'un lot, d'un rang planté ou d'une bouture retrouve son origine, son repère et sa parcelle", async () => {
    const parcelle = await prisma.parcelleGeo.findFirstOrThrow({ where: { userId: source } })
    const lot = await prisma.lotArbres.create({ data: { userId: source, nom: 'Rang de poiriers', espece: 'Poirier', effectif: 3, parcelleGeoId: parcelle.id } })
    const campagne = await prisma.campagnePlantation.create({ data: { userId: source, nom: 'Poiriers 2026', typeFormation: 'verger', lignes: { create: { userId: source, espece: 'Poirier', nombrePlants: 7 } } }, include: { lignes: true } })
    const bouture = await prisma.materielVegetal.create({ data: { userId: source, nature: 'bouture', nom: 'Poirier du puits', espece: 'Poirier', quantiteInitiale: 30, datePrelevement: jour('2026-01-10') } })
    const origine = { lotOrigineId: lot.id, ligneCampagneId: campagne.lignes[0].id, materielOrigineId: bouture.id }
    const repere = { rang: 'B', place: 8, modeObtention: 'bouture', situationPorteGreffe: 'propres_racines' }
    const { id } = await prisma.arbre.create({ data: { userId: source, nom: 'Poirier 1', type: 'fruitier', espece: 'Poirier', posX: 0, posY: 0, parcelleGeoId: parcelle.id, ...origine, ...repere } })
    const fichier = await lireExport(source)
    expect((await importer(source, fichier)).corps.dejaPresents).toBeGreaterThan(0)
    await prisma.arbre.delete({ where: { id } })

    // Le reste du lot est encore sur la parcelle : l'arbre qui en vient y garde sa place.
    const { corps } = await importer(source, fichier)
    expect(corps.crees).toBe(1)
    expect(await prisma.arbre.findFirstOrThrow({ where: { userId: source, nom: 'Poirier 1' } })).toMatchObject({ parcelleGeoId: parcelle.id, ...origine, ...repere })
    expect(corps.avertissements.join(' ')).not.toContain('dont il est issu')

    // Un autre compte n'a ni ce lot, ni cette plantation, ni cette bouture ; une valeur que la base refuse ne bloque pas le reste.
    const cible = await compte()
    const abime = { ...fichier, arbres: fichier.arbres.map((a: Record<string, unknown>) => (a.nom === 'Poirier 1' ? { ...a, place: 0, modeObtention: 'clonage' } : a)) }
    const ailleurs = await importer(cible, abime)
    expect(ailleurs.status).toBe(200)
    expect(await prisma.arbre.findFirstOrThrow({ where: { userId: cible, nom: 'Poirier 1' } })).toMatchObject({ lotOrigineId: null, ligneCampagneId: null, materielOrigineId: null, rang: 'B', place: null, modeObtention: null, situationPorteGreffe: 'propres_racines' })
    expect(ailleurs.corps.avertissements.join(' ')).toContain('1 arbre revient sans le lien avec le lot, la plantation ou le matériel dont il est issu')
    expect(ailleurs.corps.avertissements.join(' ')).toContain('2 valeurs illisibles ne sont pas reprises')
  })

  it("après « Supprimer mes données de culture », l'arbre qui revient reprend sa dépense d'achat", async () => {
    const { createDepenseFromAchatArbre } = await import('@/lib/auto-compta')
    const arbre = await prisma.arbre.findFirstOrThrow({ where: { userId: source, prixAchat: { not: null } } })
    await createDepenseFromAchatArbre(source, arbre)
    const fichier = await lireExport(source)
    await prisma.recolte.deleteMany({ where: { userId: source } })
    await prisma.culture.deleteMany({ where: { userId: source } })
    await prisma.planche.deleteMany({ where: { userId: source } })
    await prisma.arbre.deleteMany({ where: { userId: source } })

    const { corps } = await importer(source, fichier)
    expect(corps.stats).toMatchObject({ planches: 1, cultures: 1, recoltes: 3, arbres: 2 })
    const revenu = await prisma.arbre.findFirstOrThrow({ where: { userId: source, prixAchat: { not: null } } })
    expect(await prisma.depenseManuelle.findMany({ where: { userId: source, sourceType: 'achat_arbre' }, select: { sourceId: true, montant: true } })).toEqual([{ sourceId: revenu.id, montant: 27.5 }])
    expect(corps.avertissements.join(' ')).not.toContain('comptabilité, à la date')
  })
})
