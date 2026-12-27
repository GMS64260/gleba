/** Un traitement prévu sur un lot garde ses mentions réglementaires et les rend au registre (relecture du 2026-12-27). */
import { describe, expect, it } from 'vitest'
import { lireNoterOuverture, requeteNoterSurLot } from './noter-sur-lot'
import { traitementPourRegistre, traitementPrevuSurLot } from './planifier-traitement'
import { corpsNouvelleOperation, saisieOperationVierge } from './saisie-operation'

const saisie = {
  effectifConcerne: '12', date: '2027-03-10', diagnostic: 'Tavelure', symptome: '', methodeTraitement: 'chimique_cuivre', traitement: 'Pulvérisation', notes: 'Côté nord',
  produit: 'Produit fictif', numAMM: '2210548', doseAppliquee: '2.5', uniteDose: 'kg/ha', dar: '21', surfaceTraiteeHa: '0.4',
  volumeBouillieLHa: '1200', volumeBouillieLTotal: '480', zntDistanceM: '5', zntRespectee: true, certiphytoNum: 'FICTIF-1', operateurNom: 'Nom Fictif',
}
const versOperation = (prevu: ReturnType<typeof traitementPrevuSurLot>) => ({
  id: 9, description: prevu.description!, produit: prevu.produit ?? null, quantite: Number(prevu.quantite), unite: prevu.unite ?? null, dar: Number(prevu.dar), notes: prevu.notes!, effectifConcerne: 12,
})

