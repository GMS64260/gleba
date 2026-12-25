import { Prisma } from '@prisma/client'
import { describe, expect, it } from 'vitest'
import { avertissementConservees, avertissementLiensPerdus, LignesRestantes, reecrireLigne, vientDuCompte } from './lignes-restantes'

type Ligne = Record<string, unknown>
const champs = (...noms: string[]) => noms.map((nom) => ({ name: nom.split(':')[0], type: nom.split(':')[1] ?? 'String' }))
const modele = (name: string, ...noms: string[]) => ({ name, pkField: 'id', hasUserId: true, scalarFields: champs('id', 'userId', 'createdAt:DateTime', ...noms) })

const ZONE = modele('ZoneVerger', 'nom', 'parcelleId')
const STOCK = modele('UserStockEspece', 'especeId', 'inventaire')
const COMPTEUR = modele('SequenceLotFromage', 'exercice', 'semaineIso', 'prochainNum')
const LIVRAISON = modele('LivraisonLait', 'litres:Decimal')
const TRAITEMENT = modele('Intervention', 'type', 'fait', 'doseAppliquee', 'localisationRegistre', 'plancheId')
const RELEVE = modele('TentativeImportReleve', 'nomFichier', 'contenu:Bytes')
const LIEU = modele('LieuDetentionElevage', 'exploitationId', 'nom')

const LE = (jour: number) => `2026-07-0${jour}T08:00:00.000Z`
const enBase = (ligne: Ligne) => ({ userId: 'moi', ...ligne, createdAt: new Date(ligne.createdAt as string) })
function lignes(type: typeof ZONE, base: Ligne[], fichier: Ligne[], options: Partial<ConstructorParameters<typeof LignesRestantes>[2]> = {}) {
  const presentes = base.map(enBase)
  const restantes = new LignesRestantes(type, presentes, { fichier, liens: new Map(), memeCompte: true, ...options })
  return { restantes, presentes, prendre: (ligne: Ligne) => restantes.prendre(ligne.id, ligne) }
}

