import { NextRequest, NextResponse } from "next/server"

import { requireAuthApi } from "@/lib/auth-utils"
import prisma from "@/lib/prisma"
import { dispositionDocument } from "@/lib/http/disposition-fichier"
import { origineInstance } from "@/lib/http/origine"
import { deviseDuTerritoire } from "@/lib/territoires"
import { lireReglages, MAX_NOM_PRODUIT, mentionBio, type LotEtiquette } from "./caisse"
import { genererPdfEtiquettes } from "./pdf"

/** Le lot lu en base, avant l'identité de la ferme. */
export type LotSource = Omit<LotEtiquette, "producteur" | "adresse" | "origine" | "bio" | "remarques" | "devise"> & {
  statutBio: string | null
  /** Chemin de la fiche ouverte par le QR code. */
  chemin: string
}

/**
 * GET d'un lot : sans paramètre, le contenu de l'étiquette en JSON pour la
 * fenêtre de réglage ; avec `format=pdf`, les planches à imprimer.
 */
export async function repondreEtiquettes(
  request: NextRequest,
  id: string,
  charger: (id: number, userId: string) => Promise<LotSource | null>,
): Promise<NextResponse> {
  const { session, error } = await requireAuthApi()
  if (error) return error
  if (!/^\d{1,9}$/.test(id)) return NextResponse.json({ error: "Récolte introuvable." }, { status: 400 })

  const [source, exploitation] = await Promise.all([
    charger(Number(id), session.user.id),
    prisma.exploitation.findUnique({
      where: { userId: session.user.id },
      select: { raisonSociale: true, adresseSiege: true, codePostal: true, ville: true, pays: true, certifBioOrganisme: true, devise: true, territoire: true },
    }),
  ])
  if (!source) return NextResponse.json({ error: "Récolte introuvable." }, { status: 404 })
  if (!exploitation) {
    return NextResponse.json(
      { error: "Une étiquette porte le nom et l'adresse du producteur : remplissez d'abord la fiche de votre exploitation.", lien: "/parametres/exploitation" },
      { status: 409 },
    )
  }

  const { statutBio, chemin, ...lu } = source
  const bio = mentionBio(statutBio, exploitation.certifBioOrganisme)
  const lot: LotEtiquette = {
    ...lu,
    produit: lu.produit.slice(0, MAX_NOM_PRODUIT),
    producteur: exploitation.raisonSociale,
    adresse: [exploitation.adresseSiege, `${exploitation.codePostal} ${exploitation.ville}`.trim()].filter(Boolean).join(", "),
    origine: exploitation.pays || "France",
    bio: bio.mention,
    remarques: bio.remarque ? [bio.remarque] : [],
    devise: exploitation.devise === "XPF" || exploitation.devise === "EUR" ? exploitation.devise : deviseDuTerritoire(exploitation.territoire),
  }

  const params = request.nextUrl.searchParams
  if (params.get("format") !== "pdf") return NextResponse.json(lot)

  const lecture = lireReglages({
    produit: params.get("produit") ?? lot.produit,
    nombre: params.get("nombre") ?? "",
    quantite: params.get("quantite") ?? "",
    derniere: params.get("derniere"),
    prix: params.get("prix") ?? "",
  }, lot.unite)
  if (!lecture.ok) return NextResponse.json({ error: lecture.erreur, champ: lecture.champ }, { status: 400 })

  const pdf = await genererPdfEtiquettes(lot, lecture.reglages, `${origineInstance(request)}${chemin}`)
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": dispositionDocument(request, `etiquettes-${lot.numeroLot}.pdf`),
    },
  })
}
