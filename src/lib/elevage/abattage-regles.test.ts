import { describe, expect, it } from 'vitest'
import { estAbattable, motifCarcasseTropLourde } from './abattage-regles'
import { convientAuProfilRation } from './ration-lot'

const lot = (id: string, nom: string) => ({ especeAnimale: { id, nom } })
const rucher = lot('abeille_noire', 'Ruche (abeille domestique)')

describe('abattage : poids et espèce', () => {
  // Fiche du 2026-12-27 : 30 kg de carcasse pour 12 kg vif acceptés.
  it('refuse une carcasse plus lourde que l’animal vivant', () => {
    expect(motifCarcasseTropLourde(12, 30)).toMatch(/30 kg pour 12 kg vif.*inversés/)
    for (const [vif, carcasse] of [[30, 12], [12, 12], [null, 30], [12, null], [0, 5], [undefined, undefined]] as const) expect(motifCarcasseTropLourde(vif, carcasse)).toBeNull()
  })
  it('écarte les ruches, pas les perruches ni les brebis', () => {
    expect(estAbattable(rucher)).toBe(false)
    expect(estAbattable(lot('perruche_ondulee', 'Perruche'))).toBe(true)
    expect(estAbattable(lot('brebis_lacaune', 'Brebis Lacaune'))).toBe(true)
  })
})

describe('ration : lots proposés selon le profil', () => {
  // Fiche du 2026-12-27 : « Lactation · Rucher du verger » pour une ration de chèvres.
  it('garde les seuls animaux du profil', () => {
    expect(convientAuProfilRation(lot('chevre_alpine', 'Alpine'), 'caprin')).toBe(true)
    for (const autre of [rucher, lot('brebis_lacaune', 'Lacaune'), lot('poule_marans', 'Marans'), lot('chien_berger', 'Berger')]) expect(convientAuProfilRation(autre, 'caprin')).toBe(false)
    expect(convientAuProfilRation(lot('poulet_chair', 'Poulet'), 'volaille')).toBe(true)
  })
  it('n’écarte pas un profil personnel non reconnu, sauf un rucher', () => {
    expect(convientAuProfilRation(lot('mes_biquettes', 'Mes biquettes'), 'caprin')).toBe(true)
    expect(convientAuProfilRation(lot('mon_rucher_nord', 'Ruches du nord'), 'caprin')).toBe(false)
  })
})
