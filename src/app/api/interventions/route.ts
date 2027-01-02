import { filtrePeriodeRegistreSoins } from '@/lib/elevage/date-registre-soin'
import { FicheModifieeAilleurs, INCREMENT_VERSION, lireVersionLue, versionFichePerimee } from '@/lib/api/version-fiche'
import { darIndicatifApresCorrection, MESSAGE_NATURE_AVEC_AMM, natureContreditAmm } from '@/lib/phyto/delai-avant-recolte'
import { verrouillerReglements } from '@/lib/comptabilite/verrou-reglements'
import { ErreurReglement } from '@/lib/comptabilite/monnaie'
/**
 * API Interventions
 * GET /api/interventions - Liste des interventions avec filtres
 * POST /api/interventions - Créer une intervention
 * PATCH /api/interventions - Modifier une intervention
 * DELETE /api/interventions - Supprimer une intervention
 */

import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { porteeDeCreation } from '@/lib/api/portee-creation'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { CODE_FICHE_CHANGEE, etatVuPerime, messageFicheChangee, vueVersion } from '@/lib/api/etat-vu'
import { invalidateKpi } from '@/lib/kpi'
import { whereArrosageNote } from '@/lib/irrigation/arrosages-notes'
import { apresDemain, MESSAGE_REALISEE_FUTURE } from '@/lib/interventions/date-realisee'
import { calculerStatsInterventions } from '@/lib/interventions/stats'
import { coutTotalCorrige, coutTotalIntervention, SOURCES_DEPENSE_INTERVENTION, type CoutsIntervention } from '@/lib/interventions/couts'
import { selectPrixFertilisant, valeurFertilisation } from '@/lib/comptabilite/valorisation-fertilisation'
import { irrigationCache } from '@/lib/irrigation-cache'
import { supprimerArrosageNote } from '@/lib/irrigation-recording'
import { lireAnnee } from '@/lib/api/annee'
import { refusDatesFiltre } from '@/lib/api/dates-filtre'
import { createDepenseFromIntervention, deleteAutoEntry } from '@/lib/auto-compta'
import { createInterventionSchema, updateInterventionSchema } from '@/lib/validations/intervention'
import { lieuIntervention, resoudreIdPlanche } from '@/lib/planches/resolution'
import { lotsRecoltesPendantLeDelai } from '@/lib/recolte/lots-sous-delai'
import { refusPlancheDUneAutreCulture, verifierReferencesIntervention } from '@/lib/interventions/references'
import { apportDIntervention, apportImporte, estFertilisation, poidsApport, SELECT_FERTILISANT_LU, TYPE_FERTILISATION, uniteImportee } from '@/lib/fertilisation/apports'
import { libelleFertilisant, lienFertilisant } from '@/lib/fertilisation/catalogue'
import { resoudreOperateurExploitation } from '@/lib/tracabilite/operateur-exploitation'
import {
  chargerContexteRegistre,
  contexteEstFige,
  mentionALaCreation,
  mentionApresRelecture,
} from '@/lib/tracabilite/contexte-registre'
import { refusUtilisation } from '@/lib/tracabilite/utilisation-semences'
import { jourCivilStocke } from '@/lib/jour-civil'
import {
  interventionAuRegistre,
  journaliserRectificationPhyto,
  motifRectification,
} from '@/lib/tracabilite/historique-phyto'
import { nomAnimal, nomLot } from '@/lib/elevage/cible'
import type { Prisma } from '@prisma/client'
import type { ZodError } from 'zod'
import { formatNombre } from '@/lib/format-utils'
import { filtreOperationsArbresVisibles } from '@/lib/verger/arbres-vivants'
import { cibleDe, SELECT_LOT_CIBLE } from '@/lib/verger/cible'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'

/**
 * Un refus de validation nomme le champ fautif : « Données invalides » seul
 * laissait l'utilisateur deviner (QA cmv2962ey, AMM « ABC » refusée sans dire
 * pourquoi). Le formulaire affiche `error` tel quel.
 */
function messageValidation(error: ZodError): string {
  const premiere = error.issues[0]
  if (!premiere) return 'Données invalides'
  const champ = premiere.path.filter((p) => typeof p === 'string').join('.')
  return champ ? `Données invalides — ${champ} : ${premiere.message}` : `Données invalides — ${premiere.message}`
}

/**
 * Ligne du registre fusionné, quelle que soit sa source (intervention saisie,
 * étape de culture, arrosage noté, fertilisation, opération d'arbre, soin).
 * Seuls les champs que le tri, les filtres et les statistiques lisent sont
 * nommés ; le reste est rendu tel quel.
 */
type EntreeRegistre = Record<string, unknown> & {
  id: number
  date: Date
  type: string
  fait: boolean
  cultureId: number | null
  dureeMinutes: number | null
  nbPersonnes: number | null
  coutTotal: number | null
  source: string
}

/** Lignes rendues à l'écran, les plus récentes ; `total` et `stats` portent sur toutes. */
const LIGNES_RENDUES = 500

/**
 * Espèce et variété d'une culture, réduites à ce que le registre affiche :
 * la ligne complète portait l'id de l'auteur d'une entrée partagée par un
 * autre compte (revue 2026-10-20).
 */
