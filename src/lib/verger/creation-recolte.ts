import type { Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { verrouillerStockCommercial } from '@/lib/stocks/verrou-commercial'
import { normaliserDateApi } from '@/lib/validations/date-api'
import { jourCivilStocke } from '@/lib/jour-civil'
import { snapshotStatutBio, STATUTS_BIO } from '@/lib/statut-bio'
import { prochainNumeroLotVerger } from './numero-lot'
import { alerteSaisonRecolteArbre, chargerPeriodesRecolteVarietes } from './saison-recolte-arbre'
import { avertissementsDarFruit } from './dar'
import { lireEffectifConcerne, lireRefCible, SELECT_LOT_CIBLE, type RefCible } from './cible'
import { ErreurVerger } from './erreur'
import { refusPeremptionAvantRecolte } from '@/lib/recolte/date-coherente'
import { exigerDateRecolteArbre } from './date-recolte-arbre'
import { exigerLotEnPlace, type LotCloturable } from './lot-clos'
import { lienTravailRecolte } from './recolte-operation'
import { effectifAu } from './mouvements-lot'

export function dateRecolteApi(valeur: unknown, champ: string, defaut?: Date): Date | null {
  const r = normaliserDateApi(valeur)
  if (!r.ok) throw new ErreurVerger('Date invalide.', 400, champ)
  return r.value ?? defaut ?? null
}

export function prixFruitApi(valeur: unknown, champ: string): number | null | undefined {
  if (valeur === undefined || valeur === null) return valeur
  if (typeof valeur !== 'number' || !Number.isFinite(valeur) || valeur < 0) throw new ErreurVerger('Le prix doit être un nombre positif ou nul.', 400, champ)
  return valeur
}

/**
 * Volume ou poids d'un lot : absent (`null`, chaîne vide, 0), ou un nombre fini
 * positif. Un zéro vaut « non renseigné » : c'est ce que l'écran envoie pour un
 * champ laissé vide, et un lot ne se mesure pas à zéro.
 */
export function quantiteLotApi(valeur: unknown, champ: string): number | null {
  if (valeur === undefined || valeur === null || valeur === '') return null
  const n = typeof valeur === 'number' ? valeur : typeof valeur === 'string' ? Number(valeur.trim().replace(',', '.')) : NaN
  if (!Number.isFinite(n) || n < 0) throw new ErreurVerger('Saisissez un nombre positif.', 400, champ)
  return n === 0 ? null : n
}

/** Arbre ou lot d'arbres récolté, relu dans le compte : ce que la récolte en déduit. */
export interface SourceRecolte {
  genre: 'arbre' | 'lot'
  espece: string | null
  especeId: string | null
  variete: string | null
  datePlantation: Date | null
  /** Jour du retrait de l'arbre, s'il est connu ; `null` pour un lot, borné par sa clôture. */
  dateSuppression: Date | null
  parcelleGeoId: string | null
  zoneId: number | null
  /** Arbres du lot le jour de la récolte (`effectifAu`) ; `null` pour un arbre. */
  effectif: number | null
  /** Lot récolté, refusé après sa clôture ; `null` pour un arbre. */
  lot: LotCloturable | null
}

/**
 * `jour` : date de la récolte. L'effectif d'un lot est alors celui de ce
 * jour-là, pas celui d'aujourd'hui.
 */
export async function chargerSourceRecolte(tx: Prisma.TransactionClient, userId: string, cible: RefCible, jour?: Date | null): Promise<SourceRecolte> {
  if (cible.lotArbresId != null) {
    const lot = await tx.lotArbres.findFirst({ where: { id: cible.lotArbresId, userId },
      select: { nom: true, closLe: true, espece: true, variete: true, datePlantation: true, parcelleGeoId: true, effectif: true } })
    if (!lot) throw new ErreurVerger('Lot d’arbres introuvable.', 404, 'lotArbresId')
    const { nom, closLe, ...source } = lot
    const effectif = jour ? await effectifDuLotAu(tx, userId, cible.lotArbresId, lot.effectif, jour) : lot.effectif
    return { ...source, effectif, genre: 'lot', especeId: null, zoneId: null, dateSuppression: null, lot: { nom, closLe } }
  }
  const arbre = await tx.arbre.findFirst({ where: { id: cible.arbreId, userId },
    select: { espece: true, especeId: true, variete: true, datePlantation: true, dateSuppression: true, parcelleGeoId: true, zoneId: true } })
  if (!arbre) throw new ErreurVerger('Arbre non trouvé.', 404, 'arbreId')
  return { ...arbre, dateSuppression: arbre.dateSuppression ?? null, genre: 'arbre', effectif: null, lot: null }
}

/** Effectif d'un lot le jour d'une récolte, relu sur son journal. */
export async function effectifDuLotAu(tx: Prisma.TransactionClient, userId: string, lotArbresId: number, effectif: number, jour: Date): Promise<number> {
  const mouvements = await tx.mouvementLotArbres.findMany({ where: { userId, lotArbresId }, select: { type: true, quantite: true, date: true } })
  return effectifAu(effectif, mouvements, jourCivilStocke(jour))
}

/**
 * Arbres concernés d'une récolte sur un lot : jugés sur l'effectif du jour. Un
 * lot vide ce jour-là ne se récolte pas ; une récolte déjà notée ce jour-là
 * (ancien journal incohérent) garde son effectif et reste corrigeable.
 */
export function effectifConcerneDuJour(saisi: unknown, effectifDuJour: number, dejaNote?: number | null): number {
  if (effectifDuJour <= 0 && dejaNote == null) throw new ErreurVerger('Ce lot ne comptait aucun arbre ce jour-là. Choisissez un autre jour, ou un autre lot.', 409, 'date')
  return lireEffectifConcerne(saisi, effectifDuJour, dejaNote)
}

/** Statut bio saisi : absent, vide, ou l'un des statuts connus. La base refuse le reste (CHECK), sans message. */
export function exigerStatutBioSaisi(valeur: unknown): void {
  if (valeur === undefined || valeur === null || valeur === '') return
  if (typeof valeur !== 'string' || (valeur.trim() !== '' && !(STATUTS_BIO as readonly string[]).includes(valeur.trim()))) {
    throw new ErreurVerger('Statut bio invalide.', 400, 'statutBioSnapshot')
  }
}

type OrigineBio = Pick<SourceRecolte, 'zoneId' | 'parcelleGeoId'>

/**
 * Statut bio que donne une origine à une date : la zone de l'arbre s'il est
 * récolté sur sa propre parcelle, la parcelle sinon. `null` sans parcelle.
 */
export async function calculerStatutBioOrigine(tx: Prisma.TransactionClient, userId: string,
  { source, parcelleId, date }: { source: OrigineBio; parcelleId: string | null; date: Date }): Promise<string | null> {
  const parcelle = parcelleId
    ? await tx.parcelleGeo.findFirst({ where: { id: parcelleId, userId }, select: { statutBio: true, dateDebutConversion: true } })
    : null
  const zone = source.zoneId && parcelleId === source.parcelleGeoId
    ? await tx.zoneVerger.findFirst({ where: { id: source.zoneId, userId }, select: { statutBio: true, dateDebutConversion: true } })
    : null
  const origine = zone ?? parcelle
  return origine ? snapshotStatutBio(origine.statutBio, origine.dateDebutConversion, date) : null
}

/** Point d'entrée commun au formulaire et aux outils de l'assistant. */
export async function creerRecolteFruit(userId: string, saisie: Record<string, unknown>) {
  if (!saisie || typeof saisie !== 'object' || Array.isArray(saisie)) throw new ErreurVerger('Données invalides.')
  const cible = lireRefCible(saisie)
  if (!cible) throw new ErreurVerger("Choisissez l'arbre ou le lot d'arbres récolté.", 400, 'arbreId')
  if (typeof saisie.quantite !== 'number' || !Number.isFinite(saisie.quantite) || saisie.quantite <= 0) throw new ErreurVerger('La quantité doit être supérieure à zéro.', 400, 'quantite')
  const quantite = saisie.quantite
  const prixKg = prixFruitApi(saisie.prixKg, 'prixKg')
  const date = dateRecolteApi(saisie.date, 'date', new Date())!
  const datePeremption = dateRecolteApi(saisie.datePeremption, 'datePeremption')
  const refusPeremption = refusPeremptionAvantRecolte(date, datePeremption)
  if (refusPeremption) throw new ErreurVerger(refusPeremption, 400, 'datePeremption')
  const texte = (champ: string) => {
    const v = saisie[champ]
    if (v == null || v === '') return null
    if (typeof v !== 'string') throw new ErreurVerger('Texte invalide.', 400, champ)
    return v.trim() || null
  }
  const bioSaisi = texte('statutBioSnapshot')
  exigerStatutBioSaisi(bioSaisi)
  return prisma.$transaction(async tx => {
    await verrouillerStockCommercial(tx, userId)
    const source = await chargerSourceRecolte(tx, userId, cible, date)
    exigerDateRecolteArbre(date, source.datePlantation, source.genre, source.dateSuppression)
    exigerLotEnPlace(source.lot, date)
    const operationArbreId = await lienTravailRecolte(tx, userId, saisie.operationArbreId, cible)
    const effectifConcerne = source.effectif == null ? null : effectifConcerneDuJour(saisie.effectifConcerne, source.effectif)
    const parcelleId = texte('parcelleId') ?? source.parcelleGeoId
    const parcelle = parcelleId ? await tx.parcelleGeo.findFirst({ where: { id: parcelleId, userId },
      select: { id: true, nom: true, statutBio: true, dateDebutConversion: true } }) : null
    if (parcelleId && !parcelle) throw new ErreurVerger('Parcelle non trouvée.', 400, 'parcelleId')
    const zone = source.zoneId ? await tx.zoneVerger.findFirst({ where: { id: source.zoneId, userId }, select: { statutBio: true, dateDebutConversion: true } }) : null
    const sourceBio = parcelleId && parcelleId !== source.parcelleGeoId ? parcelle : zone ?? parcelle
    const statutBioSnapshot = bioSaisi ?? (sourceBio ? snapshotStatutBio(sourceBio.statutBio, sourceBio.dateDebutConversion, date) : null)
    const avertissements: string[] = []
    if (!parcelleId) avertissements.push("Cet arbre n'est rattaché à aucune parcelle : le lot porte NA. Choisissez sa parcelle d'origine pour compléter la traçabilité.")
    // Une double saisie porte le même jour, et le même lot s'il est nommé : deux
    // cueillettes pesées pareil un jour après l'autre n'en sont pas une.
    const numLotSaisi = texte('numLot')
    const recentes = await tx.recolteArbre.findMany({ where: { userId, ...cible, quantite, createdAt: { gte: new Date(Date.now() - 15 * 60_000) } }, select: { date: true, numLot: true } })
    if (recentes.some((r) => jourCivilStocke(r.date) === jourCivilStocke(date) && (!numLotSaisi || r.numLot === numLotSaisi))) avertissements.push('Une récolte identique a été enregistrée récemment. Pour une correction, modifiez la première récolte.')
    const periodes = await chargerPeriodesRecolteVarietes(tx, userId, [source])
    const saison = alerteSaisonRecolteArbre({ espece: source.espece, variete: periodes.get(source), date })
    const warnings = [...await avertissementsDarFruit(tx, userId, cible, parcelleId, date), ...(saison ? [saison.message] : [])]
    const numLot = numLotSaisi ?? await prochainNumeroLotVerger(tx, userId, { date, parcelleNom: parcelle?.nom ?? null, espece: source.espece })
    const recolte = await tx.recolteArbre.create({ data: { userId, ...cible, operationArbreId, effectifConcerne, quantite, date, prixKg, datePeremption,
      qualite: texte('qualite'), notes: texte('notes'), statut: 'en_stock', parcelleId, numLot, statutBioSnapshot,
      // Notés à la pesée : l'étiquette ne suit plus la fiche de l'arbre, un numéro saisi n'est plus renuméroté.
      numLotAuto: !numLotSaisi, especeSnapshot: source.espece, varieteSnapshot: source.variete,
      categorieCommerciale: texte('categorieCommerciale'), destinationCommerce: texte('destinationCommerce'), conditionnement: texte('conditionnement'),
    }, include: { arbre: { select: { id: true, nom: true, type: true } }, lotArbres: { select: SELECT_LOT_CIBLE }, parcelle: { select: { id: true, nom: true } } } })
    return { ...recolte, ...(warnings.length ? { warnings } : {}), ...(avertissements.length ? { avertissements } : {}) }
  })
}

/**
 * Statut bio à écrire quand une récolte est modifiée, PUR.
 *
 * Le formulaire renvoie toujours le statut qu'il affiche : un statut identique
 * au statut stocké n'est pas une saisie. Sans cette règle, changer la parcelle
 * d'origine (ou la date, qui déplace la récolte par rapport à la conversion)
 * gardait le statut de l'ancienne parcelle : un lot passé d'une parcelle bio à
 * une parcelle conventionnelle restait étiqueté bio.
 *
 * `undefined` = ne rien écrire ; `calculer` n'est appelé que si nécessaire.
 */
export async function statutBioApresModification(params: {
  saisi: unknown
  stocke: string | null
  origineChangee: boolean
  calculer: () => Promise<string | null>
  /**
   * Statut que donnait l'ancienne origine. Un statut stocké plus bas est un
   * déclassement fait à la main : corriger la date d'un lot déclassé le
   * remontait en AB (revue du 2026-12-31). Il se garde, sauf si la nouvelle
   * origine donne plus bas encore ; choisir AB dans le formulaire le remonte.
   */
  calculerAncien?: () => Promise<string | null>
}): Promise<string | null | undefined> {
  const saisi = typeof params.saisi === 'string' ? params.saisi.trim() : ''
  if (saisi && saisi !== (params.stocke ?? '')) return saisi
  if (params.origineChangee) {
    const nouveau = await params.calculer()
    const rang = (statut: string | null) => (statut ? (STATUTS_BIO as readonly string[]).indexOf(statut) : -1)
    const ancien = params.stocke && params.calculerAncien ? await params.calculerAncien() : null
    if (ancien && rang(params.stocke) >= 0 && rang(params.stocke) < rang(ancien)) {
      return nouveau === null || rang(params.stocke) <= rang(nouveau) ? undefined : nouveau
    }
    return nouveau
  }
  if (params.saisi === null || (typeof params.saisi === 'string' && !saisi)) return params.stocke ? null : undefined
  return undefined
}
