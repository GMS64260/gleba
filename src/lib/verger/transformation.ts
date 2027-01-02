import { CODE_ENVOI_ANNULE, envoiAnnule, noterEnvoiAnnule } from '@/lib/api/cle-annulee'
import { messageBlocage } from '@/lib/blocage/blocage'
import { chargerBlocages } from '@/lib/blocage/blocage.server'
import { z } from 'zod'
import type { Prisma, RecolteArbre } from '@prisma/client'
import prisma from '@/lib/prisma'
import { ErreurCommerciale } from '@/lib/commercial/regles'
import { verrouillerStockCommercial } from '@/lib/stocks/verrou-commercial'
import { indisponibiliteLotVerger } from './disponibilite-lot'
import { chargerVerdictsDarTransformes } from './dar'
import { normaliserStock, quantiteCanonique, retirerDuStock, stockCouvre } from '@/lib/stocks/milliemes'
import { restituerAuLot } from '@/lib/stocks/milliemes-sql'
import { controlerPromessesBoutique, lirePromessesBoutique } from '@/lib/boutique/stock-promis'
import { stockEstDenombrable } from '@/lib/commercial/stock-types'
import { manqueALaDate, quandLeLotManque } from '@/lib/commercial/solde-date'
import { dateIsoFacture, formatJourPiece } from '@/lib/facture-regles'
import { DEJA_ENREGISTRE } from '@/lib/creation-cliente'
import { invalidateKpi } from '@/lib/kpi/cache'
import { STATUTS_BIO, type StatutBio } from '@/lib/statut-bio'
import { dateRecolteApi } from './creation-recolte'
import { SELECT_LOT_CIBLE } from './cible'
import { ErreurVerger } from './erreur'
import { exigerFruitLu } from './fruit-lu'
import { messageFruitsPerimes } from './saisie-transformation'
import { prochainNumeroLotVerger } from './numero-lot'
import { exigerHorsMarche, NATURE_TRANSFORMATION, restituerSortieVerger, verrouillerLotVerger } from './sortie-stock'
import { TAUX_TVA_PRODUIT_TRANSFORME, UNITES_PRODUIT_TRANSFORME } from './transformation-options'
import { formatNombre } from '@/lib/format-utils'

/**
 * Produits transformés du verger (2026-10-30, retour FB-8CXUUN) : la sortie
 * « usage interne » retirait bien les fruits, mais rien ne recevait le jus ou
 * la compote obtenus. Une transformation sort les kilos utilisés de un ou
 * plusieurs lots de fruits (nature « transforme ») et crée un lot transformé
 * en stock commercial, vendable par BL ou facture comme un fromage prêt.
 */


const date = z.string({ error: 'Date invalide.' }).nullable().optional()
const saisieSchema = z.object({
  produit: z.string({ error: 'Indiquez le produit obtenu.' }).trim().min(1, 'Indiquez le produit obtenu.').max(120, 'Nom de produit trop long.'),
  quantite: z.number({ error: 'Indiquez la quantité obtenue.' }).finite().positive('Indiquez la quantité obtenue.').max(1e7),
  unite: z.enum(UNITES_PRODUIT_TRANSFORME, { error: 'Unité invalide.' }),
  date,
  datePeremption: date,
  prixUnitaire: z.number({ error: 'Prix invalide.' }).finite().min(0, 'Le prix doit être positif ou nul.').max(1e6).nullable().optional(),
  tauxTVA: z.number({ error: 'Taux de TVA invalide.' }).refine(t => (TAUX_TVA_PRODUIT_TRANSFORME as readonly number[]).includes(t), 'Taux de TVA invalide.').default(5.5),
  numLot: z.string().trim().max(60, 'Numéro de lot trop long.').nullable().optional(),
  notes: z.string().trim().max(2000, 'Notes trop longues.').nullable().optional(),
  cleIdempotence: z.string({ error: 'Actualisez la page avant d’enregistrer cette transformation.' }).min(8, 'Actualisez la page avant d’enregistrer cette transformation.').max(100),
  confirmerStockPromis: z.boolean().optional(),
  sources: z.array(z.object({
    fruitId: z.number({ error: 'Lot de fruits invalide.' }).int().positive(),
    quantite: z.number({ error: 'Indiquez les kilos de fruits utilisés.' }).finite().positive('Indiquez les kilos de fruits utilisés.')
      .refine(q => quantiteCanonique(q) > 0, 'Indiquez les kilos de fruits utilisés.'),
    /** Version du lot affiché : corrigé depuis (oranges devenues mangues), il ne se transforme pas. */
    versionLue: z.number({ error: 'Version de fiche illisible.' }).int().min(0).optional(),
  }), { error: 'Choisissez au moins un lot de fruits.' }).min(1, 'Choisissez au moins un lot de fruits.').max(20),
})

