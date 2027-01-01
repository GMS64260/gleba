/**
 * API Clients
 * GET/POST/PATCH/DELETE /api/comptabilite/clients
 */

import { champsReellementEnvoyes } from '@/lib/validations/champs-envoyes'
import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { FicheModifieeAilleurs, INCREMENT_VERSION, ecrireFicheVersionnee, lireVersionLue, lireVersionLueAdresse } from '@/lib/api/version-fiche'
import { Prisma } from '@prisma/client'
import { createClientSchema, refusIdentiteClient, updateClientSchema } from '@/lib/validations/client'
import { compterVentesParClient } from '@/lib/comptabilite/ventes-client'
import { contientTexte } from '@/lib/recherche/texte'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)
    const type = searchParams.get('type')
    const actif = searchParams.get('actif')
    const search = searchParams.get('search')

    const userId = session.user.id

    const where: Prisma.ClientWhereInput = { userId }
    if (type) where.type = type
    if (actif !== null && actif !== '') where.actif = actif === 'true'

    // Texte comparé ici, sans accents : « helene » retrouve « Hélène ».
    const fiches = (await prisma.client.findMany({
      where,
      orderBy: { nom: 'asc' },
    })).filter((c) => !search || [c.nom, c.email, c.ville].some((texte) => contientTexte(texte, search)))

    // Ticket cmvgeecem (2026-10-20) — `nbVentes` compte toutes les ventes
    // rattachées par `clientId` (écritures et factures, dont une vente de
    // récolte facturée, qui n'a pas d'écriture) ; `_count.ventesManuelles`
    // laissait à « 0 ventes » le client d'une vente facturée.
    const ventesParClient = await compterVentesParClient(userId, fiches.map((c) => c.id))
    const clients = fiches.map((c) => ({ ...c, nbVentes: ventesParClient.get(c.id) ?? 0 }))

    // Ticket cmsx64vcw (QA 2026-08-17) — les cartes de tête mélangeaient deux
    // périmètres : « Total clients » comptait la liste FILTRÉE tandis que la
    // ventilation par type comptait toujours les seuls actifs, quelle que soit
    // la case « Afficher inactifs ». Total 23 face à 20 répartis, sans rien qui
    // l'explique : de quoi conclure qu'une fiche a disparu. Les quatre cartes
    // décrivent désormais la même population que le tableau, et le nombre
    // d'actifs reste exposé à part.
    const parType = clients.reduce<Record<string, number>>((acc, c) => {
      acc[c.type] = (acc[c.type] ?? 0) + 1
      return acc
    }, {})

    return NextResponse.json({
      data: clients,
      stats: {
        total: clients.length,
        actifs: clients.filter(c => c.actif).length,
        inactifs: clients.filter(c => !c.actif).length,
        parType,
      },
    })
  } catch (error) {
    console.error('GET /api/comptabilite/clients error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

export const POST = creationRejouable(creer)

async function creer(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const body = await request.json()
    const parsed = createClientSchema.safeParse(body)
    if (!parsed.success) {
      // QA Camille 2026-05-15 — bonus : tracer les POST 400 répétés au
      // refresh pour repérer l'origine (referer / payload). Log
      // structuré pour grep côté ops.
      const referer = request.headers.get('referer') ?? '(direct)'
      console.warn('[clients/POST 400]', JSON.stringify({
        referer,
        userAgent: request.headers.get('user-agent')?.slice(0, 80),
        keys: Object.keys(body ?? {}),
        firstError: parsed.error.issues[0]?.message,
      }))
      return NextResponse.json(
        { error: 'Données invalides', details: parsed.error.flatten() },
        { status: 400 }
      )
    }

    const userId = session.user.id
    const d = parsed.data

    // QA cmsjihd3z — un doublon strict (même nom ET même e-mail) était créé
    // sans avertissement. On bloque le cas non ambigu : identité e-mail exacte
    // (non vide, insensible à la casse) + même nom normalisé, chez ce user, sur
    // une fiche active. Deux clients de même nom mais e-mails distincts (ou
    // sans e-mail) restent autorisés — l'homonymie réelle existe.
    const emailNorm = d.email?.trim().toLowerCase() || null
    if (emailNorm) {
      const doublon = await prisma.client.findFirst({
        where: {
          userId,
          actif: true,
          email: { equals: emailNorm, mode: 'insensitive' },
          nom: { equals: d.nom.trim(), mode: 'insensitive' },
        },
        select: { id: true },
      })
      if (doublon) {
        return NextResponse.json(
          {
            error: `Un client « ${d.nom} » avec cet e-mail existe déjà. Modifiez la fiche existante plutôt que de la dupliquer.`,
            code: 'CLIENT_DOUBLON',
          },
          { status: 409 },
        )
      }
    }

    // DEV2 #4 — Auto-dérivation SIREN depuis SIRET si non fourni.
    // Le SIREN = 9 premiers chiffres du SIRET (cf src/lib/siret.ts).
    const sirenDerived = !d.siren && d.siret ? d.siret.replace(/\s+/g, '').substring(0, 9) : d.siren

    const client = await prisma.client.create({
      data: {
        userId,
        nom: d.nom,
        type: d.type,
        email: d.email ?? null,
        telephone: d.telephone ?? null,
        adresse: d.adresse ?? null,
        ville: d.ville ?? null,
        codePostal: d.codePostal ?? null,
        pays: d.pays,
        siret: d.siret ?? null,
        siren: sirenDerived ?? null,
        tvaIntra: d.tvaIntra ?? null,
        conditionsPaiement: d.conditionsPaiement,
        exonererTVA: d.exonererTVA,
        notes: d.notes ?? null,
        actif: d.actif,
      },
    })

    return NextResponse.json({ data: client }, { status: 201 })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    console.error('POST /api/comptabilite/clients error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la création', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

export async function PATCH(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const body = await request.json()
    // Version de fiche : le formulaire resté ouvert ne réécrit pas ce qui a changé ailleurs.
    const lecture = lireVersionLue(body)
    if (!lecture.ok) return NextResponse.json({ error: lecture.erreur }, { status: 400 })
    const parsed = updateClientSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Données invalides', details: parsed.error.flatten() },
        { status: 400 }
      )
    }

    // Les défauts du schéma de création ne sont pas des modifications demandées.
    const { id, ...updates } = champsReellementEnvoyes(parsed.data, body)

    const existing = await prisma.client.findFirst({
      where: { id, userId: session.user.id },
    })

    if (!existing) {
      return NextResponse.json({ error: 'Client non trouvé' }, { status: 404 })
    }

    const updateData: Prisma.ClientUncheckedUpdateInput = {}
    if (updates.nom !== undefined) updateData.nom = updates.nom
    if (updates.type !== undefined) updateData.type = updates.type
    if (updates.email !== undefined) updateData.email = updates.email
    if (updates.telephone !== undefined) updateData.telephone = updates.telephone
    if (updates.adresse !== undefined) updateData.adresse = updates.adresse
    if (updates.ville !== undefined) updateData.ville = updates.ville
    if (updates.codePostal !== undefined) updateData.codePostal = updates.codePostal
    if (updates.pays !== undefined) updateData.pays = updates.pays
    if (updates.siret !== undefined) {
      updateData.siret = updates.siret
      // DEV2 #4 — auto-dériver SIREN si seulement SIRET fourni
      if (updates.siret && updates.siren === undefined) {
        updateData.siren = updates.siret.replace(/\s+/g, "").substring(0, 9)
      }
    }
    if (updates.siren !== undefined) updateData.siren = updates.siren
    if (updates.tvaIntra !== undefined) updateData.tvaIntra = updates.tvaIntra
    if (updates.conditionsPaiement !== undefined) updateData.conditionsPaiement = updates.conditionsPaiement
    if (updates.exonererTVA !== undefined) updateData.exonererTVA = updates.exonererTVA
    if (updates.notes !== undefined) updateData.notes = updates.notes
    if (updates.actif !== undefined) updateData.actif = updates.actif

    // Facturation électronique : un client professionnel garde un SIRET ou un
    // SIREN (identifiant de l'acheteur, BT-47) dès que la mise à jour touche
    // son type ou ses identifiants ; les autres champs restent modifiables.
    if (updates.type !== undefined || updates.siret !== undefined || updates.siren !== undefined || updates.tvaIntra !== undefined) {
      const typeFinal = updateData.type ?? existing.type
      const siretFinal = updateData.siret !== undefined ? updateData.siret : existing.siret
      const sirenFinal = updateData.siren !== undefined ? updateData.siren : existing.siren
      if (typeFinal === 'professionnel' && !siretFinal && !sirenFinal) {
        return NextResponse.json(
          { error: 'SIRET ou SIREN requis pour un client professionnel (identifiant de l’acheteur obligatoire sur une facture électronique)' },
          { status: 400 }
        )
      }
      const refus = refusIdentiteClient({
        type: typeFinal as string, siret: siretFinal as string | null, siren: sirenFinal as string | null,
        tvaIntra: updates.tvaIntra !== undefined ? updates.tvaIntra : existing.tvaIntra,
      })
      if (refus) return NextResponse.json({ error: refus.message, champ: refus.champ }, { status: 400 })
    }

    const client = await ecrireFicheVersionnee(prisma, 'clients', id, lecture.version, 'Client', (db) => db.client.update({
      where: { id },
      data: { ...updateData, ...INCREMENT_VERSION },
    }))

    return NextResponse.json({ data: client })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    if (error instanceof FicheModifieeAilleurs) return error.reponse()
    console.error('PATCH /api/comptabilite/clients error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la modification', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

export async function DELETE(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')

    if (!id) {
      return NextResponse.json({ error: 'ID requis' }, { status: 400 })
    }

    const existing = await prisma.client.findFirst({
      where: { id: parseInt(id), userId: session.user.id },
    })

    if (!existing) {
      return NextResponse.json({ error: 'Client non trouvé' }, { status: 404 })
    }

    // La question de l'écran nommait une fiche : renommée depuis sur un autre poste, elle n'est pas
    // désactivée sous son ancien nom (fiche du 2026-12-31). La désactivation fait avancer la version.
    const lecture = lireVersionLueAdresse(searchParams)
    if (!lecture.ok) return NextResponse.json({ error: lecture.erreur }, { status: 400 })
    // Soft delete - on désactive plutôt que supprimer
    await ecrireFicheVersionnee(prisma, 'clients', existing.id, lecture.version, 'Client', (db) => db.client.update({
      where: { id: existing.id },
      data: { actif: false, ...INCREMENT_VERSION },
    }))

    return NextResponse.json({ success: true })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    if (error instanceof FicheModifieeAilleurs) return error.reponse()
    console.error('DELETE /api/comptabilite/clients error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la suppression', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}
