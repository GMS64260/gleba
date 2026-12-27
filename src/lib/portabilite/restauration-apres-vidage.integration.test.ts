/**
 * « Supprimer mes données de culture », puis restaurer sa sauvegarde (revue du
 * 2026-12-22) : la restauration était refusée dès qu'un stock ou un compteur
 * restait, et dédoublait les parcelles, les stations et les campagnes gardées.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it, vi } from 'vitest'

import { DELETE as vider } from '@/app/api/user/delete-data/route'
import { exportAccount, importAccount, type ExportResult } from '@/lib/account-transfer'
import { normalizeReferentielKey } from '@/lib/normalize'
import prisma from '@/lib/prisma'

const session = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: session.userId, role: 'USER', estProprietaireExploitation: true } } }),
}))

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname.startsWith('/gleba_tests')

const comptes: string[] = []
const especes: string[] = []
async function membre() {
  const id = randomUUID()
  comptes.push(id)
  await prisma.user.create({ data: { id, email: `${id}@example.invalid`, name: 'Membre fictif' } })
  return id
}
const carre = JSON.stringify({ type: 'Polygon', coordinates: [[[0, 0], [0, 1], [1, 1], [0, 0]]] })

/** Une ferme de maraîchage : ce que le vidage efface, et ce qu'il garde. */
async function ferme(userId: string) {
  const nom = `Espèce ${randomUUID().slice(0, 8)}`
  const espece = await prisma.espece.create({ data: { nom, nomNormalise: normalizeReferentielKey(nom) } })
  especes.push(espece.id)
  const variete = await prisma.variete.create({ data: { nom: `Variété ${nom}`, nomNormalise: normalizeReferentielKey(`Variété ${nom}`), especeId: espece.id } })
  const parcelle = await prisma.parcelleGeo.create({ data: { userId, nom: 'Parcelle du bas', geometry: carre } })
  const planche = await prisma.planche.create({ data: { userId, nom: 'P1', parcelleGeoId: parcelle.id } })
  const culture = await prisma.culture.create({ data: { userId, especeId: espece.id, varieteId: variete.id, plancheId: planche.id } })
  const planche2 = await prisma.planche.create({ data: { userId, nom: 'P2', parcelleGeoId: parcelle.id } })
  const culture2 = await prisma.culture.create({ data: { userId, especeId: espece.id, plancheId: planche2.id } })
  await prisma.recolte.create({ data: { userId, especeId: espece.id, cultureId: culture.id, quantite: 3, date: new Date('2026-07-01') } })
  const intervention = await prisma.intervention.create({ data: { userId, type: 'traitement_phyto', doseAppliquee: 2, operateurId: userId, cultureId: culture.id, plancheId: planche.id, parcelleId: parcelle.id } })
  await prisma.userStockEspece.create({ data: { userId, especeId: espece.id, inventaire: 12, dateInventaire: new Date('2026-07-02'), rendement: 2 } })
  await prisma.userStockVariete.create({ data: { userId, varieteId: variete.id, stockGraines: 40 } })
  await prisma.stationMeteo.create({ data: { userId, nom: 'Station', provider: 'ecowitt', stationId: 'essai' } })
  await prisma.sequenceFacture.create({ data: { userId, exercice: 2026, type: 'DEVIS', prochainNum: 5, prefixe: 'D-2026-' } })
  await prisma.maladieElevage.create({ data: { userId, code: 'ESSAI', nom: 'Maladie fictive' } })
  const exploitation = await prisma.exploitation.create({ data: {
    userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'micro-BA', regimeTva: 'reel-normal', siren: '000000000', siret: '00000000000000', adresseSiege: '1 rue fictive', codePostal: '00000', ville: 'Essai', emailContact: 'ferme@example.invalid',
  } })
  const lieu = await prisma.lieuDetentionElevage.create({ data: { exploitationId: exploitation.id, nom: 'Site fictif' } })
  await prisma.regimeTvaPeriode.create({ data: { userId, regimeTva: 'reel-normal', origine: 'reprise' } })
  const arbre = await prisma.arbre.create({ data: { userId, nom: 'Pommier', type: 'fruitier', posX: 0, posY: 0 } })
  const bois = await prisma.productionBois.create({ data: { userId, arbreId: arbre.id, type: 'elagage', volumeStere: 5 } })
  await prisma.livraisonLait.create({ data: { userId, date: new Date('2026-07-03'), litres: 120.5 } })
  await prisma.registrePhytoHistorique.create({ data: { userId, source: 'intervention', sourceId: intervention.id, action: 'modification', avant: { type: 'essai' } } })
  return { especeId: espece.id, parcelleId: parcelle.id, interventionId: intervention.id, exploitationId: exploitation.id, lieuId: lieu.id, arbreId: arbre.id, boisId: bois.id, cultureId: culture.id, culture2Id: culture2.id, planche2Id: planche2.id }
}

