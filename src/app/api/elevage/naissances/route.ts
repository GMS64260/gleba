/**
 * API Naissances Animales - CRUD
 * GET /api/elevage/naissances - Liste des naissances
 * POST /api/elevage/naissances - Enregistrer une naissance
 * DELETE /api/elevage/naissances?id=X - Supprimer une naissance
 */

import { Prisma } from '@prisma/client'
import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { PLAFOND_LISTE } from '@/lib/api/plafond-liste'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { FicheModifieeAilleurs, INCREMENT_VERSION, lireVersionLue, versionFichePerimee } from '@/lib/api/version-fiche'
import { FicheChangee, exigerFicheVue } from '@/lib/api/suppression-vue'
import { naissanceSchema } from '@/lib/validations/elevage-naissance'
import { isAssignableAnimalLot } from '@/lib/elevage/animal-lot'
import { noterFichesEnTrop, surveillerSolde, verrouillerLots } from '@/lib/elevage/effectif-au-jour.server'
import { ErreurElevage } from '@/lib/elevage/erreurs'
import { erreurMereSortieAvantNaissance } from '@/lib/elevage/sortie-animal'
import { apresDemain, MESSAGE_NAISSANCE_FUTURE } from '@/lib/interventions/date-realisee'
import { jourCivilStocke } from '@/lib/jour-civil'
import { jourChange, motifMiseBasAvantNaissanceMere, motifMiseBasAvantSaillie } from '@/lib/elevage/chronologie'

class NaissanceLieeError extends Error {}

const CHAMPS_PETIT = ['sexe', 'boucleProvisoire', 'boucleDefinitive', 'modeElevage', 'poids', 'couleur', 'vivant', 'notes']

function valeurPetit(petit: object, champ: string) {
  return (petit as Record<string, unknown>)[champ] ?? (champ === 'vivant' ? true : null)
}

/**
 * Le détail transmis diffère-t-il des petits enregistrés ? Seuls les champs
 * présents dans la requête comptent : le formulaire n'envoie pas les notes
 * des petits, qu'une comparaison complète prenait pour un effacement (409).
 */
