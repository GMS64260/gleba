/**
 * Configuration NextAuth.js v5 (Auth.js)
 */

import NextAuth, { CredentialsSignin } from "next-auth"
import Credentials from "next-auth/providers/credentials"
import Google from "next-auth/providers/google"
import { PrismaAdapter } from "@auth/prisma-adapter"
import type { Adapter, AdapterAccount, AdapterUser } from "next-auth/adapters"
import bcrypt from "bcryptjs"
import prisma from "./prisma"
import {
  consommerJetonImpersonation,
  hashJeton,
} from "./impersonation"
import { googleAuthDisponible, motifRefusConnexionGoogle, neutralisationComptePreCree } from "./auth-google"
import { estEmailDemo } from "./demo"
import { REFUS_CONNEXION, type CodeRefusConnexion } from "./auth-refus"
import { redirectionApresConnexion } from "./auth-retour"
import { autoriserEssaiConnexion, solderEssaisConnexion } from "./auth-plafond"
import { getClientIP } from "./ip-client"
import { controlerSecondFacteur, type ControleSecondFacteur } from "./double-auth/serveur"
import { DUREE_SESSION_SECONDES, rappelJwt, rappelSession, versionSession } from "./session-version"

/**
 * Refus de connexion porteur d'un motif lisible par le formulaire.
 *
 * `throw new Error("Email non vérifié…")` ne sort PAS d'Auth.js : le message
 * est journalisé côté serveur et le client ne reçoit qu'un code générique.
 * Seule la propriété `code` d'une sous-classe de `CredentialsSignin` traverse.
 * Le vocabulaire et le compromis d'énumération vivent dans `auth-refus.ts`.
 */
class RefusConnexion extends CredentialsSignin {
  code: string

  constructor(code: CodeRefusConnexion) {
    super()
    this.code = code
  }
}

/** Refus du second facteur (#12) : motif rendu au formulaire et motif journalisé. */
const REFUS_SECOND_FACTEUR: Partial<
  Record<ControleSecondFacteur, { code: CodeRefusConnexion; journal: string | null }>
> = {
  // Étape normale de chaque connexion protégée : pas un échec à journaliser.
  code_requis: { code: REFUS_CONNEXION.CODE_REQUIS, journal: null },
  code_incorrect: { code: REFUS_CONNEXION.CODE_INCORRECT, journal: "bad_code" },
  trop_essais: { code: REFUS_CONNEXION.CODE_TROP_ESSAIS, journal: "code_rate_limited" },
}

/** Extrait l'IP réelle et le user-agent depuis les en-têtes (derrière Caddy) */
function clientInfo(request?: Request): { ip: string | null; userAgent: string | null } {
  if (!request) return { ip: null, userAgent: null }
  const h = request.headers
  const ip = getClientIP(request)
  const userAgent = h.get("user-agent")?.slice(0, 512) ?? null
  return { ip, userAgent }
}

/** Log une tentative de connexion (fire-and-forget) */
function logLogin(
  email: string,
  success: boolean,
  reason: string,
  userId?: string,
  info?: { ip: string | null; userAgent: string | null }
) {
  prisma.loginLog.create({
    data: {
      email,
      success,
      reason,
      userId: userId ?? null,
      ip: info?.ip ?? null,
      userAgent: info?.userAgent ?? null,
    },
  }).catch((err) => console.error("loginLog error:", err))
}

/**
 * L'adapter Prisma d'Auth.js suppose son schéma User de référence (colonne
 * `image`, `emailVerified` DateTime). Le modèle Gleba diverge : pas d'image,
 * `emailVerified` booléen, champs `role`/`active`/`password`. On surcharge
 * donc les méthodes qui écrivent des lignes pour contrôler exactement les
 * champs envoyés à Prisma — sans surcharge, la première connexion Google
 * planterait sur un champ inconnu.
 */
