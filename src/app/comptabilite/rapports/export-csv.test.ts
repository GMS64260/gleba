// @vitest-environment jsdom
/**
 * Fichiers de l'onglet Export des Rapports, ouverts dans un tableur réglé en
 * français : un point décimal y devient du texte ou une date, et la colonne
 * des montants ne s'additionne plus.
 */
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('@/hooks/use-toast', () => ({ useToast: () => m.outils }))
vi.mock('@/hooks/use-devise', () => ({ useDevise: () => 'EUR' }))
vi.mock('next-auth/react', () => ({ useSession: () => ({ data: { user: { id: 'compte-fictif' } }, status: 'authenticated' }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({}), usePathname: () => '/comptabilite/rapports', useSearchParams: () => new URLSearchParams() }))
const m = vi.hoisted(() => ({ outils: { toast: vi.fn() } }))

import Rapports from './page'

const modules = (potager: number, autre: number) => ({ potager, verger: 0, elevage: 0, autre })
const stats = {
  revenus: 1234.5, depenses: 60, benefice: 1174.5, margePercent: 95.1, collecteTva: false,
  revenusParDevise: [{ monnaie: 'EUR', total: 1234.5, count: 2 }], depensesParDevise: [{ monnaie: 'EUR', total: 60, count: 1 }],
  beneficeParDevise: [{ monnaie: 'EUR', total: 1174.5 }],
  revenusParModule: modules(1234.5, 0), depensesParModule: modules(12.25, 60),
}
const revenus = [
  { id: 'r1', date: '2026-10-03', module: 'potager', categorie: 'Légumes', description: 'Paniers', montant: 1255.6, monnaie: 'EUR', client: 'Épicerie fictive', paye: true },
  { id: 'r2', date: '2026-10-12', module: 'potager', categorie: 'Factures', description: 'Avoir', montant: -21.1, monnaie: 'EUR', client: 'Épicerie fictive', paye: null },
]
const depenses = [
  { id: 'd1', date: '2026-10-05', module: 'autre', categorie: 'Carburant', description: 'Gazole', montant: 60, monnaie: 'EUR', fournisseur: null, paye: true, comptable: true },
  { id: 'd2', date: '2026-10-06', module: 'potager', categorie: 'Fertilisation', description: 'Compost', montant: 12.249999999999998, monnaie: 'EUR', fournisseur: null, paye: null, comptable: false },
]
let fichiers: Blob[]

beforeEach(() => {
  fichiers = []
  window.localStorage.clear()
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.startsWith('/api/comptabilite/stats?')) return Response.json({ stats, charts: { mensuel: [], revenusParCategorie: [], depensesParCategorie: [], parModule: [] } })
    if (url.startsWith('/api/comptabilite/revenus?')) return Response.json({ data: revenus, stats: { count: 2 } })
    if (url.startsWith('/api/comptabilite/depenses?')) return Response.json({ data: depenses, stats: { count: 2 } })
    return Response.json({ error: 'Non utilisé ici' }, { status: 409 })
  }))
  URL.createObjectURL = vi.fn((b: Blob) => { fichiers.push(b); return 'blob:fictif' }) as never
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

async function exporter(rang: number) {
  render(createElement(Rapports))
  await waitFor(() => expect(screen.getAllByRole('tab').length).toBeGreaterThan(4))
  fireEvent.mouseDown(screen.getByRole('tab', { name: /Export/ }), { button: 0, ctrlKey: false })
  const boutons = await screen.findAllByRole('button', { name: 'Exporter CSV' })
  await waitFor(() => expect((boutons[rang] as HTMLButtonElement).disabled).toBe(false))
  fireEvent.click(boutons[rang])
  const lecteur = new FileReader()
  return new Promise<string[]>((resoudre) => {
    lecteur.onload = () => resoudre(String(lecteur.result).replace(/^\ufeff/, '').trim().split('\n'))
    lecteur.readAsText(fichiers[0])
  })
}

it('revenus : montants à virgule, atelier en clair, avoir sans « non payé »', async () => {
  expect(await exporter(1)).toEqual([
    'Date;Module;Catégorie;Description;Montant;Devise;Client;Payé',
    '03/10/2026;"Maraîchage";"Légumes";"Paniers";1255,60;EUR;"Épicerie fictive";Oui',
    '12/10/2026;"Maraîchage";"Factures";"Avoir";-21,10;EUR;"Épicerie fictive";N/A',
  ])
})

it('revenus : une facture de plusieurs ateliers donne sa part à chacun, comme à l’écran (FB-T6US3I)', async () => {
  const mixte = { id: 'f1', date: '2026-10-15', module: 'verger', categorie: 'Factures', description: 'Facture F-1', montant: 31.65, monnaie: 'EUR', client: 'Épicerie fictive', paye: false,
    ateliers: [{ module: 'potager', montant: 10.55 }, { module: 'verger', montant: 21.1 }] }
  const habituel = vi.mocked(fetch).getMockImplementation()!
  vi.mocked(fetch).mockImplementation(async (url, init) =>
    String(url).startsWith('/api/comptabilite/revenus?') ? Response.json({ data: [mixte], stats: { count: 1 } }) : habituel(url, init))
  expect((await exporter(1)).slice(1)).toEqual([
    '15/10/2026;"Maraîchage";"Factures";"Facture F-1";10,55;EUR;"Épicerie fictive";Non',
    '15/10/2026;"Verger";"Factures";"Facture F-1";21,10;EUR;"Épicerie fictive";Non',
  ])
})

