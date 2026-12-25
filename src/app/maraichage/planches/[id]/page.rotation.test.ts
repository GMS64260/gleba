// @vitest-environment jsdom
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Objets stables : un objet neuf à chaque rendu relancerait les chargements.
const m = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn() },
  toast: vi.fn(),
  params: { id: 'planche-fictive' },
  planche: null as object | null,
}))
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>()
  // Le React 18 des tests n'a pas `use` ; Next fournit le sien à l'App Router.
  return { ...actual, use: () => m.params }
})
vi.mock('next/navigation', () => ({ useRouter: () => m.router }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
// L'onglet Informations, ouvert d'abord, n'est pas le sujet.
vi.mock('@/components/planches/PlancheInfoTable', () => ({ PlancheInfoTable: () => null }))

import PlancheDetailPage from './page'

// D339 : une espèce et un itinéraire personnels ont pour identifiant une clé technique.
const ESPECE = { id: 'cmx0especeperso0000000001', nom: 'Légume témoin fictif' }
const ITP = { id: 'cmx0itpperso0000000000001', nom: 'Itinéraire témoin fictif', userId: 'maraicher-fictif' }

const planche = {
  id: 'planche-fictive', nom: 'Planche fictive', ilot: null, surface: 14.4, largeur: 1.6, longueur: 9,
  orientation: null, posX: null, posY: null, rotation2D: null, notes: null, type: null, irrigation: null,
  annee: 2026, rotationId: 'Rotation fictive',
  rotation: {
    id: 'Rotation fictive', nbAnnees: 3,
    details: [
      { annee: 1, itpId: ITP.id, itp: ITP },
      { annee: 2, itpId: null, itp: null },
      { annee: 3, itpId: null, itp: null },
    ],
  },
  typeSol: null, retentionEau: null, parcelleGeoId: null, parcelleGeo: null,
}

const conseil = {
  plancheId: 'planche-fictive', targetYear: 2026,
  recentCultures: [{ annee: 2026, familleId: 'Brassicaceae', especeId: ESPECE.id, especeNom: ESPECE.nom, besoinN: 5 }],
  blockedFamilies: [], recommendedFamilies: [],
  soilStatus: {
    estimatedN: 'depleted', estimatedP: 'normal', estimatedK: 'normal',
    lastHeavyFeeder: { year: 2026, especeId: ESPECE.id, especeNom: ESPECE.nom }, suggestion: '',
  },
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 5, 15, 10, 0, 0))
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/planches/planche-fictive') return Response.json(m.planche ?? planche)
    if (url === '/api/planches/planche-fictive/rotation-advice?year=2026') return Response.json(conseil)
    throw new Error(`Requête inattendue : ${url}`)
  }))
})

afterEach(() => {
  cleanup()
  m.planche = null
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('fiche planche — onglet Rotation', () => {
  it('nomme l’espèce et l’itinéraire personnels, jamais leur clé technique (D339)', async () => {
    render(createElement(PlancheDetailPage, { params: Promise.resolve(m.params) }))
    fireEvent.click(await screen.findByRole('button', { name: 'Rotation' }))
    const texte = () => document.body.textContent ?? ''

    await waitFor(() => expect(texte()).toContain(`2026 - ${ESPECE.nom}`))
    expect(texte()).toContain(`Dernière culture gourmande : ${ESPECE.nom} en 2026`)
    expect(texte()).toContain(`étape 1/3 en 2026 · ${ITP.nom}`)
    expect(texte()).not.toContain(ESPECE.id)
    expect(texte()).not.toContain(ITP.id)
  })

  // Revue du 2026-12-22 : l'API rend l'étape sans l'itinéraire que son auteur ne partage plus.
  it('dit qu’un itinéraire est indisponible, sans donner sa clé technique', async () => {
    m.planche = { ...planche, rotation: { ...planche.rotation, details: [{ annee: 1, itpId: ITP.id, itp: null }] } }
    render(createElement(PlancheDetailPage, { params: Promise.resolve(m.params) }))
    fireEvent.click(await screen.findByRole('button', { name: 'Rotation' }))
    const texte = () => document.body.textContent ?? ''

    await waitFor(() => expect(texte()).toContain('étape 1/3 en 2026 · itinéraire indisponible'))
    expect(texte()).not.toContain(ITP.id)
  })
})