describe('traitement prévu sur un lot', () => {
  it('ses mentions se lisent dans les notes, sans attester la ZNT à l’avance', () => {
    const prevu = traitementPrevuSurLot(saisie)
    expect(prevu).toMatchObject({ datePrevue: '2027-03-10', type: 'traitement', description: 'Tavelure', quantite: '2.5', unite: 'kg/ha', natureProduit: 'amm', effectifConcerne: '12' })
    expect(prevu.notes!.replace(/\s/g, ' ')).toBe('Côté nord Action prévue : Pulvérisation Méthode : Chimique cuivré N° AMM : 2210548 Surface prévue : 0,4 ha Volume de bouillie prévu : 1 200 L/ha Volume de bouillie total : 480 L Zone non traitée : 5 m Certiphyto : FICTIF-1 Opérateur : Nom Fictif')
    expect(prevu.notes).not.toMatch(/respect/i)
  })

  it('fait, le registre les reprend toutes, à travers l’adresse, et les notes redeviennent celles saisies', () => {
    const repris = traitementPourRegistre(versOperation(traitementPrevuSurLot(saisie)), '2027-03-11')
    const { requete, traitement, valeur } = lireNoterOuverture(`?${requeteNoterSurLot('?annee=2027', 'sante', 3, repris)}`)
    expect(valeur).toBe('lot-3')
    expect(String(requete)).toBe('annee=2027&tab=sante')
    expect(traitement).toEqual({
      date: '2027-03-11', effectifConcerne: '12', diagnostic: 'Tavelure', traitement: 'Pulvérisation', methodeTraitement: 'chimique_cuivre', produit: 'Produit fictif', numAMM: '2210548',
      doseAppliquee: '2.5', uniteDose: 'kg/ha', dar: '21', surfaceTraiteeHa: '0.4', volumeBouillieLHa: '1200', volumeBouillieLTotal: '480', zntDistanceM: '5',
      certiphytoNum: 'FICTIF-1', operateurNom: 'Nom Fictif', notes: 'Côté nord', operationPrevueId: '9',
    })
  })

  it('une opération saisie à la main : la quantité absolue n’est pas une dose, une note ordinaire reste une note', () => {
    expect(traitementPourRegistre({ description: null, produit: 'Savon noir', quantite: '3.5', unite: 'kg', dar: null, notes: 'Surface prévue : tout le rang', effectifConcerne: null }, '2026-12-27')).toEqual({
      date: '2026-12-27', effectifConcerne: '', diagnostic: '', methodeTraitement: '', produit: 'Savon noir', doseAppliquee: '', uniteDose: '', dar: '', operateurNom: '',
      notes: 'Surface prévue : tout le rang\nQuantité : 3,5 kg', operationPrevueId: '',
    })
  })

  it('un ravageur reste un ravageur', () => {
    const repris = traitementPourRegistre(versOperation(traitementPrevuSurLot({ ...saisie, type: 'ravageur', diagnostic: 'Carpocapse' })), '2027-03-11')
    expect(lireNoterOuverture(`?${requeteNoterSurLot('', 'sante', 3, repris)}`).traitement).toMatchObject({ type: 'ravageur', diagnostic: 'Carpocapse', notes: 'Côté nord' })
    expect(traitementPrevuSurLot({ ...saisie, type: 'maladie' }).notes).not.toContain('Type de cible')
  })

  it.each([
    ['Certiphyto', { certiphytoNum: 'FICTIF-1' }, {}],
    ['N° AMM', { numAMM: '2210548' }, { certiphytoNum: '', zntDistanceM: '', surfaceTraiteeHa: '', volumeBouillieLHa: '', volumeBouillieLTotal: '' }],
    ['surface', { surfaceTraiteeHa: '0.4' }, { certiphytoNum: '', zntDistanceM: '', volumeBouillieLHa: '', volumeBouillieLTotal: '' }],
    ['ZNT', { zntDistanceM: '5' }, { certiphytoNum: '' }],
  ])('opérateur ajouté dans Opérations au bout de la ligne « %s » : la mention et la note restent entières', (_nom, attendu, vides) => {
    const { notes } = traitementPrevuSurLot({ ...saisie, operateurNom: '', ...vides })
    // Même composition que `corpsNouvelleOperation` (saisie-operation.ts).
    const corps = corpsNouvelleOperation({ ...saisieOperationVierge('2027-03-10'), type: 'traitement', notes: notes!, operateur: 'Nom Fictif' }, { arbreId: null, lotArbresId: 3 }, null, { meteo: {}, materiel: [] } as never)
    expect(corps.notes).toContain(' — Opérateur : Nom Fictif')
    expect(traitementPourRegistre({ description: 'Tavelure', produit: 'Produit fictif', quantite: null, unite: null, notes: corps.notes as string }, '2027-03-11')).toMatchObject({ ...attendu, operateurNom: 'Nom Fictif', notes: 'Côté nord' })
  })

  it('une note libre n’est pas mangée, avec un opérateur ou un libellé qui ressemble', () => {
    const lire = (notes: string) => traitementPourRegistre({ description: null, produit: null, quantite: null, unite: null, notes }, '2027-03-11')
    expect(lire('Traiter tôt le matin — Opérateur : Nom Fictif')).toMatchObject({ notes: 'Traiter tôt le matin', operateurNom: 'Nom Fictif' })
    expect(lire('Méthode : au pistolet\n— rang du haut')).toMatchObject({ notes: 'Méthode : au pistolet\n— rang du haut', methodeTraitement: '', operateurNom: '' })
  })

  it('action mécanique : ni produit ni mention phytosanitaire', () => {
    const prevu = traitementPrevuSurLot({ ...saisie, methodeTraitement: 'mecanique_manuel', diagnostic: '' })
    expect(prevu).toMatchObject({ description: 'Pulvérisation', notes: 'Côté nord\nAction prévue : Pulvérisation\nMéthode : Mécanique / Manuel' })
    expect(prevu).not.toHaveProperty('produit')
    // L'action n'est pas la cible visée.
    expect(traitementPourRegistre({ id: 9, description: prevu.description!, produit: null, quantite: null, unite: null, notes: prevu.notes! }, '2027-03-11')).toMatchObject({ diagnostic: '', traitement: 'Pulvérisation', methodeTraitement: 'mecanique_manuel', notes: 'Côté nord' })
  })
})