const SELECT_LIBELLE_REFERENTIEL = { select: { id: true, nom: true } } as const

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)
    const userId = session.user.id
    const type = searchParams.get('type')
    const dateFrom = searchParams.get('dateFrom')
    const dateTo = searchParams.get('dateTo')
    const fait = searchParams.get('fait')
    const refusDates = refusDatesFiltre(searchParams, 'dateFrom', 'dateTo')
    if (refusDates) return refusDates
    // Revue 2026-09-28 : `annee=all` (registre phyto du verger, qui n'a pas
    // d'exercice et perdait ses traitements de l'an passé au 1er janvier).
    const { annee, bornes } = lireAnnee(searchParams)
    // Dates saisies (« du… au… ») : elles remplacent l'année, pour toutes les
    // sources. Lues avec un jour de marge, puis triées au jour local plus bas.
    const JOUR_MS = 86_400_000
    const periodeSaisie = dateFrom || dateTo
      ? {
          ...(dateFrom ? { gte: new Date(new Date(dateFrom).getTime() - JOUR_MS) } : {}),
          ...(dateTo ? { lte: new Date(new Date(dateTo + 'T23:59:59').getTime() + JOUR_MS) } : {}),
        }
      : null
    const periode: { gte?: Date; lte?: Date } =
      periodeSaisie ?? bornes ?? { gte: new Date(annee, 0, 1), lte: new Date(annee, 11, 31, 23, 59, 59) }

    // Build where clause for manual interventions
    const where: Prisma.InterventionWhereInput = { userId }
    if (type) where.type = type
    // L'état se filtre plus bas, une fois les sources réunies : restreint ici, le filtre
    // « Planifiées » ne voyait pas le travail fait qui remplace une étape de culture.

    if (periodeSaisie || bornes) where.date = periode

    // === 1. Interventions manuelles (table Intervention) avec résolution noms ===
    const manualInterventions = await prisma.intervention.findMany({
      where,
      orderBy: { date: 'desc' },
      // Teneurs du fertilisant choisi : elles donnent les kilos qu'une fertilisation apporte.
      include: { fertilisant: { select: SELECT_FERTILISANT_LU } },
    })

    // Résoudre les noms des cultures et planches liées
    const manualCultureIds = [...new Set(manualInterventions.map(i => i.cultureId).filter(Boolean))] as number[]
    const manualPlancheIds = [...new Set(manualInterventions.map(i => i.plancheId).filter(Boolean))] as string[]
    const manualArbreIds = [...new Set(manualInterventions.map(i => i.arbreId).filter(Boolean))] as number[]

    const [refCultures, refPlanches, refArbres] = await Promise.all([
      manualCultureIds.length > 0 ? prisma.culture.findMany({
        where: { userId, id: { in: manualCultureIds } },
        include: { espece: SELECT_LIBELLE_REFERENTIEL, variete: SELECT_LIBELLE_REFERENTIEL, planche: true },
      }) : [],
      // `plancheId` historique : id OU nom de planche (cf. registre phyto).
      manualPlancheIds.length > 0 ? prisma.planche.findMany({
        where: { userId, OR: [{ id: { in: manualPlancheIds } }, { nom: { in: manualPlancheIds } }] },
      }) : [],
      manualArbreIds.length > 0 ? prisma.arbre.findMany({
        where: { userId, id: { in: manualArbreIds } },
      }) : [],
    ])

    const cultureMap = new Map(refCultures.map(c => [c.id, c]))
    const plancheMap = new Map<string, (typeof refPlanches)[number]>()
    for (const p of refPlanches) {
      plancheMap.set(p.id, p)
      if (p.nom) plancheMap.set(p.nom, p)
    }
    const arbreMap = new Map(refArbres.map(a => [a.id, a]))

    // Format manual interventions with source marker and resolved names
    const formattedManual = manualInterventions.map((i) => {
      const cult = i.cultureId ? cultureMap.get(i.cultureId) : null
      const planche = i.plancheId ? plancheMap.get(i.plancheId) : null
      const arbre = i.arbreId ? arbreMap.get(i.arbreId) : null
      const { fertilisant, ...ligne } = i
      return {
        ...ligne,
        // Kilos de N, P2O5 et K2O d'une fertilisation, ou la raison de leur absence.
        apport: estFertilisation(i.type) ? poidsApport(apportDIntervention({ ...ligne, fertilisant: fertilisant ?? null }, null)) : null,
        source: 'intervention' as const,
        sourceLabel: null as string | null,
        cultureNom: cult ? `${cult.espece?.nom ?? cult.espece?.id ?? '?'}${cult.variete ? ' - ' + (cult.variete.nom ?? cult.variete.id) : ''}` : (arbre ? arbre.nom : null),
        plancheNom: lieuIntervention(i.plancheId, planche, cult?.planche, i.fait)?.nom || null,
        // Planifiée, elle suit la culture : le formulaire propose la planche nommée ici.
        ...(!i.fait && cult?.planche ? { plancheId: cult.planche.id } : {}),
      }
    })

    // === 2. Cultures : semis et plantations planifiés + réalisés ===
    // Chaque étape va dans l'année de SA date : l'ail planté en octobre 2026 se
    // récolte au registre de 2027, quelle que soit la saison de la culture.
    const cultures = await prisma.culture.findMany({
      where: {
        userId,
        OR: [{ dateSemis: periode }, { datePlantation: periode }, { dateRecolte: periode }],
      },
      include: {
        espece: SELECT_LIBELLE_REFERENTIEL,
        variete: SELECT_LIBELLE_REFERENTIEL,
        planche: true,
      },
    })

    const dansPeriode = (date: Date | null): date is Date =>
      date !== null && (!periode.gte || date >= periode.gte) && (!periode.lte || date <= periode.lte)
    const cultureEntries: EntreeRegistre[] = []
    for (const c of cultures) {
      const cultureLabel = `${c.espece?.nom ?? c.espece?.id ?? '?'}${c.variete ? ' - ' + (c.variete.nom ?? c.variete.id) : ''}`
      const plancheLabel = c.planche?.nom || null

      // Semis planifié ou réalisé
      if (dansPeriode(c.dateSemis)) {
        const entry = {
          id: c.id * 100000 + 1, // virtual ID
          date: c.dateSemis,
          type: 'semis',
          cultureId: c.id,
          plancheId: c.plancheId,
          arbreId: null,
          description: `Semis ${cultureLabel}${plancheLabel ? ' sur ' + plancheLabel : ''}`,
          dureeMinutes: null,
          nbPersonnes: null,
          coutMainOeuvre: null,
          coutTotal: null,
          datePrevue: c.dateSemis,
          fait: c.semisFait,
          produitPhyto: null, numAMM: null, cibleTraitement: null,
          doseAppliquee: null, uniteDose: null, surfaceTraitee: null,
          dar: null, delaiReentree: null, conditionsMeteo: null,
          intrantNom: null, intrantQuantite: null, intrantUnite: null,
          intrantCout: null, intrantNumLot: null,
          notes: null,
          createdAt: c.createdAt,
          updatedAt: c.updatedAt,
          source: 'culture' as const,
          sourceLabel: `Culture #${c.id}`,
          cultureNom: cultureLabel,
          plancheNom: plancheLabel,
        }
        cultureEntries.push(entry)
      }

      // Plantation planifiée ou réalisée
      if (dansPeriode(c.datePlantation)) {
        const entry = {
          id: c.id * 100000 + 2,
          date: c.datePlantation,
          type: 'plantation',
          cultureId: c.id,
          plancheId: c.plancheId,
          arbreId: null,
          description: `Plantation ${cultureLabel}${plancheLabel ? ' sur ' + plancheLabel : ''}`,
          dureeMinutes: null,
          nbPersonnes: null,
          coutMainOeuvre: null,
          coutTotal: null,
          datePrevue: c.datePlantation,
          fait: c.plantationFaite,
          produitPhyto: null, numAMM: null, cibleTraitement: null,
          doseAppliquee: null, uniteDose: null, surfaceTraitee: null,
          dar: null, delaiReentree: null, conditionsMeteo: null,
          intrantNom: null, intrantQuantite: null, intrantUnite: null,
          intrantCout: null, intrantNumLot: null,
          notes: null,
          createdAt: c.createdAt,
          updatedAt: c.updatedAt,
          source: 'culture' as const,
          sourceLabel: `Culture #${c.id}`,
          cultureNom: cultureLabel,
          plancheNom: plancheLabel,
        }
        cultureEntries.push(entry)
      }

      // Récolte planifiée ou réalisée
      if (dansPeriode(c.dateRecolte)) {
        const entry = {
          id: c.id * 100000 + 3,
          date: c.dateRecolte,
          type: 'recolte',
          cultureId: c.id,
          plancheId: c.plancheId,
          arbreId: null,
          description: `Récolte ${cultureLabel}${plancheLabel ? ' sur ' + plancheLabel : ''}`,
          dureeMinutes: null,
          nbPersonnes: null,
          coutMainOeuvre: null,
          coutTotal: null,
          datePrevue: c.dateRecolte,
          fait: c.recolteFaite,
          produitPhyto: null, numAMM: null, cibleTraitement: null,
          doseAppliquee: null, uniteDose: null, surfaceTraitee: null,
          dar: null, delaiReentree: null, conditionsMeteo: null,
          intrantNom: null, intrantQuantite: null, intrantUnite: null,
          intrantCout: null, intrantNumLot: null,
          notes: null,
          createdAt: c.createdAt,
          updatedAt: c.updatedAt,
          source: 'culture' as const,
          sourceLabel: `Culture #${c.id}`,
          cultureNom: cultureLabel,
          plancheNom: plancheLabel,
        }
        cultureEntries.push(entry)
      }
    }

    // === 3. Arrosages notés ===
    // Refonte de l'arrosage (2026-10-10) : seuls les arrosages réellement notés
    // vont au registre. Les reliquats de l'ancien plan (passages en attente ou
    // périmés affichés « Planifié », auto-validations par la pluie) n'étaient
    // pas des interventions.
    const irrigations = await prisma.irrigationPlanifiee.findMany({
      where: {
        userId,
        AND: [whereArrosageNote(), { datePrevue: periode }],
      },
      include: {
        culture: { include: { espece: SELECT_LIBELLE_REFERENTIEL, planche: true } },
      },
    })

    const irrigationEntries = irrigations.map((ir) => ({
      id: ir.id * 100000 + 10,
      date: ir.dateEffective || ir.datePrevue,
      type: 'arrosage',
      cultureId: ir.cultureId,
      plancheId: ir.culture?.plancheId || null,
      arbreId: null,
      description: `Irrigation ${ir.culture?.espece?.nom || ir.culture?.espece?.id || 'culture #' + ir.cultureId}${ir.culture?.planche ? ' sur ' + ir.culture.planche.nom : ''}`,
      dureeMinutes: null,
      nbPersonnes: null,
      coutMainOeuvre: null,
      coutTotal: null,
      datePrevue: ir.datePrevue,
      fait: ir.fait,
      // Passage abandonné (manqué de plus d'un cycle) : le registre doit
      // pouvoir le distinguer d'un arrosage réalisé.
      perimee: ir.perimee,
      produitPhyto: null, numAMM: null, cibleTraitement: null,
      doseAppliquee: null, uniteDose: null, surfaceTraitee: null,
      dar: null, delaiReentree: null, conditionsMeteo: null,
      intrantNom: null, intrantQuantite: null, intrantUnite: null,
      intrantCout: null, intrantNumLot: null,
      notes: ir.notes,
      createdAt: ir.createdAt,
      updatedAt: ir.updatedAt,
      source: 'irrigation' as const,
      sourceLabel: `Irrigation #${ir.id}`,
      // Trace « Noter » : modifiable (complétée en intervention) ou supprimable
      // depuis le registre (ticket QA cmv2rfmzl).
      irrigationId: ir.id,
      cultureNom: ir.culture?.espece?.nom || ir.culture?.espece?.id || null,
      plancheNom: ir.culture?.planche?.nom || null,
    }))

    // === 4. Fertilisations ===
    const fertilisations = await prisma.fertilisation.findMany({
      where: {
        userId,
        date: periode,
      },
      include: {
        planche: true,
        fertilisant: { select: { ...SELECT_FERTILISANT_LU, ...selectPrixFertilisant(userId) } },
      },
    })

    const fertilisationEntries = fertilisations.map((f) => ({
      apport: f.fertilisant ? poidsApport(apportImporte(f)) : null,
      id: f.id * 100000 + 20,
      date: f.date,
      type: 'fertilisation',
      cultureId: null,
      plancheId: f.plancheId,
      arbreId: null,
      description: `${f.fertilisant?.nom || 'Fertilisation'} - ${formatNombre(f.quantite, 3)} ${uniteImportee(f.fertilisant?.type)} sur ${f.planche?.nom || '?'}`,
      dureeMinutes: null,
      nbPersonnes: null,
      coutMainOeuvre: null,
      coutTotal: valeurFertilisation(f),
      datePrevue: null,
      fait: true,
      produitPhyto: null, numAMM: null, cibleTraitement: null,
      doseAppliquee: null, uniteDose: null, surfaceTraitee: null,
      dar: null, delaiReentree: null, conditionsMeteo: null,
      intrantNom: f.fertilisant?.nom || null,
      intrantQuantite: f.quantite,
      intrantUnite: uniteImportee(f.fertilisant?.type),
      intrantCout: valeurFertilisation(f),
      intrantNumLot: null,
      notes: f.notes,
      createdAt: f.createdAt,
      updatedAt: f.createdAt,
      source: 'fertilisation' as const,
      sourceLabel: `Fertilisation #${f.id}`,
      cultureNom: null,
      plancheNom: f.planche?.nom || null,
    }))

    // === 5. Operations arbres ===
    // Même liste que Verger > Opérations : un travail prévu sur un arbre mort ou
    // un lot clos n'attend plus rien.
    const opsArbres = await prisma.operationArbre.findMany({
      where: {
        ...filtreOperationsArbresVisibles(userId),
        // Une greffe ou un traitement seulement proposé n'est pas une intervention ; noté fait, il en est une.
        AND: [{ OR: [{ fait: true }, { aConfirmer: false }] }],
        date: periode,
      },
      include: { arbre: { select: { id: true, nom: true } }, lotArbres: { select: SELECT_LOT_CIBLE } },
    })

    const arbreEntries = opsArbres.map((op) => ({
      id: op.id * 100000 + 30,
      date: op.date,
      type: op.type === 'traitement' ? 'traitement_phyto' : op.type === 'taille' ? 'taille' : op.type === 'fertilisation' ? 'fertilisation' : 'autre',
      cultureId: null,
      plancheId: null,
      arbreId: op.arbreId,
      description: `${op.description || op.type} - ${cibleDe(op).libelle}`,
      dureeMinutes: null,
      nbPersonnes: null,
      coutMainOeuvre: null,
      coutTotal: op.cout,
      datePrevue: op.datePrevue,
      fait: op.fait,
      produitPhyto: op.type === 'traitement' ? op.produit : null,
      numAMM: null, cibleTraitement: null,
      doseAppliquee: op.quantite, uniteDose: op.unite,
      surfaceTraitee: null,
      // Contre-revue B11 : DAR de l'étiquette saisi sur un traitement d'arbre.
      dar: op.type === 'traitement' ? op.dar ?? null : null, delaiReentree: null, conditionsMeteo: null,
      intrantNom: op.produit,
      intrantQuantite: op.quantite,
      intrantUnite: op.unite,
      intrantCout: op.cout,
      intrantNumLot: null,
      notes: op.notes,
      createdAt: op.createdAt,
      updatedAt: op.createdAt,
      source: 'operation_arbre' as const,
      sourceLabel: `Operation arbre #${op.id}`,
      cultureNom: null,
      plancheNom: null,
    }))

    // === 6. Soins animaux ===
    const soins = await prisma.soinAnimal.findMany({
      where: {
        userId,
        // Un parage saisi en décembre pour janvier compte à sa date prévue, comme au registre des soins.
        ...filtrePeriodeRegistreSoins(periode),
      },
      include: {
        animal: true,
        lot: true,
      },
    })

    const soinEntries = soins.map((s) => ({
      id: s.id * 100000 + 40,
      date: s.date,
      type: 'autre',
      cultureId: null,
      plancheId: null,
      arbreId: null,
      description: `Soin ${s.type} - ${s.animal ? nomAnimal(s.animal) : s.lot ? nomLot(s.lot) : 'Animal'}${s.description ? ' : ' + s.description : ''}`,
      dureeMinutes: null,
      nbPersonnes: null,
      coutMainOeuvre: null,
      coutTotal: s.cout,
      datePrevue: s.datePrevue,
      fait: s.fait,
      produitPhyto: null, numAMM: null, cibleTraitement: null,
      doseAppliquee: null, uniteDose: null, surfaceTraitee: null,
      dar: null, delaiReentree: null, conditionsMeteo: null,
      intrantNom: s.produit,
      intrantQuantite: s.quantite,
      intrantUnite: s.unite,
      intrantCout: s.cout,
      intrantNumLot: s.numeroLotMedicament,
      notes: s.notes,
      createdAt: s.createdAt,
      updatedAt: s.createdAt,
      source: 'soin_animal' as const,
      sourceLabel: `Soin #${s.id}`,
      cultureNom: null,
      plancheNom: null,
    }))

    // === Merge all sources ===
    let allEntries: EntreeRegistre[] = [
      ...formattedManual,
      ...cultureEntries,
      ...irrigationEntries,
      ...fertilisationEntries,
      ...arbreEntries,
      ...soinEntries,
    ]

    // Filtre de période, en journées civiles LOCALES.
    //
    // QA cmsqmoqno (2026-08-12) : le registre filtré perdait des lignes en
    // silence. `new Date("2026-08-12")` est parsé en UTC (minuit Z), alors que
    // les échéances générées sont ancrées à minuit LOCAL, donc stockées à
    // 22:00 Z la veille en été. Une irrigation prévue le 12/08 à 00:00 locale
    // tombait avant la borne basse et disparaissait — tandis que la borne
    // haute, elle, était parsée en local (`+ 'T23:59:59'`). Les deux bornes ne
    // vivaient pas dans le même fuseau.
    //
    // Un registre qui retire des lignes sans le dire ne peut plus servir de
    // registre : on compare désormais des jours civils locaux des deux côtés.
    const jourLocalDe = (valeur: Date) =>
      Date.UTC(valeur.getFullYear(), valeur.getMonth(), valeur.getDate())
    const jourLocalDepuisSaisie = (saisie: string) => {
      const [annee, mois, jour] = saisie.split('-').map(Number)
      return Number.isFinite(annee) && Number.isFinite(mois) && Number.isFinite(jour)
        ? Date.UTC(annee, mois - 1, jour)
        : null
    }

    if (dateFrom) {
      const from = jourLocalDepuisSaisie(dateFrom)
      if (from !== null) {
        allEntries = allEntries.filter((e) => jourLocalDe(new Date(e.date)) >= from)
      }
    }
    if (dateTo) {
      const to = jourLocalDepuisSaisie(dateTo)
      if (to !== null) {
        allEntries = allEntries.filter((e) => jourLocalDe(new Date(e.date)) <= to)
      }
    }

    // Le même passage noté deux fois (étape de la culture, puis intervention saisie, plus complète) ne fait qu'une
    // ligne. On sème et on plante une culture une fois : le jour noté peut différer du jour prévu. On la récolte
    // plusieurs fois : là, le jour compte aussi, sinon prévoir une seconde récolte masquait la première, déjà pesée
    // (fiche du 2027-01-02). Un travail seulement prévu ne remplace jamais une étape faite. Après le filtre de
    // période : lue avec un jour de marge, une saisie de la veille masquait l'étape, puis sortait à son tour.
    const passage = (e: { cultureId: number | null; type: string; date: Date }) =>
      `${e.cultureId}-${e.type}${e.type === 'recolte' ? `-${jourCivilStocke(e.date)}` : ''}`
    const saisies = new Map<string, boolean>()
    for (const m of allEntries) if (m.source === 'intervention' && m.cultureId && m.type) saisies.set(passage(m), m.fait || saisies.get(passage(m)) === true)
    allEntries = allEntries.filter((e) => {
      if (e.source !== 'culture') return true
      const saisieFaite = saisies.get(passage(e))
      return saisieFaite === undefined || (e.fait && !saisieFaite)
    })

    // Apply type filter on merged data
    if (type) {
      allEntries = allEntries.filter((e) => e.type === type)
    }

    // Apply fait filter on merged data
    if (fait === 'true') {
      allEntries = allEntries.filter((e) => e.fait === true)
    } else if (fait === 'false') {
      allEntries = allEntries.filter((e) => e.fait === false)
    }

    // Sort by date desc
    allEntries.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())

    const stats = calculerStatsInterventions(allEntries)

    // `porteeSaisie` : sous elle, l'écran garde la clé d'une intervention envoyée jusqu'à sa réponse. Réponse
    // perdue, page rechargée, le même binage ressaisi doublait les heures, la dépense et le FEC (fiche du 2026-12-31).
    return NextResponse.json({ data: allEntries.slice(0, LIGNES_RENDUES), stats, total: allEntries.length, porteeSaisie: porteeDeCreation('intervention', session) })
  } catch (err) {
    if (err instanceof ErreurReglement) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('Erreur GET /api/interventions:', err)
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 })
  }
}

