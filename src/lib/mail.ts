/**
 * Service d'envoi d'emails via SMTP (nodemailer)
 */

import nodemailer from "nodemailer"
import type { Devise } from "@/lib/territoires"
import { formatNombre, formatMontantDevise } from "@/lib/format-utils"
import { libelleJourCivil } from "@/lib/jour-civil"

/**
 * URL publique de l'instance (dérivée de NEXTAUTH_URL, bascule propre en
 * auto-hébergement). Utilisée pour les liens d'activation / reset de mot de
 * passe. Sans NEXTAUTH_URL, on retombe sur l'hôte public historique.
 */
const APP_URL = (process.env.NEXTAUTH_URL || "https://gleba.fr").replace(/\/$/, "")

export { APP_URL }

async function getSmtpConfig() {
  const { getSetting } = await import("@/lib/settings")
  const [host, port, user, pass, from] = await Promise.all([
    getSetting("smtp.host"),
    getSetting("smtp.port"),
    getSetting("smtp.user"),
    getSetting("smtp.pass"),
    getSetting("smtp.from"),
  ])
  return { host, port, user, pass, from }
}

interface SendMailOptions {
  to: string
  subject: string
  html: string
  replyTo?: string
  /** En-têtes additionnels (ex. List-Unsubscribe pour les campagnes). */
  headers?: Record<string, string>
  attachments?: Array<{ filename: string; content: Buffer; contentType: string }>
}

/**
 * Aucun serveur SMTP n'est configuré sur cette instance.
 *
 * Issue #32 (Siruv, 2026-08-26) : `sendMail` se contentait de `return`, si bien
 * qu'un appelant ne pouvait pas distinguer « parti » de « jamais tenté ».
 * `envoyerVerification` concluait donc `envoye: true` et l'inscrit lisait
 * « Vérifiez votre email » pour un message qui n'existait pas — impasse totale
 * sur une instance auto-hébergée sans SMTP, puisque `authorize()` refuse ensuite
 * la connexion tant que l'adresse n'est pas vérifiée.
 *
 * L'absence de SMTP est donc une ERREUR explicite, distincte d'un refus du
 * serveur : tous les appels d'envoi sont déjà sous `try`, et ceux qui doivent
 * rendre un verdict à l'utilisateur peuvent enfin le faire honnêtement.
 */
export class SmtpNonConfigureError extends Error {
  readonly code = 'SMTP_NON_CONFIGURE'
  constructor() {
    super("SMTP non configuré sur cette instance : aucun email ne peut être envoyé.")
    this.name = 'SmtpNonConfigureError'
  }
}

/**
 * Vrai si l'instance sait envoyer un email. À interroger AVANT de promettre un
 * envoi. Async depuis la PR #36 : la configuration SMTP peut désormais vivre
 * dans les réglages en base (avec repli sur les variables d'environnement),
 * le prédicat lit donc la même source que `sendMail`.
 */
export async function smtpConfigure(): Promise<boolean> {
  const config = await getSmtpConfig()
  return Boolean(config.host && config.user)
}

export async function sendMail({ to, subject, html, replyTo, headers, attachments }: SendMailOptions) {
  const config = await getSmtpConfig()
  if (!config.host || !config.user) {
    console.warn("SMTP non configure, email non envoye:", subject)
    throw new SmtpNonConfigureError()
  }

  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.port === 465,
    auth: {
      user: config.user,
      pass: config.pass,
    },
  })

  return transporter.sendMail({
    from: config.from || config.user,
    to,
    subject,
    html,
    ...(replyTo && { replyTo }),
    ...(headers && { headers }),
    ...(attachments && { attachments }),
  })
}

export async function envoyerEmailTest(destinataire: string): Promise<void> {
  const config = await getSmtpConfig()
  if (!config.host || !config.user) {
    throw new Error("Configuration SMTP incomplète : l'hôte et l'utilisateur sont requis.")
  }

  await sendMail({
    to: destinataire,
    subject: "Gleba — Email de test",
    html: `<!DOCTYPE html><html><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#1e293b"><p>Si vous lisez ceci, la configuration SMTP fonctionne.</p></body></html>`,
  })
}

export function feedbackResolvedEmail(name?: string | null) {
  const displayName = name
    ? ` ${name.replace(/[&<>"']/g, (character) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        "\"": "&quot;",
        "'": "&#039;",
      })[character]!)}`
    : ""
  return {
    subject: "Gleba — Votre demande a été résolue",
    html: `<!DOCTYPE html><html><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#1e293b"><p>Bonjour${displayName},</p><p>Votre demande envoyée depuis Gleba est maintenant résolue.</p><p><a href="https://gleba.fr">Consulter mes demandes dans Gleba</a></p><p style="color:#64748b;font-size:13px">Cet email transactionnel ne contient pas le détail de votre demande.</p></body></html>`,
  }
}

