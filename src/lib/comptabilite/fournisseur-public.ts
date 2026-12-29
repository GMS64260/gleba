import type { Prisma } from '@prisma/client'

/**
 * Fiche fournisseur telle qu'elle sort embarquée dans une autre donnée.
 *
 * Les champs bancaires (IBAN, BIC, clé RIB) d'une fiche du catalogue partagé,
 * saisis par l'administration, ne sont montrés qu'aux administrateurs par
 * `GET /api/comptabilite/fournisseurs` (audit #42). Les routes métier qui
 * embarquaient la fiche entière (`fournisseur: true` sur les variétés, les
 * espèces et les aliments) et les exports de compte les servaient pourtant à
 * n'importe quel compte (revue du 2026-11-04). Toute lecture d'une fiche
 * fournisseur hors de son propre écran passe par ici.
 *
 * `userId` en fait partie pour que `masquerFournisseurPrive` sache à qui est la
 * fiche ; il ne sort que nul ou égal au compte appelant.
 */
export const CHAMPS_BANCAIRES_FOURNISSEUR = ['iban', 'bic', 'ribCle'] as const

export const SELECT_FOURNISSEUR_SANS_BANQUE = {
  id: true,
  nom: true,
  userId: true,
  contact: true,
  adresse: true,
  ville: true,
  codePostal: true,
  pays: true,
  email: true,
  telephone: true,
  siteWeb: true,
  siret: true,
  siren: true,
  tvaIntra: true,
  type: true,
  banqueNom: true,
  conditionsPaiement: true,
  notes: true,
  actif: true,
  createdAt: true,
} satisfies Prisma.FournisseurSelect

/** Retire les champs bancaires d'une fiche déjà lue (exports génériques). */
export function sansCoordonneesBancaires<T extends Record<string, unknown>>(fiche: T): Omit<T, 'iban' | 'bic' | 'ribCle'> {
  const copie: Record<string, unknown> = { ...fiche }
  for (const champ of CHAMPS_BANCAIRES_FOURNISSEUR) delete copie[champ]
  return copie as Omit<T, 'iban' | 'bic' | 'ribCle'>
}

/**
 * Variété telle qu'elle sort d'une API : le fournisseur propre à une autre ferme
 * n'en sort jamais. Une variété se partage à la communauté, pas le carnet
 * d'adresses de son auteur ; son identifiant non plus, qui est le nom même pour
 * une fiche d'avant le 2026-12-29.
 *
 * La fiche embarquée dit à qui elle est. Sans elle, on s'en remet à la variété :
 * une officielle ne cite que le catalogue partagé, la sienne reste lisible.
 */
export function masquerFournisseurPrive<T extends object>(variete: T, currentUserId: string): T {
  const v = variete as { userId?: string | null; fournisseurId?: unknown; fournisseur?: unknown }
  if (!('fournisseurId' in v) && !('fournisseur' in v)) return variete
  const fiche = v.fournisseur as { userId?: string | null } | null | undefined
  const proprietaire = fiche && typeof fiche === 'object' && 'userId' in fiche ? fiche.userId : v.userId
  if (proprietaire === null || proprietaire === currentUserId) return variete
  return {
    ...variete,
    ...('fournisseurId' in v ? { fournisseurId: null } : {}),
    ...('fournisseur' in v ? { fournisseur: null } : {}),
  }
}
