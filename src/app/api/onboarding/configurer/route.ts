/**
 * POST /api/onboarding/configurer — écritures du parcours de première connexion.
 *
 * Refonte 2026-08-17. Une seule route, un payload par étape, chaque étape
 * IDEMPOTENTE : le wizard persiste sa progression et se reprend après un
 * abandon (invariant du 2026-08-06), donc rejouer une étape ne doit jamais
 * dupliquer une parcelle, une planche, un arbre ou un lot.
 *
 *   { etape: "exploitation", nomExploitation?, commune?, zoneClimat? }
 *      → Exploitation minimale (codePostal/ville), parcelle géolocalisée à la
 *        commune (créée, ou RECALÉE si le compte n'a que le décor Paris
 *        ou la parcelle posée par un premier passage de cette étape),
 *        surcharge éventuelle de la zone climatique.
 *   { etape: "production", planche?, arbre?, cheptel? }
 *      → crée réellement ce que l'ancien wizard collectait puis jetait.
 *   { etape: "exemple", avecExemple }
 *      → décor de démonstration ANCRÉ sur la parcelle de l'utilisateur et
 *        borné à ses modules actifs — plus jamais Paris 4ᵉ d'office.
 */

import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import type { Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { requireAuthApi } from '@/lib/auth-utils'
import { refusSiLectureSeule } from '@/lib/exploitation/garde-session'
import { ZONES_CLIMAT, type ZoneClimat } from '@/lib/terroir'
import { estCentroidExemple } from '@/lib/localisation-exemple'
import { normaliserLibelle } from '@/lib/libelle-libre'
import { sanitizeModulesActifs } from '@/lib/modules'
import { visibiliteReferentiel } from '@/lib/referentiel-communaute'
import {
  CHEPTEL_ONBOARDING,
  coordonneesValides,
  parcelleCarreeAutour,
  TYPES_SOL_ONBOARDING,
} from '@/lib/onboarding-config'

const communeSchema = z.object({
  nom: z.string().min(1).max(200),
  codePostal: z.string().max(10).optional().nullable(),
  lat: z.number(),
  lng: z.number(),
})

const exploitationSchema = z.object({
  etape: z.literal('exploitation'),
  nomExploitation: z.string().max(200).optional().nullable(),
  commune: communeSchema.optional().nullable(),
  zoneClimat: z.enum(ZONES_CLIMAT).optional().nullable(),
})

const productionSchema = z.object({
  etape: z.literal('production'),
  planche: z
    .object({
      nom: z.string().min(1).max(100),
      longueur: z.number().positive().max(1000).optional().nullable(),
      largeur: z.number().positive().max(100).optional().nullable(),
      typeSol: z.enum(TYPES_SOL_ONBOARDING).optional().nullable(),
    })
    .optional()
    .nullable(),
  arbre: z
    .object({
      espece: z.string().min(1).max(120),
      nom: z.string().max(120).optional().nullable(),
    })
    .optional()
    .nullable(),
  cheptel: z
    .array(
      z.object({
        especeAnimaleId: z.string().min(1),
        effectif: z.number().int().min(1).max(100_000),
      }),
    )
    .max(CHEPTEL_ONBOARDING.length)
    .optional()
    .nullable(),
})

const exempleSchema = z.object({
  etape: z.literal('exemple'),
  avecExemple: z.boolean(),
})

const payloadSchema = z.discriminatedUnion('etape', [
  exploitationSchema,
  productionSchema,
  exempleSchema,
])

export async function POST(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const refus = refusSiLectureSeule(session)
  if (refus) return refus
  const userId = session!.user.id

  try {
    const parsed = payloadSchema.safeParse(await request.json())
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Données invalides', details: parsed.error.flatten() },
        { status: 400 },
      )
    }
    const d = parsed.data

    if (d.etape === 'exploitation') {
      return NextResponse.json(await etapeExploitation(userId, d))
    }
    if (d.etape === 'production') {
      return NextResponse.json(await etapeProduction(userId, d))
    }
    return NextResponse.json(await etapeExemple(userId, d.avecExemple))
  } catch (err) {
    if (err instanceof RefusConfiguration) {
      return NextResponse.json({ error: err.message, champ: err.champ }, { status: 409 })
    }
    console.error('POST /api/onboarding/configurer error:', err)
    return NextResponse.json({ error: 'Erreur interne du serveur' }, { status: 500 })
  }
}

// ---------------------------------------------------------------------------
// Étape « exploitation » : nom, commune, zone climatique
// ---------------------------------------------------------------------------

const DEBUT_NOTES_APPROXIMATIVES = 'Position approximative : '

