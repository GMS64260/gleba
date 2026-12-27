import { NextRequest, NextResponse } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AUTRE,
  MOI,
  delegueMemoire,
  jeuReferentiel,
  sessionDe,
  type Ligne,
} from '@/lib/__tests__/fixtures/referentiel-memoire'

/**
 * Revue 2026-10-20 — la recherche globale (Cmd+K) listait les variétés sans
 * règle de visibilité : la variété privée d'un autre compte sortait par son nom.
 */

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  db: {} as Record<string, unknown>,
}))

vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock('@/lib/prisma', () => ({ default: mocks.db }))
// La garde par formule reste réelle, sauf pour le test des liens de l'élevage :
// seule la destination y est vérifiée, pas la formule.
const acces = vi.hoisted(() => ({ ouvert: false }))
vi.mock('@/lib/abonnement/requetes', async (importOriginal) => {
  const reel = await importOriginal<typeof import('@/lib/abonnement/requetes')>()
  return { ...reel, operationPermise: (...args: Parameters<typeof reel.operationPermise>) => acces.ouvert || reel.operationPermise(...args) }
})

import { GET } from './route'

const especeGleba = { id: 'Tomate', userId: null, partageCommunaute: false }
const especePrivee = { id: 'cm-esp-privee', userId: AUTRE, partageCommunaute: false }
const varietes = jeuReferentiel((id, nom) => ({
  id: `v-${id}`,
  nom: `Coeur ${nom}`,
  nomNormalise: `coeur ${nom.toLowerCase()}`,
  especeId: 'Tomate',
  espece: especeGleba,
}))
/** Variété du catalogue posée sur l'espèce privée d'un autre compte. */
const surEspecePrivee = { ...varietes.gleba, id: 'v-sur-espece-privee', nom: 'Coeur caché', espece: especePrivee }

beforeEach(() => {
  vi.clearAllMocks()
  acces.ouvert = false
  mocks.requireAuthApi.mockResolvedValue(sessionDe(MOI))
  const vide = { findMany: vi.fn(async () => []) }
  mocks.db.exploitation = { findUnique: vi.fn(async () => null) }
  // Recherche sans accent des textes libres : prouvée sur une vraie base
  // (`route.postgres.integration.test.ts`).
  mocks.db.$queryRaw = vi.fn(async () => [])
  for (const modele of ['culture', 'arbre', 'animal', 'lotAnimaux', 'client', 'facture', 'documentCommercial', 'planche', 'parcelleGeo', 'soinAnimal', 'recolte', 'produitBoutique', 'espece']) {
    mocks.db[modele] = vide
  }
  mocks.db.variete = delegueMemoire([...Object.values(varietes), surEspecePrivee] as Ligne[])
})

