import { apresDemain, MESSAGE_SOIN_FAIT_FUTUR } from '@/lib/interventions/date-realisee'
import { jourCivilStocke } from '@/lib/jour-civil'
import { PLAFOND_LISTE } from '@/lib/api/plafond-liste'
import { jourChange } from '@/lib/elevage/chronologie'
import { refuserSoinAvantNaissance } from '@/lib/elevage/avant-entree.server'
import { creerSoinAnimal, materialiserRappelSoinFait } from '@/lib/elevage/creation-soin'
import { ErreurElevage } from '@/lib/elevage/erreurs'
import { corpsRefusElevage } from '@/lib/elevage/sortie-animal.server'
import { verrouillerReglements } from '@/lib/comptabilite/verrou-reglements'
import { ErreurReglement } from '@/lib/comptabilite/monnaie'
/**
 * API Soins des animaux (PROMPT 19B).
 *
 * À la création d'un soin :
 *  - si `produitId` fourni : snapshot des temps d'attente lait/viande
 *  - calcul des dates `finAttenteLait` et `finAttenteViande`
 *  - écartement des collectes de lait existantes dans la fenêtre
 *
 * À la suppression d'un soin :
 *  - un soin administré n'est effacé que pour une erreur de saisie motivée,
 *    journalisée (C9, `src/lib/elevage/annulation-soin.ts`) ;
 *  - les collectes éventuellement écartées sont remises en circulation
 *    si aucun autre soin actif ne les couvre.
 */

import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { Prisma, type SoinAnimal } from '@prisma/client'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { FicheModifieeAilleurs, INCREMENT_VERSION, controlerVersionFiche, lireVersionLue, reponseFicheModifiee, versionFichePerimee } from '@/lib/api/version-fiche'
import { CODE_SOIN_DEJA_FAIT, messageDejaFait, vueInjection } from '@/lib/elevage/vue-soin'
import { FicheChangee, exigerFicheVue } from '@/lib/api/suppression-vue'
import { createDepenseFromSoinAnimal } from '@/lib/auto-compta'
import { invalidateKpi } from '@/lib/kpi'
import { soinPatchSchema } from '@/lib/validations/elevage-soin'
import { chargerReferenceDelais, retenirDelais } from '@/lib/elevage/delais-retenus'
import { lireInjections, synchroniserInjections, fenetresAttenteDepuisInjections } from '@/lib/elevage/injections-protocole'
import { MESSAGE_REOUVERTURE_PAR_INJECTION, reouvertureParInjection } from '@/lib/elevage/injections'
import { dateSoinRetenue } from '@/lib/elevage/date-soin'
import { dateRegistreSoin, filtrePeriodeRegistreSoins } from '@/lib/elevage/date-registre-soin'
import { lotMedicamentPerime, refusUnitePrelevement } from '@/lib/elevage/stock-medicament'
// Review caprin 2026-07-22 — écartement du lait recalculé depuis la vérité
// (recompute-from-truth), cross-granularité individu↔lot et symétrique
// POST/PATCH/DELETE. Cf. src/lib/elevage/attente-lait.ts.
import { ciblesLaitAffectees, resyncEcartementLait } from '@/lib/elevage/attente-lait'
import { champFromagesEcartes, fromagesTouchesParEcartement, type SignalementFromages } from '@/lib/elevage/fromages-lait-ecarte'
import { rappelsDuSoin } from '@/lib/elevage/rappels-soin.server'
import { fenetreSoin, restituerPrelevement, supprimerSoin } from '@/lib/elevage/suppression-soin'
import { controlerAnnulation, journaliserAnnulationSoin, MESSAGE_ANNULATION_REQUISE } from '@/lib/elevage/annulation-soin'
import { whereSoinAnimalPresent } from '@/lib/elevage/soins-a-faire'
import { effectifTraiteAuJour } from '@/lib/elevage/effectif-traite'
import { TYPES_SOIN_MEDICAMENTEUX } from '@/lib/elevage/types-soin'
import { refusDelaisValidationSoin, RefusDelaisSousVerrou } from '@/lib/elevage/delais-validation-soin'
import { formatNombre } from '@/lib/format-utils'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'

function addDays(d: Date, n: number): Date {
  const r = new Date(d)
  r.setUTCDate(r.getUTCDate() + n)
  return r
}

const TYPES_MEDICAMENTEUX = TYPES_SOIN_MEDICAMENTEUX
const CHAMPS_DELAIS = ['tempsAttenteLaitJ', 'tempsAttenteViandeJ', 'tempsAttenteOeufsJ'] as const
/** Origines d'un délai repris du catalogue, par opposition à un délai prescrit ou saisi. */
const SOURCES_CATALOGUE = new Set(['referentiel_produit', 'referentiel_espece', 'cascade'])


