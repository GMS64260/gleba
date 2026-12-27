/**
 * Durées de conservation promises par /confidentialite, appliquées chaque nuit.
 *
 * La page annonce une durée pour les journaux de connexion et pour les choix de
 * cookies, mais aucune tâche ne purgeait ces tables :
 * une connexion manquée (adresse saisie, IP, navigateur) restait en base pour
 * toujours (revue du 2026-11-04). Les fiches privées gardées pour les membres qui
 * s'en servaient au départ de leur auteur partent dès que plus personne ne s'en
 * sert. Les autres durées de la page ont déjà leur purge (erreurs d'API, relevés
 * bancaires, mesures des capteurs).
 */

import type { Prisma, PrismaClient } from '@prisma/client'
import { purgerFichesDetachees } from '@/lib/account-lifecycle'
import prisma from '@/lib/prisma'

type Db = PrismaClient | Prisma.TransactionClient

/** Journaux de connexion : 12 mois. */
export const RETENTION_JOURNAL_CONNEXION_MOIS = 12
/** Trace des saisies d'une application connectée, et connexions qui ne valent plus rien : 12 mois. */
export const RETENTION_APPLICATIONS_MOIS = 12

function moisAvant(maintenant: Date, mois: number): Date {
  const limite = new Date(maintenant)
  limite.setMonth(limite.getMonth() - mois)
  return limite
}

export async function purgerDonneesExpirees(
  maintenant: Date = new Date(),
  db: Db = prisma,
): Promise<{ connexions: number; consentements: number; fiches: number; applications: number }> {
  const [connexions, consentements] = await Promise.all([
    db.loginLog.deleteMany({
      where: { createdAt: { lt: moisAvant(maintenant, RETENTION_JOURNAL_CONNEXION_MOIS) } },
    }),
    db.cookieConsent.deleteMany({
      // Chacun à l'échéance écrite le jour du choix : treize mois avant le 2026-12-22, trois ans depuis.
      where: { expiresAt: { lt: maintenant } },
    }),
  ])
  const fiches = await purgerFichesDetachees(db)
  const applications = await purgerApplications(maintenant, db)
  return { connexions: connexions.count, consentements: consentements.count, fiches, applications }
}

/**
 * Applications connectées (Claude, ChatGPT…) : saisies tracées de plus de douze
 * mois, accès retirés ou éteints depuis autant, accords jamais menés à terme.
 * Un accès coupé par un changement de mot de passe ou de ferme ne porte aucune
 * date : il est clos ici, et ses douze mois partent de là.
 * Rend le nombre de lignes effacées.
 */
async function purgerApplications(maintenant: Date, db: Db): Promise<number> {
  const limite = moisAvant(maintenant, RETENTION_APPLICATIONS_MOIS)
  const hier = new Date(maintenant.getTime() - 24 * 60 * 60 * 1000)
  await db.$executeRaw`
    UPDATE "connexions_applications" c SET "revoque_le" = ${maintenant}
    FROM "users" u LEFT JOIN "membres_exploitation" m ON m."user_id" = u."id" AND m."accepte_le" IS NOT NULL AND m."revoque_le" IS NULL
    WHERE u."id" = c."user_id" AND c."revoque_le" IS NULL
      AND (c."session_version" <> u."session_version" OR c."exploitation_id" <> COALESCE(m."proprietaire_id", u."id"))`
  const actions = await db.actionApplication.deleteMany({ where: { createdAt: { lt: limite } } })
  const connexions = await db.connexionApplication.deleteMany({
    where: { OR: [{ revoqueLe: { lt: limite } }, { expireLe: { lt: limite } }, { codeUtiliseLe: null, codeExpireLe: { lt: hier } }] },
  })
  await oublierJetonsEnClair(maintenant, db)
  return actions.count + connexions.count
}

/**
 * Jetons personnels d'avant le 2026-12-25, gardés en clair dans
 * `users.api_token` : la migration n'a repris que leur empreinte et laissé
 * l'original trois jours, le temps d'un retour à la version précédente. Un jeton
 * que cette version aurait créé entre-temps rejoint d'abord la table. À retirer
 * avec la colonne, à la livraison suivante.
 */
async function oublierJetonsEnClair(maintenant: Date, db: Db): Promise<void> {
  await db.$executeRaw`
    INSERT INTO "connexions_applications" ("id", "user_id", "session_version", "genre", "nom", "ecriture", "jeton_hash", "jeton_apercu")
    SELECT gen_random_uuid()::text, "id", "session_version", 'jeton', 'Jeton personnel', true,
      encode(sha256(convert_to("api_token", 'UTF8')), 'hex'), left("api_token", 12)
    FROM "users" WHERE "api_token" IS NOT NULL
    ON CONFLICT ("jeton_hash") DO NOTHING`
  await db.$executeRaw`
    UPDATE "users" u SET "api_token" = NULL FROM "connexions_applications" c
    WHERE c."jeton_hash" = encode(sha256(convert_to(u."api_token", 'UTF8')), 'hex')
      AND c."created_at" < ${new Date(maintenant.getTime() - 3 * 24 * 60 * 60 * 1000)}`
}
