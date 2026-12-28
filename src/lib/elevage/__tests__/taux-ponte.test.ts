/**
 * BUG #3 + #5 (audit Julien 15/05/2026) — référentiel taux de ponte
 * saisonnier + helpers calendrier/dashboard.
 */

import { describe, it, expect } from 'vitest'
import {
  libellePondeuses,
  resolvePonteRef,
  tauxPonteJour,
  oeufsAttendusJour,
  tauxPonteAttenduPeriode,
  oeufsAttendusPeriode,
  fenetrePonteGlissante,
  FENETRE_PONTE_JOURS,
  seuilCollecteMaxJour,
  TAUX_PONTE_PAR_MOIS,
  MARGE_COHERENCE_COLLECTE,
} from '../taux-ponte'

describe('resolvePonteRef', () => {
  it('reconnaît marans / sussex insensible casse + accents', () => {
    expect(resolvePonteRef('Marans')).toBe('marans')
    expect(resolvePonteRef('marans')).toBe('marans')
    expect(resolvePonteRef('Maran ')).toBe('pondeuse_standard') // typo, retombe sur fallback
    expect(resolvePonteRef('Maráns')).toBe('marans')
    expect(resolvePonteRef('Sussex')).toBe('sussex')
    expect(resolvePonteRef('Sussex héritière')).toBe('sussex')
  })

  it('reconnaît canard et caille', () => {
    expect(resolvePonteRef('Canard coureur indien')).toBe('canard')
    expect(resolvePonteRef('Caille japonaise')).toBe('caille')
  })

  it('fallback pondeuse_standard si null/inconnu', () => {
    expect(resolvePonteRef(null)).toBe('pondeuse_standard')
    expect(resolvePonteRef(undefined)).toBe('pondeuse_standard')
    expect(resolvePonteRef('')).toBe('pondeuse_standard')
    expect(resolvePonteRef('Poule')).toBe('pondeuse_standard')
  })
})

describe('libellePondeuses', () => {
  it('ne montre la moyenne que si le cheptel a changé dans la période', () => {
    expect(libellePondeuses(32, 32)).toBe('32 pondeuses')
    expect(libellePondeuses(32, 14.9)).toBe('32 pondeuses, 14,9 en moyenne')
    expect(libellePondeuses(1, null)).toBe('1 pondeuse')
    expect(libellePondeuses(0, 8)).toBe('0 pondeuse, 8 en moyenne')
  })
})

describe('période attendue', () => {
  it('ne déborde pas sur le mois suivant quand la fin est à 23 h 59', () => {
    // 25 au 31 décembre : décembre seul. Un huitième jour y mêlait janvier.
    expect(tauxPonteAttenduPeriode('Marans', new Date(2025, 11, 25), new Date(2025, 11, 31, 23, 59, 59, 999))).toBe(20)
    // Le retour à l'heure d'hiver ajoute une heure à la semaine, pas un jour.
    expect(oeufsAttendusPeriode(100, 'Marans', new Date(2025, 9, 25), new Date(2025, 9, 31, 23, 59, 59, 999))).toBe(280)
  })
})

describe('tauxPonteJour (BUG #3)', () => {
  it('Marans en mai → 80 %', () => {
    const mai = new Date(2026, 4, 15) // mois 4 = mai
    expect(tauxPonteJour('Marans', mai)).toBe(80)
  })

  it('Marans en janvier → 30 %', () => {
    expect(tauxPonteJour('Marans', new Date(2026, 0, 10))).toBe(30)
  })

  it('Marans en novembre → 25 %', () => {
    expect(tauxPonteJour('Marans', new Date(2026, 10, 15))).toBe(25)
  })

  it('Sussex > Marans à chaque mois (référence métier)', () => {
    for (let m = 0; m < 12; m++) {
      const d = new Date(2026, m, 15)
      expect(tauxPonteJour('Sussex', d)).toBeGreaterThanOrEqual(tauxPonteJour('Marans', d))
    }
  })
})

describe('oeufsAttendusJour (cas Julien)', () => {
  it('29 Marans en mai → 23 œufs (29 × 80 % arrondi)', () => {
    const mai = new Date(2026, 4, 15)
    expect(oeufsAttendusJour(29, 'Marans', mai)).toBe(23)
  })

  it('29 Marans en novembre → 7 œufs (29 × 25 % arrondi)', () => {
    const nov = new Date(2026, 10, 15)
    expect(oeufsAttendusJour(29, 'Marans', nov)).toBe(7)
  })

  it('19 Marans en mai → 15 œufs (DoD : supprimer 10 → ~16)', () => {
    // Julien : « Supprimer 10 pondeuses → ~16/jour attendu instantanément »
    const mai = new Date(2026, 4, 15)
    expect(oeufsAttendusJour(19, 'Marans', mai)).toBe(15)
  })

  it('0 effectif → 0 œuf, jamais NaN', () => {
    expect(oeufsAttendusJour(0, 'Marans', new Date())).toBe(0)
    expect(oeufsAttendusJour(-5, 'Marans', new Date())).toBe(0)
  })
})

