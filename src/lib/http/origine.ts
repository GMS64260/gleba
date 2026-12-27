import type { NextRequest } from "next/server"

/** Adresse publique de l'instance, pour les liens imprimés dans un document (QR code). */
export function origineInstance(request: NextRequest): string {
  return (
    (process.env.APP_URL && process.env.APP_URL.replace(/\/$/, "")) ||
    (process.env.NEXTAUTH_URL && process.env.NEXTAUTH_URL.replace(/\/$/, "")) ||
    request.headers.get("origin") ||
    `https://${request.headers.get("host") ?? "gleba.fr"}`
  )
}