/** Le plus bas statut de ses fruits : un mélange AB et conventionnel n'est pas bio. Inconnu si une source l'est. */
export function statutBioDesSources(statuts: (string | null | undefined)[]): StatutBio | null {
  if (!statuts.length || statuts.some(s => !s || !STATUTS_BIO.includes(s as StatutBio))) return null
  return (statuts as StatutBio[]).reduce((min, s) => (STATUTS_BIO.indexOf(s) < STATUTS_BIO.indexOf(min) ? s : min))
}

function analyser(brut: unknown) {
  const r = saisieSchema.safeParse(brut)
  if (!r.success) {
    const probleme = r.error.issues[0]
    throw new ErreurVerger(probleme.message, 400, String(probleme.path[0] ?? ''))
  }
  const saisie = r.data
  if (stockEstDenombrable(saisie.unite) && !Number.isInteger(saisie.quantite)) {
    throw new ErreurVerger(`Un produit en ${saisie.unite} se compte en quantité entière.`, 400, 'quantite')
  }
  const ids = saisie.sources.map(s => s.fruitId)
  if (new Set(ids).size !== ids.length) throw new ErreurVerger('Chaque lot de fruits ne figure qu’une fois.', 400, 'sources')
  return saisie
}

type SaisieTransformation = z.infer<typeof saisieSchema>

/**
 * Le même envoi, rejoué ? Après une coupure, l'écran garde sa clé : une saisie
 * corrigée (7 kg le 19 au lieu de 4 kg le 18) recevait le premier lot en
 * réponse, avec un message de succès, sans rien changer (revue du 2026-12-31).
 * Tout ce que la personne a saisi se compare ; un champ absent ne dit rien.
 */
function memeTransformation(
  premier: { produit: string; quantite: number; unite: string; date: Date; datePeremption: Date | null; prixUnitaire: number | null; tauxTVA: number; notes: string | null; numLot: string },
  debits: readonly { fruitId: number | null; quantite: number }[],
  saisie: SaisieTransformation,
  dates: { jour: Date | null; datePeremption: Date | null | undefined },
): boolean {
  const jourDe = (d: Date | null | undefined) => (d ? dateIsoFacture(d) : null)
  if (premier.produit !== saisie.produit || premier.quantite !== saisie.quantite || premier.unite !== saisie.unite) return false
  if (dates.jour && jourDe(dates.jour) !== jourDe(premier.date)) return false
  if (saisie.datePeremption !== undefined && jourDe(dates.datePeremption) !== jourDe(premier.datePeremption)) return false
  if (saisie.prixUnitaire !== undefined && (saisie.prixUnitaire ?? null) !== premier.prixUnitaire) return false
  if (saisie.tauxTVA !== premier.tauxTVA) return false
  if (saisie.notes !== undefined && (saisie.notes || null) !== premier.notes) return false
  if (saisie.numLot && saisie.numLot !== premier.numLot) return false
  if (debits.length !== saisie.sources.length) return false
  // Le débit enregistré est la quantité demandée, ou le reliquat s'il manquait un millième.
  return saisie.sources.every((s) => {
    const debit = debits.find((d) => d.fruitId === s.fruitId)
    return debit !== undefined && Math.abs(quantiteCanonique(s.quantite) - quantiteCanonique(debit.quantite)) <= 0.0015
  })
}

