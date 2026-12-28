/**
 * API Saillies (PROMPT 18).
 *
 * GET    ?statut=&from=&to=&femelleId=  → liste
 * POST   crée une saillie (calcule auto date_mise_bas_attendue depuis l'espèce)
 * PATCH  met à jour (confirmation gestation, statut, notes)
 * DELETE id=
 *
 * À la création, si une consanguinité est détectée entre femelle et mâle
 * (ancêtre commun sur 3 générations), un avertissement non bloquant est
 * inclus dans la réponse — l'éleveur peut maintenir la saillie ou annuler.
 */

import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { FicheModifieeAilleurs, INCREMENT_VERSION, ecrireFicheVersionnee, lireVersionLue } from '@/lib/api/version-fiche'
import { Prisma } from '@prisma/client'
import { saillieSchema, updateSaillieSchema } from '@/lib/validations/saillie'
import { jourChange, motifSaillieApresSuites, motifSaillieAvantNaissance } from '@/lib/elevage/chronologie'
import { peuventSeReproduire } from '@/lib/elevage/espece-base'
import {
  dateMiseBasAttendue,
  dateTarissementPrevue,
  estVolaille,
  detecterConsanguinite,
  dureeGestationEspece,
} from '@/lib/reproduction'
import { bornesPeriode } from '@/lib/api/dates-filtre'

/**
 * Refus d'une campagne de lutte qui n'appartient pas au compte, sinon `null`.
 * Partagé par POST et PATCH : le PATCH rattachait la saillie à la campagne
 * d'un autre compte sans rien vérifier (audit 2026-10-19).
 */
async function refusCampagneHorsCompte(campagneId: string, userId: string, especeFemelleId?: string | null): Promise<NextResponse | null> {
  const campagne = await prisma.campagneReproduction.findFirst({
    where: { id: campagneId, userId },
    select: { id: true, especeAnimaleId: true },
  })
  if (!campagne) return NextResponse.json({ error: 'Campagne introuvable', champ: 'campagneId' }, { status: 404 })
  // Une campagne de lutte d'une espèce ne compte pas les saillies d'une autre.
  if (campagne.especeAnimaleId && especeFemelleId && campagne.especeAnimaleId !== especeFemelleId) {
    return NextResponse.json({ error: "Cette campagne de lutte concerne une autre espèce que la femelle.", champ: 'campagneId' }, { status: 422 })
  }
  return null
}

/** Refus d'un mâle d'une espèce qui ne se reproduit pas avec celle de la femelle, sinon `null`. */
function refusEspeceMale(especeFemelleId: string, especeMaleId: string | null | undefined): NextResponse | null {
  return peuventSeReproduire(especeFemelleId, especeMaleId)
    ? null
    : NextResponse.json({ error: "Ce mâle n'est pas de la même espèce que la femelle : choisissez-en un autre.", champ: 'maleId' }, { status: 422 })
}

function refusDureeInconnue(espece: { nom: string } & Parameters<typeof estVolaille>[0]): NextResponse {
  return NextResponse.json(
    { error: estVolaille(espece)
      ? `Durée de couvaison inconnue pour l'espèce ${espece.nom}. Renseignez-la dans Espèces (une espèce du référentiel se copie d'abord en espèce personnelle).`
      : `Durée de gestation inconnue pour l'espèce ${espece.nom}. Configurez-la dans Espèces.` },
    { status: 400 },
  )
}

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  const { searchParams } = new URL(request.url)
  const statut = searchParams.get('statut')
  const from = searchParams.get('from')
  const to = searchParams.get('to')
  const femelleId = searchParams.get('femelleId')

  const where: Prisma.SaillieWhereInput = { userId: session.user.id }
  if (statut) where.statut = statut
  if (femelleId) where.femelleId = parseInt(femelleId, 10)
  if (from || to) where.date = bornesPeriode(from, to)

  const saillies = await prisma.saillie.findMany({
    where,
    orderBy: { date: 'desc' },
    include: {
      femelle: {
        select: { id: true, nom: true, identifiant: true, race: true, especeAnimale: { select: { id: true, nom: true, filiere: true } } },
      },
      male: { select: { id: true, nom: true, identifiant: true, race: true } },
      miseBas: { select: { id: true, date: true, nombreNes: true, nombreVivants: true } },
    },
  })

  return NextResponse.json({ data: saillies })
}

