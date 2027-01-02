/**
 * API Import des données
 * POST /api/import
 * Importe les données pour l'utilisateur connecté
 */

// Un import qui met à jour une fiche fait avancer sa version (formulaire ouvert prévenu).
import { refusNombresImportes } from '@/lib/import/nombres-importes'
import { INCREMENT_VERSION } from '@/lib/api/version-fiche'
import { surfaceRetenue } from '@/lib/planches/surface'
import { typeAssociationImporte, desactivationAssociationImportee } from "@/lib/validations/association"
import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { nomItpDepuisSaisie } from '@/lib/itp-nom'
import { requireAuthApi } from '@/lib/auth-utils'
import { nomEtCleReferentiel, normalizeVarieteName } from '@/lib/normalize'
import { invalidateKpi } from '@/lib/kpi'
import { irrigationCache } from '@/lib/irrigation-cache'
import { rendementEffectif } from '@/lib/recolte/rendement-effectif'
import { uniteQuantiteRecolte, type UniteQuantite } from '@/lib/recolte/projection'
import { lireUnitePrixGraine } from '@/lib/semences/cout-semis'
import { enregistrerStockVariete } from '@/lib/stocks/stock-variete'
import { MESSAGES_REFUS_DEMO, refusSiCompteDemo } from '@/lib/demo-garde'
import { refusSiPasProprietaire } from '@/lib/exploitation/garde-session'
import { visibiliteReferentiel, whereReferentielCible } from '@/lib/referentiel-communaute'
import { aucunEcart, compter, contenuDuFichier, pointsASavoir, refusFichierPartiel } from '@/lib/import/listes-partielles'
import { champsDuFichier, dejaIdentique, dejaPresentes, lieuDesigne, referencesCitees } from '@/lib/import/lignes-partielles'
import { verrouillerStockCommercial } from '@/lib/stocks/verrou-commercial'
import { verifierSuiviIndividuel } from '@/lib/verger/suivi-individuel'
import { ErreurVerger } from '@/lib/verger/erreur'
import { productifParDefaut } from '@/lib/tree-care-calendar'
import { messageErreurCoordonnees } from '@/lib/geolocation'
import { STATUTS_BIO } from '@/lib/statut-bio'
import { statutRecolteEnum } from '@/lib/validations/recolte'
import { achatsArbresImportes } from '@/lib/import/achats-arbres.server'
import { ecarterValeursRefusees, lireOriginesArbres } from '@/lib/import/origine-arbre.server'
import type { Prisma } from '@prisma/client'
import { DOUBLONS_DU_CATALOGUE } from '@/lib/fertilisation/catalogue'
import { whereFertilisantAccessible } from '@/lib/fertilisation/fertilisant-accessible'
import { champsFicheRelue } from '@/lib/validations/fertilisant'
import { refusCorpsCoupe } from '@/lib/api/corps-coupe'
import { exerciceClosDans, refusExerciceClos } from '@/lib/comptabilite/exercice-clos'

interface ImportData {
  version?: string
  exportDate?: string
  familles?: Array<{
    id: string
    nomFr?: string | null
    intervalle?: number | null
    couleur?: string | null
    description?: string | null
  }>
  fournisseurs?: Array<{
    id: string
    nom?: string | null
    userId?: string | null
    contact?: string | null
    adresse?: string | null
    email?: string | null
    telephone?: string | null
    siteWeb?: string | null
    notes?: string | null
  }>
  especes?: Array<{
    id: string
    type?: string
    familleId?: string | null
    nomLatin?: string | null
    rendement?: number | null
    vivace?: boolean
    besoinN?: number | null
    besoinP?: number | null
    besoinK?: number | null
    besoinEau?: number | null
    besoinNKgHa?: number | null
    besoinP2o5KgHa?: number | null
    besoinK2oKgHa?: number | null
    besoinRendementRef?: number | null
    aPlanifier?: boolean
    couleur?: string | null
    description?: string | null
    categorie?: string | null
    niveau?: string | null
    densite?: number | null
    doseSemis?: number | null
    tauxGermination?: number | null
    temperatureGerm?: string | null
    joursLevee?: number | null
    irrigation?: string | null
    conservation?: boolean | null
    effet?: string | null
    usages?: string | null
    objectifAnnuel?: number | null
    prixKg?: number | null
    semaineTaille?: number | null
  }>
  varietes?: Array<{
    id: string
    especeId: string
    fournisseurId?: string | null
    semaineRecolte?: number | null
    dureeRecolte?: number | null
    nbGrainesG?: number | null
    prixGraine?: number | null
    unitePrixGraine?: string | null
    stockGraines?: number | null
    stockNbGraines?: number | null
    stockPlants?: number | null
    dateStock?: string | null
    bio?: boolean
    description?: string | null
  }>
  itps?: Array<{
    id: string
    /** Libellé exporté ; à défaut l'identifiant fait office de nom. */
    nom?: string | null
    especeId?: string | null
    semaineSemis?: number | null
    semainePlantation?: number | null
    semaineRecolte?: number | null
    dureeRecolte?: number | null
    dureePepiniere?: number | null
    dureeCulture?: number | null
    nbRangs?: number | null
    espacement?: number | null
    notes?: string | null
    typePlanche?: string | null
    decalageMax?: number | null
    espacementRangs?: number | null
    nbGrainesPlant?: number | null
    doseSemis?: number | null
  }>
  rotations?: Array<{
    id: string
    active?: boolean
    nbAnnees?: number | null
    notes?: string | null
  }>
  rotationDetails?: Array<{
    id: number
    rotationId: string
    itpId?: string | null
    annee: number
  }>
  fertilisants?: Array<{
    id: string
    nom?: string | null
    userId?: string | null
    nDisponiblePct?: number | null
    actif?: boolean | null
    type?: string | null
    n?: number | null
    p?: number | null
    k?: number | null
    ca?: number | null
    mg?: number | null
    s?: number | null
    densite?: number | null
    prix?: number | null
    stock?: number | null
    dateStock?: string | null
    description?: string | null
  }>
  planches?: Array<{
    id: string
    rotationId?: string | null
    ilot?: string | null
    surface?: number | null
    largeur?: number | null
    longueur?: number | null
    posX?: number | null
    posY?: number | null
    rotation2D?: number | null
    planchesInfluencees?: string | null
    notes?: string | null
    type?: string | null
    irrigation?: string | null
    annee?: number | null
    typeSol?: string | null
    retentionEau?: string | null
    /** Nom de la parcelle, depuis l'export 1.3 : elle se retrouve par son nom dans un autre compte. */
    parcelleNom?: string | null
    [colonne: string]: unknown
  }>
  cultures?: Array<{
    id: number
    especeId: string
    varieteId?: string | null
    itpId?: string | null
    plancheId?: string | null
    annee?: number | null
    dateSemis?: string | null
    datePlantation?: string | null
    dateRecolte?: string | null
    semisFait?: boolean
    plantationFaite?: boolean
    recolteFaite?: boolean
    terminee?: string | null
    quantite?: number | null
    nbRangs?: number | null
    longueur?: number | null
    espacement?: number | null
    finRecolte?: string | null
    aFaire?: string | null
    dPlanif?: string | null
    aIrriguer?: boolean | null
    derniereIrrigation?: string | null
    notes?: string | null
  }>
  recoltes?: Array<{
    id: number
    especeId: string
    /** null : lot d'inventaire, né d'un comptage (modèle de stock unique). */
    cultureId: number | null
    date: string
    quantite: number
    /** kg | tige | piece | botte, tel que l'export l'emporte depuis 2026-08-20. */
    unite?: string | null
    notes?: string | null
    /** Récolte saisie dont cette ligne est une part (scission), identifiant de l'export. */
    recolteOrigineId?: number | null
    [colonne: string]: unknown
  }>
  fertilisations?: Array<{
    id: number
    plancheId: string
    fertilisantId: string
    date: string
    quantite: number
    notes?: string | null
  }>
  /** Analyses de sol, telles que l'export les écrit (équipe debug, D428). */
  analyses?: Array<{
    id?: string
    nom: string
    plancheId?: string | null
    dateAnalyse?: string | null
    laboratoire?: string | null
    notes?: string | null
    [mesure: string]: unknown
  }>
  objetsJardin?: Array<{
    id: number
    nom?: string | null
    type: string
    largeur: number
    longueur: number
    posX: number
    posY: number
    rotation2D?: number
    couleur?: string | null
    notes?: string | null
    parcelleNom?: string | null
    [colonne: string]: unknown
  }>
  arbres?: Array<{
    id: number
    nom: string
    type: string
    especeId?: string | null
    espece?: string | null
    variete?: string | null
    portGreffe?: string | null
    fournisseur?: string | null
    dateAchat?: string | null
    datePlantation?: string | null
    age?: number | null
    posX: number
    posY: number
    envergure?: number
    hauteur?: number | null
    etat?: string | null
    pollinisateur?: string | null
    couleur?: string | null
    notes?: string | null
    parcelleNom?: string | null
    zoneNom?: string | null
    [colonne: string]: unknown
  }>
  associations?: Array<{
    id: string
    nom: string
    type?: string | null
    description?: string | null
    notes?: string | null
    desactiveeLe?: string | null
    motifDesactivation?: string | null
    details?: Array<{
      id: number
      associationId: string
      especeId?: string | null
      familleId?: string | null
      groupe?: string | null
      requise?: boolean
      notes?: string | null
    }>
  }>
  associationDetails?: Array<{
    id: number
    associationId: string
    especeId?: string | null
    familleId?: string | null
    groupe?: string | null
    requise?: boolean
    notes?: string | null
  }>
}