describe('reconnaître une ligne que le compte porte encore', () => {
  it("par son numéro, modifiée depuis, quand la sauvegarde vient du même compte", () => {
    const fichier = [{ id: 3, nom: 'Verger', createdAt: LE(1) }]
    const { prendre, presentes } = lignes(ZONE, [{ id: 3, nom: 'Renommée', createdAt: LE(1) }], fichier)
    expect(prendre(fichier[0])).toBe(presentes[0])
    expect(prendre(fichier[0])).toBeUndefined()
  })

  it("jamais par le seul numéro si le fichier vient d'une autre installation où le compte a le même nom (« admin »)", () => {
    const fichier = [{ id: 3, nom: 'A', createdAt: LE(1) }, { id: 5, nom: 'B', createdAt: LE(2) }, { id: 8, nom: 'C', createdAt: LE(3) }]
    const { prendre } = lignes(ZONE, [{ id: 1, nom: 'A', createdAt: LE(1) }, { id: 2, nom: 'B', createdAt: LE(2) }, { id: 3, nom: 'C', createdAt: LE(3) }], fichier)
    expect(fichier.map((ligne) => prendre(ligne)?.id)).toEqual([1, 2, 3])
  })

  it('par sa date de création, même renommée, si elle est seule de cette date', () => {
    const fichier = [{ id: 'p1', nom: 'Bas', createdAt: LE(1) }, { id: 'p2', nom: 'Haut', createdAt: LE(2) }]
    const { prendre } = lignes(ZONE, [{ id: 'n1', nom: 'Renommée', createdAt: LE(1) }, { id: 'n2', nom: 'Haut', createdAt: LE(2) }], fichier, { memeCompte: false })
    expect(fichier.map((ligne) => prendre(ligne)?.id)).toEqual(['n1', 'n2'])
  })

  it("des lignes créées ensemble se départagent par leur contenu ; la seule qui reste est celle qui a changé", () => {
    const fichier = [{ id: 'b', nom: 'B', createdAt: LE(1) }, { id: 'a', nom: 'A', createdAt: LE(1) }, { id: 'c', nom: 'C', createdAt: LE(1) }]
    const base = [{ id: 'n3', nom: 'C', createdAt: LE(1) }, { id: 'n1', nom: 'A', createdAt: LE(1) }, { id: 'n2', nom: 'B modifiée', createdAt: LE(1) }]
    expect(fichier.map((ligne) => lignes(ZONE, base, fichier, { memeCompte: false }).prendre(ligne)?.id)).toEqual(['n2', 'n1', 'n3'])
    // Deux lignes modifiées : rien ne dit laquelle est laquelle.
    const deux = lignes(ZONE, [{ ...base[0], nom: 'C modifiée' }, base[1], base[2]], fichier, { memeCompte: false })
    expect(fichier.map((ligne) => deux.prendre(ligne)?.id)).toEqual([undefined, 'n1', undefined])
  })

  it("la sauvegarde d'un compte « admin » se reconnaît à sa date de création, pas à son nom", () => {
    const source = { sourceUserId: 'admin', sourceUserCreatedAt: LE(1) }
    expect(vientDuCompte(source, 'admin', new Date(LE(1)))).toBe(true)
    expect(vientDuCompte(source, 'admin', new Date(LE(2)))).toBe(false)
    // Sauvegarde plus ancienne, sans la date : un autre compte ne partage jamais son identifiant.
    expect(vientDuCompte({ sourceUserId: 'admin' }, 'admin', new Date(LE(1)))).toBe(false)
    expect(vientDuCompte({ sourceUserId: 'moi' }, 'moi', new Date(LE(1)))).toBe(true)
    expect(vientDuCompte({ sourceUserId: 'autre', sourceUserCreatedAt: LE(1) }, 'moi', new Date(LE(1)))).toBe(false)
  })

  it("un stock n'a pas de date de création : son numéro ne suffit pas à prendre celui d'une autre espèce", () => {
    const stock = { ...STOCK, scalarFields: champs('id', 'userId', 'especeId', 'inventaire') }
    const fichier = [{ id: 1, userId: 'moi', especeId: 'tomate', inventaire: 12 }]
    const restantes = new LignesRestantes(stock, [{ id: 1, userId: 'moi', especeId: 'basilic', inventaire: 80 }], { fichier, liens: new Map(), memeCompte: false })
    expect(restantes.prendre(1, fichier[0])).toBeUndefined()
  })

  it("par la contrainte d'unicité d'abord : un nom repris depuis par un autre lieu", () => {
    const fichier = [{ id: 'l1', exploitationId: 'e', nom: 'Bâtiment 1', createdAt: LE(1) }]
    const { prendre } = lignes(LIEU, [{ id: 'l1', exploitationId: 'e', nom: 'Chèvrerie', createdAt: LE(1) }, { id: 'l3', exploitationId: 'e', nom: 'Bâtiment 1', createdAt: LE(3) }], fichier)
    expect(prendre(fichier[0])?.id).toBe('l3')
  })

  it("deux lieux dont l'un a pris le nom de l'autre échangent leur ligne : ni perte, ni lieu en trop", () => {
    const fichier = [{ id: 'l1', exploitationId: 'e', nom: 'Bâtiment 1', createdAt: LE(1) }, { id: 'l2', exploitationId: 'e', nom: 'Bâtiment 2', createdAt: LE(2) }]
    const { prendre } = lignes(LIEU, [{ ...fichier[0], nom: 'Chèvrerie' }, { ...fichier[1], nom: 'Bâtiment 1' }], fichier)
    expect(fichier.map((ligne) => prendre(ligne)?.id)).toEqual(['l2', 'l1'])
  })

  it('un relevé bancaire brut ne se lit ni ne se compare', async () => {
    const fichier = [{ id: 'r', nomFichier: 'releve.csv', createdAt: LE(1) }]
    const demandes: unknown[] = []
    const restantes = await LignesRestantes.lire({ modele: RELEVE, delegue: { findMany: async (args) => { demandes.push(args); return [enBase(fichier[0])] } }, userId: 'moi', parents: [], inutile: false, fichier, liens: new Map(), memeCompte: true })
    expect(demandes).toEqual([{ where: { userId: 'moi' }, select: { id: true, userId: true, createdAt: true, nomFichier: true } }])
    expect(restantes.ecarts(restantes.prendre('r', fichier[0])!, { ...fichier[0], contenu: Buffer.from('a') })).toEqual({ aEcrire: {}, gardee: false })
  })

  it('un décimal est le même en base et dans le fichier', () => {
    const fichier = [{ id: 'x', litres: '120.50', createdAt: LE(1) }, { id: 'y', litres: '80', createdAt: LE(1) }]
    const { prendre } = lignes(LIVRAISON, [{ id: 'n2', litres: new Prisma.Decimal('80.00'), createdAt: LE(1) }, { id: 'n1', litres: new Prisma.Decimal('120.5'), createdAt: LE(1) }], fichier, { memeCompte: false })
    expect(fichier.map((ligne) => prendre(ligne)?.id)).toEqual(['n1', 'n2'])
  })
})