export function newUserNotificationEmail(user: { email: string; name?: string | null }) {
  const date = new Date().toLocaleString("fr-FR", { timeZone: "Europe/Paris" })
  return {
    subject: `[Gleba] Nouvel inscrit : ${user.email}`,
    html: `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;padding:40px 20px;">
    <tr><td align="center">
      <table width="480" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.08);">
        <tr>
          <td style="background:linear-gradient(135deg,#065f46,#0d9488);padding:24px 40px;text-align:center;">
            <h1 style="margin:0;font-size:22px;font-weight:300;color:#ffffff;">Nouvelle inscription</h1>
          </td>
        </tr>
        <tr>
          <td style="padding:32px 40px;">
            <p style="margin:0 0 20px;font-size:15px;color:#1e293b;line-height:1.6;">
              Un nouvel utilisateur vient de s'inscrire sur <strong>Gleba</strong>.
            </p>
            <table width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0;background:#f8fafc;border-radius:10px;overflow:hidden;">
              <tr>
                <td style="padding:8px 16px;font-size:13px;color:#64748b;border-bottom:1px solid #e2e8f0;">Nom</td>
                <td style="padding:8px 16px;font-size:14px;color:#1e293b;font-weight:500;border-bottom:1px solid #e2e8f0;">${escapeHtml(user.name || "—")}</td>
              </tr>
              <tr>
                <td style="padding:8px 16px;font-size:13px;color:#64748b;border-bottom:1px solid #e2e8f0;">Email</td>
                <td style="padding:8px 16px;font-size:14px;color:#1e293b;font-weight:500;border-bottom:1px solid #e2e8f0;">${escapeHtml(user.email)}</td>
              </tr>
              <tr>
                <td style="padding:8px 16px;font-size:13px;color:#64748b;">Date</td>
                <td style="padding:8px 16px;font-size:14px;color:#1e293b;font-weight:500;">${date}</td>
              </tr>
            </table>
            <table cellpadding="0" cellspacing="0" style="margin:24px 0;">
              <tr>
                <td style="background:linear-gradient(135deg,#059669,#0d9488);border-radius:10px;">
                  <a href="https://gleba.fr/admin/users" style="display:inline-block;padding:12px 28px;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;">
                    Voir les utilisateurs →
                  </a>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td style="padding:16px 40px 24px;border-top:1px solid #f1f5f9;">
            <p style="margin:0;font-size:12px;color:#94a3b8;text-align:center;">
              Notification automatique — <a href="https://gleba.fr" style="color:#10b981;text-decoration:none;">gleba.fr</a> · <a href="mailto:contact@gleba.fr" style="color:#10b981;text-decoration:none;">contact@gleba.fr</a>
            </p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`,
  }
}

export function verifyEmailEmail(name: string | null, token: string) {
  // Nom saisi à l'inscription : échappé, sinon `<a href=…>` ou `<!--` y
  // réécrivaient le courriel envoyé depuis le SMTP de Gleba (revue 2026-11-04).
  const displayName = escapeHtml(name || "nouveau membre")
  const verifyUrl = `${APP_URL}/api/auth/verify?token=${token}`
  return {
    subject: "Gleba — Confirmez votre adresse email",
    html: `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;padding:40px 20px;">
    <tr><td align="center">
      <table width="480" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.08);">
        <tr>
          <td style="background:linear-gradient(135deg,#065f46,#0d9488);padding:32px 40px;text-align:center;">
            <h1 style="margin:0;font-size:28px;font-weight:300;color:#ffffff;letter-spacing:-0.5px;">Gleba</h1>
            <p style="margin:8px 0 0;font-size:13px;color:#a7f3d0;letter-spacing:0.1em;text-transform:uppercase;">Gestion agricole</p>
          </td>
        </tr>
        <tr>
          <td style="padding:36px 40px;">
            <h2 style="margin:0 0 16px;font-size:20px;font-weight:600;color:#1e293b;">
              Bonjour ${displayName} !
            </h2>
            <p style="margin:0 0 20px;font-size:15px;color:#64748b;line-height:1.6;">
              Merci de votre inscription sur Gleba. Pour activer votre compte, veuillez confirmer votre adresse email en cliquant sur le bouton ci-dessous.
            </p>
            <table cellpadding="0" cellspacing="0" style="margin:28px 0;">
              <tr>
                <td style="background:linear-gradient(135deg,#059669,#0d9488);border-radius:10px;">
                  <a href="${verifyUrl}" style="display:inline-block;padding:14px 32px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;">
                    Confirmer mon email
                  </a>
                </td>
              </tr>
            </table>
            <p style="margin:0 0 8px;font-size:13px;color:#94a3b8;">
              Ce lien est valable 24 heures. Si vous n'avez pas cree de compte, ignorez cet email.
            </p>
            <p style="margin:0;font-size:12px;color:#cbd5e1;word-break:break-all;">
              ${verifyUrl}
            </p>
          </td>
        </tr>
        <tr>
          <td style="padding:20px 40px 28px;border-top:1px solid #f1f5f9;">
            <p style="margin:0;font-size:12px;color:#94a3b8;text-align:center;">
              Gleba — Logiciel libre de gestion agricole<br>
              <a href="https://gleba.fr" style="color:#10b981;text-decoration:none;">gleba.fr</a> · <a href="mailto:contact@gleba.fr" style="color:#10b981;text-decoration:none;">contact@gleba.fr</a>
            </p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`,
  }
}