export function glebaAdapter(): Adapter {
  const base = PrismaAdapter(prisma)
  return {
    ...base,
    // Pendant un callback OAuth en stratégie JWT, Auth.js résout l'utilisateur
    // de la session courante via getUser(sub) (seul appelant en stratégie JWT) :
    // s'il existe, l'identité Google entrante lui est LIÉE au lieu de
    // créer/retrouver le compte du visiteur. Deux incidents interdisent ce
    // rattachement à la session en cours :
    //  - 2026-07-31 : la session démo, partagée par tous les visiteurs du site
    //    public, a capturé l'identité Google d'un utilisateur réel ;
    //  - MC3 (revue adverse du 2026-11-15) : le cookie décodé ici n'est PAS
    //    revalidé (version de session, consultation administrateur) ; un
    //    détenteur de cookie révoqué y liait sa propre identité Google au
    //    compte, puis s'y reconnectait durablement après le changement de mot
    //    de passe.
    // Répondre null = « personne n'est connecté » : l'identité Google est
    // résolue par sa liaison existante ou par son adresse vérifiée, jamais par
    // le cookie. Gleba n'offre aucun écran « lier mon compte Google » à une
    // session ouverte.
    async getUser() {
      return null
    },
    // Création d'un compte à la volée lors d'une première connexion Google.
    // L'adresse est déjà contrôlée `email_verified` par le callback signIn :
    // le compte naît vérifié, sans passer par l'email de vérification.
    async createUser(data: AdapterUser) {
      const user = await prisma.user.create({
        data: {
          email: data.email.toLowerCase().trim(),
          name: data.name?.trim() || null,
          password: null,
          role: "USER",
          active: true,
          emailVerified: true,
        },
      })
      // Données d'exemple + emails de bienvenue : import dynamique pour tenir
      // nodemailer hors du bundle du middleware, qui importe ce fichier.
      const { initialiserCompteGoogle } = await import("./auth-google-onboarding")
      initialiserCompteGoogle({ id: user.id, email: user.email, name: user.name }).catch(
        (err) => console.error("initialiserCompteGoogle error:", err)
      )
      return { ...user, emailVerified: user.emailVerified ? new Date() : null }
    },
    // Le rattachement par email doit matcher l'email normalisé stocké en base.
    async getUserByEmail(email: string) {
      const user = await prisma.user.findUnique({
        where: { email: email.toLowerCase().trim() },
      })
      if (!user) return null
      return { ...user, emailVerified: user.emailVerified ? new Date() : null }
    },
    // Liste blanche des champs : certains providers renvoient des clés hors
    // schéma Account (ex. refresh_token_expires_in) que Prisma rejetterait.
    async linkAccount(account: AdapterAccount) {
      // Verrou de fond, quel que soit le flux Auth.js qui mène ici : aucune
      // identité OAuth ne doit jamais être rattachée au compte démo partagé.
      const cible = await prisma.user.findUnique({
        where: { id: account.userId },
        select: { email: true },
      })
      if (cible && estEmailDemo(cible.email)) {
        throw new Error("Liaison OAuth refusée : compte de démonstration")
      }
      await prisma.account.create({
        data: {
          userId: account.userId,
          type: account.type,
          provider: account.provider,
          providerAccountId: account.providerAccountId,
          refresh_token: (account.refresh_token as string | undefined) ?? null,
          access_token: (account.access_token as string | undefined) ?? null,
          expires_at: (account.expires_at as number | undefined) ?? null,
          token_type: (account.token_type as string | undefined) ?? null,
          scope: (account.scope as string | undefined) ?? null,
          id_token: (account.id_token as string | undefined) ?? null,
          session_state: (account.session_state as string | undefined) ?? null,
        },
      })
      return account
    },
  }
}

/**
 * Connexion par email + mot de passe. Extraite du provider pour être testable.
 *
 * L'adresse est normalisée (minuscules, sans espaces) comme le font déjà
 * l'inscription, le renvoi de vérification et le mot de passe oublié : les
 * comptes sont stockés en minuscules, et un clavier mobile qui capitalise la
 * première lettre rendait sinon « identifiants incorrects » pour un bon mot
 * de passe (constaté latent le 2026-09-02 : ce point d'entrée était le seul à
 * comparer l'adresse telle que saisie).
 */
