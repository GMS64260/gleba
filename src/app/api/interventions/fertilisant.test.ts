/**
 * Fertilisant relié à une fertilisation (/api/interventions) : le lien est
 * contrôlé parmi les fiches de la ferme et du catalogue, ne vaut que pour une
 * fertilisation, et laisse sur la ligne un nom lisible même si la fiche disparaît.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  create: vi.fn(),
  findFirst: vi.fn(),
  update: vi.fn(),
  fertilisantFindUnique: vi.fn(),
  fertilisantFindFirst: vi.fn(),
}))

vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock('@/lib/kpi', () => ({ invalidateKpi: vi.fn() }))
vi.mock('@/lib/cache-helper', () => ({ getOrFetch: vi.fn() }))
vi.mock('@/lib/meteo', () => ({ fetchOpenMeteoHistory: vi.fn() }))
vi.mock('@/lib/irrigation-cache', () => ({ irrigationCache: { invalidateUser: vi.fn() } }))
vi.mock('@/lib/irrigation-recording', () => ({ supprimerArrosageNote: vi.fn() }))
vi.mock('@/lib/auto-compta', () => ({ createDepenseFromIntervention: vi.fn(), deleteAutoEntry: vi.fn() }))
vi.mock('@/lib/planches/resolution', () => ({ resoudreIdPlanche: vi.fn(async (_p: unknown, ref: string) => ref) }))
vi.mock('@/lib/prisma', () => {
  const db: Record<string, unknown> = {
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn(async () => []),
    intervention: { create: mocks.create, findFirst: mocks.findFirst, update: mocks.update },
    registrePhytoHistorique: { create: vi.fn() },
    culture: { findFirst: vi.fn(async () => null) },
    planche: { findFirst: vi.fn(async () => null) },
    arbre: { findFirst: vi.fn(async () => null) },
    parcelleGeo: { findFirst: vi.fn(async () => null) },
    produitPhyto: { findUnique: vi.fn(async () => null) },
    membreExploitation: { findFirst: vi.fn(async () => null) },
    observationSante: { findFirst: vi.fn(async () => null) },
    fertilisant: { findUnique: mocks.fertilisantFindUnique, findFirst: mocks.fertilisantFindFirst },
  }
  db.$transaction = async (fn: (tx: unknown) => unknown) => fn(db)
  return { default: db }
})

import { PATCH, POST } from './route'

const requete = (method: string, body: object) =>
  new NextRequest('http://localhost/api/interventions', {
    method,
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  })

const CATALOGUE = ['Compost maison', 'Corne broyée', 'Cendre de bois']
/** Fiches retirées des listes de choix : encore lisibles, plus proposées. */
const RETIREES = ['Cendre de bois']
const fertilisation = {
  date: '2026-03-10',
  type: 'fertilisation',
  plancheId: 'planche-1',
  fait: true,
  dureeMinutes: 20,
  intrantQuantite: '20',
  intrantUnite: 'kg',
}
const enregistree = {
  id: 42, userId: 'u1', type: 'fertilisation', fait: true, date: new Date('2026-03-10T08:00:00Z'),
  cultureId: null, plancheId: 'planche-1', arbreId: null, dureeMinutes: 20, version: 0,
  intrantNom: 'Compost maison', intrantQuantite: 20, intrantUnite: 'kg', fertilisantId: 'Compost maison',
}
const cree = () => mocks.create.mock.calls[0][0].data
const modifie = () => mocks.update.mock.calls[0][0].data

beforeEach(() => {
  vi.clearAllMocks()
  mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'u1' } } })
  mocks.create.mockImplementation(async ({ data }) => ({ id: 1, ...data }))
  mocks.update.mockImplementation(async ({ data }) => ({ ...enregistree, ...data }))
  mocks.findFirst.mockResolvedValue(enregistree)
  // Le contrôle d'un lien cherche parmi les fiches visibles de la ferme ; le nom d'une fiche déjà reliée se lit par sa clé.
  mocks.fertilisantFindFirst.mockImplementation(async ({ where }: { where: { id: string } }) =>
    CATALOGUE.includes(where.id) ? { id: where.id, nom: where.id, userId: null, actif: !RETIREES.includes(where.id) } : null)
  mocks.fertilisantFindUnique.mockImplementation(async ({ where }: { where: { id: string } }) =>
    CATALOGUE.includes(where.id) ? { nom: where.id } : null)
})