interface CommandeBoutiqueEmailArgs {
  boutiqueNom: string
  producteurNom: string | null
  numero: string
  clientNom: string
  clientEmail: string
  clientTelephone: string | null
  total: number
  /** Obligatoire : sans devise, chaque montant du courriel s'écrit « — » (FB-AW89OE). */
  devise: Devise | null
  lignes: Array<{ nom: string; quantite: number; unite: string; prixUnitaire: number; total: number }>
  modeLivraison: string | null
  dateRetraitSouhaitee: Date | null
  notesClient: string | null
}

export function commandeBoutiqueEmail(args: CommandeBoutiqueEmailArgs) {
  // Jour civil, indépendant du fuseau du processus (D331).
  const dateRetrait = libelleJourCivil(args.dateRetraitSouhaitee, { weekday: "long", day: "2-digit", month: "long" })
  const lignesHtml = args.lignes
    .map(
      (l) => `
      <tr>
        <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;">${escapeHtml(l.nom)}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;text-align:right;">${formatNombre(l.quantite, 3)} ${escapeHtml(l.unite)}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;text-align:right;">${args.devise == null ? "—" : formatMontantDevise(l.prixUnitaire, args.devise)}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:600;">${args.devise == null ? "—" : formatMontantDevise(l.total, args.devise)}</td>
      </tr>`
    )
    .join("")

  return {
    subject: `🛒 Nouvelle commande ${args.numero} sur votre boutique`,
    html: `<!DOCTYPE html>
<html><head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;padding:40px 20px;">
    <tr><td align="center">
      <table width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.08);">
        <tr>
          <td style="background:linear-gradient(135deg,#0d9488,#f59e0b);padding:28px 40px;text-align:center;">
            <h1 style="margin:0;font-size:22px;font-weight:300;color:#ffffff;">Nouvelle commande</h1>
            <p style="margin:8px 0 0;font-size:14px;color:#fef3c7;">${escapeHtml(args.boutiqueNom)} — ${args.numero}</p>
          </td>
        </tr>
        <tr>
          <td style="padding:32px 40px;">
            <p style="margin:0 0 20px;font-size:15px;color:#1e293b;line-height:1.6;">
              ${args.producteurNom ? `Bonjour ${escapeHtml(args.producteurNom)},<br><br>` : ""}
              Vous avez reçu une <strong>nouvelle commande</strong> sur votre boutique en ligne.
            </p>

            <table width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;background:#f8fafc;border-radius:10px;overflow:hidden;">
              <tr>
                <td style="padding:8px 16px;font-size:13px;color:#64748b;border-bottom:1px solid #e2e8f0;width:140px;">Client</td>
                <td style="padding:8px 16px;font-size:14px;color:#1e293b;font-weight:500;border-bottom:1px solid #e2e8f0;">${escapeHtml(args.clientNom)}</td>
              </tr>
              <tr>
                <td style="padding:8px 16px;font-size:13px;color:#64748b;border-bottom:1px solid #e2e8f0;">Email</td>
                <td style="padding:8px 16px;font-size:14px;color:#1e293b;border-bottom:1px solid #e2e8f0;"><a href="mailto:${escapeHtml(args.clientEmail)}" style="color:#0d9488;text-decoration:none;">${escapeHtml(args.clientEmail)}</a></td>
              </tr>
              ${args.clientTelephone ? `<tr><td style="padding:8px 16px;font-size:13px;color:#64748b;border-bottom:1px solid #e2e8f0;">Téléphone</td><td style="padding:8px 16px;font-size:14px;color:#1e293b;border-bottom:1px solid #e2e8f0;">${escapeHtml(args.clientTelephone)}</td></tr>` : ""}
              ${args.modeLivraison ? `<tr><td style="padding:8px 16px;font-size:13px;color:#64748b;border-bottom:1px solid #e2e8f0;">Livraison</td><td style="padding:8px 16px;font-size:14px;color:#1e293b;border-bottom:1px solid #e2e8f0;">${escapeHtml(args.modeLivraison)}</td></tr>` : ""}
              ${dateRetrait ? `<tr><td style="padding:8px 16px;font-size:13px;color:#64748b;">Retrait souhaité</td><td style="padding:8px 16px;font-size:14px;color:#1e293b;font-weight:500;">${escapeHtml(dateRetrait)}</td></tr>` : ""}
            </table>

            <h3 style="margin:24px 0 8px;font-size:14px;font-weight:600;color:#1e293b;">Détails de la commande</h3>
            <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">
              <thead>
                <tr style="background:#f1f5f9;">
                  <th style="padding:10px 12px;text-align:left;font-size:12px;color:#475569;font-weight:600;">Produit</th>
                  <th style="padding:10px 12px;text-align:right;font-size:12px;color:#475569;font-weight:600;">Quantité</th>
                  <th style="padding:10px 12px;text-align:right;font-size:12px;color:#475569;font-weight:600;">PU</th>
                  <th style="padding:10px 12px;text-align:right;font-size:12px;color:#475569;font-weight:600;">Total</th>
                </tr>
              </thead>
              <tbody>${lignesHtml}</tbody>
              <tfoot>
                <tr style="background:#0d9488;color:white;">
                  <td colspan="3" style="padding:12px;text-align:right;font-size:14px;font-weight:600;">Total commande</td>
                  <td style="padding:12px;text-align:right;font-size:16px;font-weight:700;">${args.devise == null ? "—" : formatMontantDevise(args.total, args.devise)}</td>
                </tr>
              </tfoot>
            </table>

            ${args.notesClient ? `<h3 style="margin:24px 0 8px;font-size:14px;font-weight:600;color:#1e293b;">Note du client</h3><div style="background:#f0fdf4;border-radius:10px;padding:14px;border-left:3px solid #10b981;"><p style="margin:0;font-size:14px;color:#1e293b;line-height:1.6;white-space:pre-wrap;">${escapeHtml(args.notesClient)}</p></div>` : ""}

            <table cellpadding="0" cellspacing="0" style="margin:28px 0 0;">
              <tr>
                <td style="background:linear-gradient(135deg,#0d9488,#0f766e);border-radius:10px;">
                  <a href="https://gleba.fr/boutique" style="display:inline-block;padding:12px 28px;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;">
                    Gérer la commande →
                  </a>
                </td>
              </tr>
            </table>
            <p style="margin:16px 0 0;font-size:12px;color:#94a3b8;">
              Vous pouvez répondre directement à cet email pour contacter le client.
            </p>
          </td>
        </tr>
        <tr>
          <td style="padding:16px 40px 24px;border-top:1px solid #f1f5f9;">
            <p style="margin:0;font-size:12px;color:#94a3b8;text-align:center;">
              Gleba — Boutique en ligne · <a href="https://gleba.fr" style="color:#10b981;text-decoration:none;">gleba.fr</a>
            </p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body></html>`,
  }
}