it('dépenses : un coût interne se distingue d’une charge comptable', async () => {
  expect(await exporter(2)).toEqual([
    'Date;Module;Catégorie;Description;Montant;Devise;Fournisseur;Payé;Charge comptable',
    '05/10/2026;"Autre";"Carburant";"Gazole";60,00;EUR;"";Oui;Oui',
    '06/10/2026;"Maraîchage";"Fertilisation";"Compost";12,25;EUR;"";N/A;Non (coût interne)',
  ])
})

it('compte de résultat : montants à virgule', async () => {
  const lignes = await exporter(0)
  expect(lignes).toContain('Revenus totaux;EUR;1234,50')
  expect(lignes).toContain('Marge;;95,1%')
  expect(lignes.filter((l) => /\d\.\d/.test(l))).toEqual([])
})

it('écran : marge à virgule', async () => {
  render(createElement(Rapports))
  expect((await screen.findByText('95,1 %')).textContent).toBe('95,1 %')
})

it('écran : une lecture en échec est dite, pas « aucune donnée »', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'Panne fictive' }, { status: 500 })))
  render(createElement(Rapports))
  expect(await screen.findByText('Impossible de charger le compte de résultat. Actualisez la page.')).toBeTruthy()
  expect(screen.queryByText('Aucune donnée disponible')).toBeNull()
})

it('écran TVA : la taxe déduite d’un taux supposé est chiffrée, avec quoi vérifier et où (FB-OPPCS1)', async () => {
  const zero = { total: 0, baseTotal: 0, parTaux: {} }
  vi.stubGlobal('fetch', vi.fn(async (url: string) => url.startsWith('/api/comptabilite/tva?')
    ? Response.json({ collectee: zero, deductible: { total: 40, baseTotal: 230, parTaux: {} }, solde: { tvaAPayer: 0, creditTVA: 40 }, details: { nbInfereesCollectees: 0, nbInfereesDeductibles: 2, tvaInfereeDeductible: 30 } })
    : Response.json({ error: 'Non utilisé ici' }, { status: 409 })))
  render(createElement(Rapports))
  fireEvent.mouseDown(await screen.findByRole('tab', { name: /TVA/ }), { button: 0, ctrlKey: false })
  expect((await screen.findByText(/À vérifier : 30,00 € de TVA déductible, sur 2 dépenses/)).textContent).toContain('Comparez avec vos factures d’achat (Comptabilité > Transactions)')
  expect(screen.getByRole('link', { name: 'Voir ces dépenses' }).getAttribute('href')).toBe('/comptabilite/transactions?tab=depenses&taux=suppose')
})

const avecCoutsInternes = {
  ...stats,
  depensesParModuleParDevise: [{ monnaie: 'EUR', parModule: modules(12.25, 60) }],
  coherenceCheck: { depensesAnalytiques: 12.25, depensesAnalytiquesParDevise: [{ monnaie: 'EUR', total: 12.25, count: 1 }] },
}
const servir = (servies: object) => {
  const habituel = vi.mocked(fetch).getMockImplementation()!
  vi.mocked(fetch).mockImplementation(async (url, init) => String(url).startsWith('/api/comptabilite/stats?')
    ? Response.json({ stats: servies, charts: { mensuel: [], revenusParCategorie: [], depensesParCategorie: [], parModule: [] } })
    : habituel(url, init))
}

it('compte de résultat : les modules se rapprochent des dépenses totales, coûts internes nommés (FB-II0WUB)', async () => {
  servir(avecCoutsInternes)
  const lignes = await exporter(0)
  const debut = lignes.indexOf('Total des modules;EUR;72,25')
  expect(lignes.slice(debut, debut + 3)).toEqual([
    'Total des modules;EUR;72,25',
    'Dont coûts internes (soins, aliments, fertilisation);EUR;12,25',
    'Dépenses totales;EUR;60,00',
  ])
  expect(lignes[debut + 3]).toContain('ils ne comptent pas dans les dépenses totales')
  expect(lignes.some((l) => l.startsWith('Écart non expliqué'))).toBe(false)
})

it('compte de résultat : un écart que les coûts internes n’expliquent pas est dit', async () => {
  servir({ ...avecCoutsInternes, coherenceCheck: { depensesAnalytiques: 10, depensesAnalytiquesParDevise: [{ monnaie: 'EUR', total: 10, count: 1 }] } })
  expect(await exporter(0)).toContain('Écart non expliqué;EUR;2,25')
})