export async function authorizeCredentials(
  credentials: Partial<Record<"email" | "password" | "code", unknown>> | undefined,
  request?: Request
) {
  if (!credentials?.email || !credentials?.password) {
    throw new RefusConnexion(REFUS_CONNEXION.CHAMPS_MANQUANTS)
  }

  const email = String(credentials.email).toLowerCase().trim()
  const info = clientInfo(request)

  // Plafond des essais (MC4) : AVANT la recherche du compte et avant bcrypt.
  // Le plafond et le journal utilisent la même IP fiable via getClientIP.
  // Le refus ne dépend ni de l'existence du compte
  // ni du mot de passe, et il porte le MÊME motif qu'un mot de passe erroné :
  // la réponse ne dit ni que le plafond est atteint (un script ne sait pas
  // qu'il doit changer d'adresse), ni si le mot de passe essayé était le bon.
  // Seul le journal des connexions distingue le motif (`rate_limited`).
  const ipPlafond = request ? getClientIP(request) : "unknown"
  if (!autoriserEssaiConnexion(ipPlafond, email)) {
    logLogin(email, false, "rate_limited", undefined, info)
    throw new RefusConnexion(REFUS_CONNEXION.IDENTIFIANTS)
  }

  const user = await prisma.user.findUnique({
    where: { email },
  })

  if (!user) {
    logLogin(email, false, "not_found", undefined, info)
    throw new RefusConnexion(REFUS_CONNEXION.IDENTIFIANTS)
  }

  if (!user.active) {
    logLogin(email, false, "inactive", user.id, info)
    throw new RefusConnexion(REFUS_CONNEXION.COMPTE_DESACTIVE)
  }

  if (!user.emailVerified) {
    logLogin(email, false, "email_not_verified", user.id, info)
    throw new RefusConnexion(REFUS_CONNEXION.EMAIL_NON_VERIFIE)
  }

  // Compte créé via Google, sans mot de passe local : la connexion par
  // mot de passe est impossible tant qu'il n'en a pas défini un.
  if (!user.password) {
    logLogin(email, false, "no_password", user.id, info)
    throw new RefusConnexion(REFUS_CONNEXION.COMPTE_GOOGLE)
  }

  const passwordMatch = await bcrypt.compare(credentials.password as string, user.password)

  if (!passwordMatch) {
    logLogin(email, false, "bad_password", user.id, info)
    throw new RefusConnexion(REFUS_CONNEXION.IDENTIFIANTS)
  }

  // Le mot de passe est juste : ces essais n'en devinaient pas un. Soldés avant
  // le code, sinon des codes faux finiraient en « mot de passe incorrect ».
  solderEssaisConnexion(ipPlafond, email)

  // Second facteur (#12), après le mot de passe seulement. Une panne de lecture
  // remonte et refuse la connexion : on n'ouvre jamais sans avoir contrôlé.
  const controle = await controlerSecondFacteur(
    user.id,
    typeof credentials.code === "string" ? credentials.code : null,
  )
  const refus = REFUS_SECOND_FACTEUR[controle]
  if (refus) {
    if (refus.journal) logLogin(email, false, refus.journal, user.id, info)
    throw new RefusConnexion(refus.code)
  }

  logLogin(email, true, "ok", user.id, info)

  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    // Version lue avec le hash vérifié : une réinitialisation survenue
    // pendant bcrypt rend ce jeton caduc dès la requête suivante (MC3).
    sessionVersion: user.sessionVersion,
  }
}

/**
 * Consultation admin lecture seule : consomme le jeton à usage unique et rend
 * l'utilisateur consulté. Extraite du provider pour être testable.
 *
 * MC3 : le jeton porte la version de session de l'administrateur à
 * l'émission. Un mot de passe posé depuis sur son compte le rend inutilisable,
 * et la consultation ouverte inscrit les deux versions (compte consulté,
 * administrateur) que `compte-actif.ts` compare à chaque requête.
 */