/** L'arrosage noté à remplacer n'existe plus : un autre envoi l'a déjà complété. */
class ArrosageDejaComplete extends Error {}

/**
 * Lots déjà récoltés pendant le délai du traitement noté ou redaté (`lots-sous-delai.ts`) ; rien sinon. Lu après
 * l'écriture : un échec de cette lecture ne fait pas passer pour perdue une intervention enregistrée. À la correction,
 * seulement si le traitement, son jour, son délai ou son lieu changent : une note corrigée ne répète pas l'alerte.
 */
const JUGES_PAR_LE_DELAI = ['type', 'fait', 'date', 'dar', 'darIndicatif', 'produitPhytoId', 'produitPhyto', 'numAMM', 'natureProduit', 'geste', 'cultureId', 'plancheId', 'parcelleId', 'arbreId'] as const
type Jugee = { id: number } & Partial<Record<(typeof JUGES_PAR_LE_DELAI)[number], unknown>>
async function aVerifier(userId: string, apres: Jugee, avant?: Jugee) {
  if (apres.type !== 'traitement_phyto' || apres.fait === false) return {}
  const valeur = (v: unknown) => (v instanceof Date ? v.getTime() : v ?? null)
  if (avant && JUGES_PAR_LE_DELAI.every((champ) => valeur(avant[champ]) === valeur(apres[champ]))) return {}
  try {
    const trouves = await lotsRecoltesPendantLeDelai(prisma, userId, apres.id)
    return trouves ? { recoltesAVerifier: trouves } : {}
  } catch (err) {
    console.error('Récoltes pendant le délai d’un traitement : lecture en échec', err)
    return {}
  }
}