describe('GET /api/search?q=', () => {
  // FB-SQGWSG : « %_ » remontait tous les arbres et toutes les parcelles.
  it('traite % et _ comme du texte dans tous les modèles, arbres et parcelles compris', async () => {
    const arbres = vi.fn(async () => [])
    const parcelles = vi.fn(async () => [])
    mocks.db.arbre = { findMany: arbres }
    mocks.db.parcelleGeo = { findMany: parcelles }
    const res = await GET(new NextRequest('http://localhost/api/search?q=' + encodeURIComponent('%_')))
    expect(res.status).toBe(200)
    expect(arbres).toHaveBeenCalled()
    expect(parcelles).toHaveBeenCalled()
    for (const appel of [arbres, parcelles]) {
      const where = JSON.stringify(appel.mock.calls[0])
      expect(where).toContain(JSON.stringify('\\%\\_'))
      expect(where).not.toContain('"contains":"%_"')
    }
  })

  it('conserve le cloisonnement propriétaire et les modules fermés à un membre', async () => {
    mocks.requireAuthApi.mockResolvedValue({
      error: null,
      session: { user: { id: MOI, role: 'USER', modulesExploitation: ['maraichage'] } },
    })
    mocks.db.culture = delegueMemoire([
      { id: 'culture-moi', userId: MOI, especeId: 'Epinard fictif', annee: 2026 },
      { id: 'culture-autre', userId: AUTRE, especeId: 'Epinard fictif', annee: 2026 },
    ] as Ligne[])
    mocks.db.animal = delegueMemoire([
      { id: 'animal-moi', userId: MOI, nom: 'Epinard fictif', especeAnimale: { nom: 'Ovin' } },
    ] as Ligne[])
    const { items } = await (await GET(new NextRequest('http://localhost/api/search?q=epinard'))).json()
    expect(items.map((item: { id: string }) => item.id)).toEqual(['culture-culture-moi'])
  })

  // FRONT-06 (recette du 2026-11-12) : surface stockée en hectares, affichée en « m² » sans conversion.
  it('affiche la surface d’une parcelle dans la bonne unité', async () => {
    mocks.db.parcelleGeo = delegueMemoire([
      { id: 'p-petite', userId: MOI, nom: 'Ferme debug', surface: 0.25 },
      { id: 'p-grande', userId: MOI, nom: 'Debug grande', surface: 1.5 },
    ] as Ligne[])
    const { items } = await (await GET(new NextRequest('http://localhost/api/search?q=debug'))).json()
    const parSub = Object.fromEntries(items.filter((i: { type: string }) => i.type === 'Parcelle').map((i: { label: string; sub: string }) => [i.label, i.sub]))
    expect(parSub['Ferme debug']).toBe('2500 m\u00B2')
    expect(parSub['Debug grande']).toBe('1,50 ha')
  })

  it('retrouve une planche par son nom et ouvre la fiche de l’enregistrement trouvé', async () => {
    mocks.db.planche = delegueMemoire([
      { id: 'pl-moi', userId: MOI, nom: 'Debug A1', ilot: 'Nord' },
      { id: 'pl-autre', userId: AUTRE, nom: 'Debug B1', ilot: null },
    ] as Ligne[])
    mocks.db.parcelleGeo = delegueMemoire([{ id: 'p-1', userId: MOI, nom: 'Debug sud', surface: null }] as Ligne[])
    mocks.db.recolte = delegueMemoire([
      { id: 43, userId: MOI, especeId: 'Debug fictif', espece: null, quantite: 3, date: new Date('2026-11-01') },
    ] as Ligne[])
    const { items } = await (await GET(new NextRequest('http://localhost/api/search?q=debug'))).json()
    expect(items.map((i: { type: string; href: string }) => [i.type, i.href])).toEqual([
      ['Planche', '/maraichage/planches/pl-moi'],
      ['Parcelle', '/parcelles/p-1'],
      ['Récolte', '/maraichage/recoltes/43'],
    ])
  })

  it('retrouve un devis par son identifiant, sans proposer celui d’une autre exploitation', async () => {
    mocks.db.documentCommercial = delegueMemoire([
      { id: 'devis-moi', userId: MOI, type: 'devis', statut: 'emis', numero: 'D-2026-0001', clientNom: 'Coeur local' },
      { id: 'devis-autre', userId: AUTRE, type: 'devis', statut: 'emis', numero: 'D-2026-0002', clientNom: 'Coeur étranger' },
    ] as Ligne[])
    const { items } = await (await GET(new NextRequest('http://localhost/api/search?q=coeur'))).json()
    expect(items.filter((i: { type: string }) => i.type === 'Devis')).toEqual([
      expect.objectContaining({ id: 'document-devis-moi', href: '/comptabilite/factures?tab=devis&document=devis-moi' }),
    ])
    expect(JSON.stringify(items)).not.toContain('devis-autre')
  })
  it("ne propose que les variétés visibles du compte", async () => {
    const res = await GET(new NextRequest('http://localhost/api/search?q=coeur'))
    expect(res.status).toBe(200)
    const { items } = await res.json()
    const ids = items.filter((i: { id: string }) => i.id.startsWith('variete-')).map((i: { id: string }) => i.id)
    expect(ids).toEqual(['variete-v-gleba-1', 'variete-v-cm-moi', 'variete-v-cm-partagee'])
    expect(JSON.stringify(items)).not.toContain('secrète')
    expect(JSON.stringify(items)).not.toContain('caché')
  })
})


