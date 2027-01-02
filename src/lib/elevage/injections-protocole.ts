/**
 * Calendrier des injections d'un soin et datation d'une injection — écriture
 * partagée par les routes `/api/elevage/soins` (PATCH), `/api/elevage/soins/[id]/
 * injections` (PATCH) et l'assistant (outils `update_soin`, `dater_injection`).
 *
 * Tickets vigie2cc83585 / cmupz9djj / cmulnl0wk (2026-10-01, éleveur caprin) :
 * un traitement ressaisi après coup (Ubrolexin, 4 injections) restait daté des
 * 28-29/09 à 12 h d'intervalle alors que l'éleveur l'avait recalé au 10/07 à
 * 24 h. Deux causes dans le code :
 *
 *  1. La resynchronisation du PATCH soin CONSERVAIT `date_prevue` des
 *     injections déjà réalisées (`CASE WHEN statut = 'realisee' THEN
 *     date_prevue`) et ne touchait jamais `date_realisee`. Le protocole affiché
 *     (×4 /24 h depuis le 10/07) contredisait donc les lignes, et la fin
 *     d'attente — calée sur la dernière injection réalisée — restait ancrée sur
 *     la date du clic.
 *  2. Le bouton « Faite » horodatait toujours l'instant du clic. Pour un
 *     historique ressaisi (chèvre morte en mars, vermifuge d'avril 2025 validé
 *     en septembre 2026), la fin d'attente lait tombait en octobre 2026.
 *
 * Règles retenues :
 *  - Le calendrier (`date_prevue`) est une DÉRIVATION PURE de (date du soin,
 *    nombre, intervalle) : il est recalculé pour TOUTES les injections, réalisées
 *    comprises.
 *  - Quand le calendrier change (date de départ, nombre ou intervalle), les
 *    injections réalisées prennent la nouvelle date prévue comme date réelle :
 *    l'éleveur déclare le déroulement du traitement, et les lignes restent
 *    cohérentes avec l'en-tête « ×N / H h » sur lequel s'ancrent les délais
 *    d'attente. Une date réelle qui s'écarte du calendrier se corrige ensuite
 *    injection par injection (`daterInjection`). Quand le calendrier ne change
 *    pas (passage fait / délais d'attente), les dates réelles sont conservées.
 *  - Une injection réalisée peut être redatée individuellement ; redater la
 *    première déplace la date du soin (elle EST la date d'administration).
 *  - Un jour saisi sans heure, égal au jour du soin, ne change pas la date du
 *    soin (`dateSoinRetenue`, `date-soin.ts`) : la première injection datée
 *    garde son heure réelle (ticket cmvnp6s3z, 2026-10-25).
 */

import { INCREMENT_VERSION } from '@/lib/api/version-fiche'
import { CODE_FICHE_CHANGEE } from '@/lib/api/etat-vu'
import { CODE_SOIN_DEJA_FAIT, MESSAGE_SOIN_CHANGE, messageDejaFait, vueInjection } from '@/lib/elevage/vue-soin'
import { Prisma } from '@prisma/client'
import { randomUUID } from 'node:crypto'
import { calendrierInjections, derniereInjectionActive, ajouterJours, type InjectionEtat } from './injections'
import { dateSoinRetenue } from './date-soin'
import { refuserSoinAvantNaissance } from './avant-entree.server'
import { ErreurElevage } from './erreurs'
import { chargerReferenceDelais, retenirDelais } from './delais-retenus'

type Db = Prisma.TransactionClient

export interface InjectionLigne extends InjectionEtat {
  id: string
  dateRealisee: Date | null
}

export async function lireInjections(tx: Db, userId: string, soinId: number): Promise<InjectionLigne[]> {
  return tx.$queryRaw<InjectionLigne[]>`
    SELECT id, numero, date_prevue AS "datePrevue", date_realisee AS "dateRealisee", statut
    FROM injections_soins WHERE soin_id = ${soinId} AND user_id = ${userId}
    ORDER BY numero
  `
}

export interface ParametresCalendrier {
  debut: Date
  nombre: number
  intervalleHeures: number | null
}