// L'intervention gardée sous sa clé peut avoir été supprimée depuis : le réessai le dit, sans la refaire.
export const POST = creationRejouable(creer, {
  encoreLa: async (corps, userId) => {
    const id = corps && typeof corps === 'object' && !Array.isArray(corps) ? corps.id : null
    return typeof id !== 'number' || (await prisma.intervention.count({ where: { id, userId } })) > 0
  },
})

async function creer(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const body = await request.json()
    const parsed = createInterventionSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: messageValidation(parsed.error), details: parsed.error.flatten() },
        { status: 400 }
      )
    }

    const userId = session.user.id
    const d = parsed.data
    // Réalisée dans le futur : refusée (ticket QA cmv3jatw8, `date-realisee.ts`).
    if (d.fait && apresDemain(d.date)) {
      return NextResponse.json({ error: MESSAGE_REALISEE_FUTURE }, { status: 400 })
    }
    const refusSemences = refusUtilisation(d.type, d.utilisationPhyto)
    if (refusSemences) return NextResponse.json({ error: refusSemences, champ: 'utilisationPhyto' }, { status: 400 })
    const references = await verifierReferencesIntervention(prisma, userId, d)
    if (!references.ok) return NextResponse.json({ error: references.error, champ: references.champ }, { status: 400 })
    const plancheIdNormalise = references.plancheId ?? null
    const contradiction = await refusPlancheDUneAutreCulture(prisma, userId, { cultureId: d.cultureId, plancheId: plancheIdNormalise })
    if (contradiction) return NextResponse.json(contradiction, { status: 400 })
    const phyto = await verifierChampsPhyto(userId, d)
    if ('refus' in phyto) return NextResponse.json({ error: phyto.refus, champ: phyto.champ }, { status: 400 })
    // Fertilisant choisi au catalogue : ses teneurs donneront les kg de N, P2O5
    // et K2O apportés. Il n'accompagne qu'une fertilisation.
    const lien = await lienFertilisant(prisma, userId, d.type, d.fertilisantId)
    if ('refus' in lien) return NextResponse.json({ error: lien.refus, champ: 'fertilisantId' }, { status: 400 })
    // Produit choisi au référentiel : son nom, son AMM et son DAR sont COPIÉS
    // sur le traitement au jour de la saisie (revue de conformité du
    // 2026-11-12, C4) ; une mise à jour ultérieure du référentiel ne
    // réécrit plus ce traitement au registre.
    const ref = phyto.produit
    // CR-DAR-01 : la nature déclarée décide du contrôle du délai avant récolte ;
    // un numéro d'AMM (saisi ou copié du référentiel) la contredit.
    if (natureContreditAmm(d.natureProduit, d.numAMM ?? ref?.amm)) {
      return NextResponse.json({ error: MESSAGE_NATURE_AVEC_AMM, champ: 'natureProduit' }, { status: 400 })
    }

    const remplace = Number(body.remplaceArrosageNoteId)
    const intervention = await prisma.$transaction(async tx => {
      await verrouillerReglements(tx, session!.user.id)
      // Contexte du registre (culture, localisation, conduite biologique)
      // figé au jour de l'enregistrement d'un traitement (C4).
      const contexte = d.type === 'traitement_phyto' || d.utilisationPhyto != null
        ? await chargerContexteRegistre(tx, userId, {
            cultureId: d.cultureId ?? null,
            plancheId: plancheIdNormalise,
            arbreId: d.arbreId ?? null,
          }, d.date)
        : null
      // Semences : la saisie prime sur la déduction ; la provenance de chaque
      // mention est gardée pour qu'une déduction ne survive pas au retrait
      // de sa source (contre-revue ADV89-2).
      const cultureALaCreation = mentionALaCreation(d.cultureRegistre, contexte?.cultureRegistre)
      const bioALaCreation = mentionALaCreation(d.conduiteBio, contexte?.conduiteBio)
      const intervention = await tx.intervention.create({
        data: {
          userId,
          date: d.date,
          type: d.type,
          cultureId: d.cultureId ?? null,
          plancheId: plancheIdNormalise,
          arbreId: d.arbreId ?? null,
          description: d.description ?? null,
          dureeMinutes: d.dureeMinutes ?? null,
          nbPersonnes: d.nbPersonnes,
          coutMainOeuvre: d.coutMainOeuvre ?? null,
          coutTotal: coutTotalIntervention(d),
          datePrevue: d.datePrevue ?? null,
          fait: d.fait,
          // Phyto fields
          produitPhyto: d.produitPhyto ?? ref?.nomCommercial ?? null,
          numAMM: d.numAMM ?? ref?.amm ?? null,
          cibleTraitement: d.cibleTraitement ?? null,
          doseAppliquee: d.doseAppliquee ?? null,
          uniteDose: d.uniteDose ?? null,
          surfaceTraitee: d.surfaceTraitee ?? null,
          // Revue QA du lot dar-cadre-legal-blocage : le délai du catalogue
          // (ordre de grandeur générique) n'est plus recopié ici. `dar` ne
          // porte que le délai SAISI, seul opposable à la vente ; le catalogue
          // reste lu comme indication par le contrôle du délai.
          dar: d.dar ?? null,
          delaiReentree: d.delaiReentree ?? null,
          conditionsMeteo: d.conditionsMeteo ?? null,
          // Intrant fields
          // Sans nom saisi, celui du fertilisant choisi : la ligne reste lisible
          // au registre, et le reste si la fiche disparaît du catalogue.
          intrantNom: d.intrantNom?.trim() ? d.intrantNom : lien.fertilisant?.libelle ?? d.intrantNom ?? null,
          intrantQuantite: d.intrantQuantite ?? null,
          intrantUnite: d.intrantUnite ?? null,
          intrantCout: d.intrantCout ?? null,
          intrantNumLot: d.intrantNumLot ?? null,
          fertilisantId: lien.fertilisant?.id ?? null,
          notes: d.notes ?? null,
          // PROMPT 11 LOT B/D — Traçabilité PBI (justification + lien observation)
          justification: d.justification ?? null,
          observationLieeId: d.observationLieeId ?? null,
          volumeBouillieLHa: d.volumeBouillieLHa ?? null,
          temperatureC: d.temperatureC ?? null,
          ventKmh: d.ventKmh ?? null,
          hygrometriePct: d.hygrometriePct ?? null,
          produitPhytoId: d.produitPhytoId ?? null,
          natureProduit: d.natureProduit ?? null,
          // QA 2026-07-30 — ZNT : colonnes déjà présentes en base et restituées par
          // l'export du registre, mais jamais écrites par cette route.
          zntDistanceM: d.zntDistanceM ?? null,
          zntRespectee: d.zntRespectee ?? null,
          // Revue de conformité du 2026-11-12 (C8) : acceptés par le schéma
          // mais jamais écrits jusque-là.
          operateurId: phyto.operateurId,
          certiphytoNum: d.certiphytoNum ?? null,
          certiphytoValidite: d.certiphytoValidite ?? null,
          // Arrêté du 24 décembre 2025, annexe I : mentions « le cas échéant ».
          stadeBBCH: d.stadeBBCH ?? null,
          heureDebut: d.heureDebut ?? null,
          heureFin: d.heureFin ?? null,
          rentreeAnticipee: d.rentreeAnticipee ?? null,
          siretBeneficiaire: d.siretBeneficiaire ?? null,
          ...(contexte
            ? {
                ...contexte,
                // Figé, même si les trois mentions sont vides (ADV89-1).
                contexteFige: true,
                origineCultureRegistre: contexte.cultureRegistre != null ? 'deduite' : null,
                origineConduiteBio: contexte.conduiteBio != null ? 'deduite' : null,
              }
            : {}),
          // Annexe II, tableaux C et D : semences et plants traités. La
          // dénomination de la culture et la conduite biologique saisies
          // complètent ce que les fiches ne donnent pas ; les substances
          // actives sont copiées du référentiel au jour de la saisie.
          ...(d.utilisationPhyto != null
            ? {
                utilisationPhyto: d.utilisationPhyto,
                substancesActives: d.substancesActives ?? ref?.substanceActive ?? null,
                quantiteSemences: d.quantiteSemences ?? null,
                uniteQuantiteSemences: d.uniteQuantiteSemences ?? null,
                densiteSemis: d.densiteSemis ?? null,
                uniteDensiteSemis: d.uniteDensiteSemis ?? null,
                gpsLat: d.gpsLat ?? null,
                gpsLng: d.gpsLng ?? null,
                rpgIlot: d.rpgIlot ?? null,
                rpgParcelle: d.rpgParcelle ?? null,
                rpgCommuneInsee: d.rpgCommuneInsee?.toUpperCase() ?? null,
                cultureRegistre: cultureALaCreation.valeur,
                origineCultureRegistre: cultureALaCreation.origine,
                conduiteBio: bioALaCreation.valeur,
                origineConduiteBio: bioALaCreation.origine,
              }
            : {}),
        },
      })

      if (intervention.coutTotal && intervention.coutTotal > 0) {
        await createDepenseFromIntervention(userId, intervention, tx)
      }
      // « Modifier » un arrosage noté : l'intervention complète (volume, durée)
      // remplace la trace « Noter », sans double compte (ticket QA cmv2rfmzl).
      // Seulement pour un arrosage réalisé : une intervention « planifiée » ne
      // remplace pas un arrosage qui a eu lieu. La trace est retirée DANS la
      // transaction, sous le verrou par compte pris plus haut : un second
      // onglet qui complète le même arrosage ne trouve plus la trace, et rien
      // n'est créé (double volume au registre, équipe debug, D265).
      if (intervention.type === 'arrosage' && intervention.fait && Number.isInteger(remplace) && remplace > 0) {
        const retrait = await supprimerArrosageNote({ userId, traceId: remplace, db: tx })
        if (!retrait.supprime) throw new ArrosageDejaComplete()
      }
      return intervention
    })

    // Un arrosage saisi ici nourrit le bilan hydrique (ticket QA cmv2rdmdn).
    invalidateKpi(userId)
    irrigationCache.invalidateUser(userId)

    return NextResponse.json({ ...intervention, ...(await aVerifier(userId, intervention)) }, { status: 201 })
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    if (err instanceof ArrosageDejaComplete) {
      return NextResponse.json(
        { error: "Cet arrosage noté a déjà été complété ou supprimé (autre onglet ?). Rien n'a été enregistré : rechargez la page." },
        { status: 409 },
      )
    }
    if (err instanceof ErreurReglement) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('Erreur POST /api/interventions:', err)
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 })
  }
}

