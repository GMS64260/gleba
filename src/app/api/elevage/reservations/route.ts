import { jourCivilStocke } from '@/lib/jour-civil'
import { jourChange } from '@/lib/elevage/chronologie'
import { verrouillerReglements } from '@/lib/comptabilite/verrou-reglements'
/**
 * API Réservations d'élevage (Phase 1 — filière compagnie).
 * Liste d'attente / acompte / suivi d'un petit réservé jusqu'à la cession.
 * GET / POST / PATCH / DELETE — tout scopé userId (multi-tenant).
 */

import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { FicheModifieeAilleurs, INCREMENT_VERSION, controlerVersionFiche, lireVersionLue } from '@/lib/api/version-fiche'
import { FicheChangee, exigerFicheVue } from '@/lib/api/suppression-vue'
import { upsertVenteFromReservationElevage } from '@/lib/auto-compta'
import { ErreurReglement } from '@/lib/comptabilite/monnaie'
import {
  annulerRecettesReservation, ErreurArgentRecu, etatsRecettesReservations, rembourserReservation, SANS_RECETTE,
  supprimerRecettesReservation, verifierRetourLivraison, type SortArgentRecu,
} from '@/lib/comptabilite/vente-reservation'
import { invalidateKpi } from '@/lib/kpi'
import { modeMouvementSchema, mouvementClientSchema } from '@/lib/validations/mouvement-client'
import { arrondiEuros } from '@/lib/comptabilite/arrondi'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'

const STATUTS = ['attente', 'confirmee', 'livree', 'annulee']

class ReservationValidationError extends Error {}

function idNaissance(value: unknown): number | null {
  if (value == null || value === '') return null
  const id = Number(value)
  if (!Number.isInteger(id) || id <= 0) throw new ReservationValidationError('Portée invalide')
  return id
}

function idPetit(value: unknown): string | null {
  if (value == null || value === '') return null
  const id = String(value).trim()
  if (!id) throw new ReservationValidationError('Petit invalide')
  return id
}

function montantOptionnel(value: unknown, libelle: string): number | null {
  if (value == null || value === '') return null
  const montant = Number(value)
  if (!Number.isFinite(montant) || montant < 0) {
    throw new ReservationValidationError(`${libelle} invalide`)
  }
  // Au centime dès la saisie : un acompte de 30,005 € et son solde de 89,995 € faisaient 120,01 € (revue du 2026-12-27).
  return arrondiEuros(montant)
}

function dateOptionnelle(value: unknown): Date | null {
  if (value == null || value === '') return null
  const date = new Date(String(value))
  if (Number.isNaN(date.getTime())) throw new ReservationValidationError('Date de livraison invalide')
  return date
}

/** Ce que devient l'argent reçu d'une réservation annulée ; `undefined` si l'appelant ne l'a pas dit. */
function argentRecuLu(value: unknown): SortArgentRecu | undefined {
  if (value === undefined || value === 'plus_tard' || value === 'garde') return value
  const lu = mouvementClientSchema.safeParse(value)
  if (!lu.success) throw new ReservationValidationError(lu.error.issues[0].message)
  return lu.data
}

function modeRecuLu(value: unknown): string | undefined {
  if (value == null || value === '') return undefined
  const lu = modeMouvementSchema('Mode de règlement de la somme reçue invalide.').safeParse(value)
  if (!lu.success) throw new ReservationValidationError(lu.error.issues[0].message)
  return lu.data
}

