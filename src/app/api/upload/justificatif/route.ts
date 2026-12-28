/**
 * POST /api/upload/justificatif
 *
 * PROMPT DEV 1 #3 — Upload pièce justificative pour transactions
 * (Art. L102 B LPF : conservation 10 ans).
 *
 * Validation :
 *   - Auth requise
 *   - Formats : PDF, JPEG, PNG
 *   - Taille max : 10 MB
 *
 * Stockage :
 *   - storage/justificatifs/<userId>/<uuid>.<ext> (hors racine publique)
 *   - URL authentifiée : /api/upload/justificatif/<uuid>.<ext>
 *
 * Pas de traitement (le PDF / scan doit rester intègre pour valeur probante).
 *
 * Réponse : { url, filename, size }
 */

import { NextRequest, NextResponse } from "next/server"
import { requireAuthApi } from "@/lib/auth-utils"
import { mkdir, writeFile } from "node:fs/promises"
import path from "node:path"
import { createHash, randomUUID } from "node:crypto"
import { dossierEnvoi, extensionReelle, refusEnvoiFichier } from "@/lib/upload-garde"
import { PREFIXE_JUSTIFICATIF } from "@/lib/comptabilite/justificatif"
import { formatNombre } from "@/lib/format-utils"
import { refusCorpsCoupe } from "@/lib/api/corps-coupe"

const MAX_BYTES = 10 * 1024 * 1024
const ALLOWED_MIME: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
}

export async function POST(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  const coupe = refusCorpsCoupe(request, "10 Mo")
  if (coupe) return coupe
  let formData: FormData
  try {
    formData = await request.formData()
  } catch {
    return NextResponse.json({ error: "Corps multipart invalide" }, { status: 400 })
  }

  const file = formData.get("file")
  if (!file || !(file instanceof Blob)) {
    return NextResponse.json({ error: "Champ 'file' manquant" }, { status: 400 })
  }

  const mime = (file as Blob).type
  const ext = ALLOWED_MIME[mime]
  if (!ext) {
    return NextResponse.json(
      { error: `Format non supporté (${mime}). Formats acceptés : PDF, JPEG, PNG.` },
      { status: 400 }
    )
  }

  const size = (file as Blob).size
  if (size > MAX_BYTES) {
    return NextResponse.json(
      { error: `Fichier trop volumineux : ${formatNombre(size / 1024 / 1024, 1)} Mo (max 10 Mo).` },
      { status: 400 }
    )
  }

  const userId = session!.user.id
  const refus = await refusEnvoiFichier("justificatif", userId, size)
  if (refus) return refus

  const buffer = Buffer.from(await (file as Blob).arrayBuffer())
  // Le type annoncé ne prouve rien : un fichier quelconque déclaré
  // « application/pdf » était stocké et resservi comme pièce justificative.
  if (extensionReelle(buffer) !== ext) {
    return NextResponse.json(
      { error: "Le contenu du fichier ne correspond pas à son format (PDF, JPEG ou PNG attendu)." },
      { status: 400 }
    )
  }

  const uuid = randomUUID()
  const filename = `${uuid}.${ext}`
  const dir = dossierEnvoi("justificatif", userId)
  await mkdir(dir, { recursive: true })

  await writeFile(path.join(dir, filename), buffer)
  const empreinteSha256 = createHash("sha256").update(buffer).digest("hex")

  const url = `${PREFIXE_JUSTIFICATIF}${filename}`
  const originalName = (file as File).name || `justificatif.${ext}`

  return NextResponse.json({
    url,
    filename: originalName,
    size,
    empreinteSha256,
  })
}