describe('B4/B5 — noms de cultures et récoltes', () => {
  beforeEach(() => {
    const espece = { id: 'cm-esp-42', nom: 'Épinard de printemps', nomNormalise: 'epinard de printemps', userId: MOI, partageCommunaute: false }
    const variete = { id: 'cm-var-42', nom: 'Épinard — Géant', nomNormalise: 'epinard geant', userId: MOI, partageCommunaute: false, especeId: espece.id, espece }
    mocks.db.variete = delegueMemoire([variete])
    mocks.db.culture = delegueMemoire([{ id: 42, userId: MOI, especeId: espece.id, varieteId: variete.id, espece, variete, annee: 2026 }])
    mocks.db.recolte = delegueMemoire([{ id: 43, userId: MOI, especeId: espece.id, espece, quantite: 3, date: new Date('2026-11-01') }])
  })

  async function chercher(q: string) {
    const res = await GET(new NextRequest(`http://localhost/api/search?q=${encodeURIComponent(q)}`))
    expect(res.status).toBe(200)
    return (await res.json()).items as { id: string; label: string }[]
  }

  it.each(['épinard', 'epinard', 'ÉPINARD'])('retrouve les trois catégories par %s malgré des ids techniques', async q => {
    expect((await chercher(q)).map(i => i.id)).toEqual(['culture-42', 'variete-cm-var-42', 'recolte-43'])
  })

  it('retrouve la culture par variété et normalise la ponctuation', async () => {
    for (const q of ['Géant', 'epinard-geant', 'ÉPINARD_GÉANT']) {
      expect((await chercher(q)).map(i => i.id)).toEqual(['culture-42', 'variete-cm-var-42'])
    }
  })

  it('conserve les identifiants historiques et ignore une clé normalisée vide', async () => {
    expect((await chercher('cm-esp-42')).map(i => i.id)).toEqual(['culture-42', 'recolte-43'])
    expect((await chercher('cm-var-42')).map(i => i.id)).toEqual(['culture-42', 'variete-cm-var-42'])
    expect(await chercher('— —')).toEqual([])
    expect(await chercher(' é ')).toEqual([])
  })

  // D420 — un soin s'ouvrait sur les stocks d'aliments, un lot sur la liste des animaux.
  it('ouvre un soin sur le sous-onglet des soins et un lot sur celui des lots', async () => {
    acces.ouvert = true
    mocks.db.soinAnimal = { findMany: vi.fn(async () => [
      { id: 7, type: 'Vermifuge', produit: 'Produit essai', date: new Date('2026-12-01T00:00:00.000Z'), animal: { nom: 'Chèvre 1' }, lot: null },
    ]) }
    mocks.db.lotAnimaux = { findMany: vi.fn(async () => [{ id: 3, nom: 'Vermifuge du lot', especeAnimale: { nom: 'Caprin' } }]) }
    const { items } = await (await GET(new NextRequest('http://localhost/api/search?q=vermifuge'))).json()
    expect(items.find((i: { type: string }) => i.type === 'Soin')).toEqual(
      expect.objectContaining({ id: 'soin-7', href: '/elevage?tab=alimentation&sub=soins' }),
    )
    expect(items.find((i: { type: string }) => i.type === 'Lot')).toEqual(
      expect.objectContaining({ id: 'lot-3', href: '/elevage?tab=animaux&sub=lots' }),
    )
  })

  // D419 — une facture soldée s'ouvrait sur l'onglet des impayés, où elle n'est pas.
  it("ouvre une facture sur les factures émises de son exercice", async () => {
    mocks.db.facture = { findMany: vi.fn(async () => [
      { id: 'f-1', numero: 'F-2025-0042', clientNom: 'Coeur local', totalTTC: 12.5, statut: 'payee', date: new Date('2025-12-31T23:30:00.000Z') },
    ]) }
    const { items } = await (await GET(new NextRequest('http://localhost/api/search?q=coeur'))).json()
    // 31 décembre 23:30 UTC = 1er janvier à Paris.
    expect(items.find((i: { type: string }) => i.type === 'Facture')).toEqual(
      expect.objectContaining({ id: 'facture-f-1', href: '/comptabilite/factures?tab=emises&annee=2026' }),
    )
  })

  it("à dates égales, l'ordre des récoltes, factures, devis et soins ne change pas d'une recherche à l'autre", async () => {
    const lire = vi.fn<(demande: { orderBy: unknown }) => Promise<unknown[]>>(async () => [])
    for (const modele of ['recolte', 'facture', 'documentCommercial', 'soinAnimal']) mocks.db[modele] = { findMany: lire }
    await GET(new NextRequest('http://localhost/api/search?q=fictif'))
    expect(lire.mock.calls.map(([demande]) => demande.orderBy)).toEqual(Array(4).fill([{ date: 'desc' }, { id: 'desc' }]))
  })

  // Équipe debug : le résultat ouvrait le tableau de bord de la boutique, où le produit n'est pas.
  it("ouvre un produit de la boutique sur l'onglet Produits", async () => {
    acces.ouvert = true
    mocks.db.produitBoutique = { findMany: vi.fn(async () => [{ id: 12, nom: 'Persil fictif', prix: 4.25 }]) }
    const { items } = await (await GET(new NextRequest('http://localhost/api/search?q=persil'))).json()
    expect(items.find((i: { type: string }) => i.type === 'Produit boutique')).toEqual(
      expect.objectContaining({ id: 'produit-bout-12', href: '/boutique?tab=produits', sub: 'Boutique · 4,25\u00a0€' }),
    )
  })

  it("écrit un prix et un brouillon dans la devise de la ferme, une facture dans celle de son émission", async () => {
    acces.ouvert = true
    mocks.db.exploitation = { findUnique: vi.fn(async () => ({ devise: 'XPF', territoire: 'NC' })) }
    mocks.db.produitBoutique = { findMany: vi.fn(async () => [{ id: 12, nom: 'Persil fictif', prix: 1200 }]) }
    const facture = (id: string, emetteurSnapshot: unknown, date: string, statut = 'emise') => ({ id, numero: id, clientNom: 'Client fictif', totalTTC: 1200, statut, date: new Date(date), emetteurSnapshot })
    mocks.db.facture = { findMany: vi.fn(async () => [
      facture('en-francs', { devise: 'XPF' }, '2026-10-01'),
      facture('en-euros', { devise: 'EUR' }, '2026-10-01'),
      // Avant les francs CFP dans Gleba, une pièce sans devise était en euros.
      facture('ancienne', null, '2026-06-01'),
      facture('inconnue', null, '2026-10-01'),
      facture('brouillon', null, '2026-10-01', 'brouillon'),
    ]) }
    const { items } = await (await GET(new NextRequest('http://localhost/api/search?q=fictif'))).json()
    const sous = (type: string) => items.filter((i: { type: string }) => i.type === type).map((i: { sub: string }) => i.sub.replace(/\s/g, ' '))
    expect(sous('Produit boutique')).toEqual(['Boutique · 1 200 F'])
    expect(sous('Facture')).toEqual([...['1 200 F', '1 200,00 €', '1 200,00 €', '—'].map((montant) => `Client fictif · ${montant} · emise`), 'Client fictif · 1 200 F · brouillon'])
  })

  it('conserve le refus sans session', async () => {
    mocks.requireAuthApi.mockResolvedValue({ session: null, error: NextResponse.json({ error: 'Non authentifié' }, { status: 401 }) })
    expect((await GET(new NextRequest('http://localhost/api/search?q=epinard'))).status).toBe(401)
  })
})