/** Point d'entrée commun à l'écran Productions et aux outils de l'assistant. */
export async function creerLotTransforme(userId: string, brut: unknown) {
  const saisie = analyser(brut)
  const jour = dateRecolteApi(saisie.date, 'date', new Date())!
  const datePeremption = dateRecolteApi(saisie.datePeremption, 'datePeremption')
  if (dateIsoFacture(jour) > dateIsoFacture(new Date())) throw new ErreurVerger('Une transformation ne se date pas dans le futur.', 400, 'date')
  if (datePeremption && dateIsoFacture(datePeremption) < dateIsoFacture(jour)) {
    throw new ErreurVerger('La date limite précède la transformation.', 400, 'datePeremption')
  }
  const lot = await prisma.$transaction(async tx => {
    await verrouillerStockCommercial(tx, userId)
    const precedent = await tx.lotTransforme.findUnique({ where: { userId_cleIdempotence: { userId, cleIdempotence: saisie.cleIdempotence } } })
    if (!precedent && await envoiAnnule(tx, userId, saisie.cleIdempotence)) {
      throw new ErreurVerger('Cette transformation avait bien été enregistrée, puis elle a été annulée depuis : elle n’est pas créée une seconde fois. Pour la refaire, enregistrez-la de nouveau.', 409, undefined, CODE_ENVOI_ANNULE)
    }
    if (precedent) {
      const debits = await tx.mouvementStockCommercial.findMany({
        where: { userId, transformationId: precedent.id, nature: NATURE_TRANSFORMATION, fruitId: { not: null } }, select: { fruitId: true, quantite: true },
      })
      if (!memeTransformation(precedent, debits, saisie, { jour: saisie.date ? jour : null, datePeremption })) {
        throw new ErreurVerger(
          `Votre envoi précédent avait bien été enregistré, même si sa réponse n’est pas arrivée : ${formatNombre(precedent.quantite, 3)} ${precedent.unite} de ${precedent.produit}, lot ${precedent.numLot}, le ${formatJourPiece(precedent.date)}. Cette saisie dit autre chose et n’a rien changé.`,
          409, undefined, DEJA_ENREGISTRE,
          { premier: { id: precedent.id, produit: precedent.produit, numLot: precedent.numLot, quantite: precedent.quantite, unite: precedent.unite, date: precedent.date } },
        )
      }
      return precedent
    }
    // Fruits promis à une commande de la boutique : confirmation demandée, comme pour une vente.
    const promesses = saisie.confirmerStockPromis ? null : await lirePromessesBoutique(tx, userId, ['fruit'])
    // Verrous des lots dans un ordre stable, comme les ventes de plusieurs lots.
    const fruits = []
    const blocages = await chargerBlocages(tx, userId, 'fruit', saisie.sources.map(s => s.fruitId), { le: jour })
    for (const source of [...saisie.sources].sort((a, b) => a.fruitId - b.fruitId)) {
      const fruit = await verrouillerLotVerger(tx, userId, 'fruit', source.fruitId) as RecolteArbre | null
      if (!fruit) throw new ErreurVerger('Lot de fruits introuvable.', 404, 'sources')
      if (source.versionLue !== undefined && source.versionLue !== fruit.version) {
        exigerFruitLu(source, await tx.recolteArbre.findUniqueOrThrow({ where: { id: fruit.id, userId }, include: { arbre: true, lotArbres: { select: SELECT_LOT_CIBLE } } }), 'transforme')
      }
      const nom = fruit.numLot ?? `du ${fruit.date.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })}`
      if (fruit.statut !== 'en_stock' || fruit.factureId) throw new ErreurVerger(`Le lot ${nom} n’est plus en stock.`, 409, 'sources')
      const blocage = blocages.get(fruit.id)
      if (blocage) throw new ErreurVerger(`Lot ${nom}. ${messageBlocage(blocage)}`, 409, 'sources')
      const disponible = fruit.stockDisponibleCommercial ?? fruit.quantite
      if (source.quantite > disponible + 1e-6) {
        throw new ErreurVerger(`Le lot ${nom} n’a plus que ${formatNombre(disponible, 3)} kg en stock.`, 409, 'sources')
      }
      // Les kilos emportés au marché ne se transforment pas : la base le refusait sans message.
      await exigerHorsMarche(tx, userId, fruit.id, { disponible, resteApres: retirerDuStock(disponible, source.quantite), champ: 'sources' })
      if (dateIsoFacture(jour) < dateIsoFacture(fruit.date)) throw new ErreurVerger(`La transformation ne peut pas précéder la récolte du lot ${nom}.`, 400, 'date')
      // Même règle que la vente du fruit, jugée au jour de la fabrication : une saisie tardive reste possible.
      if (indisponibiliteLotVerger(fruit, jour) === 'perime') {
        throw new ErreurVerger(messageFruitsPerimes(nom, fruit.datePeremption!, jour), 409, 'sources')
      }
      // Fabrication antidatée : les fruits devaient être là ce jour-là et depuis.
      const manque = await manqueALaDate(tx, userId, 'fruit', fruit.id, disponible, Math.min(source.quantite, disponible), jour)
      if (manque) {
        throw new ErreurVerger(
          `Le lot ${nom} n’avait que ${formatNombre(Math.max(0, manque.quantite), 3)} kg ${quandLeLotManque(manque, jour)} : son stock d’aujourd’hui lui est revenu ensuite, par un retour ou une correction. Datez la transformation du jour de ce retour, ou d’après.`,
          409, 'date',
        )
      }
      // Même quantité pour le débit et la trace que l'annulation rendra (au plus le reliquat).
      fruits.push({ fruit, disponible, quantite: stockCouvre(disponible, source.quantite) ? quantiteCanonique(source.quantite) : normaliserStock(disponible) })
    }
    const numLot = saisie.numLot || await prochainNumeroLotVerger(tx, userId, { date: jour, parcelleNom: 'TR', espece: saisie.produit })
    if (await tx.lotTransforme.findUnique({ where: { userId_numLot: { userId, numLot } }, select: { id: true } })) {
      throw new ErreurVerger('Ce numéro de lot existe déjà. Choisissez-en un autre ou laissez le champ vide.', 409, 'numLot')
    }
    const cree = await tx.lotTransforme.create({ data: {
      userId, produit: saisie.produit, numLot, date: jour, quantite: saisie.quantite, unite: saisie.unite,
      stockDisponibleCommercial: saisie.quantite, datePeremption, prixUnitaire: saisie.prixUnitaire ?? null, tauxTVA: saisie.tauxTVA,
      statutBioSnapshot: statutBioDesSources(fruits.map(f => f.fruit.statutBioSnapshot)), notes: saisie.notes || null,
      cleIdempotence: saisie.cleIdempotence,
    } })
    for (const { fruit, disponible, quantite } of fruits) {
      await tx.recolteArbre.update({ where: { id: fruit.id, userId }, data: { stockDisponibleCommercial: Math.max(0, retirerDuStock(disponible, quantite)) } })
      await tx.mouvementStockCommercial.create({ data: {
        userId, nature: NATURE_TRANSFORMATION, cleIdempotence: `${saisie.cleIdempotence}:${fruit.id}`,
        notes: `Transformé en ${saisie.produit} (lot ${numLot})`, articleStockType: 'fruit', articleStockId: String(fruit.id),
        sourceNom: fruit.numLot ?? `Récolte #${fruit.id}`, unite: 'kg', quantite, date: jour, fruitId: fruit.id, transformationId: cree.id,
      } })
    }
    await controlerPromessesBoutique(tx, userId, promesses)
    return cree
  })
  invalidateKpi(userId)
  const warnings = (await chargerVerdictsDarTransformes(prisma, userId, [lot.id])).get(lot.id)?.avertissements ?? []
  return warnings.length ? { ...lot, warnings } : lot
}

