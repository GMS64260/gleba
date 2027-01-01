/**
 * API Fertilisants
 * GET/POST/PATCH/DELETE /api/stocks/fertilisants
 *
 * Chaque ferme tient ses propres fiches (« mon compost », le sac de la
 * coopérative) et lit celles du catalogue Gleba (`userId` nul), que seule
 * l'équipe Gleba modifie. La fiche d'une autre ferme répond comme une fiche
 * inexistante (404), jamais 403.
 *
 * Teneurs N, P2O5 et K2O en % du produit brut, comme sur une étiquette ; une
 * teneur absente est inconnue, pas nulle. Les kilos d'un apport se calculent à
 * chaque lecture d'après la fiche : corriger une teneur corrige aussi les
 * apports déjà notés avec elle.
 */
import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'

import { creationRejouable } from '@/lib/api/creation-rejouable'
import { CODE_FICHE_CHANGEE } from '@/lib/api/etat-vu'
import { requireAuthApi } from '@/lib/auth-utils'
import { listerFertilisants } from '@/lib/fertilisation/catalogue'
import { whereFertilisantAccessible } from '@/lib/fertilisation/fertilisant-accessible'
import { nomEtCleReferentiel } from '@/lib/normalize'
import prisma from '@/lib/prisma'
import { champsReellementEnvoyes } from '@/lib/validations/champs-envoyes'
import {
  createFertilisantSchema,
  MESSAGE_TENEURS_AU_DELA_DE_100,
  teneursCoherentes,
  updateFertilisantSchema,
  valeursLuesSchema,
} from '@/lib/validations/fertilisant'

const FICHE_INACCESSIBLE = "Ce fertilisant n'existe pas ou n'est plus disponible."
const FICHE_DU_CATALOGUE = "Cette fiche du catalogue Gleba est commune à toutes les fermes : seule l'équipe Gleba la modifie. Ajoutez ce fertilisant aux vôtres pour l'adapter."

/** Ce que la route rend d'une fiche : ni propriétaire ni clé de comparaison, mais `personnel`. */
const CHAMPS_RENDUS = {
  id: true, nom: true, type: true, n: true, p: true, k: true, densite: true,
  nDisponiblePct: true, description: true, actif: true, userId: true,
} as const

function presenter<T extends { userId: string | null }>(fiche: T, userId: string) {
  const { userId: proprietaire, ...visible } = fiche
  return { ...visible, personnel: proprietaire === userId }
}

/** Premier message lisible d'un refus de validation, et le champ qu'il vise. */
function refusValidation(erreur: { issues: { message: string; path: PropertyKey[] }[]; flatten: () => unknown }) {
  const [premier] = erreur.issues
  return NextResponse.json(
    { error: premier?.message ?? 'Données invalides', champ: typeof premier?.path[0] === 'string' ? premier.path[0] : undefined, details: erreur.flatten() },
    { status: 400 },
  )
}

/** Une autre fiche du même carnet (celui de la ferme, ou le catalogue Gleba) porte-t-elle ce nom ? */
function homonyme(proprietaire: string | null, nomNormalise: string, sauf?: string) {
  return prisma.fertilisant.findFirst({
    // Le catalogue garde ses doublons historiques, désactivés : seul un homonyme encore proposé y bloque.
    where: { userId: proprietaire, nomNormalise, ...(proprietaire === null ? { actif: true } : {}), ...(sauf ? { NOT: { id: sauf } } : {}) },
    select: { id: true, nom: true, actif: true },
  })
}

function refusHomonyme(proprietaire: string | null, fiche: { id: string; nom: string; actif: boolean } | null) {
  const nom = fiche ? `« ${fiche.nom} »` : 'de ce nom'
  const ou = proprietaire ? `Vous avez déjà un fertilisant ${nom}` : `Le catalogue Gleba a déjà un fertilisant ${nom}`
  return NextResponse.json(
    { error: fiche && !fiche.actif ? `${ou}, retiré des listes : remettez-le depuis la page « Mes fertilisants », case « Afficher les fiches retirées ».` : `${ou}.`, champ: 'nom', conflit: fiche?.id },
    { status: 409 },
  )
}

/** Un champ que la demande change a été corrigé ailleurs : la fiche du moment est rendue, l'écran la reprend. */
function refusFicheChangee(actuelle: NonNullable<Awaited<ReturnType<typeof ficheVisee>>>, userId: string) {
  const fiche = Object.fromEntries(Object.keys(CHAMPS_RENDUS).map((champ) => [champ, actuelle[champ as keyof typeof CHAMPS_RENDUS]])) as Omit<typeof actuelle, 'nomNormalise'>
  return NextResponse.json(
    { error: 'Cette fiche a été modifiée ailleurs depuis son ouverture : rien n’a été enregistré. Relisez-la avant de la corriger.', code: CODE_FICHE_CHANGEE, data: presenter(fiche, userId) },
    { status: 409 },
  )
}

