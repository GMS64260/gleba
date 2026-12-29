// @vitest-environment jsdom
/**
 * Écran « Coûts de production », sur la forme que rend l'API : la répartition
 * explique le total affiché, chaque unité de vente garde son prix, un coût de
 * semences incertain se voit, et le détail s'ouvre au clavier.
 */
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SemencesAPreciser } from '@/lib/semences/cout-semis'
import CoutsPage from './page'

const m = vi.hoisted(() => ({ session: { user: { id: 'ferme-fictive' } }, devise: 'EUR' as 'EUR' | 'XPF' }))
vi.mock('next-auth/react', () => ({ useSession: () => ({ data: m.session }) }))
vi.mock('@/hooks/use-devise', () => ({ useDevise: () => m.devise }))
vi.mock('@/components/shell/AppHeader', () => ({ AppHeader: () => null }))

const kg = { unite: 'kg', revenus: 20, quantite: 10, prixMoyen: 2 }
const piece = { unite: 'piece', revenus: 100, quantite: 50, prixMoyen: 2 }
const chiffres = { surface: 10, production: 10, revenus: 120, quantiteVendue: 10, coutSemences: 2, coutIntrants: 0, coutFertilisation: 0, coutMainOeuvre: 0, coutTotal: 2,
  margeBrute: 118, margePercent: 98.3, unite: 'kg', coutUnitaire: 0.2, prixMoyenUnitaire: 2 as number | null, heuresTravaillees: 0, minutesTravaillees: 0, rendement: 1, ventesParUnite: [kg, piece] as object[] }
const culture = (cultureId: number, champs: object = {}, semencesAPreciser: SemencesAPreciser | null = null) => ({ ...chiffres, cultureId, especeId: 'tomate', especeNom: 'Tomate', variete: null, plancheNom: 'P1', semencesAPreciser, ...champs })
const espece = (champs: object = {}) => ({ ...chiffres, especeId: 'tomate', especeNom: 'Tomate', nbCultures: 1, ...champs })

function reponse(postes: Record<string, number>, parEspece: object[] = [], parCulture: object[] = []) {
  const coutTotal = Math.round(Object.values(postes).reduce((s, v) => s + v, 0) * 100) / 100
  const atelier = { revenus: 0, couts: 0, marge: 0 }
  return {
    parEspece, parCulture, parModule: { potager: atelier, verger: atelier, elevage: atelier, general: atelier },
    totaux: { revenus: 0, depensesComptables: coutTotal, coutSemences: 0, coutIntrants: 0, coutFertilisation: 0, coutMainOeuvre: 0, coutVerger: 0, coutElevage: 0, coutsGeneraux: 0, ...postes,
      coutTotal, margeBrute: -coutTotal, margePercent: 0, production: 0, surface: 0, heuresTravaillees: 0, nbEspeces: parEspece.length, nbCultures: parCulture.length },
    meta: { annee: 2026, module: 'all', generatedAt: '2026-12-24T10:00:00.000Z' },
  }
}

const propre = (texte: string | null | undefined) => (texte ?? '').replace(/[\u00a0\u202f]/g, ' ')
async function afficher(donnees: object) {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json(donnees)))
  render(createElement(CoutsPage))
  await screen.findByText('Coûts totaux')
}
const repartition = () => screen.getByText('Répartition des coûts').closest<HTMLElement>('.rounded-xl')!
/** Postes affichés, avec leur montant, puis le total de la carte. */
const lignes = () => [...repartition().querySelectorAll('li')].map((l) => propre(l.textContent))

beforeEach(() => {
  m.devise = 'EUR'
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear() })

describe('« Répartition des coûts » (FB-4JHEVT)', () => {
  it('une ferme d’élevage sans culture voit ses 180 € de matériel, pas « Aucun coût enregistré »', async () => {
    await afficher(reponse({ coutElevage: 180 }))
    expect(lignes()).toEqual(['Élevage180,00 €100 %'])
    expect(document.body.textContent).not.toContain('Aucun coût enregistré')
  })

  it('les postes affichés s’additionnent au centime jusqu’au total affiché', async () => {
    await afficher(reponse({ coutSemences: 20, coutIntrants: 10, coutFertilisation: 10.01, coutMainOeuvre: 10, coutVerger: 120, coutElevage: 48.43, coutsGeneraux: 0.8 }, [espece()], [culture(1)]))
    expect(lignes()).toEqual(['Verger120,00 €55 %', 'Élevage48,43 €22 %', 'Semences20,00 €9 %', 'Fertilisation10,01 €5 %', 'Intrants10,00 €5 %', 'Main d’œuvre10,00 €5 %', 'Frais généraux0,80 €0,4 %'])
    const montants = lignes().map((l) => Number(/(\d+,\d{2}) €/.exec(l)![1].replace(',', '.')))
    const total = propre(within(repartition()).getByText('Total').parentElement!.textContent)
    expect(total).toBe('Total219,24 €')
    expect(montants.reduce((s, v) => s + v, 0)).toBeCloseTo(219.24, 10)
    expect(propre(screen.getByText('Coûts totaux').closest('.rounded-xl')!.textContent)).toContain('219,24 €')
  })

  it('« Aucun coût enregistré » seulement quand le total est nul', async () => {
    await afficher(reponse({}, [espece({ coutSemences: 0, coutTotal: 0 })], [culture(1, { coutSemences: 0, coutTotal: 0 })]))
    expect(repartition().textContent).toContain('Aucun coût enregistré')
  })

  it('en francs CFP, les montants sont en francs entiers', async () => {
    m.devise = 'XPF'
    await afficher(reponse({ coutVerger: 12000, coutsGeneraux: 3000 }))
    expect(lignes()).toEqual(['Verger12 000 F80 %', 'Frais généraux3 000 F20 %'])
  })
})