export interface OptionsSynchronisation {
  /**
   * Le calendrier (date de départ, nombre ou intervalle) a changé : les
   * injections réalisées prennent leur nouvelle date prévue comme date réelle.
   */
  calendrierChange: boolean
  /** `fait` passe explicitement à true : la première injection devient réalisée. */
  marquerPremiereFaite: boolean
  /** `fait` passe explicitement à false : la première injection est rouverte. */
  rouvrirPremiere: boolean
  /** Date réelle à poser sur la première injection quand elle devient réalisée. */
  dateRealiseePremiere: Date
}

/**
 * Aligne les lignes `injections_soins` d'un soin sur son protocole.
 * Les lignes excédentaires non réalisées sont supprimées ; les autres sont
 * créées ou mises à jour (clé (soin_id, numero)). Ne renvoie rien : relire
 * ensuite avec `lireInjections`.
 */
export async function synchroniserInjections(
  tx: Db,
  userId: string,
  soinId: number,
  calendrier: ParametresCalendrier,
  options: OptionsSynchronisation,
): Promise<void> {
  const lignes = calendrierInjections(calendrier.debut, calendrier.nombre, calendrier.intervalleHeures, false)
  await tx.$executeRaw`
    DELETE FROM injections_soins
    WHERE soin_id = ${soinId} AND user_id = ${userId} AND numero > ${lignes.length} AND statut <> 'realisee'
  `
  for (const injection of lignes) {
    // Chaque drapeau interpolé dans le SQL brut doit être un VRAI booléen
    // (api_errors du 2026-09-19 : un objet jsonb ne se caste pas en booléen).
    const marquerPremiereFaite = injection.numero === 1 && options.marquerPremiereFaite === true
    const rouvrirPremiere = injection.numero === 1 && options.rouvrirPremiere === true
    const calendrierChange = options.calendrierChange === true
    const statut = marquerPremiereFaite ? 'realisee' : rouvrirPremiere ? 'a_faire' : injection.statut
    const dateRealisee = marquerPremiereFaite ? options.dateRealiseePremiere : null
    await tx.$executeRaw`
      INSERT INTO injections_soins
        (id, user_id, soin_id, numero, date_prevue, date_realisee, statut, created_at, updated_at)
      VALUES
        (${randomUUID()}, ${userId}, ${soinId}, ${injection.numero}, ${injection.datePrevue},
         ${dateRealisee}, ${statut}, NOW(), NOW())
      ON CONFLICT (soin_id, numero) DO UPDATE SET
        date_prevue = EXCLUDED.date_prevue,
        statut = CASE
          WHEN ${marquerPremiereFaite}::boolean THEN 'realisee'
          WHEN ${rouvrirPremiere}::boolean THEN 'a_faire'
          ELSE injections_soins.statut
        END,
        date_realisee = CASE
          WHEN ${marquerPremiereFaite}::boolean THEN ${dateRealisee}
          WHEN ${rouvrirPremiere}::boolean THEN NULL
          WHEN ${calendrierChange}::boolean AND injections_soins.statut = 'realisee' THEN EXCLUDED.date_prevue
          ELSE injections_soins.date_realisee
        END,
        updated_at = NOW()
    `
  }
}

export interface DelaisAttente {
  tempsAttenteLaitJ: number | null
  tempsAttenteOeufsJ: number | null
  tempsAttenteViandeJ: number | null
}

/** Fenêtres d'attente dérivées des injections : ancrées sur la dernière administration active. */
export function fenetresAttenteDepuisInjections(injections: InjectionEtat[], delais: DelaisAttente) {
  const commence = injections.some((i) => i.statut === 'realisee')
  const derniere = derniereInjectionActive(injections)
  return {
    fait: commence,
    finAttenteLait: commence && derniere ? ajouterJours(derniere, delais.tempsAttenteLaitJ) : null,
    finAttenteOeufs: commence && derniere ? ajouterJours(derniere, delais.tempsAttenteOeufsJ) : null,
    finAttenteViande: commence && derniere ? ajouterJours(derniere, delais.tempsAttenteViandeJ) : null,
  }
}

// ---------------------------------------------------------------------------
// Écritures complètes (transaction, fenêtres d'attente, écartement du lait),
// partagées par les routes et l'assistant.
// ---------------------------------------------------------------------------