describe('type d’intervention enregistré', () => {
  it('s’écrit sans espaces autour : « Fertilisation » entouré de blancs reste une fertilisation, reliée et comptée', async () => {
    const res = await POST(requete('POST', { ...fertilisation, type: '  Fertilisation ', fertilisantId: 'Compost maison' }))
    expect(res.status).toBe(201)
    expect(cree()).toMatchObject({ type: 'Fertilisation', fertilisantId: 'Compost maison', intrantNom: 'Compost maison' })
  })
})

describe('création d’une fertilisation', () => {
  it('relie le fertilisant choisi et recopie son nom quand aucun nom n’est saisi', async () => {
    const res = await POST(requete('POST', { ...fertilisation, fertilisantId: 'Compost maison', intrantNom: '' }))
    expect(res.status).toBe(201)
    expect(cree()).toMatchObject({ fertilisantId: 'Compost maison', intrantNom: 'Compost maison', intrantQuantite: 20, intrantUnite: 'kg' })
  })

  it('garde le nom saisi à côté du fertilisant choisi', async () => {
    await POST(requete('POST', { ...fertilisation, fertilisantId: 'Compost maison', intrantNom: 'Compost du tas n° 2' }))
    expect(cree()).toMatchObject({ fertilisantId: 'Compost maison', intrantNom: 'Compost du tas n° 2' })
  })

  it('refuse un fertilisant absent du catalogue, en désignant le champ', async () => {
    const res = await POST(requete('POST', { ...fertilisation, fertilisantId: 'Poudre inconnue' }))
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ champ: 'fertilisantId' })
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('laisse une saisie libre sans lien : le champ vide du formulaire vaut « aucun »', async () => {
    await POST(requete('POST', { ...fertilisation, fertilisantId: '', intrantNom: 'Compost du voisin' }))
    expect(cree()).toMatchObject({ fertilisantId: null, intrantNom: 'Compost du voisin' })
    expect(mocks.fertilisantFindUnique).not.toHaveBeenCalled()
  })

  it('ne relie pas un autre type d’intervention, même si un fertilisant est envoyé', async () => {
    await POST(requete('POST', { ...fertilisation, type: 'paillage', fertilisantId: 'Compost maison', intrantNom: 'Paille' }))
    expect(cree()).toMatchObject({ type: 'paillage', fertilisantId: null, intrantNom: 'Paille' })
    expect(mocks.fertilisantFindFirst).not.toHaveBeenCalled()
  })

  it('ne cherche la fiche que parmi celles de la ferme et du catalogue', async () => {
    await POST(requete('POST', { ...fertilisation, fertilisantId: 'Compost maison' }))
    expect(mocks.fertilisantFindFirst.mock.calls[0][0].where).toEqual({ id: 'Compost maison', OR: [{ userId: null }, { userId: 'u1' }] })
  })

  it('refuse une fiche retirée des listes, en le disant', async () => {
    const res = await POST(requete('POST', { ...fertilisation, fertilisantId: 'Cendre de bois' }))
    expect(res.status).toBe(400)
    const corps = await res.json()
    expect(corps).toMatchObject({ champ: 'fertilisantId' })
    expect(corps.error).toContain('retiré des listes')
    expect(mocks.create).not.toHaveBeenCalled()
  })
})