export function invitationExploitationEmail(args: {
  nomExploitation: string
  nomProprietaire: string | null
  emailProprietaire: string
  role: "MEMBRE" | "CONSULTATION"
  token: string
}) {
  const url = `${APP_URL}/invitation/${args.token}`
  const invitant = args.nomProprietaire || args.emailProprietaire
  const droits =
    args.role === "CONSULTATION"
      ? "Vous pourrez consulter les données de l'exploitation, sans rien modifier."
      : "Vous pourrez consulter et saisir les données de l'exploitation."
  return {
    subject: `Gleba — ${invitant} vous invite à rejoindre ${args.nomExploitation}`,
    html: `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;padding:40px 20px;">
    <tr><td align="center">
      <table width="480" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.08);">
        <tr>
          <td style="background:linear-gradient(135deg,#065f46,#0d9488);padding:32px 40px;text-align:center;">
            <h1 style="margin:0;font-size:28px;font-weight:300;color:#ffffff;letter-spacing:-0.5px;">Gleba</h1>
            <p style="margin:8px 0 0;font-size:13px;color:#a7f3d0;letter-spacing:0.1em;text-transform:uppercase;">Gestion agricole</p>
          </td>
        </tr>
        <tr>
          <td style="padding:36px 40px;">
            <h2 style="margin:0 0 16px;font-size:20px;font-weight:600;color:#1e293b;">
              Invitation à rejoindre ${escapeHtml(args.nomExploitation)}
            </h2>
            <p style="margin:0 0 20px;font-size:15px;color:#64748b;line-height:1.6;">
              ${escapeHtml(invitant)} (${escapeHtml(args.emailProprietaire)}) vous invite à travailler sur son exploitation dans Gleba. ${droits}
            </p>
            <table cellpadding="0" cellspacing="0" style="margin:28px 0;">
              <tr>
                <td style="background:linear-gradient(135deg,#059669,#0d9488);border-radius:10px;">
                  <a href="${url}" style="display:inline-block;padding:14px 32px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;">
                    Voir l'invitation
                  </a>
                </td>
              </tr>
            </table>
            <p style="margin:0 0 8px;font-size:13px;color:#94a3b8;">
              Ce lien est valable 7 jours. Si vous n'avez pas de compte Gleba, créez-en un avec cette adresse email, puis rouvrez ce lien. Si cette invitation ne vous concerne pas, ignorez ce message.
            </p>
            <p style="margin:0;font-size:12px;color:#cbd5e1;word-break:break-all;">
              ${url}
            </p>
          </td>
        </tr>
        <tr>
          <td style="padding:20px 40px 28px;border-top:1px solid #f1f5f9;">
            <p style="margin:0;font-size:12px;color:#94a3b8;text-align:center;">
              Gleba — Logiciel libre de gestion agricole<br>
              <a href="https://gleba.fr" style="color:#10b981;text-decoration:none;">gleba.fr</a> · <a href="mailto:contact@gleba.fr" style="color:#10b981;text-decoration:none;">contact@gleba.fr</a>
            </p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`,
  }
}