describe('variété : lien vers la fiche espèce et stock', () => {
  const marmande = { id: 'Tomate-Marmande', nom: null, nomNormalise: null, userId: null, partageCommunaute: false, especeId: 'Tomate', espece: especeGleba }
  const autreAvecStock = { ...marmande, id: 'Tomate/Rose', nom: 'Rose de Berne', nomNormalise: 'rose de berne' }

  async function variete(q: string, id: string) {
    const res = await GET(new NextRequest(`http://localhost/api/search?q=${encodeURIComponent(q)}`))
    const { items } = await res.json()
    return items.find((i: { id: string }) => i.id === id)
  }

  it('mène à la fiche de l’espèce, variété mise en évidence, ids encodés', async () => {
    mocks.db.variete = delegueMemoire([{ ...marmande, userStocks: [] }, { ...autreAvecStock, userStocks: [] }] as Ligne[])
    expect((await variete('marmande', 'variete-Tomate-Marmande')).href).toBe('/maraichage/especes/Tomate?tab=varietes&variete=Tomate-Marmande')
    expect((await variete('berne', 'variete-Tomate/Rose')).href).toBe('/maraichage/especes/Tomate?tab=varietes&variete=Tomate%2FRose')
  })

  it('ajoute « Mon stock » au sous-libellé quand le compte a des graines, sinon rien', async () => {
    mocks.db.variete = delegueMemoire([
      { ...marmande, userStocks: [{ userId: MOI, stockGraines: null, stockNbGraines: 45 }] },
      { ...autreAvecStock, userStocks: [{ userId: AUTRE, stockGraines: 12, stockNbGraines: 900 }] },
    ] as Ligne[])
    expect((await variete('marmande', 'variete-Tomate-Marmande')).sub).toBe('Variété (Tomate) · Mon stock : 45 graines')
    expect((await variete('berne', 'variete-Tomate/Rose')).sub).toBe('Variété (Tomate)')
  })

  it('affiche le poids seul, et ignore un stock nul', async () => {
    mocks.db.variete = delegueMemoire([
      { ...marmande, userStocks: [{ userId: MOI, stockGraines: 2.5, stockNbGraines: null }] },
      { ...autreAvecStock, userStocks: [{ userId: MOI, stockGraines: 0, stockNbGraines: 0 }] },
    ] as Ligne[])
    expect((await variete('marmande', 'variete-Tomate-Marmande')).sub).toBe('Variété (Tomate) · Mon stock : 2,5 g')
    expect((await variete('berne', 'variete-Tomate/Rose')).sub).toBe('Variété (Tomate)')
  })

  it('ne lit que le stock du compte, avec un select minimal', async () => {
    const delegue = delegueMemoire([{ ...marmande, userStocks: [] }] as Ligne[])
    mocks.db.variete = delegue
    await variete('marmande', 'variete-Tomate-Marmande')
    const select = (delegue.findMany.mock.calls[0][0] as { select: { userStocks: unknown } }).select
    expect(select.userStocks).toEqual({
      where: { userId: MOI },
      select: { stockGraines: true, stockNbGraines: true },
      take: 1,
    })
  })
})