export async function authorizeImpersonation(
  credentials: Partial<Record<"token", unknown>> | undefined,
  request?: Request,
) {
  const raw = typeof credentials?.token === "string" ? credentials.token : ""
  if (!raw) return null
  const info = clientInfo(request)

  const grant = await prisma.impersonationGrant.findUnique({
    where: { tokenHash: await hashJeton(raw) },
  })
  // Jeton inconnu, déjà consommé (usage unique) ou expiré → refus.
  if (!grant || grant.consumedAt || grant.expiresAt.getTime() < Date.now()) return null

  const [admin, target] = await Promise.all([
    prisma.user.findUnique({ where: { id: grant.adminId }, select: { role: true, active: true, sessionVersion: true } }),
    prisma.user.findUnique({
      where: { id: grant.targetId },
      select: { id: true, email: true, name: true, role: true, active: true, sessionVersion: true },
    }),
  ])
  // L'émetteur doit toujours être un admin actif, dont le mot de passe n'a pas
  // changé depuis l'émission ; la cible doit exister et être active.
  if (admin?.role !== "ADMIN" || !admin.active) return null
  if (versionSession(admin.sessionVersion) !== versionSession(grant.adminSessionVersion)) return null
  if (!target || !target.active) return null

  // Usage unique atomique : une seule requête concurrente peut obtenir
  // la transition consumedAt NULL → date courante.
  const consomme = await consommerJetonImpersonation(prisma, grant.id)
  if (!consomme) return null
  logLogin(target.email, true, "impersonation", target.id, info)

  return {
    id: target.id,
    email: target.email,
    name: target.name,
    role: target.role,
    impersonatedBy: grant.adminId,
    // Les deux versions font foi : un mot de passe posé sur le compte
    // consulté OU sur celui de l'administrateur coupe la consultation (MC3).
    sessionVersion: target.sessionVersion,
    adminSessionVersion: admin.sessionVersion,
  }
}

export const { handlers, signIn, signOut, auth } = NextAuth({
  adapter: glebaAdapter(),
  session: {
    strategy: "jwt",
    // Même valeur que la réémission après changement de mot de passe.
    maxAge: DUREE_SESSION_SECONDES,
  },
  pages: {
    signIn: "/login",
    // Sans page d'erreur, toute erreur hors de la courte liste « client »
    // d'Auth.js (dont le contrôle PKCE `InvalidCheck`) finit sur sa page par
    // défaut, en anglais (« Server error ») : vu le 2026-10-27 sur un second
    // retour Google, une seconde après celui qui avait créé le compte. Sur
    // /login, le middleware renvoie une session déjà ouverte vers l'accueil ;
    // sinon `LoginForm` affiche le message de `OAUTH_ERROR_MESSAGES`.
    error: "/login",
  },
  providers: [
    Credentials({
      name: "credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Mot de passe", type: "password" },
        code: { label: "Code de sécurité", type: "text" },
      },
      authorize: (credentials, request) =>
        authorizeCredentials(credentials, request as Request | undefined),
    }),
    // Consultation admin lecture seule : un jeton one-time émis par un admin
    // ouvre une session (dans une fenêtre privée) comme l'utilisateur cible.
    // La session porte `impersonatedBy` → le middleware impose la lecture seule.
    Credentials({
      id: "impersonation",
      name: "impersonation",
      credentials: { token: { label: "Token", type: "text" } },
      authorize: (credentials, request) =>
        authorizeImpersonation(credentials, request as Request | undefined),
    }),
    // Connexion Google : activée seulement si le client OAuth est configuré
    // (AUTH_GOOGLE_ID / AUTH_GOOGLE_SECRET, lus automatiquement par Auth.js).
    ...(googleAuthDisponible()
      ? [
          Google({
            // Un membre inscrit par email peut se connecter avec Google sur la
            // même adresse : le callback signIn exige un email vérifié par
            // Google, le rattachement automatique est donc sûr.
            allowDangerousEmailAccountLinking: true,
            // Toujours afficher le sélecteur de compte Google. Sans cela,
            // Google reconnecte silencieusement la session en cours : un
            // utilisateur qui se déconnectait pour changer de compte
            // retombait systématiquement sur le même compte, sans écran.
            authorization: { params: { prompt: "select_account" } },
          }),
        ]
      : []),
  ],
  callbacks: {
    async signIn({ account, profile }) {
      // Les deux providers Credentials font leurs contrôles et leur
      // journalisation dans authorize().
      if (account?.provider !== "google") return true

      const email = profile?.email?.toLowerCase().trim() || null
      const existant = email
        ? await prisma.user.findUnique({
            where: { email },
            select: { id: true, active: true, emailVerified: true },
          })
        : null
      const motif = motifRefusConnexionGoogle(profile ?? undefined, existant)
      if (motif) {
        logLogin(email ?? "google:email-manquant", false, `google_${motif}`, existant?.id)
        return `/login?error=${motif === "compte_inactif" ? "inactive" : "google"}`
      }
      // Compte pré-créé non vérifié : le mot de passe de l'inconnu ne survit
      // pas au rattachement (cf. `neutralisationComptePreCree`).
      const neutralisation = neutralisationComptePreCree(existant)
      if (existant && neutralisation) {
        await prisma.user.update({ where: { id: existant.id }, data: neutralisation })
        console.warn(`Connexion Google sur un compte non vérifié : mot de passe et jetons retirés (compte ${existant.id}).`)
      }
      return true
    },
    // Même règle que le formulaire de connexion (QA cmvnout4y) : la requête
    // du lien profond est gardée, toute cible hors du site renvoie à l'accueil.
    redirect: redirectionApresConnexion,
    // Version de session (MC3) : inscrite à la connexion seulement, jamais
    // sur `update` (cf. `session-version.ts`).
    async jwt({ token, user, trigger, session }) {
      if (user && user.id && typeof user.sessionVersion !== "number") {
        // Filet : tous les chemins de connexion fournissent la version
        // (identifiants, consultation, ligne de l'adapter pour Google). Un
        // chemin oublié la lirait ici plutôt que d'émettre une session
        // aussitôt refusée.
        const ligne = await prisma.user.findUnique({ where: { id: user.id }, select: { sessionVersion: true } })
        return rappelJwt({ token, user: { ...user, sessionVersion: ligne?.sessionVersion }, trigger, session })
      }
      return rappelJwt({ token, user, trigger, session })
    },
    session: rappelSession,
  },
  events: {
    // Succès Google journalisé ici (et non dans le callback signIn) : pour un
    // nouveau compte, `user` y est la ligne créée en base, avec le bon id.
    async signIn({ user, account }) {
      if (user.id && !user.impersonatedBy && process.env.GLEBA_ABONNEMENTS_ACTIFS === "true") {
        const { demarrerEssai } = await import("@/lib/abonnement/serveur")
        await demarrerEssai(user.id)
      }
      if (account?.provider === "google" && user.email && user.id) {
        logLogin(user.email, true, "ok", user.id)
      }
    },
  },
})