export function passwordResetEmail(name: string | null, token: string) {
  const displayName = escapeHtml(name || "utilisateur")
  const resetUrl = `${APP_URL}/reset-password?token=${token}`
  return {
    subject: "Gleba — Réinitialisation de votre mot de passe",
    html: `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;padding:40px 20px;">
    <tr><td align="center">
      <table width="480" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.08);">
        <tr>
          <td style="background:linear-gradient(135deg,#065f46,#0d9488);padding:32px 40px;text-align:center;">
            <h1 style="margin:0;font-size:28px;font-weight:300;color:#ffffff;letter-spacing:-0.5px;">Gleba</h1>
            <p style="margin:8px 0 0;font-size:13px;color:#a7f3d0;letter-spacing:0.1em;text-transform:uppercase;">Réinitialisation</p>
          </td>
        </tr>
        <tr>
          <td style="padding:36px 40px;">
            <h2 style="margin:0 0 16px;font-size:20px;font-weight:600;color:#1e293b;">
              Bonjour ${displayName},
            </h2>
            <p style="margin:0 0 20px;font-size:15px;color:#64748b;line-height:1.6;">
              Vous avez demandé la réinitialisation de votre mot de passe sur Gleba. Cliquez sur le bouton ci-dessous pour définir un nouveau mot de passe.
            </p>
            <table cellpadding="0" cellspacing="0" style="margin:28px 0;">
              <tr>
                <td style="background:linear-gradient(135deg,#059669,#0d9488);border-radius:10px;">
                  <a href="${resetUrl}" style="display:inline-block;padding:14px 32px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;">
                    Réinitialiser mon mot de passe
                  </a>
                </td>
              </tr>
            </table>
            <p style="margin:0 0 8px;font-size:13px;color:#94a3b8;">
              Ce lien est valable 1 heure. Si vous n'avez pas demandé cette réinitialisation, ignorez simplement cet email — votre mot de passe restera inchangé.
            </p>
            <p style="margin:0;font-size:12px;color:#cbd5e1;word-break:break-all;">
              ${resetUrl}
            </p>
          </td>
        </tr>
        <tr>
          <td style="padding:20px 40px 28px;border-top:1px solid #f1f5f9;">
            <p style="margin:0;font-size:12px;color:#94a3b8;text-align:center;">
              Gleba — Logiciel libre de gestion agricole<br>
              <a href="https://gleba.fr" style="color:#10b981;text-decoration:none;">gleba.fr</a> · <a href="mailto:contact@gleba.fr" style="color:#10b981;text-decoration:none;">contact@gleba.fr</a>
            </p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`,
  }
}

export function welcomeEmail(name?: string | null, unsubscribeUrl?: string) {
  const displayName = escapeHtml(name || "nouveau membre")
  const unsubLine = unsubscribeUrl
    ? `<br><a href="${unsubscribeUrl}" style="color:#cbd5e1;text-decoration:underline;">Se désabonner de ces emails</a>`
    : ""
  return {
    subject: "Bienvenue sur Gleba !",
    html: `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;padding:40px 20px;">
    <tr><td align="center">
      <table width="480" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.08);">

        <!-- Header -->
        <tr>
          <td style="background:linear-gradient(135deg,#065f46,#0d9488);padding:32px 40px;text-align:center;">
            <h1 style="margin:0;font-size:28px;font-weight:300;color:#ffffff;letter-spacing:-0.5px;">Gleba</h1>
            <p style="margin:8px 0 0;font-size:13px;color:#a7f3d0;letter-spacing:0.1em;text-transform:uppercase;">Gestion agricole</p>
          </td>
        </tr>

        <!-- Body -->
        <tr>
          <td style="padding:36px 40px;">
            <h2 style="margin:0 0 16px;font-size:20px;font-weight:600;color:#1e293b;">
              Bienvenue ${displayName} !
            </h2>
            <p style="margin:0 0 20px;font-size:15px;color:#64748b;line-height:1.6;">
              Votre compte Gleba est pret. Vous pouvez desormais gerer vos cultures, votre verger, votre élevage et votre comptabilite depuis un seul outil.
            </p>

            <table width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0;">
              <tr>
                <td style="padding:12px 16px;background:#f0fdf4;border-radius:10px;border-left:3px solid #10b981;">
                  <p style="margin:0 0 8px;font-size:14px;font-weight:600;color:#065f46;">Pour démarrer :</p>
                  <ul style="margin:0;padding:0 0 0 18px;font-size:14px;color:#475569;line-height:1.8;">
                    <li>Créez vos planches de culture</li>
                    <li>Ajoutez vos premières cultures</li>
                    <li>Explorez les 154 itinéraires techniques</li>
                  </ul>
                </td>
              </tr>
            </table>

            <table cellpadding="0" cellspacing="0" style="margin:28px 0;">
              <tr>
                <td style="background:linear-gradient(135deg,#059669,#0d9488);border-radius:10px;">
                  <a href="https://gleba.fr" style="display:inline-block;padding:14px 32px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;">
                    Acceder a Gleba →
                  </a>
                </td>
              </tr>
            </table>
          </td>
        </tr>

        <!-- Footer -->
        <tr>
          <td style="padding:20px 40px 28px;border-top:1px solid #f1f5f9;">
            <p style="margin:0;font-size:12px;color:#94a3b8;text-align:center;">
              Gleba — Logiciel libre de gestion agricole<br>
              <a href="https://gleba.fr" style="color:#10b981;text-decoration:none;">gleba.fr</a> · <a href="mailto:contact@gleba.fr" style="color:#10b981;text-decoration:none;">contact@gleba.fr</a>${unsubLine}
            </p>
          </td>
        </tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`,
  }
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;")
}