/** Refus à montrer tel quel au producteur ; `null` pour une panne. */
function reponseRefus(e: unknown): NextResponse | null {
  if (e instanceof FicheModifieeAilleurs || e instanceof FicheChangee) return e.reponse()
  if (e instanceof ReservationValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
  // L'écran pose alors la question, avec la somme que les comptes connaissent.
  if (e instanceof ErreurArgentRecu) return NextResponse.json({ error: e.message, code: e.code, montant: e.montant, modeRecuInconnu: e.modeRecuInconnu, gardeEnIndemnite: e.gardeEnIndemnite }, { status: e.status })
  if (e instanceof ErreurReglement) return NextResponse.json({ error: e.message }, { status: e.status })
  return null
}

function estPorteeCompagnie(portee: {
  userId: string
  mere: { especeAnimale: { filiere: string } } | null
  lot: { especeAnimale: { filiere: string } } | null
}, userId: string): boolean {
  return (
    portee.userId === userId &&
    (portee.mere?.especeAnimale.filiere === 'compagnie' ||
      portee.lot?.especeAnimale.filiere === 'compagnie')
  )
}

async function validerReferences(
  userId: string,
  naissanceValue: unknown,
  petitValue: unknown
): Promise<{ naissanceId: number | null; petitNaissanceId: string | null }> {
  let naissanceId = idNaissance(naissanceValue)
  const petitNaissanceId = idPetit(petitValue)

  if (petitNaissanceId) {
    const petit = await prisma.petitNaissance.findFirst({
      where: { id: petitNaissanceId, userId },
      select: {
        naissanceId: true,
        naissance: {
          select: {
            userId: true,
            mere: { select: { especeAnimale: { select: { filiere: true } } } },
            lot: { select: { especeAnimale: { select: { filiere: true } } } },
          },
        },
      },
    })
    if (!petit || !estPorteeCompagnie(petit.naissance, userId)) {
      throw new ReservationValidationError('Petit introuvable')
    }
    if (naissanceId != null && naissanceId !== petit.naissanceId) {
      throw new ReservationValidationError("Le petit n'appartient pas à la portée sélectionnée")
    }
    naissanceId = petit.naissanceId
  } else if (naissanceId != null) {
    const portee = await prisma.naissanceAnimale.findFirst({
      where: { id: naissanceId, userId },
      select: {
        userId: true,
        mere: { select: { especeAnimale: { select: { filiere: true } } } },
        lot: { select: { especeAnimale: { select: { filiere: true } } } },
      },
    })
    if (!portee || !estPorteeCompagnie(portee, userId)) {
      throw new ReservationValidationError('Portée introuvable')
    }
  }

  return { naissanceId, petitNaissanceId }
}

/**
 * Une remise ne se prévoit pas avant la naissance de la portée : le projet
 * d'attestation datait la cession avant la naissance (équipe debug, D136).
 */
async function exigerRemiseApresNaissance(userId: string, naissanceId: number | null, dateLivraison: Date | null) {
  if (naissanceId == null || !dateLivraison) return
  const portee = await prisma.naissanceAnimale.findFirst({ where: { id: naissanceId, userId }, select: { date: true } })
  const remise = jourCivilStocke(dateLivraison)
  const naissance = jourCivilStocke(portee?.date)
  if (!remise || !naissance || remise >= naissance) return
  const fr = (jour: string) => jour.split('-').reverse().join('/')
  throw new ReservationValidationError(`Remise prévue le ${fr(remise)} : cette date précède la naissance de la portée (${fr(naissance)}).`)
}

export async function GET(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  const userId = session!.user.id
  try {
    const statut = new URL(request.url).searchParams.get('statut')
    const where: { userId: string; statut?: string } = { userId }
    if (statut && STATUTS.includes(statut)) where.statut = statut
    const [reservations, etats] = await Promise.all([
      prisma.reservationElevage.findMany({
        where,
        orderBy: [{ statut: 'asc' }, { dateReservation: 'desc' }],
      }),
      etatsRecettesReservations(prisma, userId),
    ])
    return NextResponse.json({ data: reservations.map((r) => ({ ...r, ...(etats.get(r.id) ?? SANS_RECETTE) })) })
  } catch (e) {
    console.error('GET /api/elevage/reservations', e)
    return NextResponse.json({ error: 'Erreur interne du serveur' }, { status: 500 })
  }
}

export const POST = creationRejouable(creer)

async function creer(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  const userId = session!.user.id
  try {
    const b = await request.json()
    if (!b?.acquereurNom || !String(b.acquereurNom).trim()) {
      return NextResponse.json({ error: "Le nom de l'acquéreur est requis" }, { status: 400 })
    }
    const references = await validerReferences(userId, b.naissanceId, b.petitNaissanceId)
    await exigerRemiseApresNaissance(userId, references.naissanceId, dateOptionnelle(b.dateLivraison))
    const acompte = montantOptionnel(b.acompte, 'Acompte')
    const montant = montantOptionnel(b.montant, 'Montant')
    if (acompte != null && montant != null && acompte > montant) {
      throw new ReservationValidationError("L'acompte ne peut pas dépasser le montant de la cession")
    }
    if (b.statut === 'annulee' && acompte) {
      throw new ReservationValidationError('Enregistrez d’abord la réservation, puis annulez-la : Gleba demandera ce que devient l’acompte.')
    }
    const data = await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, session!.user.id)
      const created = await tx.reservationElevage.create({
        data: {
        userId,
        acquereurNom: String(b.acquereurNom).trim(),
        acquereurEmail: b.acquereurEmail || null,
        acquereurTel: b.acquereurTel || null,
        ...references,
        statut: STATUTS.includes(b.statut) ? b.statut : 'attente',
        acompte,
        montant,
        dateLivraison: dateOptionnelle(b.dateLivraison),
        notes: b.notes || null,
        },
      })
      await upsertVenteFromReservationElevage(tx, userId, created)
      return created
    })
    invalidateKpi(userId)
    return NextResponse.json({ data }, { status: 201 })
  } catch (e) {
    const clos = refusExerciceClos(e)
    if (clos) return clos
    const refus = reponseRefus(e)
    if (refus) return refus
    console.error('POST /api/elevage/reservations', e)
    return NextResponse.json({ error: 'Erreur interne du serveur' }, { status: 500 })
  }
}

