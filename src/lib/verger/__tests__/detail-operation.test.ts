/** Dossier d'une intervention du verger : ce qu'il montre, et ce qu'une correction envoie. */
import { describe, expect, it } from 'vitest'
import { corpsCorrection, lignesDetail, reprendreSaisie, saisieCorrection, type OperationDetail } from '../detail-operation'
import { notesAvecOperateur } from '@/lib/tracabilite/projection-phyto'

const op = (o: Partial<OperationDetail> = {}): OperationDetail => ({
  id: 1, arbreId: 1, type: 'traitement', fait: true, date: '2026-06-10T00:00:00.000Z', datePrevue: null, description: 'Cuivre', produit: 'Bouillie',
  quantite: 0.5, unite: 'kg', cout: null, notes: null, ...o,
} as OperationDetail)
const lire = (o: OperationDetail, libelle: string) => lignesDetail(o, (v) => `${v} F`).find((l) => l.libelle === libelle)?.valeur

describe('dossier d’une intervention', () => {
  it('le délai avant récolte se lit, même quand personne ne l’a noté', () => {
    expect(lire(op({ dar: 14 }), 'Délai avant récolte')).toBe('14 j')
    expect(lire(op({ dar: 0 }), 'Délai avant récolte')).toBe('0 j')
    expect(lire(op(), 'Délai avant récolte')).toBe('Non renseigné')
    expect(lire(op({ type: 'taille' }), 'Délai avant récolte')).toBeUndefined()
  })
  it('rien de changé, rien d’envoyé ; un délai saisi part seul', () => {
    const o = op()
    expect(corpsCorrection(o, saisieCorrection(o))).toEqual({})
    expect(corpsCorrection(o, { ...saisieCorrection(o), dar: '14' })).toEqual({ dar: 14 })
    expect(corpsCorrection(op({ dar: 14 }), { ...saisieCorrection(op({ dar: 14 })), dar: '' })).toEqual({ dar: null })
  })
  it('une taille ne porte ni délai ni nature de produit', () => {
    const taille = op({ type: 'taille' })
    expect(corpsCorrection(taille, { ...saisieCorrection(taille), dar: '3', natureProduit: 'amm' })).toEqual({})
  })
  it('prévue, l’opération déplace son échéance et son jour', () => {
    const prevue = op({ fait: false, datePrevue: '2026-07-01T00:00:00.000Z' })
    expect(corpsCorrection(prevue, { ...saisieCorrection(prevue), jour: '2026-07-20' })).toEqual({ datePrevue: '2026-07-20', date: '2026-07-20' })
  })
  it('notes corrigées ici, intervenant corrigé ailleurs : chacun garde le sien', () => {
    const avec = (nom: string, texte: string) => op({ notes: notesAvecOperateur(texte, nom) })
    const lue = avec('Camille', 'Vent du nord'), actuelle = avec('Dominique', 'Vent du nord')
    const reprise = reprendreSaisie({ ...saisieCorrection(lue), notes: 'Vent tombé à midi' }, lue, actuelle)
    expect(reprise).toMatchObject({ intervenant: 'Dominique', notes: 'Vent tombé à midi' })
    expect(corpsCorrection(actuelle, reprise)).toEqual({ notes: notesAvecOperateur('Vent tombé à midi', 'Dominique') })
  })
})
