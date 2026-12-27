/**
 * Double authentification d'un compte : préparation, activation, contrôle à la
 * connexion, retrait. Une ligne par PERSONNE (`acteurId`), jamais par
 * exploitation : un membre invité protège son accès, pas celui du propriétaire.
 *
 * Une ligne sans `activeLe` est une préparation en cours : elle ne demande
 * aucun code à la connexion.
 *
 * Atteignable depuis `auth.ts` : ni `next/server`, ni module Node.
 */
import prisma from "@/lib/prisma"
import {
  chiffrerCle,
  dechiffrerCle,
  empreinteCodeSecours,
  genererCodesSecours,
  lireCodeSecours,
} from "./coffre"
import { genererCle, lireCodeApplication, periodeDuCode } from "./totp"

/** Au-delà, le QR code affiché n'est plus accepté : il faut recommencer. */
export const DUREE_PREPARATION_MS = 30 * 60 * 1000

/**
 * Codes faux par compte. Seul celui qui a déjà donné le bon mot de passe arrive
 * ici : ce compteur, à la différence d'un compteur de mots de passe, ne permet
 * pas à un inconnu de fermer la porte au titulaire. Il tient aussi quand les
 * essais viennent de nombreuses adresses IP. En mémoire, comme `auth-plafond`.
 */
export const PLAFOND_CODES = { FENETRE_MS: 15 * 60 * 1000, MAX: 5 } as const

const ancre = globalThis as unknown as { __glebaPlafondCodes?: Map<string, { faux: number; finMs: number }> }
const compteurs = (ancre.__glebaPlafondCodes ??= new Map())

function plafondAtteint(compteId: string, maintenant: number): boolean {
  const compteur = compteurs.get(compteId)
  if (!compteur) return false
  if (maintenant >= compteur.finMs) {
    compteurs.delete(compteId)
    return false
  }
  return compteur.faux >= PLAFOND_CODES.MAX
}

/** Compté AVANT la vérification : des essais simultanés ne passent pas tous. */
function compterEssai(compteId: string, maintenant: number) {
  const compteur = compteurs.get(compteId)
  if (compteur) compteur.faux++
  else compteurs.set(compteId, { faux: 1, finMs: maintenant + PLAFOND_CODES.FENETRE_MS })
}

/** Tests uniquement. */
export function reinitialiserPlafondCodes() {
  compteurs.clear()
}

export type EtatDoubleAuth = { active: false } | { active: true; depuis: Date; codesRestants: number }

export async function etatDoubleAuth(compteId: string): Promise<EtatDoubleAuth> {
  const ligne = await prisma.doubleAuthentification.findUnique({
    where: { userId: compteId },
    select: { activeLe: true, codesSecours: true },
  })
  if (!ligne?.activeLe) return { active: false }
  return { active: true, depuis: ligne.activeLe, codesRestants: ligne.codesSecours.length }
}

/**
 * Prépare une nouvelle clé et ses codes de secours. `null` si la double
 * authentification est déjà active. Les codes se donnent ICI, avant que la
 * protection n'existe : rendus à l'activation, une réponse perdue en route
 * laissait un compte protégé dont personne n'avait vu les codes.
 */
export async function preparerDoubleAuth(
  compteId: string,
  maintenant: Date = new Date(),
): Promise<{ cle: string; codesSecours: string[] } | null> {
  const cle = genererCle()
  const codesSecours = genererCodesSecours()
  const valeurs = {
    cleChiffree: await chiffrerCle(cle, compteId),
    prepareeLe: maintenant,
    dernierePeriode: 0,
    codesSecours: await Promise.all(codesSecours.map((c) => empreinteCodeSecours(c, compteId))),
  }
  const reprise = await prisma.doubleAuthentification.updateMany({
    where: { userId: compteId, activeLe: null },
    data: valeurs,
  })
  if (reprise.count === 1) return { cle, codesSecours }
  // `createMany` avec `skipDuplicates` : une ligne active présente n'est pas touchée.
  const creation = await prisma.doubleAuthentification.createMany({
    data: [{ userId: compteId, ...valeurs }],
    skipDuplicates: true,
  })
  return creation.count === 1 ? { cle, codesSecours } : null
}

export type ResultatActivation =
  | { ok: true; sessionVersion: number }
  | { ok: false; motif: "deja_active" | "expiree" | "code_incorrect" | "trop_essais" }

/**
 * Le premier code juste active la protection et coupe les autres sessions du
 * compte : celui qui se protège après un doute ne laisse personne connecté.
 */