export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)
    const animalId = searchParams.get('animalId')
    const lotId = searchParams.get('lotId')
    const type = searchParams.get('type')
    const fait = searchParams.get('fait')
    const rappels = searchParams.get('rappels') === '1'
    const filiere = searchParams.get('filiere')
    const limit = Math.min(Math.max(parseInt(searchParams.get('limit') || '100') || 100, 1), PLAFOND_LISTE)
    // `annee=all` : toutes les années (liste de gestion d'un historique
    // ressaisi, signalement 2026-09-27). Sinon l'exercice demandé, ou l'année
    // civile courante.
    const anneeParam = searchParams.get('annee')
    const toutesAnnees = anneeParam === 'all'
    const annee = parseInt(anneeParam && !toutesAnnees ? anneeParam : String(new Date().getFullYear()))
    const yearStart = new Date(annee, 0, 1)
    const yearEnd = new Date(annee, 11, 31, 23, 59, 59)

    // Le mode `rappels=1` sert aux dashboards opérationnels : il doit inclure
    // tous les soins planifiés non réalisés, y compris un retard de l'année
    // précédente ou une échéance de l'année suivante. Le GET historique garde
    // son filtre annuel et sa pagination existants.
    const where: Prisma.SoinAnimalWhereInput = rappels
      ? { userId: session.user.id, fait: false }
      : toutesAnnees
        ? { userId: session.user.id }
        // Un soin à faire se range à son échéance, comme au registre : planifié le 3 janvier, il sortait en décembre.
        : { userId: session.user.id, AND: [filtrePeriodeRegistreSoins({ gte: yearStart, lte: yearEnd })] }
    if (animalId) where.animalId = parseInt(animalId)
    if (lotId) where.lotId = parseInt(lotId)
    if (type) where.type = type
    if (fait !== null && fait !== undefined) where.fait = fait === 'true'
    if (filiere) {
      where.OR = [
        { animal: { especeAnimale: { filiere } } },
        { lot: { especeAnimale: { filiere } } },
      ]
    }
    // Ticket cmv294whk — un rappel n'est une action que pour un animal encore
    // présent ; le carnet (mode historique) garde les soins d'un animal sorti.
    if (rappels) where.AND = [whereSoinAnimalPresent()]

    // QA cmsqmq9q6 — l'ancien tri [fait asc, datePrevue asc, date desc]
    // entremêlait planifiés et réalisés sans ordre lisible (20/08, 10/05,
    // 20/05, 24/07…) : un carnet sanitaire se lit en chronologie. Tri par
    // date décroissante — les rappels planifiés, datés de leur échéance,
    // remontent naturellement en tête.
    // L'ordre dépend de `fait` : les dates sont lues d'abord, les fiches ensuite.
    const ordre = (await prisma.soinAnimal.findMany({ where, select: { id: true, fait: true, date: true, datePrevue: true } }))
      .sort((a, b) => dateRegistreSoin(b).getTime() - dateRegistreSoin(a).getTime() || b.id - a.id)
    const rang = new Map((rappels ? ordre : ordre.slice(0, limit)).map((soin, i) => [soin.id, i]))
    const soins = await prisma.soinAnimal.findMany({
      where: { userId: session.user.id, id: { in: [...rang.keys()] } },
      include: {
        // statut/sexe/dateSortie : un soin d'un animal sorti reste modifiable,
        // le sélecteur de l'écran annonce l'état de sa cible.
        animal: { select: { id: true, nom: true, identifiant: true, statut: true, sexe: true, dateSortie: true, especeAnimale: { select: { id: true, filiere: true } } } },
        lot: { select: { id: true, nom: true, statut: true, especeAnimale: { select: { id: true, filiere: true } } } },
        produitVeterinaire: { select: { id: true, nom: true, substanceActive: true } },
        stockMedicament: {
          select: {
            id: true,
            numeroLot: true,
            datePeremption: true,
            ordonnanceUrl: true,
            quantite: true,
            unite: true,
          },
        },
      },
    })
    soins.sort((a, b) => rang.get(a.id)! - rang.get(b.id)!)
    const injections = soins.length > 0
      ? await prisma.$queryRaw<Array<{ id: string; soinId: number; numero: number; datePrevue: Date; dateRealisee: Date | null; statut: string }>>`
          SELECT id, soin_id AS "soinId", numero, date_prevue AS "datePrevue",
                 date_realisee AS "dateRealisee", statut
          FROM injections_soins
          WHERE user_id = ${session.user.id} AND soin_id IN (${Prisma.join(soins.map((s) => s.id))})
          ORDER BY soin_id, numero
        `
      : []
    const injectionsParSoin = new Map<number, typeof injections>()
    for (const injection of injections) {
      const list = injectionsParSoin.get(injection.soinId) ?? []
      list.push(injection)
      injectionsParSoin.set(injection.soinId, list)
    }

    const soinsAVenir = await prisma.soinAnimal.count({
      where: { userId: session.user.id, fait: false, AND: [whereSoinAnimalPresent()] },
    })

    return NextResponse.json({
      data: soins.map((soin) => ({ ...soin, injections: (injectionsParSoin.get(soin.id) ?? []).map((i) => ({ ...i, vu: vueInjection(soin, i) })) })),
      stats: { soinsAVenir },
      // `total` est le nombre réel de soins de la période : rendu égal à la
      // longueur de la page, il cachait à l'écran qu'un carnet de plus de 500
      // soins (300 brebis vaccinées deux fois) était tronqué de ses plus anciens.
      meta: {
        year: annee,
        total: ordre.length,
        affiches: soins.length,
      },
    })
  } catch (error) {
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('GET /api/elevage/soins error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération', details: 'Erreur interne du serveur' },
      { status: 500 }
    )
  }
}

export const POST = creationRejouable(creer)

async function creer(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  try {
    const resultat = await creerSoinAnimal(await request.json(), session.user.id)
    return NextResponse.json(resultat.body, { status: resultat.status })
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    console.error('POST /api/elevage/soins error:', err)
    return NextResponse.json({ error: 'Erreur interne du serveur' }, { status: 500 })
  }
}

/** Le soin qu'on valide est déjà fait : dit quand et pour qui, il a pu changer de bête ou de lot entre-temps. */
async function reponseDejaFait(soin: SoinAnimal) {
  const [animal, lot] = await Promise.all([
    soin.animalId ? prisma.animal.findUnique({ where: { id: soin.animalId }, select: { nom: true, identifiant: true } }) : null,
    soin.lotId ? prisma.lotAnimaux.findUnique({ where: { id: soin.lotId }, select: { nom: true } }) : null,
  ])
  const cible = animal?.nom || animal?.identifiant || (lot?.nom ? `le lot ${lot.nom}` : null)
  return NextResponse.json({ error: messageDejaFait('Ce soin', soin.date, cible), code: CODE_SOIN_DEJA_FAIT, versionActuelle: soin.version }, { status: 409 })
}