import prisma from '@/lib/prisma'
import { verrouillerReglements } from '@/lib/comptabilite/verrou-reglements'
import { ciblesLaitAffectees, resyncEcartementLait } from './attente-lait'
import { fromagesTouchesParEcartement, type SignalementFromages } from './fromages-lait-ecarte'
import { fenetreSoin, restituerPrelevement } from './suppression-soin'
import { debutJourCivilSoin } from './stock-medicament'
import { invalidateKpi } from '@/lib/kpi'
import { controlerAnnulation, journaliserAnnulationSoin, RefusSousVerrou } from './annulation-soin'
import { jourChange } from './chronologie'
import { apresDemain, MESSAGE_INJECTION_FUTURE, MESSAGE_SOIN_FAIT_FUTUR } from '@/lib/interventions/date-realisee'
import { effectifTraiteAuJour } from './effectif-traite'
import type { DelaiAttente, RefusDelaisAttente } from './delais-saisie-libre'
import { delaisFinaux, refusDelaisInvalides, refusDelaisValidationSoin, RefusDelaisSousVerrou } from './delais-validation-soin'

export type ResultatEcriture<T> =
  | { ok: true; soin: T; fromagesEcartes?: SignalementFromages | null }
  | { ok: false; status: number; error: string; code?: string; delaisManquants?: DelaiAttente[] }

export interface DatationInjection {
  injectionId?: string
  numero?: number
  statut?: 'a_faire' | 'realisee' | 'annulee'
  dateRealisee?: Date | null
  /**
   * Délais d'attente prescrits fournis avec la validation (ADV88) : valeur
   * fournie (null compris) prioritaire sur la valeur stockée, enregistrée sur
   * le soin. Absent = délais du soin.
   */
  delais?: Partial<DelaisAttente>
}

/**
 * Change le statut et/ou la date réelle d'une injection, puis recale les
 * fenêtres d'attente du soin sur sa dernière administration active.
 *
 * - `statut` absent : le statut courant est conservé (simple redatation).
 * - `realisee` sans `dateRealisee` : la date réelle existante est conservée,
 *   sinon l'instant courant.
 * - Redater la PREMIÈRE injection déplace la date du soin (c'est la date
 *   d'administration) ; la date prévue d'origine est conservée dans
 *   `datePrevue` du soin si elle n'y était pas (même convention que le PATCH
 *   soin, bug cmp8rwths).
 *
 * Le décompte de pharmacie (prélèvement / restitution) reste à la charge de
 * l'appelant qui le gère déjà (route injections) : cette fonction n'y touche
 * pas, pour que l'assistant ne décompte jamais un stock à l'insu de l'éleveur.
 */