const sauvegarder = async (userId: string): Promise<ExportResult> => JSON.parse(JSON.stringify(await exportAccount(userId)))
async function viderDonnees(userId: string) {
  session.userId = userId
  expect((await vider()).status).toBe(200)
}
const compter = async (userId: string) => ({
  planches: await prisma.planche.count({ where: { userId } }),
  cultures: await prisma.culture.count({ where: { userId } }),
  recoltes: await prisma.recolte.count({ where: { userId } }),
  parcelles: await prisma.parcelleGeo.count({ where: { userId } }),
  interventions: await prisma.intervention.count({ where: { userId } }),
  stocksEspece: await prisma.userStockEspece.count({ where: { userId } }),
  stocksVariete: await prisma.userStockVariete.count({ where: { userId } }),
  stations: await prisma.stationMeteo.count({ where: { userId } }),
  compteurs: await prisma.sequenceFacture.count({ where: { userId } }),
  maladies: await prisma.maladieElevage.count({ where: { userId } }),
  lieux: await prisma.lieuDetentionElevage.count({ where: { exploitation: { userId } } }),
  historique: await prisma.registrePhytoHistorique.count({ where: { userId } }),
  arbres: await prisma.arbre.count({ where: { userId } }),
  bois: await prisma.productionBois.count({ where: { userId } }),
  livraisonsLait: await prisma.livraisonLait.count({ where: { userId } }),
  regimesTva: await prisma.regimeTvaPeriode.count({ where: { userId } }),
})