describe('tauxPonteAttenduPeriode (BUG #5)', () => {
  it("matche tauxPonteJour quand la période est d'1 jour", () => {
    const d = new Date(2026, 4, 15)
    expect(tauxPonteAttenduPeriode('Marans', d, d)).toBe(80)
  })

  it('lisse correctement une période mai→juin', () => {
    const start = new Date(2026, 4, 15)
    const end = new Date(2026, 5, 15)
    const taux = tauxPonteAttenduPeriode('Marans', start, end)
    // mai = 80, juin = 80 → moyenne ≈ 80 (légère pondération)
    expect(taux).toBeGreaterThan(75)
    expect(taux).toBeLessThan(85)
  })

  it("ne renvoie jamais l'absurdité « 8 % » en mai (BUG #5 régression)", () => {
    // L'ancien stats/route.ts:228 sortait ~8 % pour Marans en mai. On
    // s'assure que le nouveau helper ne peut PAS produire cette valeur.
    const start = new Date(2026, 4, 1)
    const end = new Date(2026, 4, 31)
    const taux = tauxPonteAttenduPeriode('Marans', start, end)
    expect(taux).toBeGreaterThan(70)
  })
})

describe('oeufsAttendusPeriode', () => {
  it('29 Marans sur 7 jours en mai → ≈ 162 œufs (29 × 0.8 × 7)', () => {
    const start = new Date(2026, 4, 1)
    const end = new Date(2026, 4, 7)
    const total = oeufsAttendusPeriode(29, 'Marans', start, end)
    expect(total).toBeGreaterThan(150)
    expect(total).toBeLessThan(175)
  })
})

describe('seuilCollecteMaxJour (BUG #2)', () => {
  it('29 Marans → seuil 32 œufs/jour (29 × 1.10 = 31.9 → ceil 32)', () => {
    expect(seuilCollecteMaxJour(29, 'Marans')).toBe(32)
  })

  it('20 canards → seuil 21 (canards marge 1.05)', () => {
    expect(seuilCollecteMaxJour(20, 'Canard')).toBe(21)
  })

  it('100 cailles → seuil 120 (caille marge 1.20)', () => {
    expect(seuilCollecteMaxJour(100, 'Caille')).toBe(120)
  })

  it('effectif 0 ou négatif → null (pas de seuil évaluable)', () => {
    expect(seuilCollecteMaxJour(0, 'Marans')).toBeNull()
    expect(seuilCollecteMaxJour(-1, 'Marans')).toBeNull()
    expect(seuilCollecteMaxJour(NaN, 'Marans')).toBeNull()
  })
})

describe('intégrité du référentiel', () => {
  it('toutes les races ont 12 valeurs mensuelles', () => {
    for (const key of Object.keys(TAUX_PONTE_PAR_MOIS) as Array<keyof typeof TAUX_PONTE_PAR_MOIS>) {
      expect(TAUX_PONTE_PAR_MOIS[key]).toHaveLength(12)
    }
  })

  it('toutes les races ont une marge cohérente entre 1.0 et 1.5', () => {
    for (const key of Object.keys(MARGE_COHERENCE_COLLECTE) as Array<keyof typeof MARGE_COHERENCE_COLLECTE>) {
      expect(MARGE_COHERENCE_COLLECTE[key]).toBeGreaterThanOrEqual(1)
      expect(MARGE_COHERENCE_COLLECTE[key]).toBeLessThan(1.5)
    }
  })

  it('aucune valeur de taux > 100 (% par jour, pas plus d\'1 œuf/poule)', () => {
    for (const key of Object.keys(TAUX_PONTE_PAR_MOIS) as Array<keyof typeof TAUX_PONTE_PAR_MOIS>) {
      for (const v of TAUX_PONTE_PAR_MOIS[key]) {
        expect(v).toBeGreaterThanOrEqual(0)
        expect(v).toBeLessThanOrEqual(100)
      }
    }
  })

  /**
   * QA cmswwvsoj — la fenêtre glissante doit couvrir 7 jours CIVILS : une
   * collecte datée du 7ᵉ jour à minuit doit entrer dans le numérateur alors que
   * le dénominateur compte déjà ce jour.
   */
  describe('fenetrePonteGlissante', () => {
    it('couvre 7 jours civils, minuit inclus', () => {
      const { debut, fin, jours } = fenetrePonteGlissante(new Date(2026, 7, 17, 9, 55))
      expect(jours).toBe(FENETRE_PONTE_JOURS)
      expect(debut.getTime()).toBe(new Date(2026, 7, 11, 0, 0, 0, 0).getTime())
      expect(fin.getTime()).toBe(new Date(2026, 7, 17, 23, 59, 59, 999).getTime())
      // Une collecte du 11/08 à minuit tombait avant l'ancien début de fenêtre.
      expect(new Date(2026, 7, 11).getTime()).toBeGreaterThanOrEqual(debut.getTime())
    })

    it('traverse un changement de mois sans perdre de jour', () => {
      const { debut, fin } = fenetrePonteGlissante(new Date(2026, 8, 2, 14, 0))
      expect(debut.getTime()).toBe(new Date(2026, 7, 27, 0, 0, 0, 0).getTime())
      expect(Math.round((fin.getTime() - debut.getTime()) / 86_400_000)).toBe(7)
    })
  })
})