export async function daterInjection(
  userId: string,
  soinId: number,
  datation: DatationInjection,
  options: {
    gererStock?: boolean
    /**
     * Écriture à faire DANS la transaction, sur le soin mis à jour (miroir de
     * coût) : une source et son miroir ne se séparent pas.
     */
    dansTransaction?: (tx: Prisma.TransactionClient, soin: Prisma.SoinAnimalGetPayload<Record<string, never>>) => Promise<unknown>
    /**
     * C9 : nature et motif, exigés pour rouvrir ou annuler une injection
     * RÉALISÉE (`controlerAnnulation`). Une injection à faire s'annule librement.
     */
    annulation?: unknown
    /** Personne connectée ; le titulaire du compte par défaut. */
    acteurId?: string
    /** Empreinte de l'injection que l'écran montrait (`vueInjection`) ; absente, rien n'est comparé. */
    etatVu?: string
  } = {},
): Promise<ResultatEcriture<Prisma.SoinAnimalGetPayload<Record<string, never>> & { injections: InjectionLigne[] }>> {
  const delaisInvalides = refusDelaisInvalides(datation.delais)
  if (delaisInvalides) return delaisInvalides
  const soin = await prisma.soinAnimal.findFirst({ where: { id: soinId, userId } })
  if (!soin) return { ok: false, status: 404, error: 'Soin introuvable' }
  const injections = await lireInjections(prisma, userId, soinId)
  const cible = datation.injectionId
    ? injections.find((i) => i.id === datation.injectionId)
    : datation.numero != null
      ? injections.find((i) => i.numero === datation.numero)
      : undefined
  if (!cible) return { ok: false, status: 404, error: 'Injection introuvable' }
  const changee = (s: typeof soin, i: InjectionLigne): Extract<ResultatEcriture<never>, { ok: false }> | null => {
    if (options.etatVu === undefined || options.etatVu === vueInjection(s, i)) return null
    // Seul l'état a changé : l'injection affichée « à faire » a été faite entre-temps.
    if (datation.statut === 'realisee' && i.statut === 'realisee' && options.etatVu === vueInjection(s, { ...i, statut: 'a_faire' })) {
      return { ok: false, status: 409, error: messageDejaFait('Cette injection', i.dateRealisee), code: CODE_SOIN_DEJA_FAIT }
    }
    return { ok: false, status: 409, error: MESSAGE_SOIN_CHANGE, code: CODE_FICHE_CHANGEE }
  }
  // Avant toute autre question (délais, motif), puis de nouveau sous le verrou.
  const perimee = changee(soin, cible)
  if (perimee) return perimee

  const statut = datation.statut ?? cible.statut
  if (statut !== 'realisee' && datation.dateRealisee) {
    return { ok: false, status: 400, error: 'Seule une injection réalisée porte une date réelle.' }
  }
  const dateRealisee = statut === 'realisee'
    ? datation.dateRealisee ?? cible.dateRealisee ?? new Date()
    : null
  if (dateRealisee && Number.isNaN(dateRealisee.getTime())) {
    return { ok: false, status: 400, error: 'Date réelle invalide.' }
  }
  // Une date déjà enregistrée ainsi n'empêche pas de corriger le reste.
  if (dateRealisee && apresDemain(dateRealisee) && jourChange(dateRealisee, cible.dateRealisee)) {
    return { ok: false, status: 422, error: MESSAGE_INJECTION_FUTURE }
  }

  // C9 (revue réglementaire du 2026-11-12) : « Rouvrir » une injection
  // réalisée rendait ses doses et raccourcissait ou levait le délai d'attente,
  // en un clic et sans trace. Seule une erreur de saisie motivée la défait.
  const defaitRealisation = cible.statut === 'realisee' && statut !== 'realisee'
  const demande = defaitRealisation ? controlerAnnulation(options.annulation) : null
  if (demande && !demande.ok) return demande

  // ADV88 (contre-revue 2026-11-15) — réaliser une injection d'un soin encore
  // à faire le fait passer à « fait » : même règle des délais d'attente qu'à
  // la création et qu'au PATCH du soin (soin médicamenteux sans médicament de
  // la pharmacie). Ce refus anticipé (sur le soin lu avant le verrou) n'est
  // qu'une économie : la règle fait foi sous le verrou, sur le soin relu.
  const refusDelais = (r: RefusDelaisAttente): ResultatEcriture<never> =>
    ({ ok: false, status: r.status, error: r.error, code: r.code, delaisManquants: r.delaisManquants })
  if (statut === 'realisee' && !soin.fait) {
    const refus = await refusDelaisValidationSoin(prisma, userId, soin, delaisFinaux(soin, datation.delais))
    if (refus) return refusDelais(refus)
  }
  const delaisFournis = datation.delais !== undefined && Object.values(datation.delais).some((v) => v !== undefined)

  let fromagesEcartes: SignalementFromages | null = null
  try {
    const result = await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, userId)
      // Revue Codex CR-SOI-01 : la garde ci-dessus a lu l'injection AVANT le
      // verrou. Une autre requête a pu la réaliser entre-temps : on la relit
      // et on refait la garde ici, sur l'état courant.
      const injectionsCourantes = await lireInjections(tx, userId, soinId)
      const cibleCourante = injectionsCourantes.find((i) => i.id === cible.id)
      if (!cibleCourante) throw new RefusSousVerrou({ ok: false, status: 404, error: 'Injection introuvable' })
      const demandeCourante =
        cibleCourante.statut === 'realisee' && statut !== 'realisee' ? demande ?? controlerAnnulation(options.annulation) : null
      if (demandeCourante && !demandeCourante.ok) throw new RefusSousVerrou(demandeCourante)
      // ADV88 (revues QA115 / ADV116) : le soin entier (type, produit, cible,
      // délais, état « fait », prélèvement) se relit sous le mutex — une
      // correction concurrente a pu aboutir depuis la lecture ci-dessus — et
      // la règle des délais se rejoue, avant toute écriture, à toute
      // transition effective vers « fait ». Les fenêtres se calculent avec
      // ces mêmes délais.
      const courant = await tx.soinAnimal.findFirst({ where: { id: soinId, userId } })
      if (!courant) throw new RefusSousVerrou({ ok: false, status: 404, error: 'Soin introuvable' })
      const corrigee = changee(courant, cibleCourante)
      if (corrigee) throw new RefusSousVerrou(corrigee)
      // Faite, ou redatée : pas avant la naissance de l'animal. Une date déjà notée ainsi n'empêche pas le reste.
      if (dateRealisee && (cibleCourante.statut !== 'realisee' || jourChange(dateRealisee, cibleCourante.dateRealisee))) {
        await refuserSoinAvantNaissance(tx, userId, courant.animalId, [{ date: dateRealisee, champ: 'dateRealisee', quoi: 'Injection' }])
      }
      let delais = delaisFinaux(courant, datation.delais)
      const reference = delaisFournis ? await chargerReferenceDelais(tx, userId, courant) : null
      const retenus = reference && retenirDelais(reference, delais)
      if (retenus) delais = retenus.stockes
      const deviendraFait = injectionsCourantes.some((i) => (i.id === cible.id ? statut : i.statut) === 'realisee')
      if (deviendraFait && !courant.fait) {
        const refus = await refusDelaisValidationSoin(tx, userId, courant, delais)
        if (refus) throw new RefusDelaisSousVerrou(refus)
      }
      const delaisChanges = delaisFournis && (
        delais.tempsAttenteLaitJ !== courant.tempsAttenteLaitJ ||
        delais.tempsAttenteViandeJ !== courant.tempsAttenteViandeJ ||
        delais.tempsAttenteOeufsJ !== courant.tempsAttenteOeufsJ
      )
      if (demandeCourante?.ok) {
        await journaliserAnnulationSoin(tx, {
          userId,
          acteurId: options.acteurId ?? userId,
          soinId,
          action: statut === 'annulee' ? 'injection_annulee' : 'injection_rouverte',
          demande: demandeCourante.demande,
          injectionNumero: cibleCourante.numero,
          injections: injectionsCourantes,
        })
      }
      await tx.$executeRaw`
        UPDATE injections_soins
        SET statut = ${statut}, date_realisee = ${dateRealisee}, updated_at = NOW()
        WHERE id = ${cible.id} AND soin_id = ${soinId} AND user_id = ${userId}
      `
      const apres = await lireInjections(tx, userId, soinId)
      const fenetres = fenetresAttenteDepuisInjections(apres, delais)
      const data: Prisma.SoinAnimalUncheckedUpdateInput = { ...fenetres }
      if (delaisChanges) Object.assign(data, delais, { delaiAttenteSource: retenus?.source ?? 'prescription' })

      // Première injection réalisée et datée : la date du soin la suit.
      if (cible.numero === 1 && statut === 'realisee' && dateRealisee && dateRealisee.getTime() !== courant.date.getTime()) {
        data.date = dateRealisee
        if (courant.datePrevue == null) data.datePrevue = courant.date
      }

      // Prélèvement relu sous le mutex (`courant`) : sur `soin` (lu avant la
      // transaction), deux « Faite » envoyés ensemble décomptaient la
      // pharmacie deux fois.
      let quantitePreleveeStock = courant.quantitePreleveeStock
      if (options.gererStock) {
        const commence = fenetres.fait
        if (commence && !courant.fait && courant.stockMedicamentId && quantitePreleveeStock <= 0) {
          const quantite = courant.quantite ?? 0
          if (quantite <= 0) throw new Error('QUANTITE_MEDICAMENT_REQUISE')
          const decremente = await tx.stockMedicamentElevage.updateMany({
            where: {
              id: courant.stockMedicamentId,
              userId,
              quantite: { gte: quantite },
              OR: [
                { datePeremption: null },
                // Jour civil : un lot qui périme aujourd'hui reste utilisable aujourd'hui.
                { datePeremption: { gte: debutJourCivilSoin(dateRealisee ?? courant.date) } },
              ],
            },
            data: { quantite: { decrement: quantite } },
          })
          if (decremente.count !== 1) throw new Error('STOCK_MEDICAMENT_INDISPONIBLE')
          quantitePreleveeStock = quantite
        } else if (!commence && courant.fait && courant.stockMedicamentId && quantitePreleveeStock > 0) {
          await restituerPrelevement(tx, userId, courant.stockMedicamentId, quantitePreleveeStock)
          quantitePreleveeStock = 0
        }
        data.quantitePreleveeStock = quantitePreleveeStock
      }
      // C10 : effectif du lot traité figé quand le soin devient administré le
      // jour même ; effacé s'il redevient « à faire ».
      if (fenetres.fait !== courant.fait) {
        data.effectifTraite = fenetres.fait
          ? await effectifTraiteAuJour(tx, userId, courant.lotId, dateRealisee ?? courant.date)
          : null
      }

      // Date, « fait » et délais figurent dans le formulaire du soin : sa version avance.
      const updated = await tx.soinAnimal.update({ where: { id: soinId }, data: { ...data, ...INCREMENT_VERSION } })
      const cibles = await ciblesLaitAffectees(tx, userId, courant.animalId, courant.lotId)
      const f = fenetreSoin(courant.date, updated.date, courant.finAttenteLait, updated.finAttenteLait)
      if (f) fromagesEcartes = await fromagesTouchesParEcartement(tx, userId, (await resyncEcartementLait(tx, userId, cibles, f.min, f.max)).ecartees)
      if (options.dansTransaction) await options.dansTransaction(tx, updated)
      return { ...updated, injections: apres }
    })
    invalidateKpi(userId)
    return { ok: true, soin: result, fromagesEcartes }
  } catch (error) {
    if (error instanceof RefusSousVerrou) return error.resultat
    if (error instanceof RefusDelaisSousVerrou) return refusDelais(error.refus)
    if (error instanceof ErreurElevage) return { ok: false, status: error.status, error: error.message, code: error.code }
    if (error instanceof Error && error.message === 'QUANTITE_MEDICAMENT_REQUISE') {
      return { ok: false, status: 422, error: "Renseignez la quantité de médicament avant de réaliser l'injection." }
    }
    if (error instanceof Error && error.message === 'STOCK_MEDICAMENT_INDISPONIBLE') {
      return { ok: false, status: 422, error: 'Le lot de pharmacie est épuisé, insuffisant ou périmé.' }
    }
    throw error
  }
}