describe.skipIf(!active)('restaurer sa sauvegarde après avoir supprimé ses données de culture', () => {
  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: comptes } } })
    await prisma.espece.deleteMany({ where: { id: { in: especes } } })
    await prisma.$disconnect()
  })

  it('rend la ferme telle que sauvegardée : ni refus, ni doublon, liens renoués', async () => {
    const userId = await membre()
    const { especeId, parcelleId, interventionId, exploitationId, lieuId, arbreId, boisId, cultureId, culture2Id, planche2Id } = await ferme(userId)
    const avant = await compter(userId)
    const fichier = await sauvegarder(userId)
    // Le lot de bois perd son arbre, puis est entamé.
    await prisma.arbre.delete({ where: { id: arbreId } })
    await prisma.productionBois.update({ where: { id: boisId }, data: { stockDisponibleCommercial: 3 } })
    // Un traitement corrigé vers une autre culture, un autre saisi depuis, une station remplacée.
    await prisma.intervention.update({ where: { id: interventionId }, data: { cultureId: culture2Id, plancheId: planche2Id, localisationRegistre: 'P2' } })
    const ajoutee = await prisma.intervention.create({ data: { userId, type: 'traitement_phyto', dar: 14, cultureId } })
    await prisma.stationMeteo.updateMany({ where: { userId }, data: { active: false } })
    await prisma.stationMeteo.create({ data: { userId, nom: 'Station 2', provider: 'ecowitt', stationId: 'essai-2' } })
    await viderDonnees(userId)
    // Depuis la sauvegarde : une correction, une parcelle en plus, trois devis numérotés.
    await prisma.parcelleGeo.update({ where: { id: parcelleId }, data: { nom: 'Renommée depuis' } })
    await prisma.parcelleGeo.create({ data: { userId, nom: 'Nouvelle parcelle', geometry: carre } })
    await prisma.sequenceFacture.updateMany({ where: { userId }, data: { prochainNum: 8 } })
    // Une dose rectifiée au registre, un autre régime de TVA, un nom de lieu repris par un autre lieu.
    await prisma.intervention.update({ where: { id: interventionId }, data: { doseAppliquee: 3 } })
    await prisma.exploitation.update({ where: { id: exploitationId }, data: { regimeTva: 'franchise-293b' } })
    await prisma.regimeTvaPeriode.create({ data: { userId, regimeTva: 'franchise-293b', dateEffet: new Date('2026-10-01') } })
    await prisma.lieuDetentionElevage.update({ where: { id: lieuId }, data: { nom: 'Chèvrerie' } })
    await prisma.lieuDetentionElevage.create({ data: { exploitationId, nom: 'Site fictif' } })

    const { skipped, warnings } = await importAccount(userId, fichier)

    expect(await compter(userId)).toEqual({ ...avant, parcelles: avant.parcelles + 1, lieux: avant.lieux + 1, interventions: avant.interventions + 1, stations: avant.stations + 1 })
    expect(skipped.UserStockEspece).toBeUndefined()
    expect(warnings.filter((w) => w.includes('ignorée'))).toEqual([])
    expect(await prisma.parcelleGeo.findUnique({ where: { id: parcelleId } })).toMatchObject({ nom: 'Parcelle du bas' })
    const planche = await prisma.planche.findFirstOrThrow({ where: { userId, nom: 'P1' } })
    const culture = await prisma.culture.findFirstOrThrow({ where: { userId, plancheId: planche.id } })
    const planche2 = await prisma.planche.findFirstOrThrow({ where: { userId, nom: 'P2' } })
    const culture2 = await prisma.culture.findFirstOrThrow({ where: { userId, plancheId: planche2.id } })
    expect(planche.parcelleGeoId).toBe(parcelleId)
    // Gardée par le vidage, elle avait perdu sa culture et sa planche, pas son opérateur : elle retrouve celles de la correction.
    expect(await prisma.intervention.findUnique({ where: { id: interventionId } })).toMatchObject({ cultureId: culture2.id, plancheId: planche2.id, operateurId: userId })
    // Le délai avant récolte d'un traitement saisi depuis suit la culture revenue.
    expect(await prisma.intervention.findUnique({ where: { id: ajoutee.id } })).toMatchObject({ cultureId: culture.id, dar: 14 })
    expect(await prisma.stationMeteo.findMany({ where: { userId, active: true }, select: { nom: true } })).toEqual([{ nom: 'Station' }])
    // Le registre ne se réécrit pas en silence : la dose rectifiée reste, et la restauration le dit.
    expect(await prisma.intervention.findUnique({ where: { id: interventionId } })).toMatchObject({ doseAppliquee: 3 })
    expect(warnings.filter((w) => w.includes('au registre'))).toHaveLength(1)
    // L'historique de TVA suit la fiche restaurée.
    expect(await prisma.exploitation.findUnique({ where: { id: exploitationId } })).toMatchObject({ regimeTva: 'reel-normal' })
    expect(await prisma.regimeTvaPeriode.findMany({ where: { userId }, select: { regimeTva: true, dateEffet: true } })).toEqual([{ regimeTva: 'reel-normal', dateEffet: null }])
    const arbre = await prisma.arbre.findFirstOrThrow({ where: { userId } })
    expect(await prisma.productionBois.findUnique({ where: { id: boisId } })).toMatchObject({ arbreId: arbre.id, stockDisponibleCommercial: null })
    expect(await prisma.userStockEspece.findFirst({ where: { userId, especeId } })).toMatchObject({ inventaire: 12, rendement: 2 })
    // Un numéro déjà donné ne ressert pas.
    expect((await prisma.sequenceFacture.findFirstOrThrow({ where: { userId } })).prochainNum).toBe(8)
  })

  it('un lot de bois entamé dont l’arbre est encore là ne bloque pas le vidage : il garde son reliquat, puis retrouve son arbre', async () => {
    const userId = await membre()
    const { boisId } = await ferme(userId)
    // 2 stères sur 5 brûlés à la ferme.
    await prisma.mouvementStockCommercial.create({ data: { userId, nature: 'utilise', boisId, articleStockType: 'bois', articleStockId: String(boisId), sourceNom: 'Bois', unite: 'stère', quantite: 2, cleIdempotence: randomUUID() } })
    await prisma.productionBois.update({ where: { id: boisId }, data: { stockDisponibleCommercial: 3 } })
    const fichier = await sauvegarder(userId)

    await viderDonnees(userId)

    expect(await prisma.arbre.count({ where: { userId } })).toBe(0)
    expect(await prisma.productionBois.findUnique({ where: { id: boisId } })).toMatchObject({ arbreId: null, volumeStere: 5, stockDisponibleCommercial: 3 })
    await importAccount(userId, fichier)
    const arbre = await prisma.arbre.findFirstOrThrow({ where: { userId } })
    expect(await prisma.productionBois.findMany({ where: { userId } })).toMatchObject([{ id: boisId, arbreId: arbre.id, stockDisponibleCommercial: 3 }])
  })

  it("restaurée une seconde fois, elle rend sa culture au traitement ; celui qu'elle ne connaît pas est signalé", async () => {
    const userId = await membre()
    const { interventionId, cultureId } = await ferme(userId)
    const fichier = await sauvegarder(userId)
    const ajoutee = await prisma.intervention.create({ data: { userId, type: 'traitement_phyto', dar: 14, cultureId } })
    const avertissements: string[][] = []
    for (let passage = 0; passage < 2; passage++) {
      await viderDonnees(userId)
      avertissements.push((await importAccount(userId, fichier)).warnings.filter((w) => w.startsWith('À vérifier')))
      const planche = await prisma.planche.findFirstOrThrow({ where: { userId, nom: 'P1' } })
      const culture = await prisma.culture.findFirstOrThrow({ where: { userId, plancheId: planche.id } })
      expect(await prisma.intervention.findUnique({ where: { id: interventionId } })).toMatchObject({ cultureId: culture.id, plancheId: planche.id })
      if (passage === 0) expect(await prisma.intervention.findUnique({ where: { id: ajoutee.id } })).toMatchObject({ cultureId: culture.id })
    }
    expect(avertissements.map((liste) => liste.length)).toEqual([0, 1])
    expect(await prisma.intervention.count({ where: { userId } })).toBe(2)
  })

  it("la même sauvegarde, restaurée deux fois sur une autre instance et vidée entre-temps, n'y dédouble rien", async () => {
    const source = await membre()
    await ferme(source)
    const avant = await compter(source)
    const fichier = await sauvegarder(source)
    // Autre instance : le compte d'origine n'y est pas.
    await prisma.user.delete({ where: { id: source } })
    const autre = await membre()

    await importAccount(autre, fichier)
    expect(await compter(autre)).toEqual(avant)
    await viderDonnees(autre)
    // Une parcelle renommée reste la même : ses interventions ne sont pas dédoublées.
    await prisma.parcelleGeo.updateMany({ where: { userId: autre }, data: { nom: 'Renommée depuis' } })
    await importAccount(autre, fichier)

    expect(await compter(autre)).toEqual(avant)
    const planche = await prisma.planche.findFirstOrThrow({ where: { userId: autre, nom: 'P1' } })
    expect(await prisma.intervention.findFirst({ where: { userId: autre } })).toMatchObject({ plancheId: planche.id })
    expect(await prisma.parcelleGeo.findFirst({ where: { userId: autre } })).toMatchObject({ id: planche.parcelleGeoId, nom: 'Parcelle du bas' })
  })

  it("un fichier retouché n'atteint jamais les lignes d'un autre compte", async () => {
    const victime = await membre()
    await ferme(victime)
    const lire = async () => ({
      parcelles: await prisma.parcelleGeo.findMany({ where: { userId: victime } }),
      stations: await prisma.stationMeteo.findMany({ where: { userId: victime } }),
      interventions: await prisma.intervention.findMany({ where: { userId: victime } }),
      stocks: await prisma.userStockEspece.findMany({ where: { userId: victime } }),
      lieux: await prisma.lieuDetentionElevage.findMany({ where: { exploitation: { userId: victime } } }),
    })
    const avant = await lire()
    const fichier = await sauvegarder(victime)
    const attaquant = await membre()
    // Le fichier prétend venir du compte qui restaure, avec les identifiants de la victime.
    fichier.sourceUserId = attaquant
    for (const lignes of Object.values(fichier.data)) for (const ligne of lignes) if (ligne.userId === victime) ligne.userId = attaquant
    for (const parcelle of fichier.data.ParcelleGeo) parcelle.nom = 'Détournée'
    for (const lieu of fichier.data.LieuDetentionElevage) lieu.nom = 'Détourné'

    // La version publique refuse un identifiant déjà pris, la version hébergée en crée un neuf.
    await importAccount(attaquant, fichier).catch(() => undefined)

    expect(await lire()).toEqual(avant)
    expect(await prisma.parcelleGeo.count({ where: { userId: attaquant, id: { in: avant.parcelles.map((p) => p.id) } } })).toBe(0)
  })
})