/** Parcelle encore exactement au carré posé au centre de la commune. */
function estCarreDuParcours(p: { geometry: string; notes: string | null; centroidLat: number | null; centroidLng: number | null }): boolean {
  if (p.centroidLat == null || p.centroidLng == null || !p.notes?.startsWith(DEBUT_NOTES_APPROXIMATIVES)) return false
  return p.geometry === parcelleCarreeAutour(p.centroidLat, p.centroidLng).geometry
}

async function etapeExploitation(
  userId: string,
  d: z.infer<typeof exploitationSchema>,
) {
  const nom = normaliserLibelle(d.nomExploitation) ?? null
  const commune = d.commune ?? null

  const resultat = {
    parcelle: null as null | { id: string; nom: string; action: 'creee' | 'recalee' | 'existante' },
    zoneClimat: null as ZoneClimat | null,
  }

  await prisma.$transaction(async (tx) => {
    // 1. Exploitation minimale : le siège porte le code postal, dont dérive la
    // zone climatique (terroirDeUser). Ne jamais écraser une saisie existante.
    const existante = await tx.exploitation.findUnique({ where: { userId } })
    if (!existante) {
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: { name: true, email: true },
      })
      await tx.exploitation.create({
        data: {
          userId,
          raisonSociale: nom || user?.name || 'Mon exploitation',
          formeJuridique: 'EI',
          regimeFiscal: 'micro-BA',
          regimeTva: 'franchise-293b',
          adresseSiege: '',
          codePostal: commune?.codePostal ?? '',
          ville: commune?.nom ?? '',
          emailContact: user?.email ?? '',
        },
      })
    } else {
      // Fiche encore telle que le parcours l'a créée (ni adresse, ni identifiant) :
      // revenir corriger le nom ou la commune la met à jour. L'écran annonçait
      // la nouvelle commune alors que la zone climatique restait sur l'ancienne.
      const ficheDuParcours = existante.adresseSiege === '' && !existante.siret && !existante.identifiantLegal
      const data: Record<string, string> = {}
      if (nom && (ficheDuParcours || !existante.raisonSociale?.trim())) data.raisonSociale = nom
      if (commune && ficheDuParcours) {
        data.codePostal = commune.codePostal ?? ''
        data.ville = commune.nom
      } else {
        if (commune?.codePostal && !existante.codePostal?.trim()) data.codePostal = commune.codePostal
        if (commune?.nom && !existante.ville?.trim()) data.ville = commune.nom
      }
      if (Object.keys(data).length > 0) {
        await tx.exploitation.update({ where: { userId }, data })
      }
    }

    // 2. Parcelle géolocalisée — l'ancrage de la météo, de l'irrigation, des
    // éphémérides et de Hub'Eau. Créée au centre de la commune, à affiner sur
    // la carte. Si le compte ne possède QUE le décor Paris (comptes d'avant la
    // refonte qui repassent ici), on le recale au lieu d'en créer une seconde.
    if (commune && coordonneesValides(commune.lat, commune.lng)) {
      const carre = parcelleCarreeAutour(commune.lat, commune.lng)
      const notes = `${DEBUT_NOTES_APPROXIMATIVES}centre de ${commune.nom}. Affinez le contour depuis la carte.`
      const parcelles = await tx.parcelleGeo.findMany({
        where: { userId },
        select: { id: true, nom: true, geometry: true, notes: true, centroidLat: true, centroidLng: true },
      })
      const decorParis = parcelles.find((p) => estCentroidExemple(p.centroidLat, p.centroidLng))
      // Seule parcelle du compte, encore au carré posé par ce parcours : elle
      // suit la commune corrigée. Un contour repris sur la carte ne bouge pas.
      const poseeParLeParcours = parcelles.length === 1 && estCarreDuParcours(parcelles[0]) ? parcelles[0] : null

      if (parcelles.length === 0) {
        const creee = await tx.parcelleGeo.create({
          data: {
            userId,
            nom: nom || 'Mon exploitation',
            geometry: carre.geometry,
            centroidLat: carre.centroidLat,
            centroidLng: carre.centroidLng,
            surface: carre.surfaceHa,
            commune: commune.nom,
            usage: 'culture',
            couleur: '#4ade80',
            notes,
          },
        })
        resultat.parcelle = { id: creee.id, nom: creee.nom, action: 'creee' }
      } else if (decorParis) {
        await tx.parcelleGeo.update({
          where: { id: decorParis.id },
          data: {
            geometry: carre.geometry,
            centroidLat: carre.centroidLat,
            centroidLng: carre.centroidLng,
            // La surface suit le nouveau contour, comme à la création.
            surface: carre.surfaceHa,
            commune: commune.nom,
            notes,
          },
        })
        resultat.parcelle = { id: decorParis.id, nom: decorParis.nom, action: 'recalee' }
      } else if (poseeParLeParcours) {
        // Un nom de parcelle choisi par l'utilisateur reste ; celui repris de l'exploitation suit.
        const nomRepris = poseeParLeParcours.nom === 'Mon exploitation' || poseeParLeParcours.nom === existante?.raisonSociale
        const nomParcelle = nom && nomRepris ? nom : poseeParLeParcours.nom
        await tx.parcelleGeo.update({
          where: { id: poseeParLeParcours.id },
          data: {
            nom: nomParcelle,
            geometry: carre.geometry,
            centroidLat: carre.centroidLat,
            centroidLng: carre.centroidLng,
            commune: commune.nom,
            notes,
          },
        })
        resultat.parcelle = { id: poseeParLeParcours.id, nom: nomParcelle, action: 'recalee' }
      } else {
        // Des parcelles réelles existent déjà : on ne touche à rien.
        resultat.parcelle = { id: parcelles[0].id, nom: parcelles[0].nom, action: 'existante' }
      }
    }

    // 3. Surcharge explicite de la zone climatique. En son absence, la
    // dérivation automatique (code postal, puis centroïde) fait foi.
    if (d.zoneClimat) {
      await tx.user.update({ where: { id: userId }, data: { zoneClimat: d.zoneClimat } })
      resultat.zoneClimat = d.zoneClimat
    }
  })

  return resultat
}