export async function PATCH(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const body = await request.json()
    const userId = session.user.id
    const { id, versionLue: _versionEnvoyee, ...updates } = body
    void _versionEnvoyee

    if (!id) {
      return NextResponse.json({ error: 'ID requis' }, { status: 400 })
    }
    const lectureVersion = lireVersionLue(body)
    if (!lectureVersion.ok) return NextResponse.json({ error: lectureVersion.erreur }, { status: 400 })
    const versionLue = lectureVersion.version

    // QA cmsjk2k5n — le PATCH ne validait rien (contrairement au POST) : une
    // dose ou une surface négative (−1 L/ha, −10 m²) était persistée telle
    // quelle. On valide les champs modifiés via le schéma (mêmes contraintes
    // que la création, dont `min(0)` sur les valeurs numériques) avant d'écrire.
    const parsedUpdates = updateInterventionSchema.safeParse({ id: parseInt(id), ...updates })
    if (!parsedUpdates.success) {
      return NextResponse.json(
        { error: messageValidation(parsedUpdates.error), details: parsedUpdates.error.flatten() },
        { status: 400 },
      )
    }

    // Lecture préalable hors verrou : seulement pour répondre 404 sans ouvrir
    // de transaction. Toute décision qui dépend de l'état de l'intervention
    // est prise plus bas sur sa RELECTURE sous verrou (revues QA/ADV73 : une
    // correction des notes ayant lu un délai indicatif réécrivait cet état
    // périmé après une confirmation expresse concurrente).
    const trouvee = await prisma.intervention.findFirst({
      where: { id: parseInt(id), userId },
      select: { id: true },
    })

    if (!trouvee) {
      return NextResponse.json({ error: 'Intervention non trouvée' }, { status: 404 })
    }

    // Revue de conformité du 2026-11-12 (C8) : la persistance lit les valeurs
    // VALIDÉES (le corps brut transformait un DAR numérique 0 en NULL et
    // ignorait référence produit, météo structurée, opérateur, certificat et
    // observation liée). Un champ absent du corps n'est pas touché ; présent
    // et vide, il est effacé ; zéro reste zéro.
    const v = parsedUpdates.data
    const present = (champ: string) => champ in updates
    // Références de l'exploitation (opérateur, produit, observation) : elles
    // ne dépendent pas de l'état de l'intervention.
    const phyto = await verifierChampsPhyto(userId, {
      operateurId: 'operateurId' in updates ? v.operateurId : undefined,
      produitPhytoId: 'produitPhytoId' in updates ? v.produitPhytoId : undefined,
      observationLieeId: 'observationLieeId' in updates ? v.observationLieeId : undefined,
    })
    if ('refus' in phyto) return NextResponse.json({ error: phyto.refus, champ: phyto.champ }, { status: 400 })

    let avant: Jugee | undefined
    const updated = await prisma.$transaction(async tx => {
      await verrouillerReglements(tx, session!.user.id)
      // Les écritures d'une même exploitation sont sérialisées par ce verrou :
      // la ligne relue ici est l'état courant sur lequel tout se décide
      // (provenance du délai, contrôles, contexte du registre, journal).
      // Le verrou ci-dessus n'arrête que les écritures qui le prennent : la
      // ligne est verrouillée pour que la version lue soit celle qu'on écrit.
      await tx.$queryRaw`SELECT id FROM interventions WHERE id = ${parseInt(id)} AND user_id = ${userId} FOR UPDATE`
      const existing = await tx.intervention.findFirst({ where: { id: parseInt(id), userId } })
      if (!existing) throw new RefusModification('Intervention non trouvée', 404)
      if (versionFichePerimee(versionLue, existing)) throw new FicheModifieeAilleurs('Intervention', existing.version)
      // Sans version lue (écran ouvert avant la mise à jour), « Marquer fait » n'envoie que `fait` et
      // `date`. Sur une intervention déjà faite un autre jour, il ne ferait que la redater à aujourd'hui,
      // et sa dépense avec elle (fiche du 2026-12-31) : même refus, l'écran relit.
      const champsEnvoyes = Object.keys(updates)
      if (versionLue === undefined && existing.fait && updates.fait === true && typeof updates.date === 'string'
        && champsEnvoyes.every((champ) => champ === 'fait' || champ === 'date')
        && updates.date.slice(0, 10) !== jourCivilStocke(existing.date)) {
        throw new FicheModifieeAilleurs('Intervention', existing.version)
      }

      // Seules les références modifiées sont revalidées : sans clé étrangère, une
      // culture supprimée ou une planche renommée depuis la saisie reste stockée,
      // le formulaire la renvoie telle quelle et toute correction tombait en 400.
      const referenceChange = (champ: 'cultureId' | 'arbreId' | 'plancheId') =>
        champ in updates && (v[champ] ?? null) !== existing[champ]
      const references = await verifierReferencesIntervention(tx, userId, {
        ...(referenceChange('cultureId') ? { cultureId: v.cultureId } : {}),
        ...(referenceChange('arbreId') ? { arbreId: v.arbreId } : {}),
        ...(referenceChange('plancheId') ? { plancheId: v.plancheId } : {}),
      })
      if (!references.ok) throw new RefusModification(references.error, 400, references.champ)
      // Jugé seulement si l'un des deux change : une culture déplacée depuis ne bloque pas la correction d'un coût.
      if (referenceChange('cultureId') || referenceChange('plancheId')) {
        // Ancienne ligne qui cite sa planche par son nom : le formulaire renvoie l'identifiant, c'est la même planche.
        const plancheAvant = existing.plancheId ? await resoudreIdPlanche(tx, existing.plancheId, userId) : null
        const plancheFinale = referenceChange('plancheId') ? references.plancheId ?? null : plancheAvant
        if (referenceChange('cultureId') || plancheFinale !== plancheAvant) {
          const contradiction = await refusPlancheDUneAutreCulture(tx, userId, { cultureId: present('cultureId') ? v.cultureId : existing.cultureId, plancheId: plancheFinale })
          if (contradiction) throw new RefusModification(contradiction.error, 400, contradiction.champ)
        }
      }

      // Réalisée, elle se fixe sur la planche où est la culture : prévue au levant, la culture déplacée au couchant
      // puis traitée, le registre aurait désigné le levant (contre-relecture du 2027-01-01).
      const realisee = updates.fait === true && !existing.fait && !referenceChange('cultureId') && !referenceChange('plancheId')
      const plancheDuJour = realisee && existing.cultureId
        ? (await tx.culture.findFirst({ where: { id: existing.cultureId, userId }, select: { plancheId: true } }))?.plancheId ?? null : null

      // DEV2 #7 — Audit comptable : la transition "Planifié → Fait" exige
      // une durée renseignée (sinon les statistiques de coût MO restent
      // à 0). On la bloque ici plutôt que de filtrer après coup.
      if (updates.fait === true && existing.fait === false) {
        const dureeFinale = updates.dureeMinutes !== undefined
          ? parseInt(updates.dureeMinutes)
          : existing.dureeMinutes
        if (!dureeFinale || dureeFinale <= 0) {
          throw new RefusModification(
            "Durée requise pour passer une intervention en \"Fait\". " +
            "Saisissez le temps de travail (en minutes) pour alimenter les statistiques.",
            400,
          )
        }
      }

      // CR-DAR-01 : même refus qu'à la création, sur les valeurs finales.
      if (natureContreditAmm(
        'natureProduit' in updates ? v.natureProduit : existing.natureProduit,
        'numAMM' in updates ? v.numAMM : existing.numAMM,
      )) {
        throw new RefusModification(MESSAGE_NATURE_AVEC_AMM, 400, 'natureProduit')
      }

      // Tableaux C et D : le type d'utilisation reste cohérent avec le type
      // d'intervention (valeurs finales, état relu sous verrou).
      const utilisationFinale = present('utilisationPhyto')
        ? v.utilisationPhyto ?? null
        : existing.utilisationPhyto
      const refusSemences = refusUtilisation(v.type ?? existing.type, utilisationFinale)
      if (refusSemences) throw new RefusModification(refusSemences, 400, 'utilisationPhyto')

      const faitFinal = updates.fait !== undefined ? updates.fait === true : existing.fait
      const dateFinale = updates.date !== undefined ? new Date(updates.date) : existing.date
      if (faitFinal && !Number.isNaN(dateFinale.getTime()) && apresDemain(dateFinale)) {
        throw new RefusModification(MESSAGE_REALISEE_FUTURE, 400)
      }

      const data: Prisma.InterventionUncheckedUpdateInput = {}
      if (present('date') && v.date) data.date = v.date
      if (present('type') && v.type) data.type = v.type
      if (present('nbPersonnes')) data.nbPersonnes = v.nbPersonnes ?? 1
      if (present('fait') && v.fait !== undefined) data.fait = v.fait
      // Planche inchangée : la valeur stockée (ancien nom compris) est gardée.
      if (referenceChange('plancheId')) data.plancheId = references.plancheId ?? null
      else if (plancheDuJour) data.plancheId = plancheDuJour
      if (present('operateurId')) data.operateurId = phyto.operateurId
      for (const champ of CHAMPS_PATCH_SIMPLES) {
        if (!present(champ)) continue
        const valeur = v[champ]
        // Texte vide → null, comme l'ancien `|| null` ; zéro numérique conservé.
        ;(data as Record<string, unknown>)[champ] =
          typeof valeur === 'string' && valeur.trim() === '' ? null : valeur ?? null
      }
      // Fiche de fertilisant : elle suit le type final. Une intervention qui
      // n'est plus une fertilisation perd son lien, le nom noté reste. Un lien
      // inchangé n'est pas recontrôlé : le formulaire renvoie celui qu'il a lu,
      // et corriger une note ne redemande rien au catalogue. Un lien nouveau
      // vers une fiche absente est refusé, même si le formulaire l'avait lue
      // avant qu'elle disparaisse : mieux vaut le dire que le taire.
      let lienFinal: string | null = existing.fertilisantId ?? null
      let nomDeLaFiche: string | null = null
      if (!estFertilisation(present('type') && v.type ? v.type : existing.type)) {
        if (existing.fertilisantId != null || present('fertilisantId')) data.fertilisantId = null
        lienFinal = null
      } else if (present('fertilisantId') && (v.fertilisantId ?? null) !== (existing.fertilisantId ?? null)) {
        const lien = await lienFertilisant(tx, userId, TYPE_FERTILISATION, v.fertilisantId)
        if ('refus' in lien) throw new RefusModification(lien.refus, 400, 'fertilisantId')
        const fiche = lien.fertilisant
        data.fertilisantId = lienFinal = fiche?.id ?? null
        nomDeLaFiche = fiche?.libelle ?? null
        // Le produit change : son nom remplace l'ancien, sauf nom saisi dans la requête.
        if (fiche && !(present('intrantNom') && v.intrantNom?.trim())) data.intrantNom = fiche.libelle
      }
      // Une fertilisation reliée garde un nom, comme à la création : celui de
      // sa fiche quand la saisie le vide. Le registre nomme le produit d'après lui.
      if (lienFinal !== null && present('intrantNom') && !v.intrantNom?.trim()) {
        data.intrantNom = nomDeLaFiche ?? (await libelleFertilisant(tx, lienFinal))
      }
      // Le total suit les coûts finaux, même si un seul est envoyé (FB-9TU9GV).
      const coutsEnvoyes: CoutsIntervention = {}
      for (const champ of ['intrantCout', 'coutMainOeuvre', 'coutTotal'] as const) {
        if (present(champ)) coutsEnvoyes[champ] = v[champ] ?? null
      }
      if (Object.keys(coutsEnvoyes).length) data.coutTotal = coutTotalCorrige(existing, coutsEnvoyes)
      // Un délai changé ou expressément confirmé ici est celui de l'exploitant :
      // il cesse d'être l'indication recopiée du catalogue. Le même délai renvoyé
      // par le formulaire (correction des notes) reste une indication (ADV221).
      // Calculé sur l'état courant : une correction sans changement ni
      // confirmation du délai conserve sa provenance (QA/ADV73).
      if (existing.darIndicatif) {
        data.darIndicatif = darIndicatifApresCorrection(existing, { darPresent: present('dar'), dar: v.dar, confirme: v.darConfirme })
      }

      const typeFinal = v.type ?? existing.type
      // Contexte du registre figé à nouveau quand ce qui le détermine CHANGE
      // RÉELLEMENT (lieu, culture, date, passage en « fait », type) ou qu'il
      // n'a jamais été figé. Un champ renvoyé à l'identique par le formulaire
      // (la date avec une correction de densité) ne relit pas les fiches :
      // sinon une planche renommée ou convertie depuis la saisie réécrivait
      // le contexte réglementaire d'origine (revues QA108 et ADV109).
      // Date comparée en JOUR CIVIL (règle partagée `jourCivilStocke`) : une
      // heure corrigée, ou le même jour renvoyé « AAAA-MM-JJ » par le
      // formulaire pour une saisie horodatée, ne change pas le jour du
      // contexte réglementaire (contre-revue ADV251).
      const dateChange = present('date') && v.date != null && jourCivilStocke(v.date) !== jourCivilStocke(existing.date)
      const faitChange = present('fait') && v.fait !== undefined && v.fait !== existing.fait
      const typeChange = typeFinal !== existing.type
      const utilisationChange = utilisationFinale !== (existing.utilisationPhyto ?? null)
      const lieuChange =
        referenceChange('cultureId') || referenceChange('plancheId') || referenceChange('arbreId') ||
        dateChange || faitChange || typeChange
      // Règle partagée avec l'écran et l'export : un contexte délibérément
      // vidé reste figé (marqueur `contexteFige`, contre-revue ADV89-1).
      const jamaisFige = !contexteEstFige(existing)
      const semences = utilisationFinale != null
      if ((typeFinal === 'traitement_phyto' || semences) && (lieuChange || jamaisFige || utilisationChange)) {
        const relu = await chargerContexteRegistre(tx, userId, {
          cultureId: present('cultureId') ? v.cultureId ?? null : existing.cultureId,
          plancheId: referenceChange('plancheId') ? references.plancheId ?? null : plancheDuJour ?? existing.plancheId,
          arbreId: present('arbreId') ? v.arbreId ?? null : existing.arbreId,
          parcelleId: existing.parcelleId,
        }, dateFinale)
        Object.assign(data, relu)
        data.contexteFige = true
        data.origineCultureRegistre = relu.cultureRegistre != null ? 'deduite' : null
        data.origineConduiteBio = relu.conduiteBio != null ? 'deduite' : null
        // Semences : chaque mention suit sa PROVENANCE enregistrée, pas une
        // comparaison avec des fiches modifiables depuis (contre-revue
        // ADV89-2). Une saisie est gardée ; une déduction ne survit pas à sa
        // source et repasse « à compléter » si la nouvelle n'en donne pas.
        // Provenance inconnue (ligne antérieure) : traitée comme déduite.
        if (semences) {
          const referencesChangees =
            referenceChange('cultureId') || referenceChange('plancheId') || referenceChange('arbreId')
          const culture = mentionApresRelecture({
            stockee: existing.cultureRegistre,
            origine: existing.origineCultureRegistre,
            relue: relu.cultureRegistre,
            referencesChangees,
          })
          const bio = mentionApresRelecture({
            stockee: existing.conduiteBio,
            origine: existing.origineConduiteBio,
            relue: relu.conduiteBio,
            referencesChangees,
          })
          data.cultureRegistre = culture.valeur
          data.origineCultureRegistre = culture.origine
          data.conduiteBio = bio.valeur
          data.origineConduiteBio = bio.origine
        }
      }
      if (semences) {
        // Présent = écrit, y compris vide : une dénomination ou une conduite
        // incertaine peut être remise « à compléter » (contrat « présent et
        // vide = effacé », contre-revue ADV251). C'est une SAISIE : elle reste
        // figée même si plus aucune mention du contexte n'est renseignée.
        if (present('cultureRegistre')) {
          data.cultureRegistre = v.cultureRegistre ?? null
          data.origineCultureRegistre = 'saisie'
          data.contexteFige = true
        }
        if (present('conduiteBio')) {
          data.conduiteBio = v.conduiteBio ?? null
          data.origineConduiteBio = 'saisie'
          data.contexteFige = true
        }
        if (present('rpgCommuneInsee') && v.rpgCommuneInsee) data.rpgCommuneInsee = v.rpgCommuneInsee.toUpperCase()
      }
      // Cliché du produit (nom, AMM, substances actives) : il suit la
      // référence EN BLOC. Référence réellement remplacée par une autre : les
      // mentions non saisies dans la requête sont recopiées du nouveau
      // produit (substances vides s'il n'en déclare pas), sinon le registre
      // associait le nom et l'AMM de l'ancien produit aux substances du
      // nouveau (ADV109, ADV251). Référence inchangée ou retirée : le cliché
      // est gardé ; les substances seulement complétées si elles manquaient.
      if (present('produitPhytoId') && phyto.produit) {
        const produitChange = (v.produitPhytoId ?? null) !== (existing.produitPhytoId ?? null)
        if (produitChange) {
          if (!present('produitPhyto')) data.produitPhyto = phyto.produit.nomCommercial
          if (!present('numAMM')) data.numAMM = phyto.produit.amm ?? null
          // Quelle que soit l'utilisation finale : une ligne C convertie en
          // traitement de surface gardait les substances de l'ancien produit,
          // que le registre et l'export préfèrent au référentiel (ADV34-4).
          if (!present('substancesActives')) data.substancesActives = phyto.produit.substanceActive ?? null
        } else if (semences && !present('substancesActives') && !existing.substancesActives && phyto.produit.substanceActive) {
          data.substancesActives = phyto.produit.substanceActive
        }
      }
      const updated = await tx.intervention.update({ where: { id: parseInt(id), userId }, data: { ...data, ...INCREMENT_VERSION } })
      // Arrêté du 24 décembre 2025, art. 3 : l'état d'avant d'un traitement
      // réalisé reste retrouvable (revue de conformité du 2026-11-12, C3).
      if (interventionAuRegistre(existing)) {
        await journaliserRectificationPhyto(tx, {
          userId,
          source: 'intervention',
          sourceId: existing.id,
          action: 'modification',
          avant: existing,
          apres: updated,
          motif: motifRectification(updates.motif),
          auteurId: session!.user.id,
        })
      }
      // Le helper retire aussi le miroir d'une intervention planifiée ou sans coût.
      await createDepenseFromIntervention(userId, updated, tx, existing)
      avant = existing
      return updated
    })

    invalidateKpi(userId)
    irrigationCache.invalidateUser(userId)
    return NextResponse.json({ ...updated, ...(await aVerifier(userId, updated, avant)) })
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    if (err instanceof FicheModifieeAilleurs) return err.reponse()
    if (err instanceof RefusModification) {
      return NextResponse.json({ error: err.message, ...(err.champ ? { champ: err.champ } : {}) }, { status: err.status })
    }
    if (err instanceof ErreurReglement) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('Erreur PATCH /api/interventions:', err)
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')
    const userId = session.user.id

    if (!id) {
      return NextResponse.json({ error: 'ID requis' }, { status: 400 })
    }

    // Verify ownership
    const existing = await prisma.intervention.findFirst({
      where: { id: parseInt(id), userId },
    })

    if (!existing) {
      return NextResponse.json({ error: 'Intervention non trouvée' }, { status: 404 })
    }

    const supprimee = await prisma.$transaction(async tx => {
      await verrouillerReglements(tx, session!.user.id)
      // Relue sous le verrou, comme le PATCH : une correction concurrente
      // (semis ordinaire devenu semis de semences traitées, tableau D) a pu
      // changer ce qui doit être conservé (contre-revue ADV248-1).
      const courante = await tx.intervention.findFirst({ where: { id: existing.id, userId } })
      if (!courante) return false
      if (etatVuPerime(request, vueVersion(courante))) return 'changee' as const
      // Un traitement réalisé ne disparaît plus sans trace : son état complet
      // est déposé dans l'historique du registre avant la suppression
      // (arrêté du 24 décembre 2025, art. 3 ; revue de conformité, C3).
      if (interventionAuRegistre(courante)) {
        await journaliserRectificationPhyto(tx, {
          userId,
          source: 'intervention',
          sourceId: courante.id,
          action: 'suppression',
          avant: courante,
          motif: motifRectification(searchParams.get('motif')),
          auteurId: session!.user.id,
        })
      }
      for (const source of SOURCES_DEPENSE_INTERVENTION) await deleteAutoEntry(source, courante.id, 'depense', userId, tx)
      await tx.intervention.delete({ where: { id: courante.id, userId } })
      return true
    })
    if (!supprimee) {
      return NextResponse.json({ error: 'Intervention non trouvée' }, { status: 404 })
    }
    if (supprimee === 'changee') {
      return NextResponse.json({ error: messageFicheChangee('Cette intervention'), code: CODE_FICHE_CHANGEE }, { status: 409 })
    }
    invalidateKpi(userId)
    irrigationCache.invalidateUser(userId)

    return NextResponse.json({ success: true })
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    if (err instanceof ErreurReglement) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('Erreur DELETE /api/interventions:', err)
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 })
  }
}