export async function PATCH(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  const userId = session!.user.id
  try {
    const b = await request.json()
    // Version de fiche : le formulaire resté ouvert ne réécrit pas ce qui a changé ailleurs.
    const lecture = lireVersionLue(b)
    if (!lecture.ok) return NextResponse.json({ error: lecture.erreur }, { status: 400 })
    if (!b?.id) return NextResponse.json({ error: 'id requis' }, { status: 400 })
    const existing = await prisma.reservationElevage.findFirst({
      where: { id: b.id, userId },
    })
    if (!existing) return NextResponse.json({ error: 'Réservation introuvable' }, { status: 404 })
    const data: Record<string, unknown> = {}
    if (b.acquereurNom !== undefined) {
      const nom = String(b.acquereurNom).trim()
      if (!nom) throw new ReservationValidationError("Le nom de l'acquéreur est requis")
      data.acquereurNom = nom
    }
    if (b.acquereurEmail !== undefined) data.acquereurEmail = b.acquereurEmail || null
    if (b.acquereurTel !== undefined) data.acquereurTel = b.acquereurTel || null
    if (b.naissanceId !== undefined || b.petitNaissanceId !== undefined) {
      // Changer de portée sans préciser de petit détache le petit précédent ;
      // conserver son id produirait un lien incohérent vers l'ancienne portée.
      const petitCandidat =
        b.petitNaissanceId !== undefined
          ? b.petitNaissanceId
          : b.naissanceId !== undefined
            ? null
            : existing.petitNaissanceId
      const references = await validerReferences(
        userId,
        b.naissanceId !== undefined ? b.naissanceId : existing.naissanceId,
        petitCandidat
      )
      data.naissanceId = references.naissanceId
      data.petitNaissanceId = references.petitNaissanceId
    }
    if (b.statut !== undefined) {
      if (!STATUTS.includes(b.statut)) throw new ReservationValidationError('Statut invalide')
      data.statut = b.statut
    }
    if (b.acompte !== undefined) data.acompte = montantOptionnel(b.acompte, 'Acompte')
    if (b.montant !== undefined) data.montant = montantOptionnel(b.montant, 'Montant')
    if (b.dateLivraison !== undefined) data.dateLivraison = dateOptionnelle(b.dateLivraison)
    // Seulement si la date ou la portée change : l'écran renvoie tous ses
    // champs, une réservation ancienne reste modifiable sur le reste.
    const dateFinale = b.dateLivraison !== undefined ? (data.dateLivraison as Date | null) : existing.dateLivraison
    const porteeFinale = data.naissanceId !== undefined ? (data.naissanceId as number | null) : existing.naissanceId
    if (
      (b.dateLivraison !== undefined && jourChange(dateFinale, existing.dateLivraison))
      || porteeFinale !== existing.naissanceId
    ) {
      await exigerRemiseApresNaissance(userId, porteeFinale, dateFinale)
    }
    if (b.notes !== undefined) data.notes = b.notes || null
    const argentRecu = argentRecuLu(b.remboursement)
    const modeRecu = modeRecuLu(b.modeRecu)
    const acompteFinal = b.acompte !== undefined
      ? (data.acompte as number | null)
      : existing.acompte
    const montantFinal = b.montant !== undefined
      ? (data.montant as number | null)
      : existing.montant
    if (acompteFinal != null && montantFinal != null && acompteFinal > montantFinal) {
      throw new ReservationValidationError("L'acompte ne peut pas dépasser le montant de la cession")
    }
    const updated = await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, session!.user.id)
      await controlerVersionFiche(tx, 'reservations_elevage', b.id, lecture.version, 'Réservation')
      // Décidé sur l'état relu sous verrou : une annulation a pu passer depuis la première lecture.
      const courante = await tx.reservationElevage.findFirst({ where: { id: b.id, userId } })
      if (!courante) throw new ErreurReglement('Réservation introuvable', 404)
      const annulee = courante.statut === 'annulee'
      const annulation = !annulee && data.statut === 'annulee'
      const enCompta = (annulee || annulation) && (await etatsRecettesReservations(tx, userId, b.id)).has(b.id)
      // Annulée avec des écritures, une réservation est close : ses comptes ne bougent plus (FB-IPJG9E).
      const close = annulee && enCompta
      if (close && data.statut !== undefined && data.statut !== 'annulee') {
        throw new ErreurReglement('Cette réservation est annulée dans vos comptes : elle ne se rouvre pas. Enregistrez une nouvelle réservation.')
      }
      if (courante.statut === 'livree' && (data.statut === 'attente' || data.statut === 'confirmee')) await verifierRetourLivraison(tx, userId, b.id)
      const montantsChanges = (['acompte', 'montant'] as const).some((champ) => data[champ] !== undefined && (data[champ] ?? 0) !== (courante[champ] ?? 0))
      if (close && montantsChanges) throw new ErreurReglement('Cette réservation est annulée dans vos comptes : ses montants ne se modifient plus.')
      if (annulation && montantsChanges && (enCompta || data.acompte)) {
        throw new ReservationValidationError('Enregistrez d’abord les montants, puis annulez la réservation.')
      }
      if (argentRecu !== undefined && !annulee && !annulation) {
        throw new ReservationValidationError('Un remboursement s’enregistre en annulant la réservation.')
      }
      const saved = Object.keys(data).length > 0
        ? await tx.reservationElevage.update({ where: { id: b.id }, data: { ...data, ...INCREMENT_VERSION } })
        : courante
      const acteurId = session!.user.acteurId ?? userId
      if (annulation) await annulerRecettesReservation(tx, acteurId, userId, b.id, argentRecu, modeRecu)
      else if (typeof argentRecu === 'object') await rembourserReservation(tx, acteurId, userId, b.id, argentRecu)
      else if (!close) await upsertVenteFromReservationElevage(tx, userId, saved)
      return { ...saved, ...((await etatsRecettesReservations(tx, userId, b.id)).get(b.id) ?? SANS_RECETTE) }
    }, { timeout: 30000 })
    invalidateKpi(userId)
    return NextResponse.json({ data: updated })
  } catch (e) {
    const clos = refusExerciceClos(e)
    if (clos) return clos
    const refus = reponseRefus(e)
    if (refus) return refus
    console.error('PATCH /api/elevage/reservations', e)
    return NextResponse.json({ error: 'Erreur interne du serveur' }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  const userId = session!.user.id
  try {
    const id = new URL(request.url).searchParams.get('id')
    if (!id) return NextResponse.json({ error: 'id requis' }, { status: 400 })
    const supprimee = await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, session!.user.id)
      // Son statut se lit sous le verrou : il décide de ce qui peut quitter les comptes.
      const existing = await tx.reservationElevage.findFirst({ where: { id, userId }, select: { id: true, statut: true, version: true } })
      if (!existing) return false
      exigerFicheVue(request, existing, 'Cette réservation')
      await supprimerRecettesReservation(tx, session!.user.acteurId ?? userId, userId, existing)
      await tx.reservationElevage.delete({ where: { id, userId } })
      return true
    })
    if (!supprimee) return NextResponse.json({ error: 'Réservation introuvable' }, { status: 404 })
    invalidateKpi(userId)
    return NextResponse.json({ success: true })
  } catch (e) {
    const clos = refusExerciceClos(e)
    if (clos) return clos
    const refus = reponseRefus(e)
    if (refus) return refus
    console.error('DELETE /api/elevage/reservations', e)
    return NextResponse.json({ error: 'Erreur interne du serveur' }, { status: 500 })
  }
}