// ─────────────────────────────────────────────────────────────────────────────
// Emails côté CLIENT de la boutique (accusé de réception + suivi de commande).
// Le producteur, lui, reçoit `commandeBoutiqueEmail`.
// ─────────────────────────────────────────────────────────────────────────────

interface CommandeClientEmailArgs {
  boutiqueNom: string
  slug: string
  numero: string
  suiviToken: string
  clientNom: string
  total: number
  /** Obligatoire : sans devise, chaque montant du courriel s'écrit « — » (FB-AW89OE). */
  devise: Devise | null
  lignes: Array<{ nom: string; quantite: number; unite: string; prixUnitaire: number; total: number }>
  modesPaiement: string | null
  modeLivraison: string | null
  dateRetraitSouhaitee: Date | null
}

/** URL publique de suivi d'une commande (sans compte). */
export function commandeSuiviUrl(slug: string, numero: string, token: string): string {
  return `https://gleba.fr/boutique/${encodeURIComponent(slug)}/suivi/${encodeURIComponent(numero)}?token=${encodeURIComponent(token)}`
}

/**
 * Accusé de réception envoyé AU CLIENT juste après sa commande.
 * Rappelle le récapitulatif, le montant à régler AU RETRAIT et le lien de suivi.
 */
export function commandeClientConfirmationEmail(args: CommandeClientEmailArgs) {
  const suiviUrl = commandeSuiviUrl(args.slug, args.numero, args.suiviToken)
  // Jour civil, indépendant du fuseau du processus (D331).
  const dateRetrait = libelleJourCivil(args.dateRetraitSouhaitee, { weekday: "long", day: "2-digit", month: "long" })
  const lignesHtml = args.lignes
    .map(
      (l) => `
      <tr>
        <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;">${escapeHtml(l.nom)}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;text-align:right;">${formatNombre(l.quantite, 3)} ${escapeHtml(l.unite)}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:600;">${args.devise == null ? "—" : formatMontantDevise(l.total, args.devise)}</td>
      </tr>`
    )
    .join("")

  return {
    subject: `Votre commande ${args.numero} chez ${args.boutiqueNom}`,
    html: `<!DOCTYPE html>
<html><head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;padding:40px 20px;">
    <tr><td align="center">
      <table width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.08);">
        <tr>
          <td style="background:linear-gradient(135deg,#0d9488,#f59e0b);padding:28px 40px;text-align:center;">
            <h1 style="margin:0;font-size:22px;font-weight:300;color:#ffffff;">Merci pour votre commande&nbsp;!</h1>
            <p style="margin:8px 0 0;font-size:14px;color:#fef3c7;">${escapeHtml(args.boutiqueNom)} — ${args.numero}</p>
          </td>
        </tr>
        <tr>
          <td style="padding:32px 40px;">
            <p style="margin:0 0 20px;font-size:15px;color:#1e293b;line-height:1.6;">
              Bonjour ${escapeHtml(args.clientNom)},<br><br>
              Nous avons bien reçu votre commande. Le producteur va la préparer et vous
              tiendra informé(e) de son avancement. Vous pouvez suivre son statut à tout moment
              grâce au lien ci-dessous.
            </p>

            <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;margin:0 0 8px;">
              <thead>
                <tr style="background:#f1f5f9;">
                  <th style="padding:10px 12px;text-align:left;font-size:12px;color:#475569;font-weight:600;">Produit</th>
                  <th style="padding:10px 12px;text-align:right;font-size:12px;color:#475569;font-weight:600;">Qté</th>
                  <th style="padding:10px 12px;text-align:right;font-size:12px;color:#475569;font-weight:600;">Total</th>
                </tr>
              </thead>
              <tbody>${lignesHtml}</tbody>
              <tfoot>
                <tr style="background:#0d9488;color:white;">
                  <td colspan="2" style="padding:12px;text-align:right;font-size:14px;font-weight:600;">À régler</td>
                  <td style="padding:12px;text-align:right;font-size:16px;font-weight:700;">${args.devise == null ? "—" : formatMontantDevise(args.total, args.devise)}</td>
                </tr>
              </tfoot>
            </table>

            <div style="background:#fffbeb;border-radius:10px;padding:14px 16px;border-left:3px solid #f59e0b;margin:16px 0;">
              <p style="margin:0;font-size:13px;color:#78350f;line-height:1.6;">
                <strong>Paiement au retrait.</strong> Le règlement se fait au moment de la remise de votre commande${args.modesPaiement ? `, par&nbsp;: ${escapeHtml(args.modesPaiement)}` : ""}.
              </p>
              ${args.modeLivraison ? `<p style="margin:8px 0 0;font-size:13px;color:#78350f;">Retrait / livraison&nbsp;: ${escapeHtml(args.modeLivraison)}</p>` : ""}
              ${dateRetrait ? `<p style="margin:8px 0 0;font-size:13px;color:#78350f;">Date souhaitée&nbsp;: ${escapeHtml(dateRetrait)}</p>` : ""}
            </div>

            <table cellpadding="0" cellspacing="0" style="margin:24px 0 0;">
              <tr>
                <td style="background:linear-gradient(135deg,#0d9488,#0f766e);border-radius:10px;">
                  <a href="${suiviUrl}" style="display:inline-block;padding:12px 28px;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;">
                    Suivre ma commande →
                  </a>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td style="padding:16px 40px 24px;border-top:1px solid #f1f5f9;">
            <p style="margin:0;font-size:12px;color:#94a3b8;text-align:center;">
              ${escapeHtml(args.boutiqueNom)} · Boutique propulsée par <a href="https://gleba.fr" style="color:#10b981;text-decoration:none;">Gleba</a>
            </p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body></html>`,
  }
}

