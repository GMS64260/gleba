import { describe, expect, it } from 'vitest'
import { justificatifAlimentInputSchema } from '@/lib/elevage/justificatifs-aliments'
import { animalSchema } from '../elevage-animal'
import { MESSAGE_JOUR_INEXISTANT } from '../jour-reel'
import { normalizeCultureDateFields } from '../culture'
import { nouveauReglementSchema } from '../reglements'
import { saillieSchema } from '../saillie'

/**
 * Contre-relecture du 2026-12-31 : sur un jour inexistant, zod poursuivait l'analyse et le contrôle
 * d'objet qui relit la date recevait la chaîne d'origine. Un `TypeError` sortait de `safeParse` : la
 * route répondait 500 au lieu de refuser la saisie.
 */
describe('jour inexistant dans un schéma dont l’objet relit la date', () => {
  const erreurs = (resultat: { success: boolean; error?: { issues: Array<{ path: PropertyKey[]; message: string }> } }, champ: string) =>
    (resultat.error?.issues ?? []).filter((i) => i.path[0] === champ).map((i) => i.message)

  it('animal : la naissance ou l’arrivée au 29 février 2026 est refusée, sans exception', () => {
    for (const champ of ['dateNaissance', 'dateArrivee']) {
      let resultat!: ReturnType<typeof animalSchema.safeParse>
      expect(() => { resultat = animalSchema.safeParse({ especeAnimaleId: 'poule', nom: 'Animal fictif', [champ]: '2026-02-29' }) }, champ).not.toThrow()
      expect(resultat.success, champ).toBe(false)
      expect(erreurs(resultat, champ), champ).toEqual([MESSAGE_JOUR_INEXISTANT])
    }
  })

  it('justificatif d’aliment : la date du document inexistante est refusée, sans exception', () => {
    let resultat!: ReturnType<typeof justificatifAlimentInputSchema.safeParse>
    expect(() => { resultat = justificatifAlimentInputSchema.safeParse({ dateDocument: '2026-04-31' }) }).not.toThrow()
    expect(erreurs(resultat, 'dateDocument')).toEqual([MESSAGE_JOUR_INEXISTANT])
  })

  it('saillie : une seule erreur sur la confirmation, pas un faux « ne peut pas précéder »', () => {
    const resultat = saillieSchema.safeParse({ date: '2026-02-10', femelleId: 3, type: 'IA', confirmationGestation: '2026-02-30' })
    expect(erreurs(resultat, 'confirmationGestation')).toEqual([MESSAGE_JOUR_INEXISTANT])
  })

  // Fiche du 2026-12-31 : un virement du 31 septembre était enregistré au 1er octobre, dans le trimestre suivant.
  it('règlement : le 31 septembre est refusé sur le champ date ; un jour réel passe', () => {
    const lire = (date: unknown) => nouveauReglementSchema.safeParse({ date }).error?.issues.filter((i) => i.path[0] === 'date') ?? []
    expect(lire('2026-09-31')).toEqual([expect.objectContaining({ message: MESSAGE_JOUR_INEXISTANT })])
    expect(lire('2026-09-30')).toEqual([])
    expect(lire('1989-12-31').map((i) => i.message)).toEqual(['Date invalide : trop ancienne.'])
    expect(lire(null)).toHaveLength(1)
  })

  it('un jour réel passe toujours le contrôle d’objet', () => {
    expect(erreurs(animalSchema.safeParse({ especeAnimaleId: 'poule', nom: 'Animal fictif', dateNaissance: '1980-05-01' }), 'dateNaissance')).toEqual(["Année de naissance invalide (attendu entre 1990 et l'an prochain)"])
    expect(erreurs(saillieSchema.safeParse({ date: '2026-02-10', femelleId: 3, type: 'IA', confirmationGestation: '2026-02-01' }), 'confirmationGestation')).toEqual(['La confirmation de gestation ne peut pas précéder la date de saillie'])
  })
})

// Contre-relecture du 2026-12-31 : le PUT de la fiche culture inscrivait le 29 février 2026 au 1er mars.
describe('dates du cycle d’une culture envoyées en texte', () => {
  it('un jour qui n’existe pas désigne le champ fautif au lieu d’être reporté au lendemain', () => {
    for (const champ of ['dateSemis', 'datePlantation', 'dateRecolte', 'finRecolte'] as const) {
      const donnees = { [champ]: '2026-02-29' }
      expect(normalizeCultureDateFields(donnees)).toBe(champ)
      expect(donnees[champ]).toBe('2026-02-29')
    }
    expect(normalizeCultureDateFields({ dateSemis: '2026-04-31T00:00:00.000Z' })).toBe('dateSemis')
  })

  it('un jour réel, une date vide et une année bissextile passent', () => {
    const donnees: Record<'dateSemis' | 'datePlantation' | 'dateRecolte', string | Date | null> = { dateSemis: '2028-02-29', datePlantation: '', dateRecolte: '2026-03-01' }
    expect(normalizeCultureDateFields(donnees)).toBeNull()
    expect([(donnees.dateSemis as Date).toISOString().slice(0, 10), donnees.datePlantation, (donnees.dateRecolte as Date).toISOString().slice(0, 10)]).toEqual(['2028-02-29', null, '2026-03-01'])
  })
})

