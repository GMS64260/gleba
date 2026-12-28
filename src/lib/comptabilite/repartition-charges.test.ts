import { describe, expect, it } from 'vitest'
import { lignesParAtelier, lireCle, repartirCharge, repartitionSchema, type CleRepartition } from './repartition-charges'

const cle = (base: CleRepartition['base'], potager: number, verger: number, elevage: number): CleRepartition =>
  ({ base, parts: [{ atelier: 'potager', valeur: potager }, { atelier: 'verger', valeur: verger }, { atelier: 'elevage', valeur: elevage }] })
const parts = (montant: number, c: CleRepartition, decimales?: number) => { const { potager, verger, elevage, autre } = repartirCharge(montant, c, decimales).parAtelier; return [potager, verger, elevage, autre] }
const total = (p: number[]) => Math.round(p.reduce((s, x) => s + x, 0) * 100) / 100

describe('partage d’une charge commune', () => {
  it('600 € à 50, 30 et 20 % : 300, 180 et 120 €', () => expect(parts(600, cle('pourcentage', 50, 30, 20))).toEqual([300, 180, 120, 0]))

  it('ce qui n’est affecté à personne reste visible', () => {
    expect(parts(600, cle('pourcentage', 50, 30, 0))).toEqual([300, 180, 0, 120])
    expect(parts(600, cle('montant', 200, 100, 0))).toEqual([200, 100, 0, 300])
  })

  it('en heures et en surface, tout se partage au prorata', () => {
    expect(parts(90, cle('heures', 10, 5, 0))).toEqual([60, 30, 0, 0])
    expect(parts(90, cle('surface', 1000, 3000, 5000))).toEqual([10, 30, 50, 0])
  })

  it('la somme tombe au centime, quel que soit le partage, avoir compris', () => {
    for (const montant of [0.01, 0.02, 10, 99.99, 100.01, 1234.57, -45.55]) for (const c of [cle('pourcentage', 33.33, 33.33, 33.34), cle('pourcentage', 33.3, 0, 12.5), cle('heures', 7, 11, 13), cle('surface', 1, 1, 1)]) {
      const p = parts(montant, c)
      expect([total(p), p.every((x) => x === 0 || Math.sign(x) === Math.sign(montant))]).toEqual([montant, true])
    }
  })

  it('des montants devenus trop grands se réduisent à proportion, et le disent', () => {
    const r = repartirCharge(300, cle('montant', 400, 200, 0))
    expect([r.depasse, r.parAtelier]).toEqual([true, { potager: 200, verger: 100, elevage: 0, autre: 0 }])
    expect(repartirCharge(600, cle('montant', 400, 200, 0)).depasse).toBe(false)
  })

  it('des francs Pacifique ne se coupent pas en centimes', () => expect(parts(1000, cle('surface', 1, 1, 1), 0)).toEqual([334, 333, 333, 0]))

  it('une charge sans clé, ou à clé illisible, reste entière dans son atelier', () => {
    expect(lignesParAtelier({ montant: 50, id: 1 }, 'verger', undefined)).toEqual([{ montant: 50, id: 1, atelier: 'verger' }])
    expect(lignesParAtelier({ montant: 50 }, 'autre', cle('pourcentage', 100, 0, 0))).toEqual([{ montant: 50, atelier: 'potager' }])
    expect([lireCle({ base: 'lune', parts: [] }), lireCle({ base: 'heures', parts: 'x' })]).toEqual([undefined, undefined])
  })

  it('refuse plus de 100 %, un atelier en double, aucune part et une période à l’envers', () => {
    const ok = { base: 'pourcentage', du: '2026-01-01', au: '2026-12-31', parts: [{ atelier: 'potager', valeur: 60 }, { atelier: 'verger', valeur: 40 }] }
    expect(repartitionSchema.safeParse(ok).success).toBe(true)
    for (const ecart of [
      { parts: [{ atelier: 'potager', valeur: 60 }, { atelier: 'verger', valeur: 41 }] }, { parts: [{ atelier: 'potager', valeur: 1 }, { atelier: 'potager', valeur: 1 }] },
      { parts: [] }, { parts: [{ atelier: 'potager', valeur: 0 }] }, { parts: [{ atelier: 'autre', valeur: 10 }] }, { du: '2027-01-01' }, { au: '2026-02-30' },
    ]) expect(repartitionSchema.safeParse({ ...ok, ...ecart }).success).toBe(false)
  })
})