const STATUT_CLIENT: Record<string, { titre: string; message: string; couleur: string }> = {
  confirmee: {
    titre: "Votre commande est confirmée",
    message: "Le producteur a confirmé votre commande et va la préparer.",
    couleur: "#0d9488",
  },
  prete: {
    titre: "Votre commande est prête !",
    message: "Votre commande est prête. Vous pouvez venir la retirer selon les modalités convenues.",
    couleur: "#16a34a",
  },
  livree: {
    titre: "Commande remise — merci !",
    message: "Votre commande vous a été remise. Merci de votre confiance, à bientôt !",
    couleur: "#15803d",
  },
  annulee: {
    titre: "Votre commande a été annulée",
    message: "Votre commande a été annulée. Pour toute question, répondez directement à cet email.",
    couleur: "#dc2626",
  },
}

/** Faut-il notifier le client pour ce nouveau statut ? */
export function statutNotifiableClient(statut: string): boolean {
  return statut in STATUT_CLIENT
}

interface CommandeStatutEmailArgs {
  boutiqueNom: string
  slug: string
  numero: string
  suiviToken: string
  clientNom: string
  statut: string
  /** Obligatoire : sans devise, chaque montant du courriel s'écrit « — » (FB-AW89OE). */
  devise: Devise | null
  total: number
  modesPaiement: string | null
  /** Reste à régler et somme déjà reçue. Absents : rien n'a encore été reçu. */
  resteARegler?: number
  montantRecu?: number
  /** Commande annulée : ce qui reste dû au client, et ce qui lui a déjà été rendu. */
  aRembourser?: number
  rembourse?: number
  /** Annulée après un paiement confirmé sans mode : aucune somme connue, le client est invité à se manifester. */
  payeeSansMode?: boolean
}

/** Email envoyé AU CLIENT à chaque changement de statut significatif. */
export function commandeStatutClientEmail(args: CommandeStatutEmailArgs) {
  const conf = STATUT_CLIENT[args.statut] ?? STATUT_CLIENT.confirmee
  const suiviUrl = commandeSuiviUrl(args.slug, args.numero, args.suiviToken)
  // Une commande payée d'avance, ou en partie, réclamait encore la totalité (FB-3C4DPH).
  const aRegler = args.resteARegler ?? args.total
  const rappelPaiement =
    args.statut === "prete" && aRegler > 0
      ? `<div style="background:#fffbeb;border-radius:10px;padding:14px 16px;border-left:3px solid #f59e0b;margin:16px 0;"><p style="margin:0;font-size:13px;color:#78350f;line-height:1.6;"><strong>${args.devise == null ? "—" : formatMontantDevise(aRegler, args.devise)}</strong> à régler au retrait${args.montantRecu && args.devise != null ? ` (${formatMontantDevise(args.montantRecu, args.devise)} déjà reçus)` : ""}${args.modesPaiement ? `, par&nbsp;: ${escapeHtml(args.modesPaiement)}` : ""}.</p></div>`
      : ""
  // L'argent d'une commande annulée : le courriel n'en disait rien, le client ignorait qu'une somme lui était due.
  const argentRendu = args.statut === "annulee" && args.devise != null
    ? [
        args.rembourse ? `<strong>${formatMontantDevise(args.rembourse, args.devise)}</strong> vous ont été remboursés.` : "",
        !args.aRembourser ? ""
          : args.rembourse ? `Le producteur doit encore vous rembourser <strong>${formatMontantDevise(args.aRembourser, args.devise)}</strong>.`
          : `Vous aviez réglé <strong>${formatMontantDevise(args.aRembourser, args.devise)}</strong> pour cette commande. Le producteur doit vous rembourser cette somme.`,
        args.payeeSansMode ? "Votre paiement avait été confirmé. Si le producteur ne vous a pas encore remboursé, contactez-le." : "",
      ].filter(Boolean).join("<br>")
    : ""
  const rappelRemboursement = argentRendu
    ? `<div style="background:#fffbeb;border-radius:10px;padding:14px 16px;border-left:3px solid #f59e0b;margin:16px 0;"><p style="margin:0;font-size:13px;color:#78350f;line-height:1.6;">${argentRendu}</p></div>`
    : ""

  return {
    subject: `${conf.titre} — ${args.numero}`,
    html: `<!DOCTYPE html>
<html><head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;padding:40px 20px;">
    <tr><td align="center">
      <table width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.08);">
        <tr>
          <td style="background:${conf.couleur};padding:28px 40px;text-align:center;">
            <h1 style="margin:0;font-size:22px;font-weight:300;color:#ffffff;">${escapeHtml(conf.titre)}</h1>
            <p style="margin:8px 0 0;font-size:14px;color:#ffffff;opacity:0.85;">${escapeHtml(args.boutiqueNom)} — ${args.numero}</p>
          </td>
        </tr>
        <tr>
          <td style="padding:32px 40px;">
            <p style="margin:0 0 16px;font-size:15px;color:#1e293b;line-height:1.6;">
              Bonjour ${escapeHtml(args.clientNom)},<br><br>
              ${escapeHtml(conf.message)}
            </p>
            ${rappelPaiement}${rappelRemboursement}
            <table cellpadding="0" cellspacing="0" style="margin:20px 0 0;">
              <tr>
                <td style="background:${conf.couleur};border-radius:10px;">
                  <a href="${suiviUrl}" style="display:inline-block;padding:12px 28px;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;">
                    Voir ma commande →
                  </a>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td style="padding:16px 40px 24px;border-top:1px solid #f1f5f9;">
            <p style="margin:0;font-size:12px;color:#94a3b8;text-align:center;">
              ${escapeHtml(args.boutiqueNom)} · Boutique propulsée par <a href="https://gleba.fr" style="color:#10b981;text-decoration:none;">Gleba</a>
            </p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body></html>`,
  }
}