describe('réécrire une ligne reprise', () => {
  it('la sauvegarde fait foi ; les dates propres à la ligne ne bougent pas', () => {
    const fichier = [{ id: 4, userId: 'moi', especeId: 'tomate', inventaire: 12, createdAt: LE(1) }]
    const { restantes, presentes } = lignes(STOCK, [{ id: 9, especeId: 'tomate', inventaire: null, createdAt: LE(2) }], fichier)
    expect(restantes.prendre(4, fichier[0])).toBe(presentes[0])
    expect(restantes.ecarts(presentes[0], fichier[0])).toEqual({ aEcrire: { inventaire: 12 }, gardee: false })
  })

  it('un compteur est celui de sa période, avance et ne recule jamais', () => {
    const base = { id: 's', exercice: 2026, semaineIso: 20, prochainNum: 6, createdAt: LE(1) }
    const { restantes, presentes, prendre } = lignes(COMPTEUR, [base], [base])
    // Un fichier retouché ne déplace pas le compteur sur une autre période.
    expect(prendre({ ...base, exercice: 2001, prochainNum: 1 })).toBeUndefined()
    const semaine = lignes(modele('SequenceLotFromage', 'userId', 'exercice', 'semaineIso', 'prochainNum'), [base], [base])
    expect(semaine.prendre({ ...base, id: 'autre', userId: 'moi' })?.id).toBe('s')
    expect(restantes.ecarts(presentes[0], { ...base, prochainNum: 5 }).aEcrire).toEqual({})
    expect(restantes.ecarts(presentes[0], { ...base, prochainNum: 11 }).aEcrire).toEqual({ prochainNum: 11 })
  })

  describe('un traitement déjà au registre', () => {
    const planches = lignes(ZONE, [{ id: 'gardee', nom: 'P', createdAt: LE(1) }], []).restantes
    const sauvegarde = { id: 1, type: 'traitement_phyto', fait: true, doseAppliquee: 2, localisationRegistre: 'P1', plancheId: 'p1', createdAt: LE(1) }
    // Planches revenues sous un nouvel identifiant.
    const nouvelId = (_: string, ancien: unknown) => ({ p1: 'n1', p2: 'n2' })[ancien as string]
    const restaurer = (ligne: Ligne, options: { memeCompte?: boolean } = {}) => {
      const { restantes, presentes, prendre } = lignes(TRAITEMENT, [{ ...sauvegarde, ...ligne }], [sauvegarde], { liensSansCle: new Map([['plancheId', planches]]), nouvelId, ...options })
      expect(prendre(sauvegarde)).toBe(presentes[0])
      return { ...restantes.ecarts(presentes[0], { ...sauvegarde, plancheId: 'n1' }), liens: restantes.liensARenouer().lignes.map(({ data }) => data), perdus: restantes.liensARenouer().perdus }
    }

    it("n'est pas réécrit, et le dit ; un traitement encore prévu suit la sauvegarde", () => {
      expect(restaurer({ doseAppliquee: 3 })).toEqual({ aEcrire: {}, gardee: true, liens: [{ plancheId: 'n1' }], perdus: 0 })
      expect(restaurer({ fait: false, doseAppliquee: 3 })).toEqual({ aEcrire: { fait: true, doseAppliquee: 2, plancheId: 'n1' }, gardee: false, liens: [], perdus: 0 })
      expect(avertissementConservees('Intervention', 1)).toContain('déjà au registre')
    })

    it('garde la planche corrigée depuis la sauvegarde, sous son nouvel identifiant', () => {
      expect(restaurer({ plancheId: 'p2' })).toEqual({ aEcrire: {}, gardee: false, liens: [{ plancheId: 'n2' }], perdus: 0 })
      expect(restaurer({ plancheId: null })).toEqual({ aEcrire: {}, gardee: false, liens: [], perdus: 0 })
      expect(restaurer({ plancheId: 'gardee' })).toEqual({ aEcrire: {}, gardee: false, liens: [], perdus: 0 })
    })

    it("ne prend pas la planche de la sauvegarde s'il a été corrigé vers une planche perdue, et le signale", () => {
      expect(restaurer({ plancheId: 'ajoutee-depuis', localisationRegistre: 'P3' })).toEqual({ aEcrire: {}, gardee: true, liens: [], perdus: 1 })
      // Sauvegarde trop ancienne pour dire sur quelle planche le registre l'a inscrit.
      const ancienne = Object.fromEntries(Object.entries(sauvegarde).filter(([champ]) => champ !== 'localisationRegistre'))
      const { restantes, presentes } = lignes(TRAITEMENT, [{ ...sauvegarde, plancheId: 'effacee' }], [ancienne], { liensSansCle: new Map([['plancheId', planches]]), nouvelId })
      expect(restantes.ecarts(presentes[0], { ...ancienne, plancheId: 'n1' })).toEqual({ aEcrire: {}, gardee: false })
      expect(avertissementLiensPerdus(1)).toMatch(/^À vérifier : 1 traitement vise/)
      expect(avertissementLiensPerdus(2)).toMatch(/^À vérifier : 2 traitements visent/)
    })

    it("suit la sauvegarde quand le numéro perdu est celui d'une restauration précédente", () => {
      for (const memeCompte of [true, false]) expect(restaurer({ plancheId: 'effacee' }, { memeCompte })).toEqual({ aEcrire: { plancheId: 'n1' }, gardee: false, liens: [], perdus: 0 })
    })

    it('absent de la sauvegarde, il retrouve quand même sa planche', () => {
      const { restantes } = lignes(TRAITEMENT, [{ ...sauvegarde, id: 9, plancheId: 'p2' }], [], { liensSansCle: new Map([['plancheId', planches]]), nouvelId })
      expect(restantes.liensARenouer()).toEqual({ lignes: [{ pk: 9, data: { plancheId: 'n2' } }], perdus: 0 })
      const perdu = lignes(TRAITEMENT, [{ ...sauvegarde, id: 9, plancheId: 'effacee' }], [], { liensSansCle: new Map([['plancheId', planches]]), nouvelId })
      expect(perdu.restantes.liensARenouer()).toEqual({ lignes: [], perdus: 1 })
    })

    it('encore prévu, il est signalé aussi ; une autre intervention ne porte aucun délai', () => {
      const compter = (ligne: Ligne) => lignes(TRAITEMENT, [{ ...sauvegarde, id: 9, plancheId: 'effacee', ...ligne }], [], { liensSansCle: new Map([['plancheId', planches]]), nouvelId }).restantes.liensARenouer().perdus
      expect(compter({ fait: false })).toBe(1)
      expect(compter({ type: 'travail_sol' })).toBe(0)
    })

    it("n'est pas signalé si sa culture est là : le délai la suit, même quand la planche a disparu", () => {
      const cultures = lignes(ZONE, [], []).restantes
      const liensSansCle = new Map([['cultureId', cultures], ['plancheId', planches]])
      const { restantes } = lignes(TRAITEMENT, [{ ...sauvegarde, id: 9, cultureId: 12, plancheId: 'effacee' }], [], { liensSansCle, nouvelId: (champ) => (champ === 'cultureId' ? 1001 : undefined) })
      expect(restantes.liensARenouer()).toEqual({ lignes: [{ pk: 9, data: { cultureId: 1001 } }], perdus: 0 })
    })
  })

  it("un journal en ajout seul reste tel quel, sans fausse alerte si seul un numéro d'origine a changé", () => {
    const journal = modele('RegistrePhytoHistorique', 'action', 'sourceId')
    const ligne = { id: 1, action: 'modification', sourceId: 12, createdAt: LE(1) }
    const { restantes, presentes } = lignes(journal, [ligne], [ligne], { reperes: ['sourceId'] })
    expect(restantes.ecarts(presentes[0], { ...ligne, sourceId: 57 })).toEqual({ aEcrire: {}, gardee: false })
    expect(restantes.ecarts(presentes[0], { ...ligne, action: 'retouchée' })).toEqual({ aEcrire: {}, gardee: true })
  })

  it('un lot de bois entamé est libéré de son reliquat, sauf s’il a été livré', async () => {
    const bois = modele('ProductionBois', 'arbreId', 'stockDisponibleCommercial')
    const ecrire = async (sorties: number) => {
      const ecrits: Ligne[] = []
      const update = async (args: unknown) => ecrits.push((args as { data: Ligne }).data)
      await reecrireLigne({ update, count: async () => sorties }, bois, { id: 7, stockDisponibleCommercial: 3 }, { arbreId: 40 })
      return ecrits
    }
    expect(await ecrire(0)).toEqual([{ stockDisponibleCommercial: null }, { stockDisponibleCommercial: 3, arbreId: 40 }])
    expect(await ecrire(1)).toEqual([{ arbreId: 40 }])
  })
})