describe('modification d’une fertilisation', () => {
  it('change de fertilisant : le nom suit, sauf nom saisi dans la même requête', async () => {
    await PATCH(requete('PATCH', { id: 42, fertilisantId: 'Corne broyée' }))
    expect(modifie()).toMatchObject({ fertilisantId: 'Corne broyée', intrantNom: 'Corne broyée' })

    mocks.update.mockClear()
    await PATCH(requete('PATCH', { id: 42, fertilisantId: 'Corne broyée', intrantNom: 'Corne du sac entamé' }))
    expect(modifie()).toMatchObject({ fertilisantId: 'Corne broyée', intrantNom: 'Corne du sac entamé' })
  })

  it('le formulaire renvoie tout, nom vide compris : le nom du nouveau fertilisant est écrit', async () => {
    await PATCH(requete('PATCH', { id: 42, fertilisantId: 'Corne broyée', intrantNom: '' }))
    expect(modifie()).toMatchObject({ fertilisantId: 'Corne broyée', intrantNom: 'Corne broyée' })
  })

  it('refuse un fertilisant inconnu', async () => {
    const res = await PATCH(requete('PATCH', { id: 42, fertilisantId: 'Poudre inconnue' }))
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ champ: 'fertilisantId' })
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('ne recontrôle pas un lien inchangé : corriger une note ne redemande rien au catalogue', async () => {
    const res = await PATCH(requete('PATCH', { id: 42, fertilisantId: 'Compost maison', intrantNom: 'Compost maison', notes: 'Épandu avant la pluie' }))
    expect(res.status).toBe(200)
    expect(modifie()).toMatchObject({ notes: 'Épandu avant la pluie' })
    expect(modifie()).not.toHaveProperty('fertilisantId')
    expect(mocks.fertilisantFindFirst).not.toHaveBeenCalled()
  })

  it('ne recontrôle pas non plus le lien inchangé vers une fiche retirée depuis', async () => {
    mocks.findFirst.mockResolvedValue({ ...enregistree, fertilisantId: 'Cendre de bois', intrantNom: 'Cendre de bois' })
    const res = await PATCH(requete('PATCH', { id: 42, fertilisantId: 'Cendre de bois', intrantQuantite: '12' }))
    expect(res.status).toBe(200)
    expect(modifie()).toMatchObject({ intrantQuantite: 12 })
    expect(modifie()).not.toHaveProperty('fertilisantId')
  })

  it('refuse le lien renvoyé par un formulaire resté ouvert, quand la fiche a disparu entre-temps', async () => {
    // La suppression de la fiche a déjà vidé le lien en base (clé étrangère SET NULL).
    mocks.findFirst.mockResolvedValue({ ...enregistree, fertilisantId: null })
    mocks.fertilisantFindFirst.mockResolvedValue(null)
    const res = await PATCH(requete('PATCH', { id: 42, fertilisantId: 'Compost maison', intrantNom: 'Compost maison', notes: 'Épandu avant la pluie' }))
    expect(res.status).toBe(400)
    const corps = await res.json()
    expect(corps).toMatchObject({ champ: 'fertilisantId' })
    expect(corps.error).toContain('choisissez-en un autre, ou notez le produit à la main')
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('garde un nom à la fertilisation reliée quand la saisie le vide : celui de sa fiche', async () => {
    await PATCH(requete('PATCH', { id: 42, intrantNom: '' }))
    expect(modifie()).toMatchObject({ intrantNom: 'Compost maison' })
    expect(modifie()).not.toHaveProperty('fertilisantId')
  })

  it('laisse le nom vide quand le lien est retiré dans la même requête', async () => {
    await PATCH(requete('PATCH', { id: 42, fertilisantId: '', intrantNom: '' }))
    expect(modifie()).toMatchObject({ fertilisantId: null, intrantNom: null })
  })

  it('retire le lien quand le formulaire revient à un produit libre, en gardant le nom saisi', async () => {
    await PATCH(requete('PATCH', { id: 42, fertilisantId: '', intrantNom: 'Compost du voisin' }))
    expect(modifie()).toMatchObject({ fertilisantId: null, intrantNom: 'Compost du voisin' })
  })

  it('retire le lien quand l’intervention change de type, sans toucher au nom noté', async () => {
    await PATCH(requete('PATCH', { id: 42, type: 'paillage' }))
    expect(modifie()).toMatchObject({ type: 'paillage', fertilisantId: null })
    expect(modifie()).not.toHaveProperty('intrantNom')
  })

  it('ne touche pas au lien d’une autre intervention', async () => {
    mocks.findFirst.mockResolvedValue({ ...enregistree, type: 'binage', fertilisantId: null, intrantNom: null })
    await PATCH(requete('PATCH', { id: 42, notes: 'Sol ressuyé' }))
    expect(modifie()).not.toHaveProperty('fertilisantId')
  })
})