/**
 * Champs du PATCH recopiés tels que validés par `updateInterventionSchema`
 * (vide → null, zéro conservé). Les références (planche, opérateur) ont leur
 * propre traitement.
 */
/** Refus d'une modification décidé sous verrou, sur l'état relu de l'intervention. */
class RefusModification extends Error {
  constructor(message: string, public status: number, public champ?: string) {
    super(message)
    this.name = 'RefusModification'
  }
}

const CHAMPS_PATCH_SIMPLES = [
  'description', 'dureeMinutes', 'coutMainOeuvre', 'coutTotal', 'cultureId', 'arbreId', 'datePrevue',
  'produitPhyto', 'numAMM', 'cibleTraitement', 'doseAppliquee', 'uniteDose', 'surfaceTraitee', 'dar',
  'delaiReentree', 'conditionsMeteo', 'zntDistanceM', 'zntRespectee', 'justification',
  'intrantNom', 'intrantQuantite', 'intrantUnite', 'intrantCout', 'intrantNumLot', 'notes',
  'produitPhytoId', 'natureProduit', 'volumeBouillieLHa', 'temperatureC', 'ventKmh', 'hygrometriePct',
  'certiphytoNum', 'certiphytoValidite', 'observationLieeId',
  'stadeBBCH', 'heureDebut', 'heureFin', 'rentreeAnticipee', 'siretBeneficiaire',
  // Annexe II, tableaux C et D (semences et plants traités).
  'utilisationPhyto', 'substancesActives', 'quantiteSemences', 'uniteQuantiteSemences',
  'densiteSemis', 'uniteDensiteSemis', 'gpsLat', 'gpsLng', 'rpgIlot', 'rpgParcelle', 'rpgCommuneInsee',
] as const