/** Liste de l'écran : sources tracées, part vendue, annulation possible tant que rien n'est sorti. */
export async function listerLotsTransformes(userId: string) {
  const lots = await prisma.lotTransforme.findMany({
    where: { userId },
    orderBy: [{ date: 'desc' }, { id: 'desc' }],
    include: {
      sources: { select: { id: true, quantite: true, unite: true, sourceNom: true, fruit: { select: { id: true, numLot: true, date: true, effectifConcerne: true, arbre: { select: { id: true, nom: true, espece: true } }, lotArbres: { select: SELECT_LOT_CIBLE } } } } },
      mouvements: { where: { nature: NATURE_PERTE }, orderBy: [{ date: 'asc' }, { id: 'asc' }], select: { id: true, date: true, quantite: true, notes: true } },
      _count: { select: { mouvements: true } },
    },
  })
  const verdicts = await chargerVerdictsDarTransformes(prisma, userId, lots.map(l => l.id))
  return lots.map(({ _count, mouvements: pertes, ...lot }) => ({ ...lot, pertes, annulable: _count.mouvements === 0, warnings: verdicts.get(lot.id)?.avertissements ?? [], bloque: verdicts.get(lot.id)?.niveau === 'bloquant' }))
}

/**
 * Annule une transformation jamais livrée : les fruits reviennent dans leurs
 * lots, le produit disparaît. Un produit livré ou facturé reste, avec ses
 * documents ; un retour sur le document le remet en stock.
 */
