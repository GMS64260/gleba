/**
 * Fiches du 2026-12-27 : un ticket en espèces rapproché d'une ligne bancaire
 * quittait la caisse, et un rapprochement erroné ne se défaisait pas.
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (`gleba_tests`).
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import prisma from '@/lib/prisma'
import { enregistrerReglement } from '../reglements'
import { chargerFecReglements } from './fec-reglements'
import { defaireRapprochement, importerReleve, noterMouvementEspeces, rapprocherOperation } from './service'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

describe.skipIf(!active)('rapprochement bancaire', () => {
  let userId: string, compteId: string
  const operations = () => prisma.operationBancaire.findMany({ where: { userId }, orderBy: { libelle: 'asc' } })
  const vente = async (mode: 'Espèces' | 'CB') => {
    const v = await prisma.venteManuelle.create({ data: { userId, date: new Date('2026-10-20T12:00:00Z'), categorie: 'legumes', description: 'Paniers', montant: 12.5, paye: false } })
    return enregistrerReglement(userId, userId, { type: 'VenteManuelle', id: v.id, montant: 12.5, date: new Date('2026-10-20T12:00:00Z'), modeReglement: mode, cleIdempotence: randomUUID(), notes: 'Marché' })
  }
  beforeEach(async () => {
    userId = randomUUID()
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    compteId = (await prisma.compteBancaire.create({ data: { userId, nom: 'Courant', devise: 'EUR' } })).id
    await importerReleve(userId, compteId, 'Date;Libellé;Montant\n21/10/2026;Ligne A;12,50\n22/10/2026;Ligne B;12,50')
  })
  afterAll(async () => { await prisma.$disconnect() })

  it('refuse les espèces, puis note le dépôt entre caisse et banque', async () => {
    const [a] = await operations(), r = await vente('Espèces')
    await expect(rapprocherOperation(userId, userId, { operationId: a.id, partie: 'principal', reglementId: r.id, cleIdempotence: randomUUID() })).rejects.toThrow(/reste en caisse/)
    await noterMouvementEspeces(userId, a.id, false)
    const fec = await chargerFecReglements(userId, new Date('2026-01-01'), new Date('2026-12-31T23:59:59Z'))
    expect(fec.mouvementsInternes.map((m) => [m.compteTresorerie.num, m.sens])).toEqual([['512000', 'entree'], ['530100', 'sortie']])
    const autre = await vente('CB')
    await expect(rapprocherOperation(userId, userId, { operationId: a.id, partie: 'principal', reglementId: autre.id, cleIdempotence: randomUUID() })).rejects.toThrow()
    await noterMouvementEspeces(userId, a.id, true)
    await rapprocherOperation(userId, userId, { operationId: a.id, partie: 'principal', reglementId: autre.id, cleIdempotence: randomUUID() })
  })

  it('un lien erroné se défait sans toucher au règlement, puis se refait ailleurs', async () => {
    const [a, b] = await operations(), r = await vente('CB')
    const lier = (operationId: string) => rapprocherOperation(userId, userId, { operationId, partie: 'principal', reglementId: r.id, cleIdempotence: randomUUID() })
    await lier(a.id)
    await expect(lier(b.id)).rejects.toThrow(/déjà rapproché/)
    await expect(defaireRapprochement(userId, r.id, b.id)).rejects.toThrow(/déjà changé/)
    await defaireRapprochement(userId, r.id, a.id)
    const apres = await prisma.reglement.findUniqueOrThrow({ where: { id: r.id } })
    expect(apres).toMatchObject({ operationBancaireId: null, montantCentimes: BigInt(1250), modeReglement: 'CB', annuleLe: null })
    expect(apres.notes).toMatch(/^Marché\nRapprochement défait le .*« Ligne A » du 21\/10\/2026\.$/)
    await lier(b.id)
  })

  // Fiche du 2026-12-31 : un remboursement importé à part remplaçait l'achat du même jour, malgré deux références de la banque.
  describe('import d’un relevé : achat et remboursement du même jour', () => {
    const ENTETE = 'Date;Libellé;Montant;Référence'
    const ACHAT = '15/03/2026;SEMENCES FICTIVES;-17,50;REF-ACHAT'
    const REMBOURSEMENT = '15/03/2026;SEMENCES FICTIVES;17,50;REF-REMBOURSEMENT'
    const semences = async (compte: string) => (await prisma.operationBancaire.findMany({ where: { userId, compteId: compte, libelle: 'SEMENCES FICTIVES' }, orderBy: { montantCentimes: 'asc' } }))
      .map((o) => [Number(o.montantCentimes), o.referenceExterne])

    it('importés l’un après l’autre, les deux mouvements restent, chacun sous sa référence', async () => {
      expect(await importerReleve(userId, compteId, `${ENTETE}\n${ACHAT}`)).toMatchObject({ importees: 1, corrigees: 0 })
      expect(await importerReleve(userId, compteId, `${ENTETE}\n${REMBOURSEMENT}`)).toMatchObject({ importees: 1, corrigees: 0 })
      expect(await semences(compteId)).toEqual([[-1750, 'REF-ACHAT'], [1750, 'REF-REMBOURSEMENT']])
      // Le même résultat qu'en un seul fichier, et un fichier rejoué ne change rien.
      const temoin = (await prisma.compteBancaire.create({ data: { userId, nom: 'Témoin', devise: 'EUR' } })).id
      await importerReleve(userId, temoin, `${ENTETE}\n${ACHAT}\n${REMBOURSEMENT}`)
      expect(await semences(temoin)).toEqual(await semences(compteId))
      expect(await importerReleve(userId, compteId, `${ENTETE}\n${REMBOURSEMENT}\n${ACHAT}`)).toMatchObject({ importees: 0, corrigees: 0, dejaPresentes: 2 })
    })

    // Contre-relecture du 2026-12-31 : sans colonne Référence, l'achat était encore remplacé par le remboursement.
    it('sans colonne Référence non plus, l’achat et son remboursement restent deux mouvements', async () => {
      await importerReleve(userId, compteId, 'Date;Libellé;Montant\n15/03/2026;SEMENCES FICTIVES;-17,50')
      expect(await importerReleve(userId, compteId, 'Date;Libellé;Montant\n15/03/2026;SEMENCES FICTIVES;17,50')).toMatchObject({ importees: 1, corrigees: 0 })
      expect((await semences(compteId)).map(([montant]) => montant)).toEqual([-1750, 1750])
    })

    // L'héritage que le redressement répare : avant le 28 décembre, un fichier « Montant ; Sens » entrait ses achats en recettes.
    const vieillir = () => prisma.operationBancaire.updateMany({ where: { userId, compteId, libelle: 'SEMENCES FICTIVES' }, data: { createdAt: new Date('2026-12-20T10:00:00Z') } })

    it('une ligne d’avant la correction, relue depuis un fichier qui dit le sens, est redressée', async () => {
      await importerReleve(userId, compteId, 'Date;Libellé;Montant\n15/03/2026;SEMENCES FICTIVES;17,50')
      await vieillir()
      expect(await importerReleve(userId, compteId, 'Date;Libellé;Montant;Sens\n15/03/2026;SEMENCES FICTIVES;17,50;Débit')).toMatchObject({ importees: 0, corrigees: 1 })
      expect((await semences(compteId)).map(([montant]) => montant)).toEqual([-1750])
    })

    it('la même référence de la banque, d’avant la correction : redressée par un fichier qui dit le sens, pas autrement', async () => {
      await importerReleve(userId, compteId, `${ENTETE}\n15/03/2026;SEMENCES FICTIVES;17,50;REF-ACHAT`)
      // Importée aujourd'hui, elle n'est pas un héritage : la même référence à un autre montant est refusée, rien n'est remplacé.
      // Le message ne promet pas un redressement qui n'aura pas lieu (contre-relecture du 2027-01-01).
      const refus = await importerReleve(userId, compteId, `${ENTETE}\n${ACHAT}`).catch((e: Error) => e)
      expect((refus as Error).message).toMatch(/montant opposé\. Vérifiez le sens .* Aucun remplacement automatique/)
      expect((refus as Error).message).not.toMatch(/sera redressée/)
      // Un fichier qui dit le sens n'y change rien : la ligne du jour ne se redresse pas, et le conseil ne tourne pas en rond.
      await expect(importerReleve(userId, compteId, 'Date;Libellé;Montant;Sens;Référence\n15/03/2026;SEMENCES FICTIVES;17,50;Débit;REF-ACHAT')).rejects.toThrow(/Vérifiez le sens/)
      await vieillir()
      await expect(importerReleve(userId, compteId, `${ENTETE}\n${ACHAT}`)).rejects.toThrow(/colonne de sens .* sera redressée\. Aucun remplacement automatique/)
      expect(await importerReleve(userId, compteId, 'Date;Libellé;Montant;Sens;Référence\n15/03/2026;SEMENCES FICTIVES;17,50;Débit;REF-ACHAT')).toMatchObject({ importees: 0, corrigees: 1 })
      expect(await semences(compteId)).toEqual([[-1750, 'REF-ACHAT']])
    })
  })
})