/**
 * Références d'un traitement contrôlées avant écriture : opérateur titulaire
 * ou membre de l'exploitation (il sort en Applicateur au registre), produit
 * existant au référentiel, observation liée du même compte.
 */
async function verifierChampsPhyto(
  userId: string,
  d: { operateurId?: string | null; produitPhytoId?: string | null; observationLieeId?: number | null },
): Promise<
  | { operateurId: string | null; produit: { nomCommercial: string; amm: string | null; darJours: number | null; substanceActive: string | null } | null }
  | { refus: string; champ: string }
> {
  const operateur = await resoudreOperateurExploitation(userId, d.operateurId ?? null)
  if ('refus' in operateur) return { refus: operateur.refus, champ: 'operateurId' }
  const produit = d.produitPhytoId
    ? await prisma.produitPhyto.findUnique({
        where: { id: d.produitPhytoId },
        select: { nomCommercial: true, amm: true, darJours: true, substanceActive: true },
      })
    : null
  if (d.produitPhytoId && !produit) return { refus: 'Produit introuvable au référentiel.', champ: 'produitPhytoId' }
  if (d.observationLieeId != null && !await prisma.observationSante.findFirst({
    where: { id: d.observationLieeId, userId }, select: { id: true },
  })) return { refus: 'Observation liée introuvable pour votre exploitation.', champ: 'observationLieeId' }
  return { operateurId: operateur.operateurId, produit }
}