export async function annulerLotTransforme(userId: string, id: number) {
  if (!Number.isInteger(id) || id <= 0) throw new ErreurVerger('ID invalide.')
  const resultat = await prisma.$transaction(async tx => {
    await verrouillerStockCommercial(tx, userId)
    const lot = await tx.lotTransforme.findFirst({ where: { id, userId }, include: { sources: true, _count: { select: { mouvements: true } } } })
    if (!lot) throw new ErreurVerger('Produit transformé introuvable.', 404)
    if (lot._count.mouvements) {
      if (await tx.mouvementStockCommercial.count({ where: { userId, lotTransformeId: id, nature: NATURE_PERTE } }) === lot._count.mouvements) {
        throw new ErreurVerger('Une perte est notée sur ce produit. Annulez-la d’abord.', 409)
      }
      throw new ErreurVerger('Ce produit a été livré ou facturé : il reste avec ses documents. Enregistrez un retour en stock sur le document si besoin.', 409)
    }
    for (const sortie of [...lot.sources].sort((a, b) => (a.fruitId ?? 0) - (b.fruitId ?? 0))) {
      const fruit = await verrouillerLotVerger(tx, userId, 'fruit', sortie.fruitId!)
      if (!fruit) throw new ErreurVerger('Lot de fruits introuvable.', 404)
      await restituerSortieVerger(tx, userId, 'fruit', fruit, sortie)
    }
    await tx.lotTransforme.delete({ where: { id: lot.id } })
    await noterEnvoiAnnule(tx, userId, lot.cleIdempotence)
    return { id: lot.id, produit: lot.produit, numLot: lot.numLot, fruitsRestitues: lot.sources.reduce((n, s) => n + s.quantite, 0) }
  })
  invalidateKpi(userId)
  return resultat
}

const NATURE_PERTE = 'perte'
const perteSchema = z.object({
  quantite: z.number({ error: 'Indiquez la quantité perdue.' }).finite().refine(q => quantiteCanonique(q) > 0, 'Indiquez la quantité perdue.'),
  date,
  notes: z.string().trim().max(2000, 'Notes trop longues.').nullable().optional(),
  cleIdempotence: z.string({ error: 'Actualisez la page avant d’enregistrer cette perte.' }).min(8, 'Actualisez la page avant d’enregistrer cette perte.').max(100),
})

/** Le produit sous les verrous ferme puis lot ; son reste ne bouge plus jusqu'à la fin. */
async function verrouillerTransforme(tx: Prisma.TransactionClient, userId: string, id: number) {
  await verrouillerStockCommercial(tx, userId)
  await tx.$queryRaw`SELECT id FROM lots_transformes WHERE id = ${id} AND user_id = ${userId} FOR UPDATE`
  const lot = await tx.lotTransforme.findFirst({ where: { id, userId } })
  if (!lot) throw new ErreurVerger('Produit transformé introuvable.', 404)
  return lot
}

/**
 * Perte ou destruction d'un produit transformé, bloqué ou non : un jus retiré
 * de la vente ne pouvait sortir du stock que par une livraison.
 */
