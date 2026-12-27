/**
 * Double authentification de la personne connectée (#12).
 *
 * GET  : état (active, date, codes de secours restants) et si le compte peut l'utiliser.
 * POST : { action: "preparer", motDePasse }            → codes de secours, clé et QR code à scanner
 *        { action: "activer", code }                   → protection active, autres sessions coupées
 *        { action: "codes", motDePasse, code }         → nouveaux codes de secours
 *        { action: "retirer", motDePasse, code }       → protection retirée
 *
 * Le mot de passe est redemandé, et le code aussi quand la protection est
 * active : une session laissée ouverte ne suffit ni à enfermer le titulaire
 * dehors, ni à retirer sa protection. La consultation administrateur est en
 * lecture seule (middleware).
 */
import { NextRequest, NextResponse } from "next/server"
import QRCode from "qrcode"
import prisma from "@/lib/prisma"
import { requireAuthApi, verifyPassword } from "@/lib/auth-utils"
import { getActeurId } from "@/lib/exploitation/garde-session"
import { checkRateLimit, getClientIP } from "@/lib/rate-limit"
import { MESSAGES_REFUS_DEMO, refusSiCompteDemo } from "@/lib/demo-garde"
import { reemettreSession } from "@/lib/session-reemission"
import { REFUS_CONNEXION, messageRefusConnexion } from "@/lib/auth-refus"
import { adresseConfiguration } from "@/lib/double-auth/totp"
import {
  activerDoubleAuth,
  controlerSecondFacteur,
  etatDoubleAuth,
  preparerDoubleAuth,
  renouvelerCodesSecours,
  retirerDoubleAuth,
} from "@/lib/double-auth/serveur"

/** Une clé ou des codes ne restent dans aucun cache. */
const SANS_CACHE = { "Cache-Control": "no-store" }

const refus = (error: string, status: number, champ?: "motDePasse" | "code") =>
  NextResponse.json({ error, champ }, { status, headers: SANS_CACHE })

const texte = (valeur: unknown): string => (typeof valeur === "string" ? valeur : "")

export async function GET() {
  const { error, session } = await requireAuthApi()
  if (error) return error
  try {
    const acteurId = getActeurId(session)
    const [etat, compte] = await Promise.all([
      etatDoubleAuth(acteurId),
      prisma.user.findUnique({
        where: { id: acteurId },
        select: { password: true, _count: { select: { accounts: true } } },
      }),
    ])
    return NextResponse.json(
      { ...etat, motDePasse: Boolean(compte?.password), google: Boolean(compte?._count.accounts) },
      { headers: SANS_CACHE },
    )
  } catch (err) {
    console.error("GET /api/auth/double-authentification error:", err)
    return refus("L'état de la double authentification n'a pas pu être lu.", 500)
  }
}

export async function POST(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  const acteurId = getActeurId(session)
  const limite = checkRateLimit(`double-auth:${getClientIP(request)}:${acteurId}`, {
    windowMs: 15 * 60 * 1000,
    max: 30,
  })
  if (limite) return limite

  try {
    const refusDemo = await refusSiCompteDemo(acteurId, MESSAGES_REFUS_DEMO.doubleAuthentification)
    if (refusDemo) return refusDemo

    const corps = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const action = corps?.action
    if (action !== "preparer" && action !== "activer" && action !== "codes" && action !== "retirer") {
      return refus("Action inconnue.", 400)
    }

    if (action === "activer") {
      const resultat = await activerDoubleAuth(acteurId, texte(corps?.code))
      if (!resultat.ok) {
        switch (resultat.motif) {
          case "deja_active":
            return refus("La double authentification est déjà active.", 409)
          case "expiree":
            return refus("Ce QR code n'est plus valable. Recommencez l'activation.", 409)
          case "trop_essais":
            return refus("Trop de codes incorrects. Attendez un quart d'heure, puis recommencez.", 429)
          default:
            return refus(
              "Ce code n'est pas le bon. Vérifiez que l'heure du téléphone est réglée automatiquement, puis entrez le code affiché.",
              400,
              "code",
            )
        }
      }
      const reponse = NextResponse.json({ active: true, reconnexion: false }, { headers: SANS_CACHE })
      const reemise = await reemettreSession(request, reponse, {
        acteurId,
        sessionVersion: resultat.sessionVersion,
      })
      if (reemise) return reponse
      // Cookie illisible : cette session tombe aussi.
      return NextResponse.json({ active: true, reconnexion: true }, { headers: SANS_CACHE })
    }

    const compte = await prisma.user.findUnique({
      where: { id: acteurId },
      select: { email: true, password: true },
    })
    if (!compte) return refus("Utilisateur introuvable.", 404)
    if (!compte.password) {
      return refus(
        "Votre compte s'ouvre avec Google : c'est Google qui protège la connexion. Activez la validation en deux étapes dans votre compte Google.",
        400,
      )
    }
    const motDePasse = texte(corps?.motDePasse)
    if (!motDePasse) return refus("Entrez votre mot de passe.", 400, "motDePasse")
    if (!(await verifyPassword(motDePasse, compte.password))) {
      return refus("Mot de passe incorrect.", 400, "motDePasse")
    }

    if (action === "preparer") {
      const preparation = await preparerDoubleAuth(acteurId)
      if (!preparation) return refus("La double authentification est déjà active.", 409)
      const adresse = adresseConfiguration(preparation.cle, compte.email)
      const qr = await QRCode.toDataURL(adresse, {
        errorCorrectionLevel: "M",
        margin: 2,
        width: 440,
      })
      return NextResponse.json({ ...preparation, qr, adresse }, { headers: SANS_CACHE })
    }

    const controle = await controlerSecondFacteur(acteurId, texte(corps?.code))
    if (controle === "inactive") return refus("La double authentification n'est pas active.", 409)
    if (controle === "trop_essais") {
      return refus("Trop de codes incorrects. Attendez un quart d'heure, puis recommencez.", 429)
    }
    if (controle !== "ok") {
      return refus(
        messageRefusConnexion(
          controle === "code_requis" ? REFUS_CONNEXION.CODE_REQUIS : REFUS_CONNEXION.CODE_INCORRECT,
        ),
        400,
        "code",
      )
    }

    if (action === "retirer") {
      await retirerDoubleAuth(acteurId)
      return NextResponse.json({ active: false }, { headers: SANS_CACHE })
    }
    const codesSecours = await renouvelerCodesSecours(acteurId)
    if (!codesSecours) return refus("La double authentification n'est pas active.", 409)
    return NextResponse.json({ codesSecours }, { headers: SANS_CACHE })
  } catch (err) {
    console.error("POST /api/auth/double-authentification error:", err)
    return refus("La demande n'a pas abouti. Réessayez dans un instant.", 500)
  }
}