export interface ProtocoleSoin {
  /** Jour seul « AAAA-MM-JJ » (chaîne brute) ou date horodatée : cf. `dateSoinRetenue`. */
  date?: Date | string
  nbInjections?: number
  intervalleInjectionsHeures?: number | null
  produit?: string | null
  description?: string | null
  notes?: string | null
  veterinaire?: string | null
  tempsAttenteLaitJ?: number | null
  tempsAttenteOeufsJ?: number | null
  tempsAttenteViandeJ?: number | null
}

/**
 * Recale le protocole d'un soin (date de départ, nombre d'injections,
 * intervalle) et ses libellés, pour l'assistant. Même règle que le PATCH de
 * l'écran : le calendrier est recalculé pour toutes les injections et, quand
 * le calendrier change, les injections réalisées prennent leur nouvelle date.
 * Un jour sans heure égal au jour du soin ne change pas la date (cmvnp6s3z).
 * Ne touche ni au statut `fait`, ni à la pharmacie, ni à la cible.
 */
export async function mettreAJourProtocoleSoin(
  userId: string,
  soinId: number,
  protocole: ProtocoleSoin,
): Promise<ResultatEcriture<Prisma.SoinAnimalGetPayload<Record<string, never>> & { injections: InjectionLigne[] }>> {
  const delaisInvalides = refusDelaisInvalides(protocole)
  if (delaisInvalides) return delaisInvalides
  const existing = await prisma.soinAnimal.findFirst({ where: { id: soinId, userId } })
  if (!existing) return { ok: false, status: 404, error: 'Soin introuvable' }

  const nombre = protocole.nbInjections ?? existing.nbInjections ?? 1
  const intervalle = protocole.intervalleInjectionsHeures !== undefined
    ? protocole.intervalleInjectionsHeures
    : existing.intervalleInjectionsHeures
  const debut = protocole.date !== undefined ? dateSoinRetenue(existing.date, protocole.date) : existing.date
  if (Number.isNaN(debut.getTime())) return { ok: false, status: 400, error: 'Date invalide.' }
  if (nombre < 1 || nombre > 30) return { ok: false, status: 400, error: 'Le nombre d’injections va de 1 à 30.' }
  if (nombre > 1 && (!intervalle || intervalle < 1 || intervalle > 2160)) {
    return { ok: false, status: 400, error: 'Un intervalle en heures (1 à 2160) est requis pour plusieurs injections.' }
  }

  const dateChangee = debut.getTime() !== existing.date.getTime()
  if (existing.fait && apresDemain(debut) && jourChange(debut, existing.date)) return { ok: false, status: 422, error: MESSAGE_SOIN_FAIT_FUTUR }
  const calendrierChange = dateChangee
    || nombre !== (existing.nbInjections ?? 1)
    || (nombre > 1 && intervalle !== existing.intervalleInjectionsHeures)

  const data: Prisma.SoinAnimalUncheckedUpdateInput = {
    date: debut,
    nbInjections: nombre,
    intervalleInjectionsHeures: nombre > 1 ? intervalle : null,
  }
  for (const champ of ['produit', 'description', 'notes', 'veterinaire'] as const) {
    if (protocole[champ] !== undefined) data[champ] = protocole[champ]
  }
  const delaisFournis = protocole.tempsAttenteLaitJ !== undefined || protocole.tempsAttenteOeufsJ !== undefined || protocole.tempsAttenteViandeJ !== undefined

  let fromagesEcartes: SignalementFromages | null = null
  const ecrire = () => prisma.$transaction(async (tx) => {
    await verrouillerReglements(tx, userId)
    // Délais non fournis relus sous le mutex : une correction concurrente des
    // délais n'est ni écrasée par une valeur périmée, ni ignorée par le calcul
    // des fenêtres.
    const stockes = await tx.soinAnimal.findFirst({
      where: { id: soinId, userId },
      select: {
        tempsAttenteLaitJ: true, tempsAttenteOeufsJ: true, tempsAttenteViandeJ: true,
        produitId: true, animalId: true, lotId: true,
      },
    }) ?? existing
    if (jourChange(debut, existing.date)) await refuserSoinAvantNaissance(tx, userId, stockes.animalId, [{ date: debut, champ: 'date' }])
    let delais = delaisFinaux(stockes, protocole)
    // Médicament référencé : mêmes planchers qu'à la création et qu'au PATCH.
    const reference = delaisFournis ? await chargerReferenceDelais(tx, userId, stockes) : null
    const retenus = reference && retenirDelais(reference, delais)
    if (retenus) delais = retenus.stockes
    if (delaisFournis) Object.assign(data, delais, { delaiAttenteSource: retenus?.source ?? 'prescription' })
    // Produit, notes et délais figurent dans le formulaire du soin : sa version avance.
    await tx.soinAnimal.update({ where: { id: soinId }, data: { ...data, ...INCREMENT_VERSION } })
    const avant = await lireInjections(tx, userId, soinId)
    const premiereRealisee = avant.some((i) => i.numero === 1 && i.statut === 'realisee')
    await synchroniserInjections(tx, userId, soinId, { debut, nombre, intervalleHeures: nombre > 1 ? intervalle : null }, {
      calendrierChange,
      // Un soin déjà fait sans ligne d'injection (anciennes données) : la
      // première injection est matérialisée comme réalisée à la date du soin.
      marquerPremiereFaite: existing.fait && !premiereRealisee,
      rouvrirPremiere: false,
      dateRealiseePremiere: debut,
    })
    const injections = await lireInjections(tx, userId, soinId)
    const fenetres = fenetresAttenteDepuisInjections(injections, delais)
    const updated = await tx.soinAnimal.update({
      where: { id: soinId },
      data: { finAttenteLait: fenetres.finAttenteLait, finAttenteOeufs: fenetres.finAttenteOeufs, finAttenteViande: fenetres.finAttenteViande },
    })
    const cibles = await ciblesLaitAffectees(tx, userId, existing.animalId, existing.lotId)
    const f = fenetreSoin(existing.date, existing.finAttenteLait, updated.date, updated.finAttenteLait)
    if (f) fromagesEcartes = await fromagesTouchesParEcartement(tx, userId, (await resyncEcartementLait(tx, userId, cibles, f.min, f.max)).ecartees)
    return { ...updated, injections }
  })
  let result: Awaited<ReturnType<typeof ecrire>>
  try {
    result = await ecrire()
  } catch (error) {
    if (error instanceof ErreurElevage) return { ok: false, status: error.status, error: error.message, code: error.code }
    throw error
  }
  invalidateKpi(userId)
  return { ok: true, soin: result, fromagesEcartes }
}