export async function activerDoubleAuth(
  compteId: string,
  saisie: string,
  maintenant: Date = new Date(),
): Promise<ResultatActivation> {
  const ligne = await prisma.doubleAuthentification.findUnique({ where: { userId: compteId } })
  if (ligne?.activeLe) return { ok: false, motif: "deja_active" }
  if (!ligne || maintenant.getTime() - ligne.prepareeLe.getTime() > DUREE_PREPARATION_MS) {
    return { ok: false, motif: "expiree" }
  }
  if (plafondAtteint(compteId, maintenant.getTime())) return { ok: false, motif: "trop_essais" }
  compterEssai(compteId, maintenant.getTime())
  const code = lireCodeApplication(saisie)
  const cle = await dechiffrerCle(ligne.cleChiffree, compteId)
  const periode = code ? await periodeDuCode(cle, code, 0, maintenant.getTime()) : null
  if (periode === null) return { ok: false, motif: "code_incorrect" }

  const sessionVersion = await prisma.$transaction(async (tx) => {
    const active = await tx.doubleAuthentification.updateMany({
      // La clé vérifiée est bien celle qui s'active : un second onglet a pu en préparer une autre.
      where: { userId: compteId, activeLe: null, cleChiffree: ligne.cleChiffree },
      data: { activeLe: maintenant, dernierePeriode: periode },
    })
    if (active.count !== 1) return null
    const compte = await tx.user.update({
      where: { id: compteId },
      data: { sessionVersion: { increment: 1 } },
      select: { sessionVersion: true },
    })
    return compte.sessionVersion
  })
  if (sessionVersion === null) return { ok: false, motif: "expiree" }
  compteurs.delete(compteId)
  return { ok: true, sessionVersion }
}

export type ControleSecondFacteur =
  | "inactive"
  | "ok"
  | "code_requis"
  | "code_incorrect"
  | "trop_essais"

/**
 * Second facteur d'un compte dont le mot de passe vient d'être vérifié. Un code
 * de l'application vaut une fois, un code de secours aussi. Une panne (clé
 * illisible, base absente) remonte : sans contrôle, on n'ouvre rien.
 */
export async function controlerSecondFacteur(
  compteId: string,
  saisie: string | null | undefined,
  maintenant: number = Date.now(),
): Promise<ControleSecondFacteur> {
  const ligne = await prisma.doubleAuthentification.findUnique({ where: { userId: compteId } })
  if (!ligne?.activeLe) return "inactive"
  // Dit dès le mot de passe : inutile de demander un code qui sera refusé.
  if (plafondAtteint(compteId, maintenant)) return "trop_essais"
  if (!saisie?.trim()) return "code_requis"
  compterEssai(compteId, maintenant)

  const code = lireCodeApplication(saisie)
  if (code) {
    const cle = await dechiffrerCle(ligne.cleChiffree, compteId)
    const periode = await periodeDuCode(cle, code, ligne.dernierePeriode, maintenant)
    if (periode === null) return "code_incorrect"
    const consomme = await prisma.doubleAuthentification.updateMany({
      where: { userId: compteId, activeLe: { not: null }, dernierePeriode: { lt: periode } },
      data: { dernierePeriode: periode },
    })
    if (consomme.count !== 1) return "code_incorrect"
    compteurs.delete(compteId)
    return "ok"
  }

  if (!lireCodeSecours(saisie)) return "code_incorrect"
  const empreinte = await empreinteCodeSecours(saisie, compteId)
  // Retrait en une instruction : deux connexions simultanées n'utilisent pas le même code.
  const retire = await prisma.$executeRaw`
    UPDATE "double_authentifications"
       SET "codes_secours" = array_remove("codes_secours", ${empreinte})
     WHERE "user_id" = ${compteId} AND "active_le" IS NOT NULL AND ${empreinte} = ANY("codes_secours")`
  if (retire !== 1) return "code_incorrect"
  compteurs.delete(compteId)
  return "ok"
}

/** Remplace les codes de secours ; les anciens ne valent plus rien. */
export async function renouvelerCodesSecours(compteId: string): Promise<string[] | null> {
  const codes = genererCodesSecours()
  const empreintes = await Promise.all(codes.map((c) => empreinteCodeSecours(c, compteId)))
  const maj = await prisma.doubleAuthentification.updateMany({
    where: { userId: compteId, activeLe: { not: null } },
    data: { codesSecours: empreintes },
  })
  return maj.count === 1 ? codes : null
}

/** Rend `true` si une protection active a été retirée. */
export async function retirerDoubleAuth(compteId: string): Promise<boolean> {
  const { count } = await prisma.doubleAuthentification.deleteMany({
    where: { userId: compteId, activeLe: { not: null } },
  })
  compteurs.delete(compteId)
  return count > 0
}