function detailPetitsChange(transmis: object[], enregistres: object[]) {
  return transmis.length !== enregistres.length || transmis.some((petit, i) =>
    Object.keys(petit).some((champ) => CHAMPS_PETIT.includes(champ) && valeurPetit(petit, champ) !== valeurPetit(enregistres[i], champ)))
}

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)
    const annee = searchParams.get('annee')
    const filiere = searchParams.get('filiere')
    const limit = Math.min(Math.max(parseInt(searchParams.get('limit') || '100') || 100, 1), PLAFOND_LISTE)
    const userId = session.user.id

    const where: Record<string, unknown> = { userId }
    if (annee) {
      const start = new Date(parseInt(annee), 0, 1)
      const end = new Date(parseInt(annee), 11, 31, 23, 59, 59, 999)
      where.date = { gte: start, lte: end }
    }
    if (filiere) {
      where.OR = [
        { mere: { especeAnimale: { filiere } } },
        { lot: { especeAnimale: { filiere } } },
      ]
    }

    const [naissances, stats, lignesMensuelles] = await Promise.all([
      prisma.naissanceAnimale.findMany({
        where,
        include: {
          mere: {
            select: {
              id: true,
              nom: true,
              identifiant: true,
              race: true,
              especeAnimale: { select: { id: true, nom: true, filiere: true, dureeGestation: true, dureeCouvaison: true } },
            },
          },
          lot: { select: { id: true, nom: true, especeAnimale: { select: { id: true, nom: true, filiere: true } } } },
          petits: { orderBy: { numero: 'asc' } },
        },
        orderBy: [{ date: 'desc' }, { id: 'desc' }],
        take: limit,
      }),

      prisma.naissanceAnimale.aggregate({
        where,
        _sum: {
          nombreNes: true,
          nombreVivants: true,
          nombreMales: true,
          nombreFemelles: true,
        },
        _count: true,
      }),
      prisma.naissanceAnimale.findMany({ where, select: { date: true, nombreNes: true, nombreVivants: true } }),
    ])

    // Stats par mois
    const parMois: Record<number, { nes: number; vivants: number }> = {}
    lignesMensuelles.forEach(n => {
      const mois = new Date(n.date).getMonth() + 1
      if (!parMois[mois]) parMois[mois] = { nes: 0, vivants: 0 }
      parMois[mois].nes += n.nombreNes
      parMois[mois].vivants += n.nombreVivants
    })

    return NextResponse.json({
      data: naissances,
      stats: {
        totalNaissances: stats._count,
        totalNes: stats._sum.nombreNes || 0,
        totalVivants: stats._sum.nombreVivants || 0,
        totalMales: stats._sum.nombreMales || 0,
        totalFemelles: stats._sum.nombreFemelles || 0,
        tauxSurvie: (stats._sum.nombreNes || 0) > 0
          ? Math.round(((stats._sum.nombreVivants || 0) / (stats._sum.nombreNes || 1)) * 1000) / 10
          : null,
        parMois: Array.from({ length: 12 }, (_, i) => ({
          mois: i + 1,
          nes: parMois[i + 1]?.nes || 0,
          vivants: parMois[i + 1]?.vivants || 0,
        })),
      },
    })
  } catch (error) {
    console.error('GET /api/elevage/naissances error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération des naissances', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

function refusLotAutreEspece(): NextResponse {
  return NextResponse.json(
    { error: "Ce lot n'est pas de l'espèce de la mère : choisissez un autre lot pour les petits, ou aucun.", champ: 'lotId' },
    { status: 422 },
  )
}

export const POST = creationRejouable(creer)

async function creer(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const body = await request.json()
    const parsed = naissanceSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Données invalides', details: parsed.error.flatten() },
        { status: 400 }
      )
    }
    const userId = session.user.id
    if (parsed.data.date && apresDemain(parsed.data.date)) {
      return NextResponse.json({ error: MESSAGE_NAISSANCE_FUTURE, champ: 'date' }, { status: 422 })
    }

    // Audit élevage 2026-06-11 — validation tenant : la mère, le lot cible
    // et la saillie référencés doivent appartenir au user (avant : un POST
    // avec un lotId/saillieId arbitraire écrivait dans les données d'un
    // autre compte via tx.lotAnimaux.update / tx.saillie.update non scopés).
    let especeMere: string | null = null
    if (parsed.data.mereId) {
      const mere = await prisma.animal.findFirst({
        where: { id: parsed.data.mereId, userId },
        select: { id: true, statut: true, dateSortie: true, dateNaissance: true, especeAnimaleId: true },
      })
      if (!mere) return NextResponse.json({ error: 'Mère introuvable' }, { status: 404 })
      especeMere = mere.especeAnimaleId
      // Ticket cmud1e386 — mise bas oubliée d'une mère sortie : acceptée si
      // antérieure à sa sortie, refusée sinon.
      const erreurSortie = erreurMereSortieAvantNaissance(mere, parsed.data.date ?? new Date())
      if (erreurSortie) return NextResponse.json({ error: erreurSortie }, { status: 400 })
      // Une mise-bas ne précède pas la naissance de la mère (équipe debug, D190).
      const refusNaissance = motifMiseBasAvantNaissanceMere(parsed.data.date ?? new Date(), mere)
      if (refusNaissance) return NextResponse.json({ error: refusNaissance, champ: 'date' }, { status: 422 })
    }
    if (parsed.data.lotId) {
      const lot = await prisma.lotAnimaux.findFirst({
        where: { id: parsed.data.lotId, userId },
        select: { id: true },
      })
      if (!lot) return NextResponse.json({ error: 'Lot introuvable' }, { status: 404 })
      if (especeMere && !(await isAssignableAnimalLot(userId, parsed.data.lotId, especeMere, { lotConserve: true }))) return refusLotAutreEspece()
    }
    if (parsed.data.saillieId) {
      const saillie = await prisma.saillie.findFirst({
        where: { id: parsed.data.saillieId, userId },
        select: { id: true, date: true, femelleId: true },
      })
      if (!saillie) return NextResponse.json({ error: 'Saillie introuvable' }, { status: 404 })
      // La mise-bas d'une femelle ne clôt pas la saillie d'une autre.
      if (parsed.data.mereId && saillie.femelleId !== parsed.data.mereId) {
        return NextResponse.json({ error: "Cette saillie est celle d'une autre femelle : choisissez une saillie de la mère, ou aucune.", champ: 'saillieId' }, { status: 422 })
      }
      // Une mise-bas ne clôt pas une saillie survenue après elle (équipe debug, D106).
      const refusSaillie = motifMiseBasAvantSaillie(parsed.data.date ?? new Date(), saillie.date)
      if (refusSaillie) return NextResponse.json({ error: refusSaillie, champ: 'saillieId' }, { status: 422 })
    }

    // PROMPT 18 — si saillieId fourni, on lie la mise-bas à la saillie et on
    // bascule la saillie en statut "Mise-bas réalisée" dans la même transaction.
    // Le rattachement des petits à un lot est un choix explicite. Une mise-bas
    // ne doit ni créditer le lot de la mère, ni créer automatiquement un lot :
    // l'éleveur peut choisir ici un lot annuel existant ou le faire plus tard.
    const naissance = await prisma.$transaction(async (tx) => {
      if (parsed.data.lotId && parsed.data.nombreVivants > 0) await noterFichesEnTrop(tx, userId, parsed.data.lotId)
      const created = await tx.naissanceAnimale.create({
        data: {
          userId,
          mereId: parsed.data.mereId ?? null,
          lotId: parsed.data.lotId ?? null,
          pereIdentifiant: parsed.data.pereIdentifiant ?? null,
          identifiantsProvisoires: parsed.data.identifiantsProvisoires ?? null,
          identifiantsDefinitifs: parsed.data.identifiantsDefinitifs ?? null,
          date: parsed.data.date ?? new Date(),
          nombreNes: parsed.data.nombreNes,
          nombreVivants: parsed.data.nombreVivants,
          nombreMales: parsed.data.nombreMales ?? null,
          nombreFemelles: parsed.data.nombreFemelles ?? null,
          poidsTotal: parsed.data.poidsTotal ?? null,
          notes: parsed.data.notes ?? null,
          saillieId: parsed.data.saillieId ?? null,
        },
        include: { mere: { select: { id: true, nom: true, identifiant: true, lotId: true, especeAnimaleId: true } } },
      })

      if (parsed.data.saillieId) {
        await tx.saillie.update({
          where: { id: parsed.data.saillieId },
          data: { statut: 'Mise-bas réalisée' },
        })
      }

      const vivants = parsed.data.nombreVivants
      const lotCible = parsed.data.lotId ?? null
      if (vivants > 0 && lotCible) {
        await tx.lotAnimaux.update({
          where: { id: lotCible },
          data: { quantiteActuelle: { increment: vivants } },
        })
      }

      // PROMPT 29 — détail par petit (cabri)
      if (parsed.data.petits && parsed.data.petits.length > 0) {
        await tx.petitNaissance.createMany({
          data: parsed.data.petits.map((p, i) => ({
            userId,
            naissanceId: created.id,
            numero: i + 1,
            sexe: p.sexe ?? null,
            boucleProvisoire: p.boucleProvisoire ?? null,
            boucleDefinitive: p.boucleDefinitive ?? null,
            modeElevage: p.modeElevage ?? null,
            poids: p.poids ?? null,
            couleur: p.couleur ?? null,
            vivant: p.vivant ?? true,
            notes: p.notes ?? null,
          })),
        })
      }

      return tx.naissanceAnimale.findUnique({
        where: { id: created.id },
        include: {
          mere: { select: { id: true, nom: true, identifiant: true } },
          petits: { orderBy: { numero: 'asc' } },
        },
      })
    })

    return NextResponse.json({ data: naissance }, { status: 201 })
  } catch (error) {
    // Une saillie n'a qu'une mise-bas (contrainte d'unicité) : un second onglet
    // qui l'enregistre à nouveau recevait une « erreur serveur » (équipe debug, D322).
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return NextResponse.json(
        { error: 'Une mise-bas est déjà enregistrée pour cette saillie (autre onglet ?). Rechargez la liste des naissances.' },
        { status: 409 },
      )
    }
    console.error('POST /api/elevage/naissances error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la création', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

// QA 2026-05-15 — édition par ligne depuis l'onglet Naissances.
export async function PATCH(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const body = await request.json()
    const id = parseInt(body.id, 10)
    if (Number.isNaN(id)) {
      return NextResponse.json({ error: 'ID invalide' }, { status: 400 })
    }
    // Version de fiche : le formulaire resté ouvert ne réécrit pas ce qui a changé ailleurs.
    const lecture = lireVersionLue(body)
    if (!lecture.ok) return NextResponse.json({ error: lecture.erreur }, { status: 400 })
    const userId = session.user.id
    const existing = await prisma.naissanceAnimale.findFirst({
      where: { id, userId },
      include: { mere: { select: { lotId: true } } },
    })
    if (!existing) {
      return NextResponse.json({ error: 'Naissance introuvable' }, { status: 404 })
    }
    const parsed = naissanceSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Données invalides', details: parsed.error.flatten() },
        { status: 400 }
      )
    }

    // Seulement si le jour change : une ancienne naissance mal datée garde ses notes corrigeables.
    if (parsed.data.date && apresDemain(parsed.data.date) && jourChange(parsed.data.date, existing.date)) {
      return NextResponse.json({ error: MESSAGE_NAISSANCE_FUTURE, champ: 'date' }, { status: 422 })
    }

    // Audit élevage 2026-06-11 — validation tenant des références modifiées.
    let especeMere: string | null = null
    if (parsed.data.mereId) {
      const mere = await prisma.animal.findFirst({
        where: { id: parsed.data.mereId, userId },
        select: { id: true, statut: true, dateSortie: true, dateNaissance: true, especeAnimaleId: true },
      })
      if (!mere) return NextResponse.json({ error: 'Mère introuvable' }, { status: 404 })
      especeMere = mere.especeAnimaleId
      // Ticket cmud1e386 — une mère sortie avant la mise bas est impossible.
      const erreurSortie = erreurMereSortieAvantNaissance(mere, parsed.data.date ?? existing.date)
      if (erreurSortie) return NextResponse.json({ error: erreurSortie }, { status: 400 })
      // Même règle qu'à la création, si la mère ou la date change.
      if (parsed.data.mereId !== existing.mereId || (parsed.data.date && jourChange(parsed.data.date, existing.date))) {
        const refusNaissance = motifMiseBasAvantNaissanceMere(parsed.data.date ?? existing.date, mere)
        if (refusNaissance) return NextResponse.json({ error: refusNaissance, champ: 'date' }, { status: 422 })
      }
    }
    if (parsed.data.lotId) {
      const lot = await prisma.lotAnimaux.findFirst({
        where: { id: parsed.data.lotId, userId },
        select: { id: true },
      })
      if (!lot) return NextResponse.json({ error: 'Lot introuvable' }, { status: 404 })
      // Seulement si la mère ou le lot change : une ancienne naissance reste corrigeable.
      const rattachementChange = parsed.data.lotId !== existing.lotId || parsed.data.mereId !== existing.mereId
      if (especeMere && rattachementChange && !(await isAssignableAnimalLot(userId, parsed.data.lotId, especeMere, { lotConserve: true }))) return refusLotAutreEspece()
    }

    // Audit élevage 2026-06-11 — le POST crédite l'effectif du lot cible ;
    // l'édition doit suivre (avant : passer de 8 à 5 vivants ou changer de
    // lot laissait les compteurs de la création).
    const nouveauLot = parsed.data.lotId ?? null
    const nouveauVivants = parsed.data.nombreVivants
    // Le formulaire renvoie un jour seul (minuit UTC) : une naissance horodatée
    // (08:00 UTC) garde sa date si le jour civil saisi est le sien.
    const dateRetenue = parsed.data.date && jourCivilStocke(parsed.data.date) !== jourCivilStocke(existing.date)
      ? parsed.data.date
      : existing.date

    // Une mise-bas rattachée à une saillie ne se redate pas avant elle (D106),
    // et reste celle de la femelle saillie : la saillie resterait close pour une autre.
    const mereChange = (parsed.data.mereId ?? null) !== existing.mereId
    if (existing.saillieId && (dateRetenue !== existing.date || mereChange)) {
      const saillie = await prisma.saillie.findFirst({ where: { id: existing.saillieId, userId }, select: { date: true, femelleId: true, femelle: { select: { nom: true, identifiant: true } } } })
      if (saillie && mereChange && saillie.femelleId !== (parsed.data.mereId ?? null)) {
        const femelle = saillie.femelle?.nom || saillie.femelle?.identifiant || `n° ${saillie.femelleId}`
        return NextResponse.json({
          error: `Cette mise bas clôt une saillie de ${femelle} : sa mère ne peut pas changer ici. Tant que ses petits n’ont pas de fiche, supprimez cette naissance (la saillie sera rouverte) et enregistrez-la pour la bonne mère ; sinon, corrigez la mère sur la fiche de chaque petit.`,
          champ: 'mereId',
          code: 'MISE_BAS_LIEE_A_UNE_SAILLIE',
        }, { status: 409 })
      }
      const refusSaillie = saillie && dateRetenue !== existing.date ? motifMiseBasAvantSaillie(dateRetenue, saillie.date) : null
      if (refusSaillie) return NextResponse.json({ error: refusSaillie, champ: 'date' }, { status: 422 })
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM naissances_animales WHERE id = ${id} AND user_id = ${userId} FOR UPDATE`
      const courante = await tx.naissanceAnimale.findFirst({ where: { id, userId }, include: { petits: { orderBy: { numero: 'asc' } } } })
      if (versionFichePerimee(lecture.version, courante)) throw new FicheModifieeAilleurs('Naissance', courante?.version ?? null)
      // L'ancien lot et l'ancien effectif se lisent sur la ligne VERROUILLÉE :
      // pris sur `existing` (lu avant la transaction), deux corrections envoyées
      // ensemble retiraient chacune les 8 vivants d'origine et le compteur du
      // lot perdait deux fois l'écart.
      const ancienLot = courante?.lotId ?? null
      const ancienVivants = courante?.nombreVivants ?? 0
      const individualisee = courante?.petits.some((p) => p.animalId != null) ?? false
      if (individualisee && courante) {
        const cible = { mereId: parsed.data.mereId ?? null, lotId: nouveauLot, nombreNes: parsed.data.nombreNes, nombreVivants: nouveauVivants, nombreMales: parsed.data.nombreMales ?? null, nombreFemelles: parsed.data.nombreFemelles ?? null }
        const change = jourCivilStocke(dateRetenue) !== jourCivilStocke(courante.date) ||
          Object.entries(cible).some(([champ, valeur]) => valeur !== courante[champ as keyof typeof courante])
        const petitsChanges = parsed.data.petits !== undefined && detailPetitsChange(parsed.data.petits, courante.petits)
        if (change || petitsChanges) throw new NaissanceLieeError('Des fiches de petits existent déjà. Corrigez ces fiches ; les effectifs, la date et le détail de cette naissance ne peuvent plus être remplacés ici. Les notes restent modifiables.')
      }
      // Moins de petits, plus tard ou ailleurs : le lot n'en aura pas perdu plus qu'il n'en a reçu (fiche du 2027-01-02).
      const exigerSolde = ancienLot !== nouveauLot || ancienVivants !== nouveauVivants || dateRetenue !== existing.date
        ? await surveillerSolde(tx, userId, [ancienLot, nouveauLot], { champ: ancienVivants !== nouveauVivants ? 'nombreVivants' : 'date' })
        : null
      if (ancienLot !== nouveauLot || ancienVivants !== nouveauVivants) {
        await verrouillerLots(tx, userId, [ancienLot, nouveauLot].filter((l): l is number => l !== null))
        if (nouveauLot && nouveauVivants > (ancienLot === nouveauLot ? ancienVivants : 0)) await noterFichesEnTrop(tx, userId, nouveauLot)
        // Même lot : le compteur bouge de l'écart. Vidé puis rempli, il rendait les têtes déjà perdues sans date.
        if (ancienLot && ancienLot === nouveauLot) {
          const lot = await tx.lotAnimaux.findFirst({ where: { id: ancienLot, userId }, select: { quantiteActuelle: true } })
          if (lot) await tx.lotAnimaux.update({ where: { id: ancienLot }, data: { quantiteActuelle: Math.max(0, lot.quantiteActuelle + nouveauVivants - ancienVivants) } })
        } else if (ancienLot && ancienVivants > 0) {
          const lot = await tx.lotAnimaux.findFirst({
            where: { id: ancienLot, userId },
            select: { id: true, quantiteActuelle: true },
          })
          if (lot) {
            await tx.lotAnimaux.update({
              where: { id: lot.id },
              data: { quantiteActuelle: Math.max(0, lot.quantiteActuelle - ancienVivants) },
            })
          }
        }
        if (nouveauLot && nouveauLot !== ancienLot && nouveauVivants > 0) {
          await tx.lotAnimaux.updateMany({
            where: { id: nouveauLot, userId },
            data: { quantiteActuelle: { increment: nouveauVivants } },
          })
        }
      }

      await tx.naissanceAnimale.update({
        where: { id },
        data: {
          ...INCREMENT_VERSION,
          mereId: parsed.data.mereId ?? null,
          lotId: parsed.data.lotId ?? null,
          pereIdentifiant: parsed.data.pereIdentifiant ?? null,
          identifiantsProvisoires: parsed.data.identifiantsProvisoires ?? null,
          identifiantsDefinitifs: parsed.data.identifiantsDefinitifs ?? null,
          date: dateRetenue,
          nombreNes: parsed.data.nombreNes,
          nombreVivants: parsed.data.nombreVivants,
          nombreMales: parsed.data.nombreMales ?? null,
          nombreFemelles: parsed.data.nombreFemelles ?? null,
          poidsTotal: parsed.data.poidsTotal ?? null,
          notes: parsed.data.notes ?? null,
        },
      })

      await exigerSolde?.()

      // PROMPT 29 — remplacement du détail par petit si fourni (undefined = inchangé)
      if (parsed.data.petits !== undefined && !individualisee) {
        await tx.petitNaissance.deleteMany({ where: { naissanceId: id } })
        if (parsed.data.petits.length > 0) {
          await tx.petitNaissance.createMany({
            data: parsed.data.petits.map((p, i) => ({
              userId,
              naissanceId: id,
              numero: i + 1,
              sexe: p.sexe ?? null,
              boucleProvisoire: p.boucleProvisoire ?? null,
              boucleDefinitive: p.boucleDefinitive ?? null,
              modeElevage: p.modeElevage ?? null,
              poids: p.poids ?? null,
              couleur: p.couleur ?? null,
              vivant: p.vivant ?? true,
              // Le formulaire n'envoie pas les notes des petits : absentes de
              // la requête, celles du petit de même numéro sont conservées.
              notes: 'notes' in p ? p.notes ?? null : courante?.petits.find((avant) => avant.numero === i + 1)?.notes ?? null,
            })),
          })
        }
      }

      return tx.naissanceAnimale.findUnique({
        where: { id },
        include: {
          mere: { select: { id: true, nom: true, identifiant: true } },
          petits: { orderBy: { numero: 'asc' } },
        },
      })
    })
    return NextResponse.json({ data: updated })
  } catch (error) {
    if (error instanceof NaissanceLieeError) return NextResponse.json({ error: error.message }, { status: 409 })
    if (error instanceof FicheModifieeAilleurs) return error.reponse()
    if (error instanceof ErreurElevage) return NextResponse.json({ error: error.message, code: error.code, ...(error.details as object | undefined) }, { status: error.status })
    console.error('PATCH /api/elevage/naissances error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la mise à jour', details: "Erreur interne du serveur" },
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
    if (!id) return NextResponse.json({ error: 'ID manquant' }, { status: 400 })

    const existing = await prisma.naissanceAnimale.findFirst({
      where: { id: parseInt(id), userId: session.user.id },
      include: { mere: { select: { lotId: true } } },
    })
    if (!existing) return NextResponse.json({ error: 'Naissance non trouvée' }, { status: 404 })

    // Bug cmp8rub7p — décrémenter l'effectif du lot crédité à la création
    // (POST). Le seuil min 0 évite les compteurs négatifs si l'utilisateur
    // a ajusté manuellement entre temps.
    // Seul un lot explicitement choisi a été crédité : une naissance laissée
    // sans lot ne doit jamais modifier l'effectif du lot courant de la mère.
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM naissances_animales WHERE id = ${existing.id} AND user_id = ${session.user.id} FOR UPDATE`
      if (await tx.petitNaissance.count({ where: { naissanceId: existing.id, animalId: { not: null } } })) {
        throw new NaissanceLieeError('Cette naissance a créé des fiches de petits. Conservez-la pour préserver leur origine et l’effectif du lot.')
      }
      // Le lot et le nombre se lisent sur la ligne verrouillée : une correction a pu passer juste avant.
      const courante = await tx.naissanceAnimale.findFirst({ where: { id: existing.id, userId: session.user.id }, select: { lotId: true, nombreVivants: true, version: true } })
      if (!courante) throw new NaissanceLieeError('Cette naissance est déjà supprimée. Rechargez la liste.')
      exigerFicheVue(request, courante, 'Cette naissance')
      const exigerSolde = await surveillerSolde(tx, session.user.id, [courante.lotId])
      if (courante.lotId && courante.nombreVivants > 0) {
        await verrouillerLots(tx, session.user.id, [courante.lotId])
        const lot = await tx.lotAnimaux.findFirst({
          where: { id: courante.lotId, userId: session.user.id },
          select: { id: true, quantiteActuelle: true },
        })
        if (lot) {
          const next = Math.max(0, lot.quantiteActuelle - courante.nombreVivants)
          await tx.lotAnimaux.update({
            where: { id: lot.id },
            data: { quantiteActuelle: next },
          })
        }
      }
      await tx.naissanceAnimale.delete({ where: { id: parseInt(id) } })
      await exigerSolde()
      // Revue Codex ELEV-04 (2026-11-12) : le POST avait passé la saillie en
      // « Mise-bas réalisée ». Sans sa naissance, elle sortait des gestantes et
      // des alertes de mise-bas, et faussait les indicateurs ; le PATCH des
      // saillies refuse d'ailleurs ce statut sans mise-bas enregistrée. Elle
      // reprend le statut qu'aurait sa création : gestante si un diagnostic l'a
      // confirmée, en attente sinon. Un statut changé depuis reste tel quel.
      if (existing.saillieId) {
        const saillie = await tx.saillie.findFirst({
          where: { id: existing.saillieId, userId: session.user.id },
          select: { confirmationGestation: true },
        })
        if (saillie) {
          await tx.saillie.updateMany({
            where: { id: existing.saillieId, userId: session.user.id, statut: 'Mise-bas réalisée' },
            data: { statut: saillie.confirmationGestation ? 'Gestante' : 'En attente' },
          })
        }
      }
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    if (error instanceof NaissanceLieeError) return NextResponse.json({ error: error.message }, { status: 409 })
    if (error instanceof FicheChangee) return error.reponse()
    if (error instanceof ErreurElevage) return NextResponse.json({ error: error.message, code: error.code, ...(error.details as object | undefined) }, { status: error.status })
    console.error('DELETE /api/elevage/naissances error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la suppression', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}
