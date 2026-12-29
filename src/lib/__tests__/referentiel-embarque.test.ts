import { describe, expect, it } from 'vitest'
import { masquerReferentielsEmbarques } from '@/lib/referentiel-embarque'
import { PROPRIETAIRE_COMMUNAUTE, origineReferentiel } from '@/lib/referentiel-communaute'
import { AUTRE, MOI, jeuReferentiel } from './fixtures/referentiel-memoire'

/**
 * Revue 2026-10-20 (suite du sweep e1bd648) — les routes métier embarquent la
 * ligne complète d'un référentiel (espèce, variété, ITP, espèce animale,
 * race, porte-greffe). L'id de l'auteur d'une entrée partagée par un autre
 * compte ne doit jamais sortir ; tout le reste de la réponse reste intact.
 */

const especes = jeuReferentiel((id, nom) => ({ id, nom, rendement: 2, uniteRendement: 'kg_m2' }))
const varietes = jeuReferentiel((id, nom) => ({ id: `v-${id}`, nom: `Variété ${nom}` }))
const itps = jeuReferentiel((id, nom) => ({ id: `i-${id}`, nom: `Itinéraire ${nom}` }))

describe('masquerReferentielsEmbarques', () => {
  it("une culture : l'espèce, la variété et l'ITP d'un autre compte prennent le marqueur ; le reste est intact", () => {
    const famille = { id: 'Solanacées', couleur: '#f00' }
    const culture = {
      id: 1174,
      userId: MOI,
      dateSemis: new Date('2026-10-09T22:00:00.000Z'),
      espece: { ...especes.partagee, famille },
      variete: varietes.privee,
      itp: itps.moi,
      planche: { id: 'p1', userId: MOI, nom: 'B1' },
      recoltes: [{ id: 1, userId: MOI, quantite: 2 }],
    }

    const sortie = masquerReferentielsEmbarques(culture, MOI)

    expect(sortie.espece.userId).toBe(PROPRIETAIRE_COMMUNAUTE)
    expect(sortie.variete.userId).toBe(PROPRIETAIRE_COMMUNAUTE)
    expect(sortie.itp.userId).toBe(MOI)
    expect(sortie.espece.nom).toBe('Entrée partagée')
    expect(sortie.espece.rendement).toBe(2)
    expect(sortie.espece.famille).toBe(famille)
    // Objets du compte et dates : rendus par référence, jamais réécrits.
    expect(sortie.userId).toBe(MOI)
    expect(sortie.planche).toBe(culture.planche)
    expect(sortie.recoltes).toBe(culture.recoltes)
    expect(sortie.dateSemis).toBe(culture.dateSemis)
    expect(JSON.stringify(sortie)).not.toContain(AUTRE)
    // L'origine lue par les écrans ne change pas.
    for (const cle of ['espece', 'variete', 'itp'] as const) {
      expect(origineReferentiel(sortie[cle], MOI)).toBe(origineReferentiel(culture[cle], MOI))
    }
  })

  it("le fournisseur propre à l'auteur d'une variété partagée ne sort pas avec elle ; le catalogue et le sien, si", () => {
    const servir = (variete: object, proprietaire: string | null) =>
      masquerReferentielsEmbarques({ id: 1, userId: MOI, variete: { ...variete, fournisseurId: 'Jean, voisin', fournisseur: { id: 'Jean, voisin', nom: 'Jean, voisin', userId: proprietaire } } }, MOI)
    const cachee = servir(varietes.partagee, AUTRE)
    expect(cachee.variete).toMatchObject({ nom: 'Variété Entrée partagée', fournisseurId: null, fournisseur: null })
    expect(JSON.stringify(cachee)).not.toContain('Jean')
    expect(servir(varietes.partagee, null).variete).toMatchObject({ fournisseur: { nom: 'Jean, voisin' } })
    expect(servir(varietes.moi, MOI).variete).toMatchObject({ fournisseur: { nom: 'Jean, voisin' } })
    // Sans la fiche, on ne sait pas à qui elle est : l'identifiant se tait aussi.
    const { variete } = masquerReferentielsEmbarques({ id: 1, userId: MOI, variete: { ...varietes.partagee, fournisseurId: 'Jean, voisin' } }, MOI)
    expect(variete.fournisseurId).toBeNull()
  })

  it('relations imbriquées et listes : étapes de rotation, cultures de planche, variétés d’une espèce', () => {
    const planche = {
      id: 'p1',
      userId: MOI,
      rotation: {
        details: [
          { annee: 1, itp: { ...itps.partagee, espece: especes.partagee } },
          { annee: 2, itp: { ...itps.gleba, espece: { ...especes.gleba, varietes: [varietes.gleba, varietes.partagee] } } },
        ],
      },
      cultures: [{ id: 1, espece: especes.gleba, variete: varietes.partagee }],
    }

    const sortie = masquerReferentielsEmbarques(planche, MOI)

    expect(sortie.rotation.details[0].itp.userId).toBe(PROPRIETAIRE_COMMUNAUTE)
    expect(sortie.rotation.details[0].itp.espece.userId).toBe(PROPRIETAIRE_COMMUNAUTE)
    expect(sortie.rotation.details[1].itp.userId).toBeNull()
    expect(sortie.rotation.details[1].itp.espece.varietes.map((v) => v.userId)).toEqual([null, PROPRIETAIRE_COMMUNAUTE])
    expect(sortie.cultures[0].espece.userId).toBeNull()
    expect(sortie.cultures[0].variete.userId).toBe(PROPRIETAIRE_COMMUNAUTE)
    expect(JSON.stringify(sortie)).not.toContain(AUTRE)
  })

  it("une fiche retirée du partage par son auteur : de quoi la nommer et travailler, ni notes ni prix", () => {
    const contenu = { description: 'Notes', prixKg: 4, prixGraine: 9, prixAchat: 30, notes: 'Notes', vigueur: 'forte' }
    const retiree = { userId: AUTRE, partageCommunaute: false, ...contenu }
    const espece = { ...retiree, id: 'e', nom: 'Espèce', couleur: '#0a0', famille: { id: 'F' }, uniteRendement: 'tige', rendement: 2, rendementCatalogue: 3, varietes: [{ ...retiree, id: 'v2', nom: 'V2' }] }
    const culture = {
      espece,
      variete: { ...retiree, id: 'v', nom: 'Variété', especeId: 'e', isPlaceholder: false },
      itp: { ...retiree, id: 'i', nom: 'Itinéraire', especeId: 'e', semainePlantation: 20, espece },
      especeAnimale: { ...retiree, id: 'a', nom: 'Chèvre', filiere: 'caprin', production: 'lait', dureeGestation: 150 },
      raceAnimale: { ...retiree, id: 'r', nom: 'Race' },
      porteGreffeRef: { ...retiree, id: 'p', nom: 'Franc' },
    }
    const reduite = { id: 'e', nom: 'Espèce', userId: PROPRIETAIRE_COMMUNAUTE, couleur: '#0a0', famille: { id: 'F' }, uniteRendement: 'tige', rendement: 2 }

    const sortie = masquerReferentielsEmbarques(culture, MOI)

    expect(sortie).toEqual({
      espece: reduite,
      variete: { id: 'v', nom: 'Variété', userId: PROPRIETAIRE_COMMUNAUTE, especeId: 'e', isPlaceholder: false },
      itp: { id: 'i', nom: 'Itinéraire', userId: PROPRIETAIRE_COMMUNAUTE, especeId: 'e', semainePlantation: 20, espece: reduite },
      especeAnimale: { id: 'a', nom: 'Chèvre', userId: PROPRIETAIRE_COMMUNAUTE, filiere: 'caprin', production: 'lait', dureeGestation: 150 },
      raceAnimale: { id: 'r', nom: 'Race', userId: PROPRIETAIRE_COMMUNAUTE },
      porteGreffeRef: { id: 'p', nom: 'Franc', userId: PROPRIETAIRE_COMMUNAUTE },
    })
    // Une seconde lecture n'y change rien, et l'auteur garde sa fiche entière.
    expect(masquerReferentielsEmbarques(sortie, MOI)).toEqual(sortie)
    expect(masquerReferentielsEmbarques(culture, AUTRE)).toEqual(culture)
  })

  it('une fiche partagée ou officielle garde tout son contenu', () => {
    for (const espece of [{ ...especes.partagee, prixKg: 4 }, { ...especes.gleba, prixKg: 4 }]) {
      expect(masquerReferentielsEmbarques({ espece }, MOI).espece.prixKg).toBe(4)
    }
  })

  it('un tableau de réponses (liste) est traité ligne par ligne', () => {
    const lignes = [
      { id: 1, espece: especes.partagee },
      { id: 2, espece: especes.moi },
      { id: 3, espece: null },
    ]
    const sortie = masquerReferentielsEmbarques(lignes, MOI)
    expect(sortie.map((l) => l.espece?.userId ?? null)).toEqual([PROPRIETAIRE_COMMUNAUTE, MOI, null])
    expect(sortie[2]).toBe(lignes[2])
  })

  it('une clé de référentiel qui porte un libellé, null ou une ligne sans userId reste telle quelle', () => {
    const carnet = { espece: 'Tomate', variete: null, itp: { id: 'i-1', nom: 'Sans auteur sélectionné' } }
    const sortie = masquerReferentielsEmbarques(carnet, MOI)
    expect(sortie).toBe(carnet)
  })

  it('sans référentiel embarqué, la valeur est rendue par référence', () => {
    const objet = { id: 1, userId: AUTRE, lot: { id: 2, userId: AUTRE }, dates: [new Date()] }
    expect(masquerReferentielsEmbarques(objet, MOI)).toBe(objet)
    expect(masquerReferentielsEmbarques(null, MOI)).toBeNull()
    expect(masquerReferentielsEmbarques('texte', MOI)).toBe('texte')
  })
})