export const POST = creationRejouable(creer)

async function creer(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const body = await request.json()
    const parsed = saillieSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: 'Données invalides', details: parsed.error.flatten() }, { status: 400 })
    }
    const data = parsed.data

    // Récupère l'espèce de la femelle pour calculer la durée gestation
    const femelle = await prisma.animal.findFirst({
      where: { id: data.femelleId, userId: session.user.id },
      include: { especeAnimale: true },
    })
    if (!femelle) return NextResponse.json({ error: 'Femelle introuvable' }, { status: 404 })
    if (femelle.sexe && femelle.sexe !== 'femelle') {
      return NextResponse.json({ error: 'L\'animal sélectionné n\'est pas une femelle' }, { status: 400 })
    }

    // Audit élevage 2026-06-11 — validation tenant du mâle (la femelle
    // l'est déjà ci-dessus).
    if (data.maleId) {
      const male = await prisma.animal.findFirst({
        where: { id: data.maleId, userId: session.user.id },
        select: { id: true, dateNaissance: true, especeAnimaleId: true },
      })
      if (!male) return NextResponse.json({ error: 'Mâle introuvable' }, { status: 404 })
      const refusEspece = refusEspeceMale(femelle.especeAnimaleId, male.especeAnimaleId)
      if (refusEspece) return refusEspece
      const refusMale = motifSaillieAvantNaissance(data.date, male, 'mâle')
      if (refusMale) return NextResponse.json({ error: refusMale, champ: 'date' }, { status: 422 })
    }
    // Une saillie ne précède pas la naissance de la femelle (D347).
    const refusFemelle = motifSaillieAvantNaissance(data.date, femelle, 'femelle')
    if (refusFemelle) return NextResponse.json({ error: refusFemelle, champ: 'date' }, { status: 422 })

    const duree = dureeGestationEspece(femelle.especeAnimale)
    if (!duree) return refusDureeInconnue(femelle.especeAnimale)

    const dateMb = dateMiseBasAttendue(data.date, duree)
    const dateTar = estVolaille(femelle.especeAnimale) ? null : dateTarissementPrevue(dateMb, femelle.especeAnimale.production)

    // Détection consanguinité (informative, non bloquante)
    let consanguinite: number[] = []
    if (data.maleId) {
      consanguinite = await detecterConsanguinite(prisma, data.femelleId, data.maleId, 3, session.user.id)
    }

    // PROMPT 24 — validation tenant de la campagne rattachée
    if (data.campagneId) {
      const refusCampagne = await refusCampagneHorsCompte(data.campagneId, session.user.id, femelle.especeAnimaleId)
      if (refusCampagne) return refusCampagne
    }

    const saillie = await prisma.saillie.create({
      data: {
        userId: session.user.id,
        date: data.date,
        femelleId: data.femelleId,
        maleId: data.maleId ?? null,
        type: data.type,
        agentInseminateur: data.agentInseminateur ?? null,
        semenceLot: data.semenceLot ?? null,
        pereExterneRef: data.pereExterneRef ?? null,
        confirmationGestation: data.confirmationGestation ?? null,
        campagneId: data.campagneId ?? null,
        dateMiseBasAttendue: dateMb,
        dateTarissementPrevue: dateTar,
        statut: data.confirmationGestation ? 'Gestante' : 'En attente',
        notes: data.notes ?? null,
      },
    })

    return NextResponse.json(
      {
        data: saillie,
        warnings:
          consanguinite.length > 0
            ? [
                {
                  code: 'CONSANGUINITE',
                  message: `Ancêtre(s) commun(s) détecté(s) sur 3 générations (animaux #${consanguinite.join(', #')}). Risque de consanguinité.`,
                  ancetresCommuns: consanguinite,
                },
              ]
            : [],
      },
      { status: 201 }
    )
  } catch (err) {
    console.error('POST /api/elevage/saillies error:', err)
    return NextResponse.json({ error: 'Erreur interne du serveur' }, { status: 500 })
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
    const parsed = updateSaillieSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: 'Données invalides', details: parsed.error.flatten() }, { status: 400 })
    }
    const { id, ...updates } = parsed.data

    const existing = await prisma.saillie.findFirst({
      where: { id, userId: session.user.id },
      include: {
        femelle: { include: { especeAnimale: true } },
        male: { select: { dateNaissance: true, especeAnimaleId: true } },
        miseBas: { select: { id: true, date: true } },
      },
    })
    if (!existing) return NextResponse.json({ error: 'Saillie non trouvée' }, { status: 404 })

    // Femelle ou mâle corrigé : mêmes vérifications qu'à la création. Inchangés,
    // ils ne sont pas relus : une saillie ancienne garde un animal parti depuis.
    const nouvelleFemelle = updates.femelleId !== undefined && updates.femelleId !== existing.femelleId
      ? await prisma.animal.findFirst({ where: { id: updates.femelleId, userId: session.user.id }, include: { especeAnimale: true } })
      : undefined
    if (nouvelleFemelle === null) return NextResponse.json({ error: 'Femelle introuvable', champ: 'femelleId' }, { status: 404 })
    if (nouvelleFemelle?.sexe && nouvelleFemelle.sexe !== 'femelle') {
      return NextResponse.json({ error: 'L\'animal sélectionné n\'est pas une femelle', champ: 'femelleId' }, { status: 400 })
    }
    if (nouvelleFemelle && existing.miseBas) {
      return NextResponse.json(
        { error: 'Une mise-bas est enregistrée pour cette saillie : supprimez d\'abord la naissance pour changer la femelle.', champ: 'femelleId' },
        { status: 409 }
      )
    }
    const femelle = nouvelleFemelle ?? existing.femelle
    const nouveauMale = updates.maleId != null && updates.maleId !== existing.maleId
      ? await prisma.animal.findFirst({ where: { id: updates.maleId, userId: session.user.id }, select: { dateNaissance: true, especeAnimaleId: true } })
      : undefined
    if (nouveauMale === null) return NextResponse.json({ error: 'Mâle introuvable', champ: 'maleId' }, { status: 404 })
    if (updates.maleId !== null && (nouveauMale || nouvelleFemelle)) {
      const refusEspece = refusEspeceMale(femelle.especeAnimaleId, (nouveauMale ?? existing.male)?.especeAnimaleId)
      if (refusEspece) return refusEspece
    }

    // Même validation tenant qu'à la création. La campagne gardée est aussi
    // relue quand la femelle change : elle peut être d'une autre espèce.
    const campagneId = updates.campagneId !== undefined ? updates.campagneId : nouvelleFemelle ? existing.campagneId : null
    if (campagneId) {
      const refusCampagne = await refusCampagneHorsCompte(campagneId, session.user.id, femelle.especeAnimaleId)
      if (refusCampagne) return refusCampagne
    }

    // Review caprin 2026-07-21 — garde d'intégrité du statut (symétrique du DELETE
    // qui refuse déjà si une mise-bas est liée) : ne pas laisser l'UI mettre un
    // statut incohérent avec une naissance réellement enregistrée.
    if (updates.statut && updates.statut !== existing.statut) {
      if (existing.miseBas && updates.statut !== 'Mise-bas réalisée') {
        return NextResponse.json(
          { error: 'Une mise-bas est enregistrée pour cette saillie : supprimez d\'abord la naissance pour changer le statut.' },
          { status: 409 }
        )
      }
      if (updates.statut === 'Mise-bas réalisée' && !existing.miseBas) {
        return NextResponse.json(
          { error: 'Enregistrez la mise-bas (onglet Reproduction → naissance) plutôt que de forcer ce statut.' },
          { status: 400 }
        )
      }
    }

    // Même garde qu'à la création, seulement quand le jour ou l'animal change : une
    // saillie ancienne déjà incohérente reste modifiable sur ses autres champs (D347).
    const jourModifie = !!updates.date && jourChange(updates.date, existing.date)
    const date = updates.date ?? existing.date
    const refusAge =
      (jourModifie || nouvelleFemelle ? motifSaillieAvantNaissance(date, femelle, 'femelle') : null) ??
      (updates.maleId !== null && (jourModifie || nouveauMale) ? motifSaillieAvantNaissance(date, nouveauMale ?? existing.male, 'mâle') : null)
    if (refusAge) return NextResponse.json({ error: refusAge, champ: 'date' }, { status: 422 })
    // La mise-bas liée et la gestation constatée suivent la saillie : la redater
    // après elles laissait un terme calculé six mois après la naissance.
    const refusSuites = jourModifie ? motifSaillieApresSuites(date, {
      miseBas: existing.miseBas?.date,
      gestation: updates.confirmationGestation !== undefined ? updates.confirmationGestation : existing.confirmationGestation,
    }) : null
    if (refusSuites) return NextResponse.json({ error: refusSuites, champ: 'date' }, { status: 422 })

    const data: Prisma.SaillieUncheckedUpdateInput = { ...updates }
    if (updates.confirmationGestation && existing.statut === 'En attente') {
      data.statut = 'Gestante'
    }
    // POSTREVIEW Sprint 5 — Si la date change, recalculer dateMiseBasAttendue
    // et dateTarissementPrevue (avant : impossible de corriger une date saisie
    // par erreur sans DELETE+POST). La femelle compte autant : une autre espèce
    // n'a pas la même durée.
    if (updates.date || nouvelleFemelle) {
      const espece = femelle.especeAnimale
      const duree = dureeGestationEspece(espece)
      if (!duree && nouvelleFemelle) return refusDureeInconnue(espece)
      if (duree) {
        const dateMb = dateMiseBasAttendue(date, duree)
        data.dateMiseBasAttendue = dateMb
        data.dateTarissementPrevue = estVolaille(espece) ? null : dateTarissementPrevue(dateMb, espece.production)
      }
    }
    // Le statut et la confirmation de gestation sont des gestes de la liste, hors formulaire :
    // seuls les champs du formulaire font avancer la version.
    const toucheFiche = (['date', 'femelleId', 'maleId', 'type', 'agentInseminateur', 'semenceLot', 'pereExterneRef', 'notes'] as const)
      .some((champ) => (updates as Record<string, unknown>)[champ] !== undefined)
    const saillie = await ecrireFicheVersionnee(prisma, 'saillies', id, lecture.version, 'Saillie',
      (db) => db.saillie.update({ where: { id }, data: toucheFiche ? { ...data, ...INCREMENT_VERSION } : data }))
    return NextResponse.json({ data: saillie })
  } catch (err) {
    if (err instanceof FicheModifieeAilleurs) return err.reponse()
    console.error('PATCH /api/elevage/saillies error:', err)
    return NextResponse.json({ error: 'Erreur interne du serveur' }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  const { searchParams } = new URL(request.url)
  const id = searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'ID requis' }, { status: 400 })

  const existing = await prisma.saillie.findFirst({
    where: { id, userId: session.user.id },
    include: { miseBas: { select: { id: true } } },
  })
  if (!existing) return NextResponse.json({ error: 'Saillie non trouvée' }, { status: 404 })

  if (existing.miseBas) {
    return NextResponse.json(
      { error: 'Cette saillie est liée à une mise-bas enregistrée. Supprimez d\'abord la naissance.' },
      { status: 409 }
    )
  }

  await prisma.saillie.delete({ where: { id } })
  return NextResponse.json({ success: true })
}