/** Aperçu : l'import a tourné en entier, la transaction s'annule et seul son bilan reste. */
class ApercuImport extends Error {
  constructor(readonly bilan: unknown) { super('aperçu') }
}

const LISTES_REFERENTIEL = [
  'familles', 'fournisseurs', 'especes', 'varietes', 'itps', 'rotations',
  'rotationDetails', 'fertilisants', 'associations', 'associationDetails',
] as const

/**
 * `?apercu=1` : ce que l'import ferait, sans rien écrire. L'écran l'affiche avant
 * de demander confirmation (FB-RFW8YY, FB-IYNLL0).
 */
export async function POST(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  // Un import réécrit les données de l'exploitation : geste de propriétaire,
  // comme l'import de compte.
  const refusProprietaire = refusSiPasProprietaire(session)
  if (refusProprietaire) return refusProprietaire

  // L'import réécrit les planches du même nom : jamais sur la ferme de
  // démonstration, partagée par tous les visiteurs.
  const refusDemo = await refusSiCompteDemo(session!.user.id, MESSAGES_REFUS_DEMO.importer)
  if (refusDemo) return refusDemo

  try {
    const coupe = refusCorpsCoupe(request, '10 Mo')
    if (coupe) return coupe
    const formData = await request.formData()
    const file = formData.get('file') as File

    if (!file) {
      return NextResponse.json({ error: 'Aucun fichier fourni' }, { status: 400 })
    }

    // Limite taille fichier : 10 Mo
    const MAX_FILE_SIZE = 10 * 1024 * 1024
    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: 'Fichier trop volumineux (max 10 Mo)' },
        { status: 413 }
      )
    }

    const text = await file.text()
    let data: ImportData

    try {
      data = JSON.parse(text)
    } catch {
      return NextResponse.json({ error: 'Format JSON invalide' }, { status: 400 })
    }

    const refusFichier = refusFichierPartiel(data, LISTES_REFERENTIEL)
    if (refusFichier) return NextResponse.json({ error: refusFichier }, { status: 400 })

    // Avant toute écriture : une dimension négative n'entre pas par l'import (D264).
    const refusNombres = refusNombresImportes(data, session!.user.role === 'ADMIN')
    if (refusNombres) return NextResponse.json({ error: refusNombres }, { status: 400 })

    const userId = session!.user.id
    // Sécurité (audit 2026-07 #29) : les référentiels (familles, fournisseurs,
    // espèces, variétés, ITP, rotations, fertilisants, associations) sont
    // GLOBAUX et partagés. Seul un admin peut les importer/écraser ; un import
    // utilisateur standard n'importe que SES données (planches, cultures…).
    const isAdmin = session!.user.role === 'ADMIN'

    // Vérifier que l'utilisateur existe
    const user = await prisma.user.findUnique({
      where: { id: userId },
    })

    if (!user) {
      return NextResponse.json(
        { error: `Utilisateur ${userId} introuvable dans la base de données` },
        { status: 404 }
      )
    }

    const apercu = request.nextUrl.searchParams.get('apercu') === '1'

    // Wrap all database operations in a transaction for atomicity
    const importer = async (tx: Prisma.TransactionClient) => {
    // Deux envois du même fichier passent l'un après l'autre : le second
    // reconnaît les lignes du premier.
    await verrouillerStockCommercial(tx, userId)
    // Statistiques d'import
    const stats = {
      familles: 0,
      fournisseurs: 0,
      especes: 0,
      varietes: 0,
      itps: 0,
      rotations: 0,
      rotationDetails: 0,
      fertilisants: 0,
      planches: 0,
      cultures: 0,
      // Références de référentiel absentes de la cible, dégradées à NULL plutôt
      // que de faire tomber la transaction entière.
      culturesItpIgnore: 0,
      culturesVarieteIgnore: 0,
      recoltes: 0,
      fertilisations: 0,
      analyses: 0,
      objetsJardin: 0,
      arbres: 0,
      associations: 0,
      associationDetails: 0,
    }

    // Mapping des anciens IDs vers les nouveaux (pour les entités avec ID auto-généré)
    const cultureIdMap = new Map<number, number>()
    const rotationDetailIdMap = new Map<number, number>()

    // ========================================
    // RÉFÉRENTIELS GLOBAUX (upsert par ID string)
    // ========================================

    // 1. Familles
    if (isAdmin && data.familles?.length) {
      for (const item of data.familles) {
        await tx.famille.upsert({
          where: { id: item.id },
          update: {
            nomFr: item.nomFr,
            intervalle: item.intervalle ?? 4,
            couleur: item.couleur,
            description: item.description,
          },
          create: {
            id: item.id,
            nomFr: item.nomFr,
            intervalle: item.intervalle ?? 4,
            couleur: item.couleur,
            description: item.description,
          },
        })
        stats.familles++
      }
    }

    // 2. Fournisseurs
    if (isAdmin && data.fournisseurs?.length) {
      // Le catalogue partagé seulement : une fiche de ferme (celle du fichier, ou
      // celle qui porte ici cet identifiant) n'y entre pas et n'est pas réécrite.
      const deFerme = new Set((await tx.fournisseur.findMany({
        where: { id: { in: data.fournisseurs.map((f) => f.id) }, userId: { not: null } }, select: { id: true },
      })).map((f) => f.id))
      for (const item of data.fournisseurs) {
        if (item.userId || deFerme.has(item.id)) continue
        await tx.fournisseur.upsert({
          where: { id: item.id },
          update: {
            // Une sauvegarde d'avant le 2026-12-29 n'a pas de nom : son identifiant l'était.
            ...(item.nom ? nomEtCleReferentiel(item.nom) : {}),
            contact: item.contact,
            adresse: item.adresse,
            email: item.email,
            telephone: item.telephone,
            siteWeb: item.siteWeb,
            notes: item.notes,
            ...INCREMENT_VERSION,
          },
          create: {
            id: item.id,
            ...nomEtCleReferentiel(item.nom || item.id),
            contact: item.contact,
            adresse: item.adresse,
            email: item.email,
            telephone: item.telephone,
            siteWeb: item.siteWeb,
            notes: item.notes,
          },
        })
        stats.fournisseurs++
      }
    }

    // 3. Espèces
    if (isAdmin && data.especes?.length) {
      for (const item of data.especes) {
        await tx.espece.upsert({
          where: { id: item.id },
          update: {
            ...INCREMENT_VERSION,
            type: item.type ?? 'legume',
            familleId: item.familleId,
            nomLatin: item.nomLatin,
            rendement: item.rendement,
            vivace: item.vivace,
            besoinN: item.besoinN,
            besoinP: item.besoinP,
            besoinK: item.besoinK,
            besoinEau: item.besoinEau,
            besoinNKgHa: item.besoinNKgHa,
            besoinP2o5KgHa: item.besoinP2o5KgHa,
            besoinK2oKgHa: item.besoinK2oKgHa,
            besoinRendementRef: item.besoinRendementRef,
            aPlanifier: item.aPlanifier,
            couleur: item.couleur,
            description: item.description,
            categorie: item.categorie,
            niveau: item.niveau,
            densite: item.densite,
            doseSemis: item.doseSemis,
            tauxGermination: item.tauxGermination,
            temperatureGerm: item.temperatureGerm,
            joursLevee: item.joursLevee,
            irrigation: item.irrigation,
            conservation: item.conservation,
            effet: item.effet,
            usages: item.usages,
            objectifAnnuel: item.objectifAnnuel,
            prixKg: item.prixKg,
            semaineTaille: item.semaineTaille,
          },
          create: {
            id: item.id,
            // Sans cette clé, l'espèce reste introuvable « sans accent » (FB-8V5XOQ).
            ...nomEtCleReferentiel(item.id),
            type: item.type ?? 'legume',
            familleId: item.familleId,
            nomLatin: item.nomLatin,
            rendement: item.rendement,
            vivace: item.vivace ?? false,
            besoinN: item.besoinN,
            besoinP: item.besoinP,
            besoinK: item.besoinK,
            besoinEau: item.besoinEau,
            besoinNKgHa: item.besoinNKgHa,
            besoinP2o5KgHa: item.besoinP2o5KgHa,
            besoinK2oKgHa: item.besoinK2oKgHa,
            besoinRendementRef: item.besoinRendementRef,
            aPlanifier: item.aPlanifier ?? true,
            couleur: item.couleur,
            description: item.description,
            categorie: item.categorie,
            niveau: item.niveau,
            densite: item.densite,
            doseSemis: item.doseSemis,
            tauxGermination: item.tauxGermination,
            temperatureGerm: item.temperatureGerm,
            joursLevee: item.joursLevee,
            irrigation: item.irrigation,
            conservation: item.conservation,
            effet: item.effet,
            usages: item.usages,
            objectifAnnuel: item.objectifAnnuel,
            prixKg: item.prixKg,
            semaineTaille: item.semaineTaille,
          },
        })
        stats.especes++
      }
    }

    // 4. Variétés
    if (isAdmin && data.varietes?.length) {
      // Ces variétés sont officielles : elles ne citent que le catalogue partagé.
      const fournisseursPartages = new Set((await tx.fournisseur.findMany({
        where: { userId: null, id: { in: data.varietes.flatMap((v) => v.fournisseurId ?? []) } }, select: { id: true },
      })).map((f) => f.id))
      for (const item of data.varietes) {
        const fournisseurId = item.fournisseurId && !fournisseursPartages.has(item.fournisseurId) ? undefined : item.fournisseurId
        const especeExists = await tx.espece.findUnique({ where: { id: item.especeId } })
        if (!especeExists) continue

        // Un prix arrive avec son unité : celle d'un prix précédent ne s'applique pas au nouveau (FB-X7RLIX).
        const unitePrixGraine = item.prixGraine === undefined ? undefined : lireUnitePrixGraine(item.unitePrixGraine)
        await tx.variete.upsert({
          where: { id: item.id },
          update: {
            ...INCREMENT_VERSION,
            especeId: item.especeId,
            fournisseurId,
            semaineRecolte: item.semaineRecolte,
            dureeRecolte: item.dureeRecolte,
            nbGrainesG: item.nbGrainesG,
            prixGraine: item.prixGraine,
            unitePrixGraine,
            bio: item.bio,
            description: item.description,
          },
          create: {
            id: item.id,
            nomNormalise: normalizeVarieteName(item.id),
            especeId: item.especeId,
            fournisseurId,
            semaineRecolte: item.semaineRecolte,
            dureeRecolte: item.dureeRecolte,
            nbGrainesG: item.nbGrainesG,
            prixGraine: item.prixGraine,
            unitePrixGraine,
            bio: item.bio ?? false,
            description: item.description,
          },
        })

        // Stock per-user : même chemin d'écriture que /api/stocks et
        // /api/varietes ; la date de stock n'est plus une colonne de la variété
        // (ticket cmv29j6q7).
        await enregistrerStockVariete(tx, userId, item.id, {
          stockGraines: item.stockGraines,
          stockNbGraines: item.stockNbGraines,
          stockPlants: item.stockPlants,
          dateStock: item.dateStock ? new Date(item.dateStock) : undefined,
        })

        stats.varietes++
      }
    }

    // 5. ITPs
    if (isAdmin && data.itps?.length) {
      for (const item of data.itps) {
        // Vérifier que l'espece existe si fournie
        if (item.especeId) {
          const especeExists = await tx.espece.findUnique({ where: { id: item.especeId } })
          if (!especeExists) continue
        }

        // Le libellé et sa clé de dédup accompagnent la création : sans eux,
        // l'ITP importé s'affiche par son identifiant technique et sort de la
        // recherche normalisée. À la mise à jour, on ne réécrit le nom que si le
        // fichier en fournit un — l'import ne doit pas écraser un libellé
        // corrigé depuis l'interface.
        const nomImporte =
          typeof item.nom === 'string' && item.nom.trim() ? item.nom : item.id
        const nomItp = nomItpDepuisSaisie(nomImporte)
        // Référence sourcée : intouchable, comme le refusent PUT et DELETE
        // /api/itps/[id]. Un fichier un peu ancien ramenait sinon les 552
        // itinéraires INRAE aux semaines du fichier et réactivait les 4
        // scénarios retirés du service, sans trace ni migration.
        const existantItp = await tx.iTP.findUnique({
          where: { id: item.id },
          select: { sourceRecordId: true },
        })
        if (existantItp?.sourceRecordId) continue
        await tx.iTP.upsert({
          where: { id: item.id },
          update: {
            ...INCREMENT_VERSION,
            ...(typeof item.nom === 'string' && item.nom.trim()
              ? { nom: nomItp.nom, nomNormalise: nomItp.nomNormalise }
              : {}),
            especeId: item.especeId,
            semaineSemis: item.semaineSemis,
            semainePlantation: item.semainePlantation,
            semaineRecolte: item.semaineRecolte,
            dureeRecolte: item.dureeRecolte,
            dureePepiniere: item.dureePepiniere,
            dureeCulture: item.dureeCulture,
            nbRangs: item.nbRangs,
            espacement: item.espacement,
            notes: item.notes,
            typePlanche: item.typePlanche,
            decalageMax: item.decalageMax,
            espacementRangs: item.espacementRangs,
            nbGrainesPlant: item.nbGrainesPlant,
            doseSemis: item.doseSemis,
          },
          create: {
            id: item.id,
            nom: nomItp.nom,
            nomNormalise: nomItp.nomNormalise,
            especeId: item.especeId,
            semaineSemis: item.semaineSemis,
            semainePlantation: item.semainePlantation,
            semaineRecolte: item.semaineRecolte,
            dureeRecolte: item.dureeRecolte,
            dureePepiniere: item.dureePepiniere,
            dureeCulture: item.dureeCulture,
            nbRangs: item.nbRangs,
            espacement: item.espacement,
            notes: item.notes,
            typePlanche: item.typePlanche,
            decalageMax: item.decalageMax,
            espacementRangs: item.espacementRangs,
            nbGrainesPlant: item.nbGrainesPlant,
            doseSemis: item.doseSemis,
          },
        })
        stats.itps++
      }
    }

    // 6. Rotations
    if (isAdmin && data.rotations?.length) {
      for (const item of data.rotations) {
        await tx.rotation.upsert({
          where: { id: item.id },
          update: {
            ...INCREMENT_VERSION,
            active: item.active ?? true,
            nbAnnees: item.nbAnnees,
            notes: item.notes,
          },
          create: {
            id: item.id,
            active: item.active ?? true,
            nbAnnees: item.nbAnnees,
            notes: item.notes,
          },
        })
        stats.rotations++
      }
    }

    // 7. Rotation Details (ID auto-généré - créer de nouveaux)
    if (isAdmin && data.rotationDetails?.length) {
      for (const item of data.rotationDetails) {
        const rotationExists = await tx.rotation.findUnique({ where: { id: item.rotationId } })
        if (!rotationExists) continue

        // Vérifier si l'ITP existe si fourni
        if (item.itpId) {
          const itpExists = await tx.iTP.findUnique({ where: { id: item.itpId } })
          if (!itpExists) continue
        }

        // Vérifier si un detail existe déjà pour cette rotation et cette annee
        const existing = await tx.rotationDetail.findFirst({
          where: { rotationId: item.rotationId, annee: item.annee },
        })

        if (existing) {
          await tx.rotationDetail.update({
            where: { id: existing.id },
            data: { itpId: item.itpId },
          })
          rotationDetailIdMap.set(item.id, existing.id)
        } else {
          const created = await tx.rotationDetail.create({
            data: {
              rotationId: item.rotationId,
              itpId: item.itpId,
              annee: item.annee,
            },
          })
          rotationDetailIdMap.set(item.id, created.id)
        }
        stats.rotationDetails++
      }
    }

    // 8. Fertilisants
    // Une ligne abîmée (ni objet, ni identifiant en texte) est écartée : elle ne fait pas échouer tout l'import.
    const lignesFertilisant = (Array.isArray(data.fertilisants) ? data.fertilisants : [])
      .filter((f) => !!f && typeof f === 'object' && typeof f.id === 'string' && f.id !== '')
      .map((f) => ({ ...f, nom: typeof f.nom === 'string' && f.nom.trim() ? f.nom : null }))
    if (isAdmin && lignesFertilisant.length) {
      // Le catalogue Gleba seulement : une fiche de ferme (celle du fichier, ou
      // celle qui porte ici cet identifiant) n'y entre pas et n'est pas réécrite.
      const presentes = new Map((await tx.fertilisant.findMany({
        where: { id: { in: lignesFertilisant.map((f) => f.id) } }, select: { id: true, userId: true },
      })).map((f) => [f.id, f]))
      for (const item of lignesFertilisant) {
        if (item.userId || presentes.get(item.id)?.userId) continue
        // Un fichier d'avant le 2026-12-31 (fiche sans nom) porte les teneurs d'avant la remise
        // d'aplomb du catalogue : il ne réécrit pas une fiche présente, ni ne ranime un doublon.
        const ancienne = item.nom === null
        if (ancienne && presentes.has(item.id)) continue
        await tx.fertilisant.upsert({
          where: { id: item.id },
          update: {
            // Un export d'avant le 2026-12-31 n'a pas de nom : son identifiant l'était.
            ...(item.nom ? nomEtCleReferentiel(item.nom) : {}),
            nDisponiblePct: item.nDisponiblePct,
            ...(typeof item.actif === 'boolean' ? { actif: item.actif } : {}),
            type: item.type,
            n: item.n,
            p: item.p,
            k: item.k,
            ca: item.ca,
            mg: item.mg,
            s: item.s,
            densite: item.densite,
            prix: item.prix,
            stock: item.stock,
            dateStock: item.dateStock ? new Date(item.dateStock) : null,
            description: item.description,
          },
          create: {
            id: item.id,
            ...nomEtCleReferentiel(item.nom || item.id),
            nDisponiblePct: item.nDisponiblePct,
            ...(typeof item.actif === 'boolean' ? { actif: item.actif } : ancienne && DOUBLONS_DU_CATALOGUE.has(item.id) ? { actif: false } : {}),
            type: item.type,
            n: item.n,
            p: item.p,
            k: item.k,
            ca: item.ca,
            mg: item.mg,
            s: item.s,
            densite: item.densite,
            prix: item.prix,
            stock: item.stock,
            dateStock: item.dateStock ? new Date(item.dateStock) : null,
            description: item.description,
          },
        })
        stats.fertilisants++
      }
    }

    // Fiches du fichier, par identifiant : c'est ainsi qu'une fertilisation les désigne.
    const fichesFertilisant = new Map(lignesFertilisant.map((f) => [f.id, f]))
    const fertilisantsDuCompte = new Map<string, string | null>()
    // Pour le bilan : fiches que ce compte reprend à son nom, et celles qu'il avait déjà.
    let fichesFertilisantProposees = 0
    let fichesFertilisantDejaLa = 0
    /**
     * Fiche que ce compte cite pour un identifiant du fichier. Une fiche de ferme
     * se retrouve parmi les siennes (par identifiant, puis par nom) ; une fiche
     * du catalogue, parmi les siennes et le catalogue d'ici. À défaut, la fiche
     * décrite par le fichier devient une fiche de la ferme : ses fertilisations
     * ne se perdent pas. `null` quand rien ne la désigne.
     */
    const fertilisantDuCompte = async (idFichier: string): Promise<string | null> => {
      const connue = fertilisantsDuCompte.get(idFichier)
      if (connue !== undefined) return connue
      const fiche = fichesFertilisant.get(idFichier)
      const { nom, nomNormalise } = nomEtCleReferentiel(fiche?.nom || idFichier)
      const carnet = fiche?.userId ? { userId } : whereFertilisantAccessible(userId)
      const trouvee = await tx.fertilisant.findFirst({ where: { id: idFichier, ...carnet }, select: { id: true } })
        ?? (nomNormalise
          ? await tx.fertilisant.findFirst({
            where: { nomNormalise, ...carnet },
            // Une fiche du catalogue se retrouve d'abord au catalogue : l'homonyme de la ferme n'a pas
            // ses teneurs. Une fiche proposée passe avant une fiche retirée.
            orderBy: [{ userId: { sort: 'asc', nulls: 'first' } }, { actif: 'desc' }, { id: 'asc' }],
            select: { id: true },
          })
          : null)
      let id = trouvee?.id ?? null
      if (!id && fiche && nomNormalise) {
        id = (await tx.fertilisant.create({
          data: { nom, nomNormalise, userId, ...champsFicheRelue(fiche), ...(fiche.actif === false ? { actif: false } : {}) },
          select: { id: true },
        })).id
        stats.fertilisants++
      }
      // Le catalogue retrouvé ici ne compte ni comme proposé ni comme déjà présent.
      if (fiche?.userId && trouvee) fichesFertilisantDejaLa++
      if (!isAdmin && (fiche?.userId || (!trouvee && id))) fichesFertilisantProposees++
      fertilisantsDuCompte.set(idFichier, id)
      return id
    }
    // Les fiches de la ferme reviennent même sans fertilisation qui les cite.
    for (const item of lignesFertilisant) {
      if (item.userId) await fertilisantDuCompte(item.id)
    }

    // 9. Associations
    if (isAdmin && data.associations?.length) {
      for (const item of data.associations) {
        // Chercher par nom d'abord
        const existingByNom = await tx.association.findFirst({
          where: { nom: item.nom },
        })

        let associationId = item.id

        if (existingByNom) {
          // Mettre à jour l'existante
          await tx.association.update({
            where: { id: existingByNom.id },
            data: {
              ...INCREMENT_VERSION,
              nom: item.nom,
              description: item.description,
              notes: item.notes,
              // Sans lui, une incompatibilité importée devenait favorable.
              type: typeAssociationImporte(item.type),
              ...desactivationAssociationImportee(item),
            },
          })
          associationId = existingByNom.id
        } else {
          // Créer nouvelle
          await tx.association.create({
            data: {
              id: item.id,
              nom: item.nom,
              description: item.description,
              notes: item.notes,
              // Sans lui, une incompatibilité importée devenait favorable.
              type: typeAssociationImporte(item.type),
              ...desactivationAssociationImportee(item),
            },
          })
        }
        stats.associations++

        // 9b. Importer les details imbriqués si présents
        if (item.details && Array.isArray(item.details)) {
          for (const detail of item.details) {
            const existing = await tx.associationDetail.findFirst({
              where: {
                associationId,
                especeId: detail.especeId,
                familleId: detail.familleId,
                groupe: detail.groupe,
              },
            })

            if (!existing) {
              await tx.associationDetail.create({
                data: {
                  associationId,
                  especeId: detail.especeId,
                  familleId: detail.familleId,
                  groupe: detail.groupe,
                  requise: detail.requise ?? false,
                  notes: detail.notes,
                },
              })
              stats.associationDetails++
            }
          }
        }
      }
    }

    // 10. Association Details (format alternatif si fourni séparément)
    if (isAdmin && data.associationDetails?.length) {
      for (const item of data.associationDetails) {
        const associationExists = await tx.association.findUnique({ where: { id: item.associationId } })
        if (!associationExists) continue

        // Vérifier si un detail similaire existe
        const existing = await tx.associationDetail.findFirst({
          where: {
            associationId: item.associationId,
            especeId: item.especeId,
            familleId: item.familleId,
            groupe: item.groupe,
          },
        })

        if (!existing) {
          await tx.associationDetail.create({
            data: {
              associationId: item.associationId,
              especeId: item.especeId,
              familleId: item.familleId,
              groupe: item.groupe,
              requise: item.requise ?? false,
              notes: item.notes,
            },
          })
          stats.associationDetails++
        }
      }
    }

    // ========================================
    // DONNÉES UTILISATEUR
    // ========================================

    // Les colonnes suivent le schéma (`champsDuFichier`) : ce que l'export écrit
    // revient. Les liens (parcelle, zone, planche, espèce…) sont vérifiés ici un
    // à un ; introuvables, la ligne revient sans eux et le bilan le dit.
    const ecarts = aucunEcart()
    // Lignes du fichier que le compte porte déjà : ni recréées, ni modifiées.
    let dejaPresents = 0
    const [parcelles, zones, rotationsConnues, porteGreffes] = await Promise.all([
      tx.parcelleGeo.findMany({ where: { userId }, select: { id: true, nom: true } }),
      tx.zoneVerger.findMany({ where: { userId }, select: { id: true, nom: true } }),
      tx.rotation.findMany({ where: { id: { in: referencesCitees(data.planches, 'rotationId') } }, select: { id: true } })
        .then((lues) => new Set(lues.map((r) => r.id))),
      tx.porteGreffe.findMany({ where: { id: { in: referencesCitees(data.arbres, 'porteGreffeId') }, AND: [visibiliteReferentiel(userId)] }, select: { id: true } })
        .then((lus) => new Set(lus.map((p) => p.id))),
    ])

    // 11. Planches (per-user unique by nom)
    // Incoming item.id is the planche name (from old exports or nom field)
    //
    // La table porte deux clés par planche : son nom ET l'identifiant qu'elle
    // avait dans le fichier. Les lignes enfants (cultures, fertilisations)
    // désignent leur planche par cet ancien identifiant ; indexée par le nom
    // seul, la table ne le retrouvait pas dès que la planche d'origine n'existait
    // plus (réimport après « Tout supprimer », autre compte, autre instance) :
    // la fertilisation était sautée et la culture revenait sans planche (équipe
    // debug, D171).
    const plancheNameToIdMap = new Map<string, string>() // nom ou ancien id → cuid
    /** Planches et cultures créées par cet import, sous leur ancien numéro. */
    const revenues = { planches: [] as string[], cultures: [] as number[], arbres: [] as number[] }
    if (data.planches?.length) {
      for (const item of data.planches) {
        const plancheName = (item as { nom?: string | null }).nom || item.id // support both old (id) and new (nom) export formats
        if (typeof plancheName !== 'string') continue
        const { champs, illisibles } = champsDuFichier('Planche', item)
        // La base refuse un statut bio inconnu, et tout l'import avec.
        if (champs.statutBio !== undefined && !(STATUTS_BIO as readonly unknown[]).includes(champs.statutBio)) {
          delete champs.statutBio
          illisibles.push('statutBio')
        }
        const parcelleGeoId = lieuDesigne(parcelles, item.parcelleGeoId, item.parcelleNom)
        const rotationId = item.rotationId && rotationsConnues.has(item.rotationId) ? item.rotationId : null
        const donnees = {
          ...champs,
          nom: plancheName,
          // Recalculée depuis les dimensions, comme à la création à l'écran :
          // la surface du fichier était recopiée telle quelle, 400 m² pour 1 × 4 m (D204).
          surface: surfaceRetenue(item.largeur, item.longueur, item.surface),
          // Un lien absent du fichier, ou introuvable ici, laisse celui de la planche.
          ...(parcelleGeoId || item.parcelleGeoId === null ? { parcelleGeoId } : {}),
          ...(rotationId || item.rotationId === null ? { rotationId } : {}),
        }
        const existing = await tx.planche.findUnique({
          where: {
            nom_userId: {
              nom: plancheName,
              userId,
            },
          },
        })
        const garder = (id: string) => {
          plancheNameToIdMap.set(plancheName, id)
          if (item.id) plancheNameToIdMap.set(item.id, id)
        }

        // Renommée depuis l'export : cherchée par son seul nom, elle revenait
        // vide à côté d'elle-même. Son identifiant est unique partout.
        const renommee = typeof item.id === 'string' && existing?.id !== item.id
          ? await tx.planche.findFirst({ where: { id: item.id, userId }, select: { id: true } }) : null
        if (renommee) {
          garder(renommee.id)
          dejaPresents++
          continue
        }

        if (existing && dejaIdentique(existing, donnees)) {
          garder(existing.id)
          dejaPresents++
          continue
        }
        if (existing) {
          // Mettre à jour (appartient à l'utilisateur)
          await tx.planche.update({ where: { id: existing.id }, data: donnees })
          garder(existing.id)
          ecarts.planchesRemplacees++
        } else {
          // Créer nouvelle planche (id auto-generated)
          const created = await tx.planche.create({ data: { ...donnees, userId } })
          garder(created.id)
          if (typeof item.id === 'string') revenues.planches.push(item.id)
          if (item.parcelleGeoId && !parcelleGeoId) ecarts.sansParcelle++
          if (item.rotationId && !rotationId) ecarts.sansRotation++
        }
        ecarts.illisibles += illisibles.length
        stats.planches++
      }
    }

    // 12. Cultures (ID auto-généré : créées, sauf celles que le compte porte déjà)
    //
    // Revue de sécurité du 2026-11-11 : une référence du fichier (espèce,
    // itinéraire, variété) ne rattache une ligne du compte qu'à une entrée qu'il
    // VOIT (officielle, partagée ou la sienne). Par identifiant seul, un fichier
    // forgé liait une culture à l'entrée privée d'un autre compte, dont le
    // contenu sortait ensuite embarqué dans les lectures. L'entrée privée
    // d'autrui est traitée comme absente. Un administrateur atteint tout.
    if (data.cultures?.length) {
      const pretes = []
      for (const item of data.cultures) {
        const especeExists = await tx.espece.findFirst({ where: whereReferentielCible(item.especeId, userId, isAdmin), select: { id: true } })
        if (!especeExists) continue

        // Resolve planche name → cuid (support old exports with name-based plancheId)
        let plancheId: string | null = null
        if (item.plancheId) {
          plancheId = plancheNameToIdMap.get(item.plancheId)
            // Try to find by cuid directly (new export format)
            ?? (await tx.planche.findFirst({ where: { id: item.plancheId, userId } }))?.id
            // Try to find by nom (old export format)
            ?? (await tx.planche.findUnique({ where: { nom_userId: { nom: item.plancheId, userId } } }))?.id
            ?? null
        }

        // Références de référentiel absentes de l'instance cible : les dégrader,
        // pas faire tomber l'import.
        //
        // Un membre qui migre vers son instance auto-hébergée exporte ses ITP et
        // variétés perso, mais l'import ne les recrée pas (branche réservée aux
        // admins). Ses cultures les référençaient encore : `culture.create`
        // violait la clé étrangère, la transaction ENTIÈRE était annulée, et il
        // voyait « Impossible d'importer les données » — ni planches, ni cultures,
        // ni récoltes, aucune ligne écrite. Le traitement appliqué à `plancheId`
        // juste au-dessus manquait ici.
        const itp = item.itpId
          ? await tx.iTP.findFirst({ where: whereReferentielCible(item.itpId, userId, isAdmin), select: { id: true } })
          : null
        const variete = item.varieteId
          ? await tx.variete.findFirst({ where: whereReferentielCible(item.varieteId, userId, isAdmin), select: { id: true } })
          : null
        const { champs, illisibles } = champsDuFichier('Culture', item)
        pretes.push({
          item, illisibles,
          donnees: { ...champs, especeId: item.especeId, varieteId: variete ? item.varieteId : null, itpId: itp ? item.itpId : null, plancheId },
        })
      }
      const duCompte = await tx.culture.findMany({ where: { userId } })
      const presentes = dejaPresentes('Culture', duCompte, pretes.map((p) => p.donnees))
      for (const [rang, { item, illisibles, donnees }] of pretes.entries()) {
        const presente = presentes.get(rang)
        if (presente !== undefined) {
          // Ses récoltes nouvelles se rattachent à elle.
          cultureIdMap.set(item.id, presente)
          dejaPresents++
          continue
        }
        const created = await tx.culture.create({ data: { ...donnees, userId } })
        // Garder le mapping ancien ID -> nouveau ID pour les recoltes
        cultureIdMap.set(item.id, created.id)
        if (Number.isInteger(item.id) && !duCompte.some((culture) => culture.id === item.id)) revenues.cultures.push(item.id)
        if (item.itpId && !donnees.itpId) stats.culturesItpIgnore += 1
        if (item.varieteId && !donnees.varieteId) stats.culturesVarieteIgnore += 1
        ecarts.illisibles += illisibles.length
        stats.cultures++
      }
    }

    // 13. Récoltes (ID auto-généré, avec le bon cultureId)
    if (data.recoltes?.length) {
      // L'unité d'une récolte est figée à la saisie : l'export l'emporte, et
      // l'import la perdait (relue en kilos). On reprend celle du fichier quand
      // elle est canonique ; un export antérieur au 2026-08-20 n'en a pas, on
      // dérive alors comme POST /api/recoltes : rendement effectif de l'espèce
      // chez cet utilisateur (surcharge « Chez moi », sinon catalogue).
      const UNITES_QUANTITE: ReadonlySet<string> = new Set(['kg', 'tige', 'piece', 'botte'])
      const recolteIdMap = new Map<number, number>()
      const partsARelier: Array<{ id: number; origine: number }> = []
      const surchargesRendement = await tx.userStockEspece.findMany({
        where: { userId, OR: [{ rendement: { not: null } }, { uniteRendement: { not: null } }] },
        select: { especeId: true, rendement: true, uniteRendement: true },
      })
      const surchargeParEspece = new Map(
        surchargesRendement.map((l) => [l.especeId, { rendement: l.rendement, uniteRendement: l.uniteRendement }]),
      )
      const pretes = []
      for (const item of data.recoltes) {
        // Trouver le nouvel ID de la culture
        // Un lot d'inventaire n'a pas de culture ; un lot de culture non importée est écarté.
        const newCultureId = item.cultureId == null ? null : cultureIdMap.get(item.cultureId)
        if (item.cultureId != null && !newCultureId) continue

        const especeExists = await tx.espece.findFirst({
          where: whereReferentielCible(item.especeId, userId, isAdmin),
          select: { id: true, rendement: true, uniteRendement: true },
        })
        if (!especeExists) continue

        // eslint-disable-next-line no-restricted-syntax -- noms de modèles Prisma, sans accent par construction
        const { champs, illisibles } = champsDuFichier('Recolte', item)
        const { date, quantite } = champs
        // Sans date ni quantité lisibles, ce n'est pas une récolte : datée du jour, elle fausserait l'année.
        if (!(date instanceof Date) || typeof quantite !== 'number') continue
        // Réservé aux bons de livraison et à la boutique, qui ne sont pas dans le fichier.
        delete champs.stockDisponibleCommercial
        delete champs.sourceStockOrigine
        const statut = statutRecolteEnum.safeParse(champs.statut)
        const bio = champs.statutBioSnapshot
        const unite: UniteQuantite =
          item.unite && UNITES_QUANTITE.has(item.unite)
            ? (item.unite as UniteQuantite)
            : uniteQuantiteRecolte(
                rendementEffectif(especeExists, surchargeParEspece.get(item.especeId)).uniteRendement,
              )
        pretes.push({
          item, illisibles,
          partielle: typeof item.stockDisponibleCommercial === 'number' && item.stockDisponibleCommercial < quantite,
          donnees: {
            ...champs,
            date, quantite, unite,
            especeId: item.especeId,
            cultureId: newCultureId ?? null,
            // Un lot vendu, perdu ou consommé revenait en stock.
            statut: statut.success ? statut.data : 'en_stock',
            // Le prix d'une vente sans son écriture compterait à la TVA et au
            // fichier des écritures, pas au chiffre d'affaires.
            ...(statut.data === 'vendu' ? { prixKg: null, prixTotal: null } : {}),
            statutBioSnapshot: (STATUTS_BIO as readonly unknown[]).includes(bio) ? (bio as string) : null,
            // Lot d'inventaire : saisi à sa date, comme à sa création par le comptage.
            ...(newCultureId == null && champs.createdAt === undefined ? { createdAt: date } : {}),
          },
        })
      }
      // eslint-disable-next-line no-restricted-syntax -- noms de modèles Prisma, sans accent par construction
      const presentes = dejaPresentes('Recolte', await tx.recolte.findMany({ where: { userId } }), pretes.map((p) => p.donnees))
      for (const [rang, { item, illisibles, partielle, donnees }] of pretes.entries()) {
        const presente = presentes.get(rang)
        if (presente !== undefined) {
          if (typeof item.id === 'number') recolteIdMap.set(item.id, presente)
          dejaPresents++
          continue
        }
        const cree = await tx.recolte.create({ data: { ...donnees, userId }, select: { id: true } })
        if (typeof item.id === 'number') recolteIdMap.set(item.id, cree.id)
        if (item.recolteOrigineId != null) partsARelier.push({ id: cree.id, origine: item.recolteOrigineId })
        if (donnees.statut === 'vendu') ecarts.vendues++
        if (partielle && donnees.statut === 'en_stock') ecarts.partielles++
        ecarts.illisibles += illisibles.length
        stats.recoltes++
      }
      // Lignée, en seconde passe : dans le fichier, une part peut précéder la
      // récolte saisie (identifiants renumérotés par une restauration). Une
      // origine absente du fichier laisse la part sans lignée.
      for (const part of partsARelier) {
        const racine = recolteIdMap.get(part.origine)
        if (racine != null && racine !== part.id) await tx.recolte.update({ where: { id: part.id }, data: { recolteOrigineId: racine } })
      }
    }

    // 14. Fertilisations
    if (data.fertilisations?.length) {
      const pretes = []
      for (const item of data.fertilisations) {
        // Resolve planche name → cuid
        const plancheId = plancheNameToIdMap.get(item.plancheId)
          ?? (await tx.planche.findFirst({ where: { id: item.plancheId, userId } }))?.id
          ?? (await tx.planche.findUnique({ where: { nom_userId: { nom: item.plancheId, userId } } }))?.id
        if (!plancheId) continue
        const fertilisantId = typeof item.fertilisantId === 'string' ? await fertilisantDuCompte(item.fertilisantId) : null
        if (!fertilisantId) continue
        const { champs, illisibles } = champsDuFichier('Fertilisation', item)
        const { date, quantite } = champs
        if (!(date instanceof Date) || typeof quantite !== 'number') continue
        pretes.push({ illisibles, donnees: { ...champs, date, quantite, plancheId, fertilisantId } })
      }
      const presentes = dejaPresentes('Fertilisation', await tx.fertilisation.findMany({ where: { userId } }), pretes.map((p) => p.donnees))
      for (const [rang, { illisibles, donnees }] of pretes.entries()) {
        if (presentes.has(rang)) { dejaPresents++; continue }

        // TODO auto-compta : seul point de création de Fertilisation (pas de
        // route CRUD dédiée). Création en masse dans une transaction d'import :
        // on n'appelle pas createDepenseFromFertilisation('fertilisation') ici
        // (le helper ouvre sa propre transaction et créerait des écritures même
        // en cas de rollback de l'import). À brancher quand une route CRUD
        // fertilisation existera, ou en post-traitement après commit.
        await tx.fertilisation.create({ data: { ...donnees, userId } })
        ecarts.illisibles += illisibles.length
        stats.fertilisations++
      }
    }

    // 14 bis. Analyses de sol. L'export les écrit depuis toujours, l'import les
    // ignorait : le fichier rendu par « Exporter » ne restaurait aucune analyse
    // alors que l'écran annonçait un import réussi (équipe debug, D428).
    // Unicité par (nom, compte) : une analyse déjà présente est mise à jour.
    if (data.analyses?.length) {
      const MESURES = ['argile', 'limon', 'sable', 'ph', 'matiereOrg', 'cec', 'n', 'p', 'k', 'ca', 'mg', 'na', 'fe', 'mn', 'cu', 'zn', 'b'] as const
      for (const item of data.analyses) {
        const nom = typeof item.nom === 'string' ? item.nom.trim() : ''
        if (!nom) continue
        // Planche : ancien identifiant ou nom du fichier, sinon planche du compte,
        // sinon analyse conservée sans planche plutôt que perdue.
        let plancheId: string | null = null
        if (typeof item.plancheId === 'string' && item.plancheId) {
          plancheId = plancheNameToIdMap.get(item.plancheId) ?? null
          if (!plancheId) {
            const planche =
              (await tx.planche.findFirst({ where: { id: item.plancheId, userId }, select: { id: true } })) ??
              (await tx.planche.findUnique({ where: { nom_userId: { nom: item.plancheId, userId } }, select: { id: true } }))
            plancheId = planche?.id ?? null
          }
        }
        const date = item.dateAnalyse ? new Date(item.dateAnalyse) : null
        const mesures: Partial<Record<(typeof MESURES)[number], number | null>> = {}
        for (const cle of MESURES) {
          const v = item[cle]
          mesures[cle] = typeof v === 'number' && Number.isFinite(v) ? v : null
        }
        const champs = {
          plancheId,
          dateAnalyse: date && !Number.isNaN(date.getTime()) ? date : null,
          laboratoire: typeof item.laboratoire === 'string' ? item.laboratoire : null,
          notes: typeof item.notes === 'string' ? item.notes : null,
          ...mesures,
        }
        const presente = await tx.analyseSol.findUnique({ where: { nom_userId: { nom, userId } } })
        if (presente && dejaIdentique(presente, champs)) { dejaPresents++; continue }
        await tx.analyseSol.upsert({
          where: { nom_userId: { nom, userId } },
          create: { nom, userId, ...champs },
          update: champs,
        })
        if (presente) ecarts.analysesRemplacees++
        stats.analyses++
      }
    }

    // 15. Objets jardin
    if (data.objetsJardin?.length) {
      const pretes = []
      for (const item of data.objetsJardin) {
        const { champs, illisibles } = champsDuFichier('ObjetJardin', item)
        const { type, largeur, longueur, posX, posY } = champs
        if (typeof type !== 'string' || typeof largeur !== 'number' || typeof longueur !== 'number' || typeof posX !== 'number' || typeof posY !== 'number') continue
        const parcelleGeoId = lieuDesigne(parcelles, item.parcelleGeoId, item.parcelleNom)
        pretes.push({
          illisibles, sansParcelle: Boolean(item.parcelleGeoId) && !parcelleGeoId,
          donnees: { ...champs, type, largeur, longueur, posX, posY, parcelleGeoId },
        })
      }
      const presentes = dejaPresentes('ObjetJardin', await tx.objetJardin.findMany({ where: { userId } }), pretes.map((p) => p.donnees))
      for (const [rang, { illisibles, sansParcelle, donnees }] of pretes.entries()) {
        if (presentes.has(rang)) { dejaPresents++; continue }
        await tx.objetJardin.create({ data: { ...donnees, userId } })
        if (sansParcelle) ecarts.sansParcelle++
        ecarts.illisibles += illisibles.length
        stats.objetsJardin++
      }
    }

    // 16. Arbres
    if (data.arbres?.length) {
      const pretes = []
      const origineDe = await lireOriginesArbres(tx, userId)
      for (const item of data.arbres) {
        const { champs, illisibles } = champsDuFichier('Arbre', item)
        const { nom, type } = champs
        if (typeof nom !== 'string' || typeof type !== 'string') continue
        illisibles.push(...ecarterValeursRefusees(champs))
        // Même règle que les cultures : l'espèce de référence doit être visible
        // par le compte, sinon l'arbre est créé sans elle (le nom saisi reste).
        const especeArbreVisible = item.especeId
          ? await tx.espece.findFirst({ where: whereReferentielCible(item.especeId, userId, isAdmin), select: { id: true } })
          : null
        const espece = typeof champs.espece === 'string' ? champs.espece : null
        const datePlantation = champs.datePlantation instanceof Date ? champs.datePlantation : null
        // Une position à moitié remplie ou hors du globe rendait la fiche impossible à enregistrer.
        const gpsRefuse = messageErreurCoordonnees((champs.gpsLat as number | null | undefined) ?? null, (champs.gpsLng as number | null | undefined) ?? null) !== null
        let parcelleGeoId = lieuDesigne(parcelles, item.parcelleGeoId, item.parcelleNom)
        const sansParcelle = Boolean(item.parcelleGeoId) && !parcelleGeoId
        const { origine, sansOrigine } = origineDe(item)
        let suiviEnLot = false
        if (parcelleGeoId && espece && champs.etat !== 'mort') {
          try {
            await verifierSuiviIndividuel(tx, userId, parcelleGeoId, [espece], origine.lotOrigineId)
          } catch (erreur) {
            if (!(erreur instanceof ErreurVerger)) throw erreur
            parcelleGeoId = null
            suiviEnLot = true
          }
        }
        const zoneId = lieuDesigne(zones, item.zoneId, item.zoneNom)
        const porteGreffeId = typeof item.porteGreffeId === 'string' && porteGreffes.has(item.porteGreffeId) ? item.porteGreffeId : null
        pretes.push({
          ancienId: item.id, illisibles, gpsRefuse, sansParcelle, suiviEnLot, sansOrigine,
          sansZone: item.zoneId != null && zoneId === null,
          sansPorteGreffe: Boolean(item.porteGreffeId) && !porteGreffeId,
          donnees: {
            ...champs,
            nom, type,
            // Position du plan obligatoire en base : l'origine, comme un arbre créé hors du plan.
            posX: typeof champs.posX === 'number' ? champs.posX : 0,
            posY: typeof champs.posY === 'number' ? champs.posY : 0,
            // Le défaut de la base est « productif » : un arbre de l'année le devenait.
            productif: typeof champs.productif === 'boolean' ? champs.productif : productifParDefaut(espece, datePlantation),
            ...(gpsRefuse ? { gpsLat: null, gpsLng: null } : {}),
            especeId: especeArbreVisible?.id ?? null,
            parcelleGeoId, zoneId, porteGreffeId, ...origine,
          },
        })
      }
      const duCompte = await tx.arbre.findMany({ where: { userId } })
      const presentes = dejaPresentes('Arbre', duCompte, pretes.map((p) => p.donnees))
      const ecrireAchat = await achatsArbresImportes(tx, userId, new Set(duCompte.map((arbre) => arbre.id)))
      for (const [rang, { ancienId, illisibles, gpsRefuse, sansParcelle, suiviEnLot, sansOrigine, sansZone, sansPorteGreffe, donnees }] of pretes.entries()) {
        if (presentes.has(rang)) { dejaPresents++; continue }
        const arbre = await tx.arbre.create({ data: { ...donnees, userId } })
        if (Number.isInteger(ancienId) && !duCompte.some((a) => a.id === ancienId)) revenues.arbres.push(ancienId)
        if (await ecrireAchat(arbre)) ecarts.depenses++
        if (sansParcelle) ecarts.sansParcelle++
        if (suiviEnLot) ecarts.suivisEnLot++
        if (sansZone) ecarts.sansZone++
        if (sansOrigine) ecarts.sansOrigine++
        if (sansPorteGreffe) ecarts.sansPorteGreffe++
        if (gpsRefuse) ecarts.gps++
        ecarts.illisibles += illisibles.length
        stats.arbres++
      }
    }

    // Un traitement survit à la suppression des cultures et des arbres (registre),
    // et vise leur ancien numéro : son délai avant récolte ne bloque plus ceux qui
    // reviennent.
    if (revenues.cultures.length + revenues.planches.length + revenues.arbres.length > 0) {
      ecarts.traitements = await tx.intervention.count({ where: {
        userId, type: 'traitement_phyto', fait: true,
        OR: [
          { cultureId: { in: revenues.cultures } },
          { cultureId: null, plancheId: { in: revenues.planches } },
          { arbreId: { in: revenues.arbres } },
        ],
      } })
    }

    // Une référence retirée n'est pas un enregistrement importé. Garder ces
    // compteurs dans stats pour les clients existants, mais les sortir du bilan.
    const { culturesItpIgnore, culturesVarieteIgnore, ...enregistrements } = stats
    dejaPresents += fichesFertilisantDejaLa
    const totalImported = Object.values(enregistrements).reduce((a, b) => a + b, 0)
    // Les référentiels d'un fichier ne sont relus que pour un administrateur.
    // Pour tout autre compte ce ne sont pas des lignes « ignorées » : comptées,
    // elles noyaient les vraies pertes (« 1 importé, 2271 ignorés » pour une
    // seule fertilisation perdue, D171).
    const clesReferentiel = new Set<string>(LISTES_REFERENTIEL)
    const totalPropose = (Object.keys(enregistrements) as Array<keyof typeof enregistrements>)
      .filter((cle) => isAdmin || !clesReferentiel.has(cle))
      .reduce((total, cle) => total + (data[cle]?.length ?? 0), 0)
      + (isAdmin ? (data.associations ?? []).reduce((total, association) => total + (association.details?.length ?? 0), 0) : 0)
      // Les fiches de fertilisant de la ferme sont ses données, pas le référentiel commun.
      + fichesFertilisantProposees
    const ignores = totalPropose - totalImported - dejaPresents
    const referencesRetirees = culturesItpIgnore + culturesVarieteIgnore

    // Plus de plan d'arrosage généré à l'import (refonte du 2026-10-10) : le
    // besoin du jour se calcule depuis le bilan hydrique (src/lib/irrigation/a-arroser.ts).
    const irrigationsCreated = 0

    const bilan = {
      totalImported,
      ignores,
      dejaPresents,
      referencesRetirees,
      avertissements: pointsASavoir(ecarts),
      irrigationsCreated,
      stats,
    }
    if (apercu) throw new ApercuImport(bilan)
    return bilan
    }
    const result = await prisma.$transaction(importer, { timeout: 60000 }) // 60 second timeout for bulk import
      .catch((erreur) => {
        if (erreur instanceof ApercuImport) return erreur.bilan as Awaited<ReturnType<typeof importer>>
        throw erreur
      })
    const pluriel = (nombre: number) => (nombre > 1 ? 's' : '')
    const references = result.referencesRetirees > 1 ? `${result.referencesRetirees} itinéraires ou variétés absents de ce compte ont été retirés des cultures importées.`
      : result.referencesRetirees === 1 ? 'Un itinéraire ou une variété absent de ce compte a été retiré d’une culture importée.' : ''
    const reponse = {
      success: true,
      crees: result.totalImported,
      ignores: result.ignores,
      dejaPresents: result.dejaPresents,
      referencesRetirees: result.referencesRetirees,
      avertissements: result.avertissements,
      stats: {
        ...result.stats,
        irrigations: result.irrigationsCreated,
      },
    }
    if (apercu) {
      return NextResponse.json({ ...reponse, apercu: true, contenu: contenuDuFichier(data), avertissements: [...result.avertissements, ...(references ? [references] : [])] })
    }

    // Auto-compta (post-commit) : les fertilisations n'ont pas de route CRUD,
    // l'import est leur seul point de création. On génère ici les écritures
    // DepenseManuelle auto manquantes (helper idempotent), hors transaction
    // pour ne pas créer d'écritures en cas de rollback de l'import.
    let apportsExerciceClos = 0
    try {
      const { createDepenseFromFertilisation } = await import('@/lib/auto-compta')
      const [fertilisations, ecritures] = await Promise.all([
        prisma.fertilisation.findMany({
          where: { userId },
          select: { id: true, fertilisantId: true, quantite: true, date: true },
        }),
        prisma.depenseManuelle.findMany({
          where: { userId, sourceType: 'fertilisation', auto: true },
          select: { sourceId: true },
        }),
      ])
      const dejaCouvertes = new Set(ecritures.map((e) => e.sourceId))
      for (const f of fertilisations) {
        if (dejaCouvertes.has(f.id)) continue
        try {
          await createDepenseFromFertilisation(userId, f)
        } catch (erreur) {
          // Exercice clos : cet apport reste sans dépense, les autres années gardent la leur.
          if (exerciceClosDans(erreur) === null) throw erreur
          apportsExerciceClos++
        }
      }
    } catch (autoComptaError) {
      console.error('Auto-compta error (import fertilisations):', autoComptaError)
    }

    // Audit #53 : l'import crée cultures/récoltes/planches mais n'invalidait
    // pas le cache KPI → dashboard figé jusqu'à expiration.
    invalidateKpi(userId)
    irrigationCache.invalidateUser(userId)

    return NextResponse.json({
      ...reponse,
      message: `${compter(result.totalImported, ['enregistrement importé', 'enregistrements importés'])}`
        + (result.dejaPresents > 0 ? `, ${result.dejaPresents} déjà présent${pluriel(result.dejaPresents)} et laissé${pluriel(result.dejaPresents)} tel${pluriel(result.dejaPresents)} quel${pluriel(result.dejaPresents)}` : '')
        + (result.ignores > 0 ? `, ${result.ignores} ignoré${pluriel(result.ignores)}` : '')
        + (references ? `. ${references}` : '')
        + (apportsExerciceClos > 0 ? `. ${compter(apportsExerciceClos, ['apport d’un exercice clos reste sans dépense', 'apports d’exercices clos restent sans dépense'])}` : ''),
    })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    console.error('Erreur import:', error)
    return NextResponse.json(
      { error: "Erreur lors de l'import" },
      { status: 500 }
    )
  }
}