describe('tri des colonnes (FB-PIY8QW)', () => {
  const entete = (nom: string) => screen.getByRole('columnheader', { name: nom })
  const especes = () => screen.getAllByRole('button', { name: /^Détail des cultures de/ }).map((b) => b.getAttribute('aria-label')!.split(' de ')[1])

  it('se fait par un bouton de l’en-tête, qui dit la colonne et le sens', async () => {
    await afficher(reponse({ coutSemences: 2 }, [
      espece({ especeId: 'a', especeNom: 'Ail', revenus: 10, surface: 30 }),
      espece({ especeId: 'b', especeNom: 'Betterave', revenus: 50, surface: 5 }),
    ]))
    expect([especes(), entete('Revenus').getAttribute('aria-sort')]).toEqual([['Betterave', 'Ail'], 'descending'])

    const bouton = within(entete('Surface (m²)')).getByRole('button')
    bouton.focus()
    fireEvent.click(bouton)
    expect(especes()).toEqual(['Ail', 'Betterave'])
    expect(entete('Surface (m²)').getAttribute('aria-sort')).toBe('descending')
    // Une seule colonne se dit triée, et le clavier garde sa place.
    expect(entete('Revenus').hasAttribute('aria-sort')).toBe(false)
    expect(document.activeElement).toBe(bouton)

    fireEvent.click(bouton)
    expect([especes(), entete('Surface (m²)').getAttribute('aria-sort')]).toEqual([['Betterave', 'Ail'], 'ascending'])
  })
})

