/** Commande annulée après un paiement : le client apprend ce qui lui est dû, ou ce qui lui a été rendu. */
import { expect, it } from 'vitest'
import { commandeStatutClientEmail } from '../mail'

const annulee = (extra: Partial<Parameters<typeof commandeStatutClientEmail>[0]> = {}) => commandeStatutClientEmail({
  boutiqueNom: 'Ferme fictive', slug: 'ferme-fictive', numero: 'CMD-FICTIVE', suiviToken: 'jeton-fictif', clientNom: 'Client fictif',
  statut: 'annulee', devise: 'EUR', total: 21.1, modesPaiement: null, ...extra,
}).html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ')

it('argent encore dû : la somme et qui doit la rendre', () => {
  const texte = annulee({ montantRecu: 21.1, aRembourser: 21.1, rembourse: 0 })
  expect(texte).toContain('Vous aviez réglé 21,10 € pour cette commande. Le producteur doit vous rembourser cette somme.')
  expect(texte).not.toContain('vous ont été remboursés')
})

it('argent déjà rendu : le client le lit, rien ne lui est annoncé comme dû', () => {
  const texte = annulee({ montantRecu: 0, aRembourser: 0, rembourse: 21.1 })
  expect(texte).toContain('21,10 € vous ont été remboursés.')
  expect(texte).not.toContain('doit vous rembourser')
})

it('rendu en partie : ce qui est fait, puis ce qui reste dû', () => {
  const texte = annulee({ montantRecu: 11.1, aRembourser: 11.1, rembourse: 10 })
  expect(texte).toContain('10,00 € vous ont été remboursés.Le producteur doit encore vous rembourser 11,10 €.')
  expect(texte).not.toContain('Vous aviez réglé')
})

it('payée sans mode précisé : aucune somme affirmée, le client est invité à se manifester', () => {
  const texte = annulee({ montantRecu: 0, aRembourser: 0, rembourse: 0, payeeSansMode: true })
  expect(texte).toContain('Votre paiement avait été confirmé. Si le producteur ne vous a pas encore remboursé, contactez-le.')
  expect(texte).not.toMatch(/Vous aviez réglé|ont été remboursés/)
})

it('jamais payée, ou monnaie inconnue : aucune somme n’est annoncée', () => {
  expect(annulee({ aRembourser: 0, rembourse: 0 })).not.toMatch(/rembours/)
  expect(annulee({ devise: null, aRembourser: 21.1 })).not.toMatch(/rembours/)
})

it('une commande qui n’est pas annulée ne parle jamais de remboursement', () => {
  expect(annulee({ statut: 'livree', aRembourser: 21.1, rembourse: 21.1 })).not.toMatch(/rembours/)
})