// ---------------------------------------------------------------------------
// Étape « production » : planche / arbre / cheptel réellement créés
// ---------------------------------------------------------------------------

/** Refus dit à l'utilisateur, avec le champ en cause ; rien n'a été écrit. */
class RefusConfiguration extends Error {
  constructor(message: string, readonly champ: string) {
    super(message)
  }
}

/**
 * Tout ou rien (FB-3XVMZ7) : un cheptel refusé laissait derrière lui la planche
 * et l'arbre de la même saisie. Le verrou sérialise deux envois rapprochés, qui
 * passeraient sinon ensemble les gardes « aucun encore créé ».
 */
function etapeProduction(userId: string, d: z.infer<typeof productionSchema>) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`gleba:onboarding-production:${userId}`}))`
    return creerProduction(tx, userId, d)
  })
}

/** Espèces cochées, après avoir vérifié que cette installation les connaît. */
async function especesDuCheptel(
  tx: Prisma.TransactionClient,
  userId: string,
  cheptel: z.infer<typeof productionSchema>['cheptel'],
) {
  // Hors catalogue express : ignoré, pas d'erreur.
  const demandes = (cheptel ?? []).flatMap((entree) => {
    const catalogue = CHEPTEL_ONBOARDING.find((c) => c.especeAnimaleId === entree.especeAnimaleId)
    return catalogue ? [{ ...catalogue, effectif: entree.effectif }] : []
  })
  if (demandes.length === 0) return []
  const connues = await tx.especeAnimale.findMany({
    where: { AND: [{ id: { in: demandes.map((c) => c.especeAnimaleId) } }, visibiliteReferentiel(userId)] },
    select: { id: true },
  })
  const absentes = demandes.filter((c) => !connues.some((e) => e.id === c.especeAnimaleId))
  if (absentes.length > 0) {
    const noms = absentes.map((c) => `« ${c.libelle} »`).join(', ')
    throw new RefusConfiguration(
      `${noms} : ${absentes.length > 1 ? 'espèces absentes' : 'espèce absente'} du catalogue de cette installation. Décochez ${absentes.length > 1 ? 'ces animaux' : 'cet animal'} pour continuer, puis ajoutez-${absentes.length > 1 ? 'les' : 'le'} depuis Élevage, onglet Animaux. Rien n'a été enregistré.`,
      'cheptel',
    )
  }
  return demandes
}