export async function noterPerteTransforme(userId: string, id: number, brut: unknown) {
  if (!Number.isInteger(id) || id <= 0) throw new ErreurVerger('ID invalide.')
  const r = perteSchema.safeParse(brut)
  if (!r.success) throw new ErreurVerger(r.error.issues[0].message, 400, String(r.error.issues[0].path[0] ?? ''))
  const jour = dateRecolteApi(r.data.date, 'date', new Date())!
  const quantite = quantiteCanonique(r.data.quantite), notes = r.data.notes || null
  const perte = await prisma.$transaction(async tx => {
    const lot = await verrouillerTransforme(tx, userId, id)
    const deja = await tx.mouvementStockCommercial.findUnique({ where: { userId_cleIdempotence: { userId, cleIdempotence: r.data.cleIdempotence } } })
    if (deja) {
      if (deja.lotTransformeId !== id || deja.nature !== NATURE_PERTE) throw new ErreurVerger('Cette référence désigne une autre sortie.', 409)
      // Même règle qu'à la création : une saisie corrigée après une coupure ne reçoit pas la première en réponse.
      if (quantiteCanonique(deja.quantite) !== quantite || dateIsoFacture(deja.date) !== dateIsoFacture(jour) || (deja.notes ?? null) !== notes) {
        throw new ErreurVerger(
          `Votre envoi précédent avait bien été enregistré, même si sa réponse n’est pas arrivée : perte de ${formatNombre(deja.quantite, 3)} ${lot.unite} le ${formatJourPiece(deja.date)}. Cette saisie dit autre chose et n’a rien changé : annulez la première depuis la ligne du produit, puis saisissez-la à nouveau.`,
          409, undefined, DEJA_ENREGISTRE,
        )
      }
      return deja
    }
    if (await envoiAnnule(tx, userId, r.data.cleIdempotence)) {
      throw new ErreurVerger(`Cette perte avait bien été enregistrée, puis elle a été annulée depuis : elle n’est pas notée une seconde fois. Il reste ${formatNombre(lot.stockDisponibleCommercial, 3)} ${lot.unite} de ce lot. Si la perte est réelle, enregistrez-la de nouveau.`, 409, undefined, CODE_ENVOI_ANNULE)
    }
    if (stockEstDenombrable(lot.unite) && !Number.isInteger(quantite)) throw new ErreurVerger(`Un produit en ${lot.unite} se compte en quantité entière.`, 400, 'quantite')
    if (!stockCouvre(lot.stockDisponibleCommercial, quantite)) throw new ErreurVerger(`Il ne reste que ${formatNombre(lot.stockDisponibleCommercial, 3)} ${lot.unite} de ce lot.`, 409, 'quantite')
    if (dateIsoFacture(jour) < dateIsoFacture(lot.date) || dateIsoFacture(jour) > dateIsoFacture(new Date())) {
      throw new ErreurVerger('La perte se date entre la fabrication et aujourd’hui.', 400, 'date')
    }
    // Perte antidatée : le lot devait la couvrir à sa date et depuis, comme une livraison.
    const manque = await manqueALaDate(tx, userId, 'transforme', id, lot.stockDisponibleCommercial, quantite, jour)
    if (manque) {
      throw new ErreurVerger(
        `Ce lot n’avait que ${formatNombre(Math.max(0, manque.quantite), 3)} ${lot.unite} ${quandLeLotManque(manque, jour)} : son stock d’aujourd’hui lui est revenu ensuite, par un retour ou une correction. Datez cette perte du jour de ce retour, ou d’après.`,
        409, 'date',
      )
    }
    await tx.lotTransforme.update({ where: { id, userId }, data: { stockDisponibleCommercial: Math.max(0, retirerDuStock(lot.stockDisponibleCommercial, quantite)) } })
    return tx.mouvementStockCommercial.create({ data: {
      userId, nature: NATURE_PERTE, cleIdempotence: r.data.cleIdempotence, notes, articleStockType: 'transforme', articleStockId: String(id),
      sourceNom: `${lot.produit} (lot ${lot.numLot})`, unite: lot.unite, quantite, date: jour, lotTransformeId: id,
    } })
  })
  invalidateKpi(userId)
  return perte
}

/** Annule une perte : la quantité revient au lot. Déjà annulée, rien n'est rendu deux fois. */
export async function annulerPerteTransforme(userId: string, id: number, perteId: string) {
  if (!Number.isInteger(id) || id <= 0 || !perteId || perteId.length > 120) throw new ErreurVerger('ID invalide.')
  const resultat = await prisma.$transaction(async tx => {
    await verrouillerTransforme(tx, userId, id)
    const perte = await tx.mouvementStockCommercial.findFirst({ where: { id: perteId, userId, lotTransformeId: id, nature: NATURE_PERTE } })
    if (!perte) return { dejaAnnulee: true }
    await tx.mouvementStockCommercial.delete({ where: { id: perte.id } })
    await noterEnvoiAnnule(tx, userId, perte.cleIdempotence)
    await restituerAuLot(tx, userId, 'transforme', id, perte.quantite)
      .catch((erreur: unknown) => { throw erreur instanceof ErreurCommerciale ? new ErreurVerger(erreur.message, erreur.status) : erreur })
    return { dejaAnnulee: false }
  })
  invalidateKpi(userId)
  return resultat
}