describe('rentabilité par espèce', () => {
  const ligneTomate = () => screen.getByRole('button', { name: 'Détail des cultures de Tomate' }).closest('tr')!

  it('deux unités de vente : un prix par unité ; une seule : une ligne, rien de plus (FB-YBJ1JF)', async () => {
    await afficher(reponse({ coutSemences: 2 }, [espece()], [culture(1)]))
    expect(propre(ligneTomate().cells[10].textContent)).toBe('2,00 €/kg2,00 €/pièce')
    fireEvent.click(ligneTomate())
    expect(propre(screen.getByText('#1').closest('tr')!.cells[5].textContent)).toBe('120,00 €10 kg à 2,00 €/kg50 pièces à 2,00 €/pièce')
    cleanup()

    await afficher(reponse({ coutSemences: 2 }, [espece({ revenus: 20, ventesParUnite: [kg] })], [culture(1, { revenus: 20, ventesParUnite: [kg] })]))
    expect(propre(ligneTomate().cells[10].textContent)).toBe('2,00 €/kg')
    fireEvent.click(ligneTomate())
    expect(propre(screen.getByText('#1').closest('tr')!.cells[5].textContent)).toBe('20,00 €')
  })

  it('sans quantité vendue, le prix est dit indisponible ; sans vente, rien à dire', async () => {
    const sansQuantite = { unite: 'kg', revenus: -10, quantite: 0, prixMoyen: null }
    await afficher(reponse({ coutSemences: 2 }, [espece({ prixMoyenUnitaire: null, ventesParUnite: [sansQuantite] }), espece({ especeId: 'radis', especeNom: 'Radis', prixMoyenUnitaire: null, ventesParUnite: [] })]))
    expect(propre(ligneTomate().cells[10].textContent)).toBe('kg : prix indisponible')
    expect(screen.getByRole('button', { name: 'Détail des cultures de Radis' }).closest('tr')!.cells[10].textContent).toBe('-')
  })

  it('pas encore récoltée, une culture n’a pas de coût au kilo : jamais « 0,00 €/kg »', async () => {
    await afficher(reponse({ coutSemences: 45.5 }, [espece({ production: 0, coutTotal: 45.5, coutUnitaire: 0 })]))
    expect(ligneTomate().cells[9].textContent).toBe('-')
    cleanup()
    await afficher(reponse({ coutSemences: 2 }, [espece()]))
    expect(propre(ligneTomate().cells[9].textContent)).toBe('0,20 €/kg')
  })

  it('un coût de semences incertain se voit en haut du tableau, puis dans le détail ouvert au clavier (FB-X7RLIX)', async () => {
    await afficher(reponse({ coutSemences: 2 }, [espece({ nbCultures: 3 })], [
      culture(1, {}, { etat: 'inconnu', raison: 'dose' }), culture(2, {}, { etat: 'inconnu', raison: 'graines_par_gramme' }), culture(3, {}, { etat: 'estimation', raison: 'unite_prix' }),
    ]))
    const phrase = screen.getByText(/^Coût des semences/)
    expect(phrase.textContent).toBe('Coût des semences inconnu et non compté pour 2 cultures, estimé pour 1 culture. Ouvrez une espèce pour voir ce qui manque, ou enregistrez vos achats de semences.')
    expect(within(phrase).getByRole('link').getAttribute('href')).toBe('/comptabilite/transactions?tab=saisie&type=depense')

    const bouton = screen.getByRole('button', { name: 'Détail des cultures de Tomate' })
    expect(bouton.getAttribute('aria-expanded')).toBe('false')
    // Entrée ou Espace sur un bouton déclenchent son clic.
    bouton.focus(); fireEvent.click(bouton)
    expect(bouton.getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(bouton)
    const cout = (id: number) => propre(screen.getByText(`#${id}`).closest('tr')!.cells[6].textContent)
    expect([cout(1), cout(2), cout(3)]).toEqual([
      '2,00 €semences : coût inconnu (dose de semis manquante)', '2,00 €semences : coût inconnu (graines par gramme manquantes)', '2,00 €semences : estimation (unité du prix non précisée)'])
  })

  it('un coût de semences sûr ne demande rien', async () => {
    await afficher(reponse({ coutSemences: 2 }, [espece()], [culture(1)]))
    expect(screen.queryByText(/^Coût des semences/)).toBeNull()
  })

  it('trie par nom affiché, accents compris, dans les deux sens (FB-MOTQG6)', async () => {
    const noms = () => screen.getAllByRole('button', { name: /^Détail des cultures de/ }).map((b) => b.getAttribute('aria-label')!.replace('Détail des cultures de ', ''))
    await afficher(reponse({ coutSemences: 2 }, [
      espece({ especeId: 'zz-1', especeNom: 'Aubergine', revenus: 10 }), espece({ especeId: 'aa-2', especeNom: 'Oignon', revenus: 30 }), espece({ especeId: 'mm-3', especeNom: 'Épinard', revenus: 20 }),
    ]))
    const entete = screen.getByRole('button', { name: /^Espèce/ })
    fireEvent.click(entete)
    const premier = noms()
    fireEvent.click(entete)
    expect([premier, noms()]).toEqual(expect.arrayContaining([['Aubergine', 'Épinard', 'Oignon'], ['Oignon', 'Épinard', 'Aubergine']]))
  })
})

describe('taux de marge sans recette (FB-9IVY7V)', () => {
  const carte = () => propre(screen.getByText('Marge %', { selector: '.text-sm' }).closest('.rounded-xl')!.textContent)

  it('ne juge pas la rentabilité d’une année sans vente', async () => {
    const sans = reponse({ coutVerger: 120 })
    await afficher({ ...sans, totaux: { ...sans.totaux, margePercent: null } })
    expect(carte()).toBe('Marge %—Sans recette, le taux ne se calcule pas')
    expect(document.body.textContent).not.toContain('Rentabilité faible')
  })

  it('garde l’alerte d’une vraie perte', async () => {
    const perte = reponse({ coutVerger: 120 })
    await afficher({ ...perte, totaux: { ...perte.totaux, revenus: 100, margePercent: -20 } })
    expect(carte()).toBe('Marge %-20 %Rentabilité faible')
  })
})

describe('« Hors atelier » (2026-12-29)', () => {
  const atelier = (revenus: number, couts: number) => ({ revenus, couts, marge: revenus - couts })
  const titres = () => ['Maraîchage', 'Verger', 'Élevage', 'Hors atelier'].filter((t) => [...document.querySelectorAll('.text-sm.flex')].some((e) => propre(e.textContent).trim() === t))

  it('montre les frais généraux et les ventes sans atelier : les cartes font la marge de la ferme', async () => {
    const vide = reponse({ coutsGeneraux: 30, coutElevage: 10 })
    await afficher({ ...vide, parModule: { potager: atelier(0, 0), verger: atelier(0, 0), elevage: atelier(50, 10), general: atelier(15.5, 30) } })
    expect(titres()).toEqual(['Maraîchage', 'Verger', 'Élevage', 'Hors atelier'])
    const carte = propre(screen.getByText('Hors atelier').closest('.rounded-xl')!.textContent)
    expect(carte).toContain('Revenus15,50 €'); expect(carte).toContain('Frais généraux30,00 €'); expect(carte).toContain('Marge-14,50 €')
    expect(screen.getByRole('button', { name: 'Voir les coûts, hors atelier' })).toBeTruthy()
  })

  it('reste absent quand tout est rattaché à un atelier', async () => {
    await afficher(reponse({ coutElevage: 10 }))
    expect(titres()).toEqual(['Maraîchage', 'Verger', 'Élevage'])
  })
})
