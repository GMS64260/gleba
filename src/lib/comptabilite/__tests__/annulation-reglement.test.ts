import { describe, expect, it } from 'vitest'
import { CODE_REGLEMENT_DEJA_ANNULE, controlerAnnulationDemandee, RefusAnnulationReglement } from '../annulation-reglement'

const actif = { annuleLe: null, natureAnnulation: null, motifAnnulation: null, reference: 'CHQ 1', notes: null }
const refus = (f: () => unknown) => { try { f() } catch (e) { return e as RefusAnnulationReglement } throw new Error('aucun refus') }

// Fiche du 2026-12-31 : l'ancienne fenêtre annulait un encaissement dont le reçu venait d'être vérifié ailleurs.
describe('annulation demandée sur le versement que la fenêtre montrait', () => {
  it('référence et note inchangées : à enregistrer', () => {
    expect(controlerAnnulationDemandee(actif, { motif: 'Saisie en double', nature: 'erreur', referenceLue: 'CHQ 1', notesLue: null })).toBe(false)
    // Vide et absent disent la même chose.
    expect(controlerAnnulationDemandee(actif, { motif: 'Saisie en double', nature: 'erreur', referenceLue: 'CHQ 1', notesLue: '' })).toBe(false)
  })

  it('corrigé depuis l’ouverture : rien n’est annulé, le refus cite la référence et la note du moment', () => {
    const corrige = { ...actif, reference: 'CHQ 2', notes: 'Reçu vérifié' }
    const e = refus(() => controlerAnnulationDemandee(corrige, { motif: 'Saisie en double', nature: 'erreur', referenceLue: 'CHQ 1', notesLue: null }))
    expect(e).toBeInstanceOf(RefusAnnulationReglement)
    expect([e.status, e.code]).toEqual([409, 'FICHE_CHANGEE'])
    expect(e.message).toBe('Ce versement a été corrigé depuis l’ouverture de la fenêtre : référence « CHQ 2 », note « Reçu vérifié ». Rien n’a été annulé : vérifiez-le, puis confirmez de nouveau si l’annulation est toujours voulue.')
    expect(refus(() => controlerAnnulationDemandee({ ...actif, reference: null }, { motif: 'x y z', nature: 'rejet', referenceLue: 'CHQ 1', notesLue: null })).message).toContain('sans référence, sans note')
  })

  it('un ancien écran ne dit rien de ce qu’il montrait : rien n’est comparé', () => {
    expect(controlerAnnulationDemandee({ ...actif, reference: 'CHQ 2' }, { motif: 'Saisie en double', nature: 'erreur' })).toBe(false)
  })
})

// Fiche du 2026-12-31 : deux annulations contradictoires du même chèque étaient annoncées réussies.
describe('versement déjà annulé', () => {
  const annule = { ...actif, annuleLe: new Date('2026-12-31T10:00:00Z'), natureAnnulation: 'rejet', motifAnnulation: 'Chèque revenu impayé' }

  it('la redemande identique reste silencieuse', () => {
    expect(controlerAnnulationDemandee(annule, { motif: ' Chèque revenu impayé ', nature: 'rejet' })).toBe(true)
  })

  it('une demande différente est refusée et dit le traitement enregistré', () => {
    const e = refus(() => controlerAnnulationDemandee(annule, { motif: 'Saisie en double', nature: 'erreur', referenceLue: 'CHQ 1', notesLue: null }))
    expect([e.status, e.code]).toEqual([409, CODE_REGLEMENT_DEJA_ANNULE])
    expect(e.message).toBe('Ce versement est déjà annulé comme paiement rejeté, avec le motif « Chèque revenu impayé ». Votre demande (erreur de saisie) n’a pas été enregistrée : le premier choix est conservé.')
    // Même nature, autre motif : ce n'est pas la même demande.
    expect(refus(() => controlerAnnulationDemandee(annule, { motif: 'Provision insuffisante', nature: 'rejet' })).code).toBe(CODE_REGLEMENT_DEJA_ANNULE)
    // Annulé avant que la nature existe : une erreur de saisie.
    expect(controlerAnnulationDemandee({ ...annule, natureAnnulation: null }, { motif: 'Chèque revenu impayé', nature: 'erreur' })).toBe(true)
  })
})