/**
 * Confirmation de suppression définitive du compte. Email transactionnel : il
 * part même si le membre s'est désabonné des campagnes, et il est envoyé APRÈS
 * la suppression, donc sans aucun lien vers un espace personnel devenu inexistant.
 */
export function accountDeletedEmail(name?: string | null) {
  const displayName = name ? escapeHtml(name) : "utilisateur"
  return {
    subject: "Gleba — Votre compte a été supprimé",
    html: `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;padding:40px 20px;">
    <tr><td align="center">
      <table width="480" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.08);">
        <tr>
          <td style="background:linear-gradient(135deg,#065f46,#0d9488);padding:32px 40px;text-align:center;">
            <h1 style="margin:0;font-size:28px;font-weight:300;color:#ffffff;letter-spacing:-0.5px;">Gleba</h1>
            <p style="margin:8px 0 0;font-size:13px;color:#a7f3d0;letter-spacing:0.1em;text-transform:uppercase;">Compte supprimé</p>
          </td>
        </tr>
        <tr>
          <td style="padding:36px 40px;">
            <h2 style="margin:0 0 16px;font-size:20px;font-weight:600;color:#1e293b;">
              Bonjour ${displayName},
            </h2>
            <p style="margin:0 0 20px;font-size:15px;color:#64748b;line-height:1.6;">
              Votre compte Gleba et les données de votre exploitation ont été définitivement supprimés, comme vous l'avez demandé. Cette opération est irréversible.
            </p>
            <p style="margin:0 0 12px;font-size:15px;color:#1e293b;font-weight:600;">Ce qui a été supprimé</p>
            <p style="margin:0 0 20px;font-size:14px;color:#64748b;line-height:1.6;">
              Votre compte et vos identifiants, vos parcelles, cultures, récoltes et interventions, vos animaux et registres d'élevage, votre verger, votre comptabilité et vos justificatifs, ainsi que les fichiers que vous aviez téléversés.
            </p>
            <p style="margin:0 0 12px;font-size:15px;color:#1e293b;font-weight:600;">Ce qui est conservé</p>
            <p style="margin:0 0 20px;font-size:14px;color:#64748b;line-height:1.6;">
              Les fiches de référentiel que vous aviez explicitement partagées avec la communauté restent disponibles pour les autres membres, sous le nom « Communauté Gleba » et sans lien avec votre identité. Une fiche privée qui servait encore à d'autres reste aussi, sans votre nom. Vos photos publiées dans l'encyclopédie restent sur les fiches visibles de tous, avec le nom que vous aviez indiqué pour le crédit. Les journaux techniques de sécurité sont conservés jusqu'à douze mois, comme l'impose la réglementation.
            </p>
            <p style="margin:0;font-size:14px;color:#64748b;line-height:1.6;">
              Vous n'avez rien d'autre à faire. Si cette suppression ne vient pas de vous, écrivez-nous immédiatement à <a href="mailto:contact@gleba.fr" style="color:#10b981;text-decoration:none;">contact@gleba.fr</a>.
            </p>
          </td>
        </tr>
        <tr>
          <td style="padding:20px 40px 28px;border-top:1px solid #f1f5f9;">
            <p style="margin:0;font-size:12px;color:#94a3b8;text-align:center;">
              Gleba — Logiciel libre de gestion agricole<br>
              <a href="https://gleba.fr" style="color:#10b981;text-decoration:none;">gleba.fr</a> · <a href="mailto:contact@gleba.fr" style="color:#10b981;text-decoration:none;">contact@gleba.fr</a>
            </p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`,
  }
}