describe('espèces du catalogue', () => {
  const espece = (id: string, nom: string, type: string, extra: Ligne = {}): Ligne => ({
    id, nom, type, nomNormalise: nom.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/œ/g, 'oe').toLowerCase(),
    userId: null, partageCommunaute: false, ...extra,
  })

  async function chercher(q: string) {
    const res = await GET(new NextRequest(`http://localhost/api/search?q=${encodeURIComponent(q)}`))
    expect(res.status).toBe(200)
    return (await res.json()).items as { id: string; label: string; sub: string; type: string; href: string }[]
  }

  beforeEach(() => {
    mocks.db.espece = delegueMemoire([
      espece('Abricotier', 'Abricotier', 'arbre_fruitier'),
      espece('Tomate', 'Tomate', 'legume'),
      espece('Fraise/Gariguette', 'Cœur de fraise', 'petit_fruit'),
      espece('cm-esp-privee', 'Abricotier secret', 'arbre_fruitier', { userId: AUTRE }),
      espece('cm-esp-moi', 'Abricot du compte', 'fleur', { userId: MOI }),
    ])
  })

  it('trouve « abricotier » avec son type lisible et le lien de la fiche espèce', async () => {
    const items = await chercher('abricotier')
    expect(items.filter(i => i.type === 'Espèce')).toEqual([
      expect.objectContaining({ id: 'espece-Abricotier', label: 'Abricotier', sub: 'Espèce · Arbre fruitier', href: '/maraichage/especes/Abricotier' }),
    ])
  })

  it('ignore casse et accents, et encode l’identifiant dans le lien', async () => {
    expect((await chercher('ABRICOT')).filter(i => i.type === 'Espèce').map(i => i.id)).toEqual(['espece-Abricotier', 'espece-cm-esp-moi'])
    const coeur = (await chercher('Coeur')).find(i => i.type === 'Espèce')
    expect(coeur).toEqual(expect.objectContaining({ label: 'Cœur de fraise', href: '/maraichage/especes/Fraise%2FGariguette' }))
    expect((await chercher('Cœur')).some(i => i.id === 'espece-Fraise/Gariguette')).toBe(true)
  })

  it('ne propose pas l’espèce privée d’un autre compte', async () => {
    const items = await chercher('abricot')
    expect(JSON.stringify(items)).not.toContain('secret')
    expect(JSON.stringify(items)).not.toContain('cm-esp-privee')
  })

  it('place l’espèce avant ses variétés et avant les cultures', async () => {
    mocks.db.variete = delegueMemoire([
      { id: 'Tomate-Marmande', nom: 'Marmande tomate', nomNormalise: 'marmande tomate', userId: null, partageCommunaute: false, especeId: 'Tomate', espece: especeGleba, userStocks: [] },
    ] as Ligne[])
    mocks.db.culture = delegueMemoire([{ id: 1, userId: MOI, especeId: 'Tomate', annee: 2026 }] as Ligne[])
    const types = (await chercher('tomate')).map(i => i.type)
    expect(types.indexOf('Espèce')).toBe(0)
    expect(types.indexOf('Espèce')).toBeLessThan(types.indexOf('Variété'))
  })

  it('lit un select minimal, plafonné, trié sur le nom', async () => {
    await chercher('abricot')
    const appel = (mocks.db.espece as ReturnType<typeof delegueMemoire>).findMany.mock.calls[0][0] as Record<string, unknown>
    expect(appel).toMatchObject({ take: 200, orderBy: { nom: 'asc' }, select: { id: true, nom: true, type: true } })
  })

  it('garde huit espèces au plus, les plus proches de la saisie même en fin d’alphabet', async () => {
    mocks.db.espece = delegueMemoire([
      ...Array.from({ length: 12 }, (_, i) => espece(`Framboise ${i}`, `Bourose ${String(i).padStart(2, '0')}`, 'legume')),
      espece('Rose', 'Rose', 'fleur'), espece('Tomate rose', 'Tomate rose', 'legume'),
    ])
    const trouvees = (await chercher('rose')).filter(i => i.type === 'Espèce').map(i => i.label)
    expect(trouvees).toHaveLength(8)
    expect(trouvees.slice(0, 2)).toEqual(['Rose', 'Tomate rose'])
  })

  it('nomme l’espèce personnelle d’une variété, jamais son identifiant technique', async () => {
    mocks.db.variete = delegueMemoire([
      { id: 'cm-var', nom: 'Joie du jardin', nomNormalise: 'joie du jardin', userId: MOI, partageCommunaute: false, especeId: 'cm-esp-moi',
        espece: { id: 'cm-esp-moi', nom: 'Abricot du compte', userId: MOI, partageCommunaute: false }, userStocks: [] },
    ] as Ligne[])
    expect((await chercher('joie')).find(i => i.type === 'Variété')).toEqual(expect.objectContaining({
      sub: 'Variété (Abricot du compte)', href: '/maraichage/especes/cm-esp-moi?tab=varietes&variete=cm-var',
    }))
  })

  it('traite % comme du texte', async () => {
    expect(await chercher('%_')).toEqual([])
    const where = JSON.stringify((mocks.db.espece as ReturnType<typeof delegueMemoire>).findMany.mock.calls[0][0])
    expect(where).toContain(JSON.stringify('\\%\\_'))
  })

  it('respecte la restriction de modules du membre (fiche sous maraîchage)', async () => {
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: MOI, role: 'USER', modulesExploitation: ['elevage'] } } })
    acces.ouvert = true
    expect((await chercher('abricotier')).filter(i => i.type === 'Espèce')).toEqual([])
  })
})
