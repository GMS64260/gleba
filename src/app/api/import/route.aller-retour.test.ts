/**
 * Aller-retour export partiel → import (équipe debug, D171).
 *
 * L'export écrit chaque planche avec son identifiant et ses lignes enfants avec
 * ce même identifiant. Réimporté dans un compte où la planche n'existe plus,
 * le fichier doit rattacher cultures et fertilisations à la planche recréée.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

type Ligne = Record<string, unknown>
const base = vi.hoisted(() => ({
  planches: [] as Array<Record<string, unknown>>,
  creations: [] as Array<{ modele: string; data: Record<string, unknown>; maj?: Record<string, unknown> }>,
  role: 'USER' as string,
}))

vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({
    error: null,
    session: { user: { id: 'moi', role: base.role, estProprietaireExploitation: true } },
  }),
}))
vi.mock('@/lib/exploitation/garde-session', () => ({ refusSiPasProprietaire: () => null }))
vi.mock('@/lib/demo-garde', () => ({ MESSAGES_REFUS_DEMO: { importer: 'refus' }, refusSiCompteDemo: async () => null }))
vi.mock('@/lib/kpi', () => ({ invalidateKpi: vi.fn() }))
vi.mock('@/lib/stocks/verrou-commercial', () => ({ verrouillerStockCommercial: vi.fn() }))
vi.mock('@/lib/auto-compta', () => ({ createDepenseFromFertilisation: vi.fn() }))
vi.mock('@/lib/prisma', () => {
  const client: object = new Proxy({}, {
    get: (_cible, modele: string) => {
      if (modele === '$transaction') return (action: (tx: object) => Promise<unknown>) => action(client)
      const trouverPlanche = (where: { id?: string; userId?: string; nom_userId?: { nom: string; userId: string } }) =>
        base.planches.find((p) => where.nom_userId
          ? p.nom === where.nom_userId.nom && p.userId === where.nom_userId.userId
          : p.id === where.id && p.userId === where.userId) ?? null
      const chercher = async ({ where }: { where: Ligne }) => {
        if (modele === 'user') return { id: 'moi' }
        if (modele === 'planche') return trouverPlanche(where)
        if (modele === 'espece') return { id: 'laitue' }
        if (modele === 'fertilisant') return { id: where.id }
        return null
      }
      return {
        findUnique: chercher,
        findFirst: chercher,
        findMany: async () => [],
        count: async () => 0,
        update: async ({ data }: { data: Ligne }) => data,
        upsert: async ({ create, update }: { create: Ligne; update: Ligne }) => {
          base.creations.push({ modele, data: create, maj: update })
          return create
        },
        create: async ({ data }: { data: Ligne }) => {
          const ligne = { id: `nouveau-${base.creations.length + 1}`, ...data }
          if (modele === 'planche') base.planches.push(ligne)
          base.creations.push({ modele, data })
          return ligne
        },
      }
    },
  })
  return { default: client }
})

import { POST } from './route'

const importer = async (data: unknown) => {
  const form = new FormData()
  form.set('file', new File([JSON.stringify(data)], 'export.json', { type: 'application/json' }))
  const reponse = await POST(new NextRequest('http://localhost/api/import', { method: 'POST', body: form }))
  return { statut: reponse.status, corps: await reponse.json() }
}
const creees = (modele: string) => base.creations.filter((c) => c.modele === modele).map((c) => c.data)

const fichierExporte = {
  // Référentiels embarqués par l'export : non relus pour un compte ordinaire.
  especes: [{ id: 'laitue' }, { id: 'radis' }, { id: 'carotte' }],
  planches: [{ id: 'ancien-cuid', nom: 'Planche fictive apport 9', largeur: 1, longueur: 5, annee: 2026 }],
  cultures: [{ id: 7, especeId: 'laitue', plancheId: 'ancien-cuid', annee: 2026 }],
  fertilisations: [{ id: 3, plancheId: 'ancien-cuid', fertilisantId: 'fumier', date: '2026-11-26', quantite: 2.5 }],
}

beforeEach(() => {
  base.planches.length = 0
  base.creations.length = 0
  base.role = 'USER'
})

describe('POST /api/import, aller-retour de l’export partiel', () => {
  it('rattache culture et fertilisation à la planche recréée, désignée par son ancien identifiant', async () => {
    const { statut, corps } = await importer(fichierExporte)

    expect(statut).toBe(200)
    const planche = base.planches[0]
    expect(planche.nom).toBe('Planche fictive apport 9')
    expect(creees('fertilisation')).toEqual([expect.objectContaining({ plancheId: planche.id, quantite: 2.5 })])
    expect(creees('culture')).toEqual([expect.objectContaining({ plancheId: planche.id })])
    expect(corps.stats).toMatchObject({ planches: 1, cultures: 1, fertilisations: 1 })
  })

  it('ne compte pas les référentiels du fichier comme des lignes ignorées pour un compte ordinaire', async () => {
    const { corps } = await importer(fichierExporte)

    expect(corps.ignores).toBe(0)
    expect(corps.message).toBe('3 enregistrements importés')
  })

  it('restaure les analyses de sol que l’export a écrites, rattachées à la planche recréée (D428)', async () => {
    const { corps } = await importer({
      ...fichierExporte,
      analyses: [
        { id: 'a1', nom: 'Analyse fictive 2026', plancheId: 'ancien-cuid', dateAnalyse: '2026-03-10T00:00:00.000Z', ph: 6.4, matiereOrg: 3.1, argile: null },
        { id: 'a2', nom: 'Analyse sans planche', plancheId: 'planche-disparue', ph: 7 },
      ],
    })

    expect(creees('analyseSol')).toEqual([
      expect.objectContaining({ nom: 'Analyse fictive 2026', userId: 'moi', plancheId: base.planches[0].id, ph: 6.4, matiereOrg: 3.1, argile: null }),
      expect.objectContaining({ nom: 'Analyse sans planche', plancheId: null, ph: 7 }),
    ])
    expect(creees('analyseSol')[0]).not.toHaveProperty('id')
    expect(corps.stats.analyses).toBe(2)
    expect(corps.message).toBe('5 enregistrements importés')
  })

  it('le prix des graines d’une variété arrive avec son unité, jamais avec celle d’un prix précédent (FB-X7RLIX)', async () => {
    base.role = 'ADMIN'
    await importer({
      varietes: [
        { id: 'Merveille', especeId: 'laitue', prixGraine: 3, unitePrixGraine: 'mille_graines' },
        // Ancien export (sans unité) et valeur inconnue : le prix se lira au kilo, en estimation.
        { id: 'Brune', especeId: 'laitue', prixGraine: 90 },
        { id: 'Batavia', especeId: 'laitue', prixGraine: 90, unitePrixGraine: 'sachet' },
        // Fichier qui ne parle pas du prix : la fiche garde le sien et son unité.
        { id: 'Romaine', especeId: 'laitue', bio: true },
      ],
    })

    const unites = ['mille_graines', null, null, undefined]
    expect(creees('variete').map((v) => v.unitePrixGraine)).toEqual(unites)
    expect(base.creations.filter((c) => c.modele === 'variete').map((c) => c.maj!.unitePrixGraine)).toEqual(unites)
  })

  it('relit toujours l’ancien format, où la planche est désignée par son nom', async () => {
    await importer({
      planches: [{ id: 'Planche A' }],
      fertilisations: [{ id: 1, plancheId: 'Planche A', fertilisantId: 'fumier', date: '2026-11-26', quantite: 1 }],
    })

    expect(creees('fertilisation')).toEqual([expect.objectContaining({ plancheId: base.planches[0].id })])
  })

  it('refuse un fichier qui n’est pas un export partiel, au lieu d’annoncer un import de zéro ligne (FB-9HDSM6)', async () => {
    const sauvegarde = await importer({ format: 'gleba-account-export', data: { Arbre: [{ id: 1 }] } })
    expect(sauvegarde.statut).toBe(400)
    expect(sauvegarde.corps.error).toContain('« Restaurer une sauvegarde »')
    for (const contenu of [null, [], {}, { planche: [] }]) {
      const { statut, corps } = await importer(contenu)
      expect(statut).toBe(400)
      expect(corps.error).toContain('ne contient aucune donnée que Gleba sache relire')
    }
    expect(base.creations).toEqual([])
  })

  it('une ligne sans date lisible ou sans dimensions est ignorée, le reste du fichier passe', async () => {
    const { statut, corps } = await importer({
      ...fichierExporte,
      fertilisations: [...fichierExporte.fertilisations, { id: 4, plancheId: 'ancien-cuid', fertilisantId: 'fumier', date: 'hier', quantite: 1 }],
      objetsJardin: [{ id: 1, type: 'serre', largeur: 6, longueur: 20, posX: 0, posY: 0 }, { id: 2, type: 'mur' }],
    })
    expect(statut).toBe(200)
    expect(creees('fertilisation')).toHaveLength(1)
    expect(creees('objetJardin')).toEqual([expect.objectContaining({ type: 'serre', longueur: 20 })])
    expect(corps.ignores).toBe(2)
  })

  it('ne rattache rien à un identifiant de planche inconnu du fichier et du compte', async () => {
    base.planches.push({ id: 'planche-d-un-tiers', nom: 'Chez le voisin', userId: 'tiers' })

    const { corps } = await importer({
      cultures: [{ id: 1, especeId: 'laitue', plancheId: 'planche-d-un-tiers', annee: 2026 }],
      fertilisations: [{ id: 1, plancheId: 'planche-d-un-tiers', fertilisantId: 'fumier', date: '2026-11-26', quantite: 1 }],
    })

    expect(creees('fertilisation')).toEqual([])
    expect(creees('culture')).toEqual([expect.objectContaining({ plancheId: null })])
    expect(corps.ignores).toBe(1)
  })
})

describe('POST /api/import, nombre de graines d’une variété', () => {
  const fichier = (stockNbGraines: unknown) => ({
    varietes: [{ id: 'Batavia', especeId: 'laitue', stockNbGraines }],
    planches: [{ id: 'Planche A' }],
  })

  it.each([2147483648, -1, 2.5, '12', 'beaucoup', true])('refuse %j en 400 sans rien écrire', async (valeur) => {
    base.role = 'ADMIN'

    const { statut, corps } = await importer(fichier(valeur))

    expect(statut).toBe(400)
    expect(corps.error).toBe(
      `Variété « Batavia » : nombre de graines invalide (${String(valeur)}). Il faut un nombre entier de 0 à 2 147 483 647. Rien n'a été importé.`,
    )
    expect(base.creations).toEqual([])
  })

  it.each([0, 2147483647])('importe %i', async (valeur) => {
    base.role = 'ADMIN'

    const { statut } = await importer(fichier(valeur))

    expect(statut).toBe(200)
    expect(creees('userStockVariete')).toEqual([expect.objectContaining({ stockNbGraines: valeur })])
  })

  it.each([undefined, null])('laisse le stock vide quand la valeur est %s', async (valeur) => {
    base.role = 'ADMIN'

    const { statut } = await importer(fichier(valeur))

    expect(statut).toBe(200)
    expect(creees('userStockVariete')).toEqual([])
  })

  it('ne refuse pas le fichier d’un compte ordinaire, dont les variétés ne sont pas relues', async () => {
    const { statut, corps } = await importer(fichier(-1))

    expect(statut).toBe(200)
    expect(corps.stats.planches).toBe(1)
  })
})