/** Deux créations simultanées du même nom : l'index unique de la base tranche. */
const estDoublon = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002'

/** Fiche visée par une écriture, si le compte la voit. */
function ficheVisee(userId: string, id: string) {
  return prisma.fertilisant.findFirst({
    where: { id, ...whereFertilisantAccessible(userId) },
    select: { ...CHAMPS_RENDUS, nomNormalise: true },
  })
}

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    // `inactifs=1` : l'écran des fertilisants montre aussi les fiches retirées des listes.
    const inactifs = new URL(request.url).searchParams.get('inactifs') === '1'
    const data = await listerFertilisants(prisma, session.user.id, { inactifs, admin: session.user.role === 'ADMIN' })
    return NextResponse.json({ data })
  } catch (erreur) {
    console.error('GET /api/stocks/fertilisants error:', erreur)
    return NextResponse.json({ error: 'Erreur lors de la lecture des fertilisants' }, { status: 500 })
  }
}

export const POST = creationRejouable(creer)

async function creer(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  const userId = session.user.id
  let proprietaire: string | null = userId
  try {
    const body = await request.json()
    const parsed = createFertilisantSchema.safeParse(body)
    if (!parsed.success) return refusValidation(parsed.error)
    const data = parsed.data

    // `partage` : fiche du catalogue Gleba, montrée à toutes les fermes. Jamais
    // par défaut, même pour un administrateur, qui tient aussi sa propre ferme.
    if (body?.partage === true) {
      if (session.user.role !== 'ADMIN') return NextResponse.json({ error: "Seule l'équipe Gleba ajoute une fiche au catalogue." }, { status: 403 })
      proprietaire = null
    }

    const { nom, nomNormalise } = nomEtCleReferentiel(data.nom)
    if (!nomNormalise) return NextResponse.json({ error: 'Nom requis', champ: 'nom' }, { status: 400 })
    const existante = await homonyme(proprietaire, nomNormalise)
    if (existante) return refusHomonyme(proprietaire, existante)

    const fiche = await prisma.fertilisant.create({
      data: {
        nom,
        nomNormalise,
        userId: proprietaire,
        type: data.type ?? null,
        n: data.n ?? null,
        p: data.p ?? null,
        k: data.k ?? null,
        densite: data.densite ?? null,
        nDisponiblePct: data.nDisponiblePct ?? null,
        description: data.description ?? null,
      },
      select: CHAMPS_RENDUS,
    })
    return NextResponse.json({ data: presenter(fiche, userId) }, { status: 201 })
  } catch (erreur) {
    if (estDoublon(erreur)) return refusHomonyme(proprietaire, null)
    console.error('POST /api/stocks/fertilisants error:', erreur)
    return NextResponse.json({ error: 'Erreur lors de la création du fertilisant' }, { status: 500 })
  }
}