// Types pour étendre les types NextAuth
declare module "next-auth" {
  interface User {
    role?: string
    /** Id de l'admin qui consulte, si session d'impersonation (lecture seule). */
    impersonatedBy?: string | null
    /** Version de session du compte à la connexion (MC3). */
    sessionVersion?: number
    /** Consultation : version de session de l'administrateur à l'ouverture (MC3). */
    adminSessionVersion?: number | null
  }
  interface Session {
    user: {
      /**
       * TENANT : exploitation dont on lit et écrit les données. Pour une session
       * rendue par `requireAuth`/`requireAuthApi`, c'est l'id du PROPRIÉTAIRE de
       * l'exploitation, qui peut différer de la personne connectée (cf.
       * `src/lib/exploitation/roles.ts`). Sur une session brute (`auth()`),
       * c'est l'acteur.
       */
      id: string
      email: string
      name?: string | null
      role: string
      impersonatedBy?: string | null
      /** Version de session inscrite à la connexion (MC3, `session-version.ts`). */
      sessionVersion?: number
      /** Consultation : version de session de l'administrateur (MC3). */
      adminSessionVersion?: number | null
      /** ACTEUR : personne réellement connectée. Identité et attribution. */
      acteurId?: string
      /** Rôle de l'acteur dans l'exploitation courante. */
      roleExploitation?: "PROPRIETAIRE" | "MEMBRE" | "CONSULTATION"
      /** Modules autorisés ; `null` = aucune restriction. */
      modulesExploitation?: string[] | null
      estProprietaireExploitation?: boolean
      peutEcrireExploitation?: boolean
    }
  }
}

declare module "@auth/core/jwt" {
  interface JWT {
    id?: string
    role?: string
    impersonatedBy?: string | null
    sessionVersion?: number
    adminSessionVersion?: number | null
  }
}