async function creerProduction(tx: Prisma.TransactionClient, userId: string, d: z.infer<typeof productionSchema>) {
  const resultat = {
    planche: null as null | { id: string; nom: string },
    arbre: null as null | { id: number; nom: string },
    lots: [] as { id: number; nom: string; effectif: number }[],
  }

  // Avant toute écriture : le refus dit quelle espèce manque.
  const cheptel = await especesDuCheptel(tx, userId, d.cheptel)

  // Parcelle d'ancrage (créée à l'étape exploitation, s'il y en a une).
  const parcelle = await tx.parcelleGeo.findFirst({
    where: { userId },
    orderBy: { id: 'asc' },
    select: { id: true },
  })

  // Planche — seulement si le compte n'en a encore aucune (garde de reprise).
  if (d.planche) {
    const nomPlanche = normaliserLibelle(d.planche.nom)
    const dejaUnePlanche = await tx.planche.count({ where: { userId } })
    if (nomPlanche && dejaUnePlanche === 0) {
      const longueur = d.planche.longueur ?? null
      const largeur = d.planche.largeur ?? null
      const creee = await tx.planche.create({
        data: {
          userId,
          nom: nomPlanche,
          longueur,
          largeur,
          surface: longueur && largeur ? Math.round(longueur * largeur * 100) / 100 : null,
          typeSol: d.planche.typeSol ?? null,
          parcelleGeoId: parcelle?.id ?? null,
        },
      })
      resultat.planche = { id: creee.id, nom: creee.nom }
    }
  }

  // Arbre — l'ancien wizard collectait l'espèce puis la jetait.
  if (d.arbre) {
    const espece = normaliserLibelle(d.arbre.espece)
    const dejaUnArbre = await tx.arbre.count({ where: { userId } })
    if (espece && dejaUnArbre === 0) {
      // Rattacher au référentiel officiel quand l'espèce y figure (id = nom).
      const officielle = await tx.espece.findFirst({
        where: { id: espece, userId: null },
        select: { id: true },
      })
      const creee = await tx.arbre.create({
        data: {
          userId,
          nom: normaliserLibelle(d.arbre.nom) || espece,
          type: 'fruitier',
          espece,
          especeId: officielle?.id ?? null,
          parcelleGeoId: parcelle?.id ?? null,
          // Position sur le plan 2D : origine par défaut, comme POST /api/arbres.
          posX: 0,
          posY: 0,
          // Sans date de plantation on ne présume rien : jamais « productif »
          // à l'aveugle (invariant du 2026-08-12, le défaut Prisma étant true).
          productif: false,
        },
      })
      resultat.arbre = { id: creee.id, nom: creee.nom }
    }
  }

  // Cheptel — un lot par espèce cochée, avec effectif. Garde par espèce.
  for (const { especeAnimaleId, libelle, effectif } of cheptel) {
    const dejaUnLot = await tx.lotAnimaux.count({ where: { userId, especeAnimaleId } })
    if (dejaUnLot > 0) continue
    const lot = await tx.lotAnimaux.create({
      data: {
        userId,
        especeAnimaleId,
        nom: libelle,
        quantiteInitiale: effectif,
        quantiteActuelle: effectif,
        statut: 'actif',
        dateArrivee: new Date(),
        notes: `Créé à la configuration initiale (${libelle}). Affinez la race depuis la fiche du lot.`,
      },
    })
    resultat.lots.push({ id: lot.id, nom: lot.nom ?? libelle, effectif })
  }

  return resultat
}

// ---------------------------------------------------------------------------
// Étape « exemple » : décor de démonstration, sur choix explicite
// ---------------------------------------------------------------------------

async function etapeExemple(userId: string, avecExemple: boolean) {
  if (!avecExemple) return { exemple: 'refuse' as const }

  const [prefModules, nbCultures, nbArbres, parcelle] = await Promise.all([
    prisma.userPreference.findUnique({
      where: { userId_key: { userId, key: 'modulesActifs' } },
    }),
    prisma.culture.count({ where: { userId } }),
    prisma.arbre.count({ where: { userId } }),
    prisma.parcelleGeo.findFirst({
      where: { userId },
      orderBy: { id: 'asc' },
      select: { id: true },
    }),
  ])

  let modules: ReturnType<typeof sanitizeModulesActifs>
  try {
    modules = sanitizeModulesActifs(prefModules ? JSON.parse(prefModules.value) : null)
  } catch {
    modules = sanitizeModulesActifs(null)
  }

  // Gardes de reprise : le décor maraîchage ne se rejoue pas sur un compte qui
  // a déjà des cultures, ni le décor verger sur un compte qui a déjà un arbre
  // (y compris celui saisi à l'étape production).
  const avecMaraichage = modules.includes('maraichage') && nbCultures === 0
  const avecVerger = modules.includes('verger') && nbArbres === 0
  if (!avecMaraichage && !avecVerger) {
    return { exemple: 'sans_objet' as const }
  }

  const { createSampleDataForUser } = await import('@/lib/user-sample-data')
  await createSampleDataForUser(userId, {
    parcelleGeoId: parcelle?.id ?? null,
    avecMaraichage,
    avecVerger,
  })
  return { exemple: 'cree' as const, avecMaraichage, avecVerger }
}