export async function PATCH(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  const userId = session.user.id
  let proprietaire: string | null = userId
  let visee = ''
  try {
    const body = await request.json()
    const parsed = updateFertilisantSchema.safeParse(body)
    if (!parsed.success) return refusValidation(parsed.error)
    // Un champ absent ne change pas ; un champ envoyé vide redevient inconnu.
    const { id, ...envoyes } = champsReellementEnvoyes(parsed.data, body)

    visee = id
    const lecture = valeursLuesSchema.safeParse(body?.lues ?? {})
    if (!lecture.success) return NextResponse.json({ error: 'Valeurs lues illisibles. Rechargez la page, puis recommencez.' }, { status: 400 })
    const lues = lecture.data

    const existante = await ficheVisee(userId, id)
    if (!existante) return NextResponse.json({ error: FICHE_INACCESSIBLE }, { status: 404 })
    if (existante.userId === null && session.user.role !== 'ADMIN') return NextResponse.json({ error: FICHE_DU_CATALOGUE }, { status: 403 })
    proprietaire = existante.userId
    // Une fiche restée ouverte au bureau ramenait l'azote à 4 % après sa correction à 8 % au téléphone, et les
    // bilans des apports passés avec (fiche du 2027-01-01). Un champ qui vaut déjà ce qu'on envoie n'est pas un
    // conflit : réponse perdue puis renvoyée, ou même correction faite sur deux appareils.
    const champsLus = Object.keys(lues) as Array<keyof typeof lues>
    const valeur = (v: string | number | null | undefined) => (v === '' ? null : v ?? null)
    if (champsLus.some((champ) => valeur(existante[champ]) !== valeur(lues[champ]) && valeur(existante[champ]) !== valeur(envoyes[champ]))) return refusFicheChangee(existante, userId)

    // Le nom n'est pas la clé : une fiche se renomme sans perdre ses apports,
    // qui gardent le nom noté le jour de la saisie.
    let renommage: { nom: string; nomNormalise: string } | null = null
    if (envoyes.nom !== undefined && envoyes.nom !== existante.nom) {
      renommage = nomEtCleReferentiel(envoyes.nom)
      if (!renommage.nomNormalise) return NextResponse.json({ error: 'Nom requis', champ: 'nom' }, { status: 400 })
      const autre = await homonyme(proprietaire, renommage.nomNormalise, id)
      if (autre) return refusHomonyme(proprietaire, autre)
    }

    // Remettre une fiche du catalogue dans les listes à côté d'une autre du même nom rendrait ce nom
    // ambigu : il ne serait plus proposé à une saisie. Les doublons historiques restent donc retirés.
    if (envoyes.actif === true && proprietaire === null && !renommage) {
      const autre = await homonyme(null, existante.nomNormalise, id)
      if (autre) return refusHomonyme(null, autre)
    }

    const teneurs = {
      n: envoyes.n !== undefined ? envoyes.n : existante.n,
      p: envoyes.p !== undefined ? envoyes.p : existante.p,
      k: envoyes.k !== undefined ? envoyes.k : existante.k,
    }
    if (!teneursCoherentes(teneurs)) return NextResponse.json({ error: MESSAGE_TENEURS_AU_DELA_DE_100, champ: 'n' }, { status: 400 })

    const fiche = await prisma.fertilisant.update({
      // Ce qui vient d'être contrôlé (valeurs lues, somme des trois teneurs) est dans la condition : une correction
      // arrivée entre la lecture ci-dessus et cette écriture l'arrête aussi.
      where: {
        id,
        ...Object.fromEntries(champsLus.map((champ) => [champ, existante[champ]])),
        ...(envoyes.n !== undefined || envoyes.p !== undefined || envoyes.k !== undefined ? { n: existante.n, p: existante.p, k: existante.k } : {}),
      },
      data: {
        ...(renommage ?? {}),
        ...(envoyes.type !== undefined && { type: envoyes.type }),
        ...(envoyes.n !== undefined && { n: envoyes.n }),
        ...(envoyes.p !== undefined && { p: envoyes.p }),
        ...(envoyes.k !== undefined && { k: envoyes.k }),
        ...(envoyes.densite !== undefined && { densite: envoyes.densite }),
        ...(envoyes.nDisponiblePct !== undefined && { nDisponiblePct: envoyes.nDisponiblePct }),
        ...(envoyes.description !== undefined && { description: envoyes.description }),
        ...(envoyes.actif !== undefined && { actif: envoyes.actif }),
      },
      select: CHAMPS_RENDUS,
    })
    return NextResponse.json({ data: presenter(fiche, userId) })
  } catch (erreur) {
    if (estDoublon(erreur)) return refusHomonyme(proprietaire, null)
    if (erreur instanceof Prisma.PrismaClientKnownRequestError && erreur.code === 'P2025') {
      const actuelle = await ficheVisee(userId, visee)
      return actuelle ? refusFicheChangee(actuelle, userId) : NextResponse.json({ error: FICHE_INACCESSIBLE }, { status: 404 })
    }
    console.error('PATCH /api/stocks/fertilisants error:', erreur)
    return NextResponse.json({ error: 'Erreur lors de la modification du fertilisant' }, { status: 500 })
  }
}

/**
 * Retire une fiche. Citée par une fertilisation (journal ou import) ou tenue en
 * stock, elle sort des listes de choix et garde ses apports, qui restent
 * comptés ; sinon elle est effacée. `supprime` dit ce qui a été fait.
 *
 * Une fiche du catalogue Gleba n'est jamais effacée : le jeu de départ, rejoué
 * à chaque démarrage, la recréerait. Elle est retirée des listes de toutes les
 * fermes, et l'équipe peut l'y remettre.
 */
export async function DELETE(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const id = new URL(request.url).searchParams.get('id')
    if (!id) return NextResponse.json({ error: 'Fiche requise' }, { status: 400 })

    const existante = await ficheVisee(session.user.id, id)
    if (!existante) return NextResponse.json({ error: FICHE_INACCESSIBLE }, { status: 404 })
    if (existante.userId === null && session.user.role !== 'ADMIN') return NextResponse.json({ error: FICHE_DU_CATALOGUE }, { status: 403 })

    const supprime = await prisma.$transaction(async (tx) => {
      if (existante.userId !== null) {
        const { count } = await tx.fertilisant.deleteMany({
          where: { id, fertilisations: { none: {} }, interventions: { none: {} }, userStocks: { none: { stock: { gt: 0 } } } },
        })
        if (count > 0) return true
      }
      await tx.fertilisant.update({ where: { id }, data: { actif: false } })
      return false
    })
    return NextResponse.json({ success: true, supprime })
  } catch (erreur) {
    console.error('DELETE /api/stocks/fertilisants error:', erreur)
    return NextResponse.json({ error: 'Erreur lors du retrait du fertilisant' }, { status: 500 })
  }
}
