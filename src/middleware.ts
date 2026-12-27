/**
 * Middleware de protection des routes
 */

import { auth } from "@/lib/auth"
import { urlConnexion } from "@/lib/auth-retour"
import {
  estSurfaceAdministration,
  motifInterdictionConsultation,
} from "@/lib/impersonation-policy"
import {
  EN_TETE_MUTATION,
  valeurEnteteMutation,
} from "@/lib/exploitation/entete-mutation"
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server"
import { ENTETE_CHEMIN, ENTETE_METHODE } from "@/lib/abonnement/requetes"
import { CHEMIN_INTROUVABLE, segmentRacineInconnu } from "@/lib/segments-racine"
import { PAGES } from "@/lib/seo/pages"
import { segmentsUpload } from "@/lib/uploads-chemin"
import { sansCookieSessionRecopie } from "@/lib/session-cookie-recopie"

const avecSession = auth((req) => {
  const { pathname } = req.nextUrl
  // L'identifiant, pas l'objet : sur une erreur de configuration, `auth()` peut
  // rendre un objet d'erreur sans utilisateur.
  const isLoggedIn = !!req.auth?.user?.id
  const isAdminRoute = estSurfaceAdministration(pathname)

  // La racine reste une landing statique pour les visiteurs et les moteurs.
  // Une session active reçoit le tableau de bord par réécriture interne afin
  // de conserver l'URL historique `/` et tous les liens applicatifs existants.
  // Le middleware est le SEUL endroit qui connaisse la méthode HTTP avant que
  // la route ne s'exécute (227 routes appellent `requireAuthApi()` sans requête).
  // Il transmet donc l'information au serveur, qui seul peut lire en base si
  // l'acteur a le droit d'écrire. L'en-tête est toujours écrasé : impossible à
  // forger depuis le client. Cf. `lib/exploitation/entete-mutation.ts`.
  const enTetesTransmises = new Headers(req.headers)
  enTetesTransmises.set(ENTETE_CHEMIN, pathname)
  enTetesTransmises.set(ENTETE_METHODE, req.method)
  enTetesTransmises.set(EN_TETE_MUTATION, valeurEnteteMutation(req.method, pathname))
  const suite = () => {
    const reponse = NextResponse.next({ request: { headers: enTetesTransmises } })
    // Page où l'on donne son accord à une application : jamais dans le cadre d'un
    // autre site, qui ferait cliquer à l'aveugle, ni gardée, ni citée en référent.
    if (pathname.startsWith("/oauth/")) {
      reponse.headers.set("Content-Security-Policy", "frame-ancestors 'none'")
      reponse.headers.set("X-Frame-Options", "DENY")
      reponse.headers.set("Referrer-Policy", "no-referrer")
      reponse.headers.set("Cache-Control", "no-store")
    }
    return reponse
  }
  // La requête réécrite ne repasse pas par ce middleware : les en-têtes de
  // contexte doivent déjà décrire la route de DESTINATION. Avec le chemin
  // d'origine `/uploads/…`, inconnu de la garde d'abonnement, la route
  // refusait tout le monde (FORMULE_INSUFFISANTE).
  const reecrireVersRoute = (destination: string) => {
    const enTetesDestination = new Headers(enTetesTransmises)
    enTetesDestination.set(ENTETE_CHEMIN, destination)
    enTetesDestination.set(EN_TETE_MUTATION, valeurEnteteMutation(req.method, destination))
    return NextResponse.rewrite(new URL(destination, req.nextUrl), { request: { headers: enTetesDestination } })
  }

  // Cible de la réécriture des adresses inconnues (plus bas). En production,
  // la requête réécrite repasse par ce middleware : sans cette sortie, elle
  // était réécrite à nouveau, sans fin, jusqu'à saturer la mémoire du serveur
  // (essai de l'image du 2026-11-09). Aucune route n'existe à ce chemin
  // (dossier privé `_`) : Next répond 404 avec `not-found.tsx`.
  if (pathname === CHEMIN_INTROUVABLE) return suite()

  if (pathname === "/" && isLoggedIn) {
    return NextResponse.rewrite(new URL("/dashboard", req.nextUrl), {
      request: { headers: enTetesTransmises },
    })
  }

  // Fichiers sous public/uploads : les décisions portent sur le chemin DÉCODÉ,
  // celui que le service statique résout. Sur le chemin brut, `..%2F` faisait
  // passer la photo d'une autre exploitation pour un fichier de son propre
  // dossier, et `/u%70loads/…` n'était pas reconnu comme un chemin /uploads
  // (preuves HTTP du 2026-11-13). Aucune condition préalable sur le chemin
  // brut : le helper décide. Un chemin ambigu est refusé, quel que soit son
  // préfixe (remontée `..`, barre oblique inverse, encodage cassé).
  const upload = segmentsUpload(pathname)
  if (upload === null) return new NextResponse(null, { status: 404 })

  // Fichiers privés sous public/uploads : jamais servis en direct à une
  // session. Le middleware (Edge, sans base) ne sait pas si le jeton est encore
  // valable (compte désactivé, mot de passe posé depuis la connexion — MC3 —),
  // ni dans quelle exploitation travaille la personne. Toute demande est
  // confiée à une route serveur qui revalide la session par la même garde que
  // les API (`requireAuthApi`) puis le dossier (revue adverse du 2026-11-15 :
  // un cookie révoqué lisait encore les photos de son propre dossier).
  //  - anciens justificatifs `/uploads/<compte>/justificatifs/<fichier>` :
  //    ceux de la personne connectée seulement, jamais ceux d'un autre compte ;
  //  - photos envoyées `/uploads/<exploitation>/<fichier>` : celles de
  //    l'exploitation en cours ou du propre dossier de la personne
  //    (revue de sécurité du 2026-11-11).
  if (upload && upload.length > 2 && upload[1] === "justificatifs") {
    if (!isLoggedIn || upload.length !== 3 || upload[0] !== req.auth?.user?.id) {
      return new NextResponse(null, { status: 404 })
    }
    return reecrireVersRoute(`/api/upload/ancien-justificatif/${encodeURIComponent(upload[0])}/${encodeURIComponent(upload[2])}`)
  }
  if (upload && upload.length === 2 && isLoggedIn) {
    return reecrireVersRoute(`/api/upload/photo/${encodeURIComponent(upload[0])}/${encodeURIComponent(upload[1])}`)
  }

  // Sans session, un fichier envoyé suit le renvoi ordinaire vers la connexion,
  // décidé ici : plus bas, tout se joue sur le chemin brut, où `/u%70loads/…`
  // ne ressemble pas à `/uploads/…`.
  if (upload && !isLoggedIn) {
    return NextResponse.redirect(new URL(urlConnexion(pathname + req.nextUrl.search), req.nextUrl))
  }

  // Routes publiques (DEV2 #2 : pages légales accessibles sans login)
  const publicRoutes = [
    "/login", "/register", "/mot-de-passe-oublie", "/reset-password",
    "/communaute", "/referentiel", "/glossaire", "/licence",
    "/robots.txt", "/sitemap.xml", "/llms.txt", "/manifest.json",
    // Films publics : la page et ses fichiers (public/videos). Une adresse
    // inconnue sous /videos reçoit le 404 de Next, pas la page de connexion.
    "/videos",
    "/.well-known/assetlinks.json", "/feedback",
    "/1c943f7c7006d54211c7143b25a23aa8.txt",
    "/desabonnement",
    // Connexion directe d'une application (Claude, ChatGPT…) : l'adresse à coller,
    // authentifiée par son propre jeton, et les documents qui disent où l'obtenir.
    // La page d'accord `/oauth/autoriser`, elle, demande une session.
    "/mcp", "/.well-known/oauth-protected-resource", "/.well-known/oauth-authorization-server",
    // Consultation admin : la page qui consomme le jeton d'impersonation doit
    // être atteignable SANS session (elle EST le point d'entrée qui connecte,
    // typiquement dans une fenêtre de navigation privée).
    "/impersonation",
    // RGPD / LCEN : doivent rester accessibles sans authentification
    "/cgv", "/mentions-legales", "/confidentialite", "/tarifs", "/conditions-service",
    // Politique Google Play : l'URL de demande de suppression de compte est
    // publiée sur la fiche Play Store, donc consultable sans session.
    "/suppression-compte",
    // Pages de la vitrine, et leurs fichiers à télécharger (public/<page>/…).
    ...PAGES.map((page) => page.href),
  ]
  // La home publique est traitée à part car `route + "/"` matcherait tout
  // avec une route égale à "/".
  const isHomePage = pathname === "/"
  const isPublicRoute = isHomePage || publicRoutes.some((route) => pathname === route || pathname.startsWith(route + "/"))

  // Routes API publiques (auth NextAuth + MCP avec bearer token + feedback par token)
  const isAuthApi = pathname.startsWith("/api/auth")
  const isMcpApi = pathname.startsWith("/api/mcp")
  const isFeedbackTokenApi = /^\/api\/feedback\/[^/]+$/.test(pathname)
  // Désabonnement par token (public, sans authentification)
  const isUnsubscribeApi = /^\/api\/desabonnement\/[^/]+$/.test(pathname)
  // DEV2 #2 — Consentement cookies doit pouvoir être enregistré
  // pour les visiteurs anonymes (avant connexion).
  const isCookieConsentApi = pathname === "/api/cookie-consent"
  const isPushVapidApi = pathname === "/api/notifications/push/vapid-public-key"
  // Mesures des capteurs : authentifiées par le jeton du connecteur, pas par une session.
  const isCapteursIngestionApi = pathname === "/api/capteurs/ingestion"
  const isAbonnementWebhook = pathname === "/api/abonnement/webhook"
  // Échange et rendu des jetons d'une application : elle n'a pas de session, son code ou son jeton fait foi.
  const isJetonApplicationApi = /^\/api\/oauth\/(token|register|revoke)$/.test(pathname)

  // Boutiques publiques : /boutique/[slug] (pas /boutique seul qui est admin)
  // et /api/boutique/public/*
  const isPublicBoutiquePage = /^\/boutique\/[^/]+/.test(pathname) && pathname !== "/boutique"
  const isPublicBoutiqueApi = pathname.startsWith("/api/boutique/public/")

  // API publiques en lecture seule (ex : Community Voice anonyme)
  const isPublicApi = pathname.startsWith("/api/public/")

  // La lecture seule doit être évaluée AVANT toute sortie publique. Une route
  // publique peut elle aussi écrire (consentement, commande boutique, feedback).
  if (req.auth?.user?.impersonatedBy) {
    const motif = motifInterdictionConsultation(pathname, req.method)
    if (motif) {
      if (motif === "ADMINISTRATION" && !pathname.startsWith("/api/")) {
        return NextResponse.redirect(new URL("/", req.nextUrl))
      }
      return NextResponse.json(
        { error: "Consultation admin — lecture seule. Action impossible." },
        { status: 403 },
      )
    }
  }

  // Si route publique ou API auth/MCP/feedback, laisser passer
  if (isPublicRoute || isAuthApi || isMcpApi || isFeedbackTokenApi || isUnsubscribeApi || isCookieConsentApi || isPushVapidApi || isCapteursIngestionApi || isAbonnementWebhook || isJetonApplicationApi || isPublicBoutiquePage || isPublicBoutiqueApi || isPublicApi) {
    // Si connecté et sur login, rediriger vers home
    if (isLoggedIn && (pathname === "/login" || pathname === "/register")) {
      return NextResponse.redirect(new URL("/", req.nextUrl))
    }
    return suite()
  }

  // Si non connecté, rediriger vers login
  if (!isLoggedIn) {
    // QA cmsnnybbg — un fetch() applicatif suit silencieusement une
    // redirection : la page /login revenait en HTML avec un statut 200, que
    // les handlers `res.ok` prenaient pour un succès (mutation « enregistrée »
    // jamais écrite). Une API sans session répond 401 JSON, jamais un 302.
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Non authentifié" }, { status: 401 })
    }
    // Audit SEO du 2026-11-09 : une adresse qui n'existe pas répondait 307
    // vers /login au lieu de 404. La réécriture vers un chemin privé (`_`)
    // ne correspond à aucune route : Next sert `not-found.tsx` avec un 404.
    if (segmentRacineInconnu(pathname)) {
      return NextResponse.rewrite(new URL(CHEMIN_INTROUVABLE, req.nextUrl))
    }
    // QA cmvnout4y — le lien profond garde sa requête (`?tab=…&sub=…`) à
    // travers la connexion : chemin + requête, jamais le chemin seul.
    return NextResponse.redirect(new URL(urlConnexion(pathname + req.nextUrl.search), req.nextUrl))
  }

  if (isAdminRoute && req.auth?.user?.role !== "ADMIN") {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Accès interdit" }, { status: 403 })
    }
    return NextResponse.redirect(new URL("/", req.nextUrl))
  }

  return suite()
})

