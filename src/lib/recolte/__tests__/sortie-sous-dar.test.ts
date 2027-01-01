import { describe, expect, it } from 'vitest'
import { avecTrace, sansTraceSortie, traceRecolteRedateeSousDar, traceSortieSousDar, vueDelais } from '../sortie-sous-dar'

const traitement = (produit: string, jour = '2026-12-20') => ({ produit, dateTraitement: `${jour}T12:00:00.000Z`, finDelai: '2026-12-27T12:00:00.000Z' })
const verdict = (...produits: string[]) => ({ traitements: produits.map((p) => traitement(p)) }) as unknown as Parameters<typeof vueDelais>[0]
const le = new Date('2026-12-31T10:00:00.000Z')

describe('sortie sous délai avant récolte', () => {
  it('l’empreinte des délais ne dépend pas de leur ordre, et change avec un produit ou une date', () => {
    expect(vueDelais(verdict('Produit A', 'Produit B'))).toBe(vueDelais(verdict('Produit B', 'Produit A')))
    expect(vueDelais(verdict('Produit A'))).toMatch(/^1:[0-9a-z]+$/)
    expect(vueDelais(verdict('Produit A'))).not.toBe(vueDelais(verdict('Produit B')))
    expect(vueDelais(verdict('Produit A'))).not.toBe(vueDelais({ traitements: [traitement('Produit A', '2026-12-21')] } as unknown as Parameters<typeof vueDelais>[0]))
    expect(vueDelais(verdict('Produit A'))).not.toBe(vueDelais(verdict('Produit A', 'Produit B')))
  })

  it('rendu au stock, le lot perd la confirmation de la sortie annulée et garde ses autres notes', () => {
    const don = traceSortieSousDar('don', verdict('Produit (bio) fictif') as never, le)
    const consommation = traceSortieSousDar('consomme', verdict('Produit fictif') as never, le)
    expect(sansTraceSortie(avecTrace('Banque alimentaire fictive', don))).toBe('Banque alimentaire fictive')
    expect(sansTraceSortie(avecTrace(null, consommation))).toBeNull()
    expect(sansTraceSortie(avecTrace(avecTrace('Cagette 3 · abîmée', don), consommation))).toBe('Cagette 3 · abîmée')
    // La trace d'une date corrigée décrit toujours le lot : elle reste.
    const redate = traceRecolteRedateeSousDar(verdict('Produit fictif') as never, le)
    expect(sansTraceSortie(avecTrace(avecTrace('Note', redate), don))).toBe(`Note · ${redate}`)
    expect(sansTraceSortie('Don confirmé à la main, sans délai')).toBe('Don confirmé à la main, sans délai')
    expect([sansTraceSortie(null), sansTraceSortie('')]).toEqual([null, null])
  })
})