export async function PATCH(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const corps = await request.json()
    // Version de fiche : le formulaire resté ouvert ne réécrit pas ce qui a changé ailleurs.
    const lecture = lireVersionLue(corps)
    if (!lecture.ok) return NextResponse.json({ error: lecture.erreur }, { status: 400 })
    const parsed = soinPatchSchema.safeParse(corps)
    if (!parsed.success) {
      return NextResponse.json({ error: 'Données invalides', details: parsed.error.flatten() }, { status: 400 })
    }
    const { id, fait, date, notes, type, description, produit, quantite, unite, cout, datePrevue, veterinaire, animalId, lotId, dose, voie, motif, ordonnanceUrl, nbInjections, intervalleInjectionsHeures, tempsAttenteLaitJ, tempsAttenteOeufsJ, tempsAttenteViandeJ, stockMedicamentId, produitId, annulation } = parsed.data

    const existing = await prisma.soinAnimal.findFirst({
      where: { id, userId: session.user.id },
    })
    if (!existing) return NextResponse.json({ error: 'Soin non trouvé' }, { status: 404 })
    // Avant toute autre question (délais, motif) : elle porterait sur un autre soin que celui affiché. Rejugé sous verrou.
    if (versionFichePerimee(lecture.version, existing)) {
      // « Déjà fait » répond au bouton « Fait ». Le formulaire, lui, renvoie toute la fiche, `fait` compris : il
      // doit recevoir la version actuelle, sans quoi chaque nouvel envoi était refusé.
      const valideSeulement = fait === true && type === undefined
      return valideSeulement && existing.fait ? reponseDejaFait(existing) : reponseFicheModifiee('Soin', existing.version)
    }

    // C9 (revue réglementaire du 2026-11-12) : décocher « fait » rendait les
    // doses, levait les délais d'attente et sortait l'acte du registre, en un
    // clic et sans trace. Un soin administré ne se rouvre plus que pour une
    // erreur de saisie motivée, journalisée dans la transaction ci-dessous.
    const demandeReouverture = fait === false && existing.fait ? controlerAnnulation(annulation) : null
    if (demandeReouverture && !demandeReouverture.ok) {
      return NextResponse.json(
        { error: demandeReouverture.error, code: demandeReouverture.code },
        { status: demandeReouverture.status },
      )
    }

    // Les champs sont relus (dates, délais, injections) : valeurs scalaires du
    // modèle, pas des opérations Prisma.
    const updateData: Partial<SoinAnimal> = {}
    // Bug cmp8rwths (Marc 2026-05-16) — valider un soin "en retard" écrasait
    // sa date prévue par la date du jour, on perdait l'historique du retard
    // d'application (critique en élevage AB). Désormais, à la validation
    // (fait=true), si datePrevue n'est pas encore renseignée on copie
    // l'ancienne date dans datePrevue, et `date` reçoit la date d'effet.
    if (fait !== undefined) updateData.fait = fait
    if (date !== undefined) {
      // Ticket cmvnp6s3z : un jour seul (« AAAA-MM-JJ », décidé sur la chaîne
      // brute, avant la coercition zod en minuit UTC) égal au jour du soin ne
      // change pas sa date : la 1re injection datée garde son heure réelle.
      const dateBrute = typeof corps?.date === 'string' ? corps.date : date
      const newDate = dateSoinRetenue(existing.date, dateBrute)
      if (Number.isNaN(newDate.getTime())) {
        return NextResponse.json({ error: 'Date du soin invalide.' }, { status: 400 })
      }
      if (fait === true && existing.datePrevue == null) {
        updateData.datePrevue = existing.date
      }
      updateData.date = newDate
    }
    // Même règle qu'à la création, si la date change ou si le soin devient fait.
    const seraFait = fait !== undefined ? fait : existing.fait
    if (seraFait && (updateData.date !== undefined || (fait === true && !existing.fait))
      && apresDemain((updateData.date as Date | undefined) ?? existing.date)) {
      return NextResponse.json({ error: MESSAGE_SOIN_FAIT_FUTUR, champ: 'date' }, { status: 422 })
    }
    if (notes !== undefined) updateData.notes = notes
    if (type !== undefined) updateData.type = type
    if (description !== undefined) updateData.description = description
    if (produit !== undefined) updateData.produit = produit
    if (quantite !== undefined) updateData.quantite = quantite
    if (unite !== undefined) updateData.unite = unite
    if (cout !== undefined) updateData.cout = cout
    if (datePrevue !== undefined) updateData.datePrevue = datePrevue ? new Date(datePrevue) : null
    if (veterinaire !== undefined) updateData.veterinaire = veterinaire
    if (animalId !== undefined) updateData.animalId = animalId
    if (lotId !== undefined) updateData.lotId = lotId
    // Un soin vise exactement un animal OU un lot, comme à la création. Choisir
    // l'un détache l'autre : l'écran n'envoie que la nouvelle cible, et l'ancien
    // lot restait rattaché (collectes de tout le lot écartées, abattages du lot
    // bloqués, coût imputé à la mauvaise cible).
    if (animalId !== undefined || lotId !== undefined) {
      if (animalId != null && lotId === undefined) updateData.lotId = null
      if (lotId != null && animalId === undefined) updateData.animalId = null
      const animalFinal = updateData.animalId !== undefined ? updateData.animalId : existing.animalId
      const lotFinal = updateData.lotId !== undefined ? updateData.lotId : existing.lotId
      if ((animalFinal != null) === (lotFinal != null)) {
        return NextResponse.json(
          { error: 'Renseignez exactement un animal OU un lot.', champ: 'animalId' },
          { status: 400 },
        )
      }
    }
    if (dose !== undefined) updateData.dose = dose
    if (voie !== undefined) updateData.voie = voie
    if (motif !== undefined) updateData.motif = motif
    if (ordonnanceUrl !== undefined) updateData.ordonnanceUrl = ordonnanceUrl || null
    if (stockMedicamentId !== undefined) updateData.stockMedicamentId = stockMedicamentId || null
    // PROMPT 30 — protocole à plusieurs injections
    if (nbInjections !== undefined) updateData.nbInjections = nbInjections
    if (intervalleInjectionsHeures !== undefined) updateData.intervalleInjectionsHeures = intervalleInjectionsHeures
    // QA caprin cms1v5j14 — délais d'attente surchargeables (ordonnance véto)
    if (tempsAttenteLaitJ !== undefined) updateData.tempsAttenteLaitJ = tempsAttenteLaitJ
    if (tempsAttenteOeufsJ !== undefined) updateData.tempsAttenteOeufsJ = tempsAttenteOeufsJ
    if (tempsAttenteViandeJ !== undefined) updateData.tempsAttenteViandeJ = tempsAttenteViandeJ
    // Le délai ne devient « prescrit » que si une valeur CHANGE : le formulaire
    // renvoie toujours les trois délais, et la moindre correction de note
    // étiquetait « délai prescrit » au registre un délai venu de l'AMM.
    if (
      (tempsAttenteLaitJ !== undefined && tempsAttenteLaitJ !== existing.tempsAttenteLaitJ) ||
      (tempsAttenteOeufsJ !== undefined && tempsAttenteOeufsJ !== existing.tempsAttenteOeufsJ) ||
      (tempsAttenteViandeJ !== undefined && tempsAttenteViandeJ !== existing.tempsAttenteViandeJ)
    ) {
      updateData.delaiAttenteSource = 'prescription'
    }
    // Le produit référencé suit la correction : il était ignoré, le soin gardait
    // l'ancien produit sous le libellé et le lot du nouveau (registre sanitaire
    // imprimant le nom et l'AMM de A avec le numéro de lot de B).
    const produitChange = produitId !== undefined && (produitId || null) !== existing.produitId
    const lotChange = stockMedicamentId !== undefined && (stockMedicamentId || null) !== existing.stockMedicamentId
    if (produitChange) {
      if (produitId && !await prisma.produitVeterinaire.findUnique({ where: { id: produitId }, select: { id: true } })) {
        return NextResponse.json({ error: 'Produit vétérinaire introuvable', champ: 'produitId' }, { status: 400 })
      }
      updateData.produitId = produitId || null
    }
    if (
      existing.quantitePreleveeStock > 0 &&
      (
        lotChange || produitChange ||
        (quantite !== undefined && quantite !== existing.quantite)
      )
    ) {
      return NextResponse.json(
        // C9 : la correction passe par l'annulation motivée (erreur de saisie,
        // original journalisé) puis une nouvelle saisie : la pharmacie reste
        // juste et l'erreur reste retrouvable.
        { error: "Le produit, le lot ou la quantité d'un soin déjà prélevé ne peut pas être modifié. S'il s'agit d'une erreur de saisie, supprimez le soin en indiquant le motif, puis ressaisissez-le." },
        { status: 409 },
      )
    }
    const stockEffectifId = stockMedicamentId !== undefined
      ? stockMedicamentId
      : existing.stockMedicamentId
    const stockEffectif = stockEffectifId
      ? await prisma.stockMedicamentElevage.findFirst({
          where: { id: stockEffectifId, userId: session.user.id },
        })
      : null
    if (stockEffectifId && !stockEffectif) {
      return NextResponse.json({ error: "Lot de pharmacie introuvable." }, { status: 404 })
    }
    // Gardes de pharmacie de la création, rejouées dès que le produit ou le lot
    // change : le lot administré est du produit du soin, et un médicament
    // référencé ne perd pas son lot.
    const produitFinal = updateData.produitId !== undefined ? updateData.produitId : existing.produitId
    if ((produitChange || lotChange) && stockEffectif && stockEffectif.produitId !== produitFinal) {
      return NextResponse.json(
        { error: 'Le lot de pharmacie ne correspond pas au produit sélectionné.' },
        { status: 422 },
      )
    }
    if ((produitChange || lotChange) && !stockEffectif && produitFinal && TYPES_MEDICAMENTEUX.has(updateData.type ?? existing.type)) {
      return NextResponse.json(
        { error: 'Sélectionnez un lot de pharmacie pour ce médicament.', code: 'LOT_PHARMACIE_REQUIS' },
        { status: 422 },
      )
    }
    if (lotChange && !stockEffectif) {
      // Lot retiré : son instantané (numéro, péremption) ne reste pas au registre.
      updateData.numeroLotMedicament = null
      updateData.peremptionMedicament = null
    }
    // L'unité du prélèvement est celle du lot, à la correction comme à la saisie.
    if (stockEffectif && (unite !== undefined || lotChange)) {
      const refusUnite = refusUnitePrelevement(unite !== undefined ? unite : existing.unite, stockEffectif.unite)
      if (refusUnite) return NextResponse.json({ error: refusUnite, champ: 'unite' }, { status: 422 })
      if (!(unite ?? existing.unite)) updateData.unite = stockEffectif.unite
    }
    if (stockEffectif && stockMedicamentId !== undefined) {
      updateData.numeroLotMedicament = stockEffectif.numeroLot
      updateData.peremptionMedicament = stockEffectif.datePeremption
      if (!updateData.ordonnanceUrl && stockEffectif.ordonnanceUrl) {
        updateData.ordonnanceUrl = stockEffectif.ordonnanceUrl
      }
    }

    // Audit élevage 2026-06-11 — validation tenant des cibles modifiées.
    if (updateData.animalId) {
      const a = await prisma.animal.findFirst({
        where: { id: updateData.animalId, userId: session.user.id },
        select: { id: true },
      })
      if (!a) return NextResponse.json({ error: 'Animal introuvable' }, { status: 404 })
    }
    if (updateData.lotId) {
      const l = await prisma.lotAnimaux.findFirst({
        where: { id: updateData.lotId, userId: session.user.id },
        select: { id: true },
      })
      if (!l) return NextResponse.json({ error: 'Lot introuvable' }, { status: 404 })
    }

    // Audit élevage 2026-06-11 — si la date du soin change, les fenêtres
    // d'attente snapshotées doivent suivre (avant : finAttenteLait/Viande
    // restaient calées sur l'ancienne date → blocages abattage et
    // écartements lait faux).
    const dateChangee = updateData.date !== undefined &&
      new Date(updateData.date).getTime() !== existing.date.getTime()
    const faitChange = updateData.fait !== undefined && updateData.fait !== existing.fait
    // PROMPT 30 — un changement du nombre d'injections/intervalle décale la
    // dernière injection, donc les fenêtres d'attente.
    const injectionsChangees =
      (updateData.nbInjections !== undefined && updateData.nbInjections !== existing.nbInjections) ||
      (updateData.intervalleInjectionsHeures !== undefined && updateData.intervalleInjectionsHeures !== existing.intervalleInjectionsHeures)
    // QA caprin cms1v5j14 — un changement de délai d'attente recale les fenêtres.
    const taChange =
      (updateData.tempsAttenteLaitJ !== undefined && updateData.tempsAttenteLaitJ !== existing.tempsAttenteLaitJ) ||
      (updateData.tempsAttenteViandeJ !== undefined && updateData.tempsAttenteViandeJ !== existing.tempsAttenteViandeJ) ||
      (updateData.tempsAttenteOeufsJ !== undefined && updateData.tempsAttenteOeufsJ !== existing.tempsAttenteOeufsJ)
    // Délais finaux : ceux du corps, sinon ceux du soin. Relus SOUS le verrou
    // (`delaisSousVerrou`) pour le contrôle ADV88 et les fenêtres d'attente.
    const delaisFinauxSoin = (stockes: Pick<SoinAnimal, 'tempsAttenteLaitJ' | 'tempsAttenteViandeJ' | 'tempsAttenteOeufsJ'>) => ({
      tempsAttenteLaitJ: updateData.tempsAttenteLaitJ !== undefined ? updateData.tempsAttenteLaitJ : stockes.tempsAttenteLaitJ,
      tempsAttenteViandeJ: updateData.tempsAttenteViandeJ !== undefined ? updateData.tempsAttenteViandeJ : stockes.tempsAttenteViandeJ,
      tempsAttenteOeufsJ: updateData.tempsAttenteOeufsJ !== undefined ? updateData.tempsAttenteOeufsJ : stockes.tempsAttenteOeufsJ,
    })
    // Valeurs finales du soin (corps, sinon valeurs stockées) soumises à la
    // règle des délais : type, produit, cible.
    const soinFinal = (stocke: Pick<SoinAnimal, 'type' | 'produitId' | 'animalId' | 'lotId'>) => ({
      type: updateData.type ?? stocke.type,
      produitId: updateData.produitId !== undefined ? updateData.produitId : stocke.produitId,
      animalId: updateData.animalId !== undefined ? updateData.animalId : stocke.animalId,
      lotId: updateData.lotId !== undefined ? updateData.lotId : stocke.lotId,
    })

    // ADV88 (contre-revue 2026-11-15) — un soin médicamenteux sans médicament
    // de la pharmacie ne devient « fait » qu'avec les délais d'attente exigés
    // à la création (viande toujours, lait pour une cible laitière, œufs pour
    // des pondeuses) : ceux du corps, sinon ceux déjà stockés. Valeurs finales
    // du soin (type, produit, cible) ; cible relue dans l'exploitation du
    // propriétaire. Ce refus anticipé (sur `existing`, lu avant le verrou)
    // n'est qu'une économie : la règle fait foi sous le verrou, sur le soin
    // relu (une correction concurrente du type, du produit, de la cible ou des
    // délais a pu aboutir entre-temps).
    if (fait === true && !existing.fait) {
      const refus = await refusDelaisValidationSoin(prisma, session.user.id, soinFinal(existing), delaisFinauxSoin(existing))
      if (refus) {
        const { status, ...corps } = refus
        return NextResponse.json(corps, { status })
      }
    }

    let delaisModifies = taChange
    let rappelCree: number | null = null
    let rappelsSuivis = 0
    let fromagesEcartes: SignalementFromages | null = null
    const soin = await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, session!.user.id)
      await controlerVersionFiche(tx, 'soins_animaux', id, lecture.version, 'Soin')
      // L'état du prélèvement se relit SOUS le mutex : sur `existing` (lu avant
      // la transaction), deux « Fait » envoyés ensemble voyaient chacun un soin
      // non fait et décomptaient chacun la pharmacie, alors qu'une annulation
      // n'en rend qu'une.
      // ADV88 (revues QA115 / ADV116) : le type, le produit, la cible et les
      // délais se relisent aussi sous le mutex, et la règle des délais se
      // rejoue sur ces valeurs à toute transition effective vers « fait ».
      const courant = await tx.soinAnimal.findFirst({
        where: { id, userId: session!.user.id },
        select: {
          fait: true, quantitePreleveeStock: true, type: true, produitId: true, animalId: true, lotId: true,
          tempsAttenteLaitJ: true, tempsAttenteViandeJ: true, tempsAttenteOeufsJ: true, delaiAttenteSource: true,
        },
      }) ?? existing
      // Seulement ce que la saisie change : une fiche ancienne déjà incohérente reste corrigeable sur ses notes.
      const animalFinal = soinFinal(courant).animalId
      const autreAnimal = animalFinal !== courant.animalId
      await refuserSoinAvantNaissance(tx, session!.user.id, animalFinal, [
        { date: autreAnimal || (fait === true && !courant.fait) || (updateData.date && jourChange(updateData.date, existing.date)) ? updateData.date ?? existing.date : null, champ: 'date' },
        { date: datePrevue && (autreAnimal || jourChange(datePrevue, existing.datePrevue)) ? datePrevue : null, champ: 'datePrevue', quoi: 'Date prévue' },
      ])
      let delaisSousVerrou = delaisFinauxSoin(courant)
      // Médicament référencé : mêmes délais qu'à la création (champ vide = délai
      // du produit, planchers hors AMM, volailles). Un soin dont ni les délais,
      // ni le produit, ni la cible ne changent n'est pas recalculé.
      const voulu = soinFinal(courant)
      const produitOuCibleChange = voulu.produitId !== courant.produitId
        || voulu.animalId !== courant.animalId || voulu.lotId !== courant.lotId
      const reference = taChange || produitOuCibleChange || (fait === true && !courant.fait)
        ? await chargerReferenceDelais(tx, session!.user.id, voulu)
        : null
      if (reference) {
        // Un délai repris du catalogue suit le nouveau produit ou la nouvelle
        // espèce ; un délai prescrit ou saisi à l'instant est gardé.
        const duCatalogue = produitOuCibleChange && SOURCES_CATALOGUE.has(courant.delaiAttenteSource ?? '')
        const saisi = (champ: keyof typeof delaisSousVerrou) =>
          duCatalogue && delaisSousVerrou[champ] === courant[champ] ? null : delaisSousVerrou[champ]
        const retenus = retenirDelais(reference, {
          tempsAttenteLaitJ: saisi('tempsAttenteLaitJ'),
          tempsAttenteViandeJ: saisi('tempsAttenteViandeJ'),
          tempsAttenteOeufsJ: saisi('tempsAttenteOeufsJ'),
        })
        delaisSousVerrou = retenus.stockes
        Object.assign(updateData, retenus.stockes)
        delete updateData.delaiAttenteSource
        delaisModifies = CHAMPS_DELAIS.some((champ) => retenus.stockes[champ] !== courant[champ])
        if (delaisModifies || produitOuCibleChange) updateData.delaiAttenteSource = retenus.source
      }
      if (fait === true && !courant.fait) {
        const refus = await refusDelaisValidationSoin(tx, session!.user.id, soinFinal(courant), delaisSousVerrou)
        if (refus) throw new RefusDelaisSousVerrou(refus)
      }
      const taLaitEffectif = delaisSousVerrou.tempsAttenteLaitJ
      const taViandeEffectif = delaisSousVerrou.tempsAttenteViandeJ
      const taOeufsEffectif = delaisSousVerrou.tempsAttenteOeufsJ
      if (dateChangee || faitChange || injectionsChangees || delaisModifies) {
        const newDate = (updateData.date as Date | undefined) ?? existing.date
        const seraFait = (updateData.fait as boolean | undefined) ?? existing.fait
        const nbInj = (updateData.nbInjections as number | undefined) ?? existing.nbInjections ?? 1
        const intervalleH = (updateData.intervalleInjectionsHeures as number | null | undefined) ?? existing.intervalleInjectionsHeures ?? null
        const derniere = nbInj > 1 && intervalleH
          ? new Date(newDate.getTime() + (nbInj - 1) * intervalleH * 3_600_000)
          : newDate
        updateData.finAttenteLait = seraFait && taLaitEffectif
          ? addDays(derniere, taLaitEffectif)
          : null
        updateData.finAttenteViande = seraFait && taViandeEffectif
          ? addDays(derniere, taViandeEffectif)
          : null
        updateData.finAttenteOeufs = seraFait && taOeufsEffectif
          ? addDays(derniere, taOeufsEffectif)
          : null
      }
      const devientRealise = fait === true && !courant.fait && courant.quantitePreleveeStock <= 0
      const devientPlanifie = fait === false && courant.fait && courant.quantitePreleveeStock > 0
      const injectionsExistantes = await lireInjections(tx, session.user.id, id)
      if (fait === false && courant.fait) {
        // Relu sous le mutex : la garde ci-dessus a pu voir un soin encore à faire.
        const controle = demandeReouverture ?? controlerAnnulation(annulation)
        if (!controle.ok) throw new Error('ANNULATION_MOTIVEE_REQUISE')
        if (reouvertureParInjection(injectionsExistantes)) throw new Error('REOUVERTURE_PAR_INJECTION')
        await journaliserAnnulationSoin(tx, {
          userId: session.user.id,
          acteurId: session.user.acteurId ?? session.user.id,
          soinId: id,
          action: 'reouverture',
          demande: controle.demande,
        })
      }
      if (devientRealise && stockEffectif) {
        const quantiteADecompter = quantite ?? existing.quantite ?? 0
        if (quantiteADecompter <= 0) {
          throw new Error(`QUANTITE_MEDICAMENT_REQUISE:${stockEffectif.unite}`)
        }
        if (lotMedicamentPerime(stockEffectif.datePeremption, new Date(updateData.date ?? existing.date))) {
          throw new Error(`LOT_MEDICAMENT_PERIME:${stockEffectif.numeroLot}`)
        }
        const decremente = await tx.stockMedicamentElevage.updateMany({
          where: {
            id: stockEffectif.id,
            userId: session.user.id,
            quantite: { gte: quantiteADecompter },
          },
          data: { quantite: { decrement: quantiteADecompter } },
        })
        if (decremente.count !== 1) {
          throw new Error(`STOCK_MEDICAMENT_INSUFFISANT:${stockEffectif.quantite}`)
        }
        updateData.quantitePreleveeStock = quantiteADecompter
      } else if (devientPlanifie && existing.stockMedicamentId) {
        await restituerPrelevement(tx, session.user.id, existing.stockMedicamentId, courant.quantitePreleveeStock)
        updateData.quantitePreleveeStock = 0
      }
      // C10 : l'effectif traité se fige au passage à « fait », ou se recalcule
      // si la cible ou la date d'un soin fait change ; jamais l'effectif d'un
      // autre jour que celui du soin.
      const cibleModifiee =
        (updateData.animalId !== undefined && updateData.animalId !== existing.animalId) ||
        (updateData.lotId !== undefined && updateData.lotId !== existing.lotId)
      if (faitChange || cibleModifiee || dateChangee) {
        const seraFait = updateData.fait ?? existing.fait
        const lotFinal = updateData.lotId !== undefined ? updateData.lotId : existing.lotId
        updateData.effectifTraite = seraFait
          ? await effectifTraiteAuJour(tx, session.user.id, lotFinal, updateData.date ?? existing.date)
          : null
      }
      // Rappel ajouté à un soin fait : il devient un vrai soin à faire, comme à
      // la création, et le soin fait ne garde pas cette date (équipe debug, D303).
      const dateSoinFinale = (updateData.date as Date | undefined) ?? existing.date
      // Seulement une date ENVOYÉE par l'écran : la « date prévue d'origine »
      // posée plus haut quand un soin planifié passe à fait n'est pas un rappel.
      const rappelDemande = datePrevue && updateData.datePrevue instanceof Date ? updateData.datePrevue : null
      const rappelAMaterialiser = Boolean(
        (updateData.fait ?? existing.fait) && rappelDemande &&
        jourChange(rappelDemande, existing.datePrevue) &&
        (jourCivilStocke(rappelDemande) ?? '') > (jourCivilStocke(dateSoinFinale) ?? ''),
      )
      if (rappelAMaterialiser) updateData.datePrevue = null
      // Soin passé sur le bon animal, ou dont le produit est corrigé : ses rappels
      // encore à faire le suivent, avec les délais d'attente de la bonne espèce.
      const champsSuivis = ['animalId', 'lotId', 'type', 'produit', 'produitId'] as const
      const aSuivre = champsSuivis.some((champ) => updateData[champ] !== undefined && updateData[champ] !== existing[champ])
        ? await rappelsDuSoin(tx, session.user.id, existing) : []
      const updated = await tx.soinAnimal.update({
        where: { id },
        data: { ...updateData, ...INCREMENT_VERSION },
        include: { animal: true, lot: true, produitVeterinaire: true },
      })
      if (aSuivre.length > 0) {
        const { animalId, lotId, type, produit, produitId, tempsAttenteLaitJ, tempsAttenteViandeJ, tempsAttenteOeufsJ, delaiAttenteSource } = updated
        await tx.soinAnimal.updateMany({
          where: { userId: session.user.id, fait: false, id: { in: aSuivre.map((r) => r.id) } },
          data: { animalId, lotId, type, produit, produitId, tempsAttenteLaitJ, tempsAttenteViandeJ, tempsAttenteOeufsJ, delaiAttenteSource, ...INCREMENT_VERSION },
        })
        rappelsSuivis = aSuivre.length
      }
      if (rappelAMaterialiser && rappelDemande) rappelCree = await materialiserRappelSoinFait(tx, session.user.id, updated, rappelDemande)
      let finalSoin = updated

      if (injectionsChangees || dateChangee || faitChange || delaisModifies || injectionsExistantes.length === 0) {
        const nombre = updateData.nbInjections ?? existing.nbInjections
        const intervalle = updateData.intervalleInjectionsHeures !== undefined
          ? updateData.intervalleInjectionsHeures
          : existing.intervalleInjectionsHeures
        const debut = (updateData.date as Date | undefined) ?? existing.date
        const premiereRealisee = injectionsExistantes.some((i) => i.numero === 1 && i.statut === 'realisee')
        // Tickets vigie2cc83585 / cmupz9djj (2026-10-01) : le calendrier est
        // recalculé pour TOUTES les injections, réalisées comprises, et un
        // changement de calendrier (date de départ, nombre, intervalle) recale
        // aussi leurs dates réelles. Cf. src/lib/elevage/injections-protocole.ts.
        await synchroniserInjections(tx, session.user.id, id, { debut, nombre, intervalleHeures: intervalle }, {
          calendrierChange: dateChangee || injectionsChangees,
          marquerPremiereFaite: fait === true && !premiereRealisee,
          rouvrirPremiere: fait === false && premiereRealisee,
          dateRealiseePremiere: (updateData.date as Date | undefined) ?? new Date(),
        })
        const injections = await lireInjections(tx, session.user.id, id)
        finalSoin = await tx.soinAnimal.update({
          where: { id },
          data: fenetresAttenteDepuisInjections(injections, {
            tempsAttenteLaitJ: taLaitEffectif,
            tempsAttenteOeufsJ: taOeufsEffectif,
            tempsAttenteViandeJ: taViandeEffectif,
          }),
          include: { animal: true, lot: true, produitVeterinaire: true },
        })
      }

      // Ré-synchroniser l'écartement des collectes si la date, le statut « fait »
      // OU la cible (animal↔lot) a changé — recompute-from-truth sur l'union des
      // anciennes ET nouvelles cibles (cross-granularité), symétrique par nature.
      const cibleChangee =
        (updateData.animalId !== undefined && updateData.animalId !== existing.animalId) ||
        (updateData.lotId !== undefined && updateData.lotId !== existing.lotId)
      if (dateChangee || faitChange || cibleChangee || injectionsChangees || delaisModifies) {
        const c1 = await ciblesLaitAffectees(tx, session.user.id, existing.animalId, existing.lotId)
        const c2 = await ciblesLaitAffectees(tx, session.user.id, updated.animalId, updated.lotId)
        const cibles = {
          animalIds: [...new Set([...c1.animalIds, ...c2.animalIds])],
          lotIds: [...new Set([...c1.lotIds, ...c2.lotIds])],
        }
        // `finalSoin` : la fin d'attente recalculée d'après les injections peut
        // dépasser celle qui vient d'être écrite ; hors de la fenêtre, ses
        // derniers jours n'étaient pas relus.
        const f = fenetreSoin(existing.date, existing.finAttenteLait, updated.date, updated.finAttenteLait, finalSoin.date, finalSoin.finAttenteLait)
        if (f) {
          const { ecartees } = await resyncEcartementLait(tx, session.user.id, cibles, f.min, f.max)
          fromagesEcartes = await fromagesTouchesParEcartement(tx, session.user.id, ecartees)
        }
      }

      await createDepenseFromSoinAnimal(session.user.id, {
        id: finalSoin.id,
        type: finalSoin.type,
        cout: finalSoin.cout,
        date: finalSoin.date,
        fait: finalSoin.fait,
      }, tx)
      return finalSoin
    })
    invalidateKpi(session.user.id)

    // `rappel` : même champ que la création, l'écran annonce le rappel planifié.
    return NextResponse.json({ data: soin, ...(rappelCree != null ? { rappel: { id: rappelCree } } : {}), ...(rappelsSuivis > 0 ? { info: rappelsSuivis > 1 ? `Ses ${rappelsSuivis} rappels prévus suivent.` : 'Son rappel prévu suit.' } : {}), ...champFromagesEcartes(fromagesEcartes) })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    if (error instanceof FicheModifieeAilleurs) return error.reponse()
    if (error instanceof RefusDelaisSousVerrou) {
      const { status, ...corps } = error.refus
      return NextResponse.json(corps, { status })
    }
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    if (error instanceof ErreurElevage) return NextResponse.json(corpsRefusElevage(error), { status: error.status })
    console.error('PATCH /api/elevage/soins error:', error)
    if (error instanceof Error && error.message.startsWith('STOCK_MEDICAMENT_INSUFFISANT:')) {
      return NextResponse.json(
        { error: `Stock insuffisant : ${formatNombre(Number(error.message.split(':')[1]), 3)} disponible(s).`, code: 'STOCK_MEDICAMENT_INSUFFISANT' },
        { status: 422 },
      )
    }
    if (error instanceof Error && error.message.startsWith('QUANTITE_MEDICAMENT_REQUISE:')) {
      return NextResponse.json(
        { error: `Renseignez la quantité prélevée en ${error.message.split(':')[1]}.` },
        { status: 422 },
      )
    }
    if (error instanceof Error && error.message === 'ANNULATION_MOTIVEE_REQUISE') {
      return NextResponse.json({ error: MESSAGE_ANNULATION_REQUISE, code: 'ANNULATION_MOTIVEE_REQUISE' }, { status: 409 })
    }
    if (error instanceof Error && error.message === 'REOUVERTURE_PAR_INJECTION') {
      return NextResponse.json({ error: MESSAGE_REOUVERTURE_PAR_INJECTION, code: 'REOUVERTURE_PAR_INJECTION' }, { status: 409 })
    }
    if (error instanceof Error && error.message.startsWith('LOT_MEDICAMENT_PERIME:')) {
      return NextResponse.json(
        { error: `Le lot ${error.message.split(':')[1]} est périmé à la date du soin.` },
        { status: 422 },
      )
    }
    return NextResponse.json({ error: 'Erreur interne du serveur' }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')
    if (!id) return NextResponse.json({ error: 'ID requis' }, { status: 400 })

    const soinId = parseInt(id)
    if (Number.isNaN(soinId)) return NextResponse.json({ error: 'ID invalide' }, { status: 400 })
    // C9 : un soin administré ne s'efface que pour une erreur de saisie
    // motivée, transmise dans le corps ({ annulation: { nature, motif } }).
    const corps = await request.json().catch(() => null) as { annulation?: unknown; rappels?: unknown } | null
    const resultat = await supprimerSoin(session.user.id, soinId, {
      annulation: corps?.annulation,
      rappels: corps?.rappels,
      acteurId: session.user.acteurId ?? session.user.id,
      controlerVue: (soin) => exigerFicheVue(request, soin, 'Ce soin'),
    })
    if (!resultat.ok) {
      return NextResponse.json(
        { error: resultat.error, ...('code' in resultat ? { code: resultat.code } : {}), ...('rappels' in resultat ? { rappels: resultat.rappels } : {}) },
        { status: resultat.status },
      )
    }

    return NextResponse.json({ success: true, rappelsAnnules: resultat.rappelsAnnules.length, ...champFromagesEcartes(resultat.fromagesEcartes) })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    if (error instanceof FicheChangee) return error.reponse()
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('DELETE /api/elevage/soins error:', error)
    return NextResponse.json({ error: 'Erreur interne du serveur' }, { status: 500 })
  }
}