type Middleware = (req: NextRequest, ev: NextFetchEvent) => Response | Promise<Response>

// Une requête partie avant un changement de mot de passe ne doit pas réécrire
// l'ancien jeton par-dessus le cookie réémis (équipe debug, D198).
export default function middleware(req: NextRequest, ev: NextFetchEvent) {
  const reponse = (avecSession as unknown as Middleware)(req, ev)
  return reponse instanceof Promise
    ? reponse.then((r) => (r ? sansCookieSessionRecopie(req, r) : r))
    : reponse ? sansCookieSessionRecopie(req, reponse) : reponse
}

export const config = {
  matcher: [
    // Toute route d'API passe par ici, extension comprise. Le motif général
    // ci-dessous exclut les chemins finissant en .png, .svg, etc. : sans cette
    // ligne, `DELETE /api/elevage/animaux/17.png` (que la route lit comme
    // l'animal 17) échappait au middleware, donc à l'en-tête de mutation, et un
    // compte en consultation ou une session d'impersonation écrivait
    // (revue du 2026-11-04).
    "/api/:path*",
    // Les anciens justificatifs image seraient sinon exclus par l'extension.
    "/uploads/:path*",
    // Matcher tout sauf les fichiers statiques.
    // Les service workers (`/sw-*.js`) sont exclus explicitement : ils vivent
    // dans /public, donc le matcher les attrapait faute d'extension image, et
    // le middleware répondait 307 vers /login. Un service worker doit être
    // servi SANS session — le navigateur le récupère hors de tout contexte
    // authentifié. Constaté le 2026-08-19 à la mise en service du push : la
    // route répondait 307, et `/sw-elevage.js` était dans le même cas depuis
    // sa création, donc jamais enregistré en production.
    "/((?!_next/static|_next/image|favicon.ico|sw-[^/]*\\.js|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
}
