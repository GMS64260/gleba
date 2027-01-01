import { messageBlocage } from '@/lib/blocage/blocage'
import { chargerBlocages } from '@/lib/blocage/blocage.server'
import { etatSortiesLotVerger, exigerHorsMarche, NATURES_SORTIE_VERGER, sortirReliquatVerger } from './sortie-stock'
import { INCREMENT_VERSION, lireVersionLue, versionFichePerimee } from '@/lib/api/version-fiche'
import { CODE_FICHE_CHANGEE, messageFicheChangee, vueVente } from '@/lib/api/etat-vu'
import { normaliserNomClient } from '@/lib/comptabilite/rattachement-client'
import { clientExonereDeLaVente, tauxFruitsVerger } from '@/lib/comptabilite/tva-vente'
import { refusPeremptionAvantRecolte } from '@/lib/recolte/date-coherente'
import { jourCivilStocke } from '@/lib/jour-civil'
import { randomUUID } from 'node:crypto'
import { Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { verrouillerStockCommercial } from '@/lib/stocks/verrou-commercial'
import { createVenteFromRecolteArbre, createVenteFromProductionBois, deleteAutoEntry } from '@/lib/auto-compta'
import { annulerFactureLiee, creerFacture, garderClassementFacture } from '@/lib/facture-utils'
import { ajouterReglementTx } from '@/lib/comptabilite/reglements'
import { modeReglementSchema, modePaiementDepuisReglement } from '@/lib/validations/reglement'
import { nouveauReglementSchema } from '@/lib/validations/reglements'
import { suiviReglementActif, suiviReglementParCle } from '@/lib/comptabilite/suivi-reglement-source'
import { cleSourceReglement } from '@/lib/comptabilite/cle-reglement'
import { finDuJourEnCours } from '@/lib/commercial/dates-stock'
import { indisponibiliteLotVerger } from './disponibilite-lot'
import { identiteFruit } from './identite-fruit'
import { quantiteCanonique } from '@/lib/stocks/milliemes'
import { formatNombre } from '@/lib/format-utils'
import { quantiteBois } from '@/lib/commercial/stock-types'
import { invalidateKpi } from '@/lib/kpi/cache'
import { ErreurVerger } from './erreur'
import { controlerPromessesBoutique, lirePromessesBoutique } from '@/lib/boutique/stock-promis'
import { prixFruitApi, dateRecolteApi } from './creation-recolte'
import { montantVenteFruit, tarifVenteFruit } from './montant-vente'
import { arrondiDevise, totalDeVente } from '@/lib/comptabilite/arrondi'
import { deviseDeLaVente } from '@/lib/comptabilite/montant-exigible'
import { ventilerTTC } from '@/lib/comptabilite/ventilation-ttc'
import { libellesVenteBois } from './production-bois'
import { verdictDarFruit } from './dar'
import { cibleDe, refCible, SELECT_LOT_CIBLE } from './cible'
import { exigerVenteHorsDar } from '@/lib/phyto/refus-dar'
import { TAUX_TVA_BOIS_PAR_DEFAUT } from './tva-bois'
import { categorieFecBois } from '@/lib/comptabilite/categorie-fec'

/**
 * La vente directe porte le lot entier : la fenêtre ouverte sur 11 kg en vendait
 * 22 quand la récolte avait été corrigée entre-temps (fiche du 2026-12-27).
 * L'écran joint la quantité qu'il affiche ; changée, elle se revoit avant de vendre.
 */
function exigerQuantiteLue(lue: unknown, lot: { quantite: number; unite: string }) {
  if (lue === undefined || lue === null) return
  if (typeof lue !== 'number' || !Number.isFinite(lue)) throw new ErreurVerger('Quantité lue invalide.', 400, 'quantiteLue')
  if (quantiteCanonique(lue) === quantiteCanonique(lot.quantite)) return
  const dire = (q: number) => `${formatNombre(q, 3)} ${lot.unite}`
  throw new ErreurVerger(`Ce lot a été corrigé depuis l’ouverture de cette fenêtre : il contient ${dire(lot.quantite)}, et non ${dire(lue)}. Rien n’est vendu. Vérifiez le total, puis validez à nouveau.`,
    409, undefined, 'LOT_CHANGE', { quantiteActuelle: lot.quantite })
}

/** Lecture et décision sous le même verrou que les BL et les règlements. */
export async function modifierVenteVerger(type: 'fruit' | 'bois', userId: string, acteurId: string, id: number, saisie: Record<string, unknown>) {
  if (!saisie || typeof saisie !== 'object' || Array.isArray(saisie)) throw new ErreurVerger('Données invalides.')
  if (!Number.isInteger(id) || id <= 0) throw new ErreurVerger('ID invalide.')
  const sortiePhysique = NATURES_SORTIE_VERGER[type].includes(String(saisie.statut))
  if (!sortiePhysique && ['quantite', 'quantiteVendue', 'arbreId', 'parcelleId', 'date'].some(c => saisie[c] !== undefined)) throw new ErreurVerger('Corrigez la récolte avant sa vente. Pour une vente partielle, préparez un bon de livraison.')
  const autorises = type === 'fruit' ? ['en_stock', 'vendu', 'consomme', 'perte'] : ['en_stock', 'vendu', 'utilise', 'perte']
  if (saisie.statut !== undefined && !autorises.includes(String(saisie.statut))) throw new ErreurVerger('Statut invalide.', 400, 'statut')
  for (const champ of ['paye', 'creerFacture']) if (saisie[champ] !== undefined && typeof saisie[champ] !== 'boolean') throw new ErreurVerger('Valeur attendue : oui ou non.', 400, champ)
  const prixKgSaisi = prixFruitApi(saisie.prixKg, 'prixKg')
  const totalSaisi = prixFruitApi(type === 'fruit' ? saisie.prixTotal : saisie.prixVente, type === 'fruit' ? 'prixTotal' : 'prixVente')
  const mode = modeReglementSchema.safeParse(saisie.modeReglement)
  if (!mode.success || (saisie.paye === true && (!mode.data || mode.data === 'À crédit'))) throw new ErreurVerger('Choisissez le mode du règlement reçu.', 400, 'modeReglement')
  if (saisie.clientId != null && (!Number.isInteger(saisie.clientId) || Number(saisie.clientId) <= 0)) throw new ErreurVerger('Client invalide.', 400, 'clientId')
  const texte = (champ: string) => {
    const v = saisie[champ]
    if (v === undefined) return undefined
    if (v === null || v === '') return null
    if (typeof v !== 'string') throw new ErreurVerger('Texte invalide.', 400, champ)
    return v.trim() || null
  }
  const resultat = await prisma.$transaction(async tx => {
    await verrouillerStockCommercial(tx, userId)
    const table = type === 'fruit' ? 'recoltes_arbres' : 'production_bois'
    await tx.$queryRaw(Prisma.sql`SELECT id FROM ${Prisma.raw(table)} WHERE id = ${id} AND user_id = ${userId} FOR UPDATE`)
    const fruit = type === 'fruit' ? await tx.recolteArbre.findUnique({ where: { id, userId }, include: { arbre: true, lotArbres: { select: SELECT_LOT_CIBLE } } }) : null
    const bois = type === 'bois' ? await tx.productionBois.findUnique({ where: { id, userId }, include: { arbre: true, lotArbres: { select: SELECT_LOT_CIBLE } } }) : null
    const courant = fruit ?? bois
    if (!courant) throw new ErreurVerger('Lot introuvable.', 404)
    if (sortiePhysique) return sortirReliquatVerger(tx, userId, type, courant, saisie)
    if (fruit && saisie.datePeremption !== undefined) {
      const peremption = dateRecolteApi(saisie.datePeremption, 'datePeremption')
      if (jourCivilStocke(peremption) !== jourCivilStocke(fruit.datePeremption)) {
        const refusPeremption = refusPeremptionAvantRecolte(fruit.date, peremption)
        if (refusPeremption) throw new ErreurVerger(refusPeremption, 400, 'datePeremption')
      }
    }
    if (courant.stockDisponibleCommercial != null) {
      // Une vente directe porte le lot entier : un lot entamé se vend par BL.
      if ((await etatSortiesLotVerger(tx, userId, type, courant)).fige) throw new ErreurVerger('Ce lot est lié à un document commercial. Utilisez le BL ou sa facture pour son reliquat et ses retours.', 409)
      throw new ErreurVerger('Ce lot a des pertes ou usages internes enregistrés. Vendez son reliquat par un bon de livraison, ou annulez ces sorties depuis l’historique pour vendre le lot entier.', 409)
    }
    const statut = saisie.statut === undefined ? courant.statut : String(saisie.statut)
    if (saisie.statut === 'vendu' && courant.statut === 'vendu') throw new ErreurVerger('Ce lot est déjà vendu. Actualisez la liste avant une nouvelle action.', 409)
    const nouvelleVente = statut === 'vendu' && courant.statut !== 'vendu'
    const sourceType = fruit ? 'recolte_arbre' : 'production_bois'
    if (nouvelleVente && courant.statut !== 'en_stock') throw new ErreurVerger('Remettez ce lot en stock avant de le vendre.', 409)
    if (nouvelleVente) exigerQuantiteLue(saisie.quantiteLue, fruit ? { quantite: fruit.quantite, unite: 'kg' } : quantiteBois(bois!))
    // À poids égal, le lot peut être devenu un autre fruit d'une autre parcelle
    // (revue du 2026-12-31) : la fenêtre ouverte sur 10 kg d'oranges facturait
    // 10 kg de mangues au prix des oranges. La version lue par l'écran le dit.
    if (nouvelleVente && fruit) {
      const lue = lireVersionLue(saisie)
      if (!lue.ok) throw new ErreurVerger(lue.erreur, 400, 'versionLue')
      if (versionFichePerimee(lue.version, fruit)) {
        const origine = cibleDe(fruit)
        throw new ErreurVerger(`Ce lot a été corrigé depuis l’ouverture de cette fenêtre : c’est maintenant ${origine.nom}${origine.espece ? ` (${origine.espece})` : ''}, ${formatNombre(fruit.quantite, 3)} kg${fruit.numLot ? `, lot ${fruit.numLot}` : ''}. Rien n’est vendu. Vérifiez le lot et son prix, puis validez à nouveau.`,
          409, undefined, 'LOT_CHANGE', { quantiteActuelle: fruit.quantite, versionActuelle: fruit.version })
      }
      // Le lot se vend entier : pas avec des kilos emportés au marché.
      await exigerHorsMarche(tx, userId, fruit.id, { disponible: fruit.stockDisponibleCommercial ?? fruit.quantite, resteApres: 0 })
    }
    // « Annuler cette vente ? » restée ouverte pendant qu'un autre poste annulait
    // la vente et en saisissait une autre, ou émettait sa facture : la réponse
    // vaut pour la vente affichée, pas pour celle du moment.
    if (saisie.statut === 'en_stock' && courant.statut === 'vendu' && typeof saisie.vu === 'string'
      && saisie.vu !== vueVente({ statut: courant.statut, version: fruit?.version, clientId: courant.clientId, clientNom: courant.clientNom,
        dateVente: courant.dateVente, montant: fruit ? fruit.prixTotal : bois!.prixVente, factureId: courant.factureId })) {
      throw new ErreurVerger(messageFicheChangee('Cette vente', 'annulé'), 409, undefined, CODE_FICHE_CHANGEE)
    }
    // Vendre un lot promis à une commande de la boutique demande confirmation, comme pour un BL.
    const promesses = nouvelleVente && saisie.confirmerStockPromis !== true ? await lirePromessesBoutique(tx, userId, [type]) : null
    if (nouvelleVente && await suiviReglementParCle(tx, userId, cleSourceReglement('vente', sourceType, id))) throw new ErreurVerger('Ce lot possède déjà un historique de vente et de règlements. Préparez un nouveau BL pour revendre le stock retourné avec son propre suivi.', 409)
    if (courant.statut === 'vendu' && saisie.paye !== undefined) throw new ErreurVerger('Corrigez les versements depuis Règlements pour conserver leur historique.', 409)
    if (courant.factureId && saisie.creerFacture) throw new ErreurVerger('Ce lot est déjà facturé.', 409)
    if (courant.factureId && statut === 'vendu' && ['prixKg', 'prixTotal', 'prixVente', 'dateVente', 'clientId', 'clientNom'].some(c => saisie[c] !== undefined)) throw new ErreurVerger('Cette vente est facturée. Corrigez-la avec un avoir depuis Comptabilité > Factures.', 409)
    // Mise en vente d'une récolte de fruits : refusée (ErreurDarEnCours, 409)
    // tant qu'un délai avant récolte légal court ; un rappel n'empêche rien.
    const dar = fruit ? await verdictDarFruit(tx, userId, refCible(fruit), fruit.parcelleId, fruit.date) : null
    if (nouvelleVente) {
      const blocage = (await chargerBlocages(tx, userId, type, [id], { le: dateRecolteApi(saisie.dateVente, 'dateVente', new Date()) })).get(id)
      if (blocage) throw new ErreurVerger(`Mise en vente refusée. ${messageBlocage(blocage)}`, 409)
      exigerVenteHorsDar(dar)
    }
    // Le nom enregistré sur la vente est celui de la fiche choisie, comme sur
    // la facture (`acheteurPiece`) : une fiche renommée pendant la saisie
    // donnait « Primeur A » sur la vente et « Épicerie B » sur la pièce.
    let nomFicheClient: string | null = null
    if (saisie.clientId) {
      const client = await tx.client.findFirst({ where: { id: Number(saisie.clientId), userId }, select: { id: true, nom: true } })
      if (!client) throw new ErreurVerger('Client introuvable.', 400, 'clientId')
      if (typeof saisie.clientNom === 'string' && saisie.clientNom.trim() && normaliserNomClient(saisie.clientNom) !== normaliserNomClient(client.nom)) {
        throw new ErreurVerger(`La fiche de ce client s’appelle maintenant « ${client.nom} ». Rien n’est enregistré. Vérifiez l’acheteur, puis validez à nouveau.`,
          409, 'clientId', 'CLIENT_CHANGE', { clientNomActuel: client.nom })
      }
      nomFicheClient = client.nom
    } else if (saisie.creerFacture && saisie.clientId === undefined && courant.clientId) {
      // Facture émise après coup : la vente prend le nom que la pièce figera.
      nomFicheClient = (await tx.client.findFirst({ where: { id: courant.clientId, userId }, select: { nom: true } }))?.nom ?? null
    }
    let factureId = courant.factureId
    if (factureId && courant.statut === 'vendu' && statut !== 'vendu') {
      const annulation = await annulerFactureLiee(tx, userId, factureId, saisie.prudent === true)
      if (!annulation.ok) throw new ErreurVerger(annulation.raison, 409)
      await garderClassementFacture(tx, userId, factureId, { articleStockType: type, articleStockId: String(id), categorieComptable: fruit ? 'fruits' : categorieFecBois(bois!.qualiteBois), atelier: 'verger' })
      factureId = null
    }
    const dateVente = statut === 'vendu'
      ? saisie.dateVente !== undefined ? dateRecolteApi(saisie.dateVente, 'dateVente', new Date())! : nouvelleVente ? new Date() : courant.dateVente ?? new Date()
      : courant.dateVente
    if (statut === 'vendu' && dateVente! > finDuJourEnCours()) throw new ErreurVerger('Une vente réelle ne peut pas être datée dans le futur.', 400, 'dateVente')
    // Une vente déjà notée dont on change le jour : le blocage du lot se relit
    // à sa nouvelle date. Une vente du 19 saisie après un blocage du 21 ne se
    // redate pas au 22 ; la ramener avant le blocage reste permis.
    if (statut === 'vendu' && !nouvelleVente && jourCivilStocke(dateVente) !== jourCivilStocke(courant.dateVente)) {
      const blocage = (await chargerBlocages(tx, userId, type, [id], { le: dateVente! })).get(id)
      if (blocage) throw new ErreurVerger(`Date de vente refusée. ${messageBlocage(blocage)}`, 409, 'dateVente')
    }
    // La péremption jugée est celle qui restera enregistrée : la même saisie
    // pouvait ramener la limite au 14 et vendre le 18.
    const peremptionFinale = fruit && saisie.datePeremption !== undefined ? dateRecolteApi(saisie.datePeremption, 'datePeremption') : fruit?.datePeremption
    const indisponible = statut === 'vendu' ? indisponibiliteLotVerger(fruit ? { date: fruit.date, datePeremption: peremptionFinale } : courant, dateVente!) : null
    if (indisponible === 'avant_production') throw new ErreurVerger('Ce lot n’existait pas à la date de vente. Corrigez la date ou attendez sa production.', 409, 'dateVente')
    if (indisponible === 'perime') throw new ErreurVerger('Ce lot est périmé à la date de vente. Vérifiez sa date ou enregistrez sa perte.', 409, saisie.datePeremption !== undefined ? 'datePeremption' : undefined)
    // Au franc en francs Pacifique, comme les autres ventes (FB-GVJI13), sauf une vente
    // déjà enregistrée dont le prix ne change pas : corriger sa note ne touche pas son montant.
    const prixInchange = courant.statut === 'vendu' && totalSaisi == null && prixKgSaisi === undefined
    const devise = statut === 'vendu' && !prixInchange ? await deviseDeLaVente(userId, courant.statut === 'vendu' ? { sourceType, id, factureId: courant.factureId } : null) : null
    const total = fruit && (totalSaisi != null || prixKgSaisi !== undefined)
      ? totalDeVente(fruit.quantite, totalSaisi, prixKgSaisi, devise)
      : arrondiDevise(totalSaisi ?? (fruit ? montantVenteFruit(fruit) : bois!.prixVente ?? 0), devise)
    const tarifKg = !fruit ? null : prixInchange && fruit.prixKg ? fruit.prixKg : tarifVenteFruit(fruit.quantite, total, prixKgSaisi ?? fruit.prixKg, devise)
    if (statut === 'vendu' && (!Number.isFinite(total) || total <= 0)) throw new ErreurVerger('Le montant de la vente doit être supérieur à zéro.', 400, 'prixTotal')
    const historique = courant.statut === 'vendu' ? await tx.venteManuelle.findFirst({
      where: { userId, auto: true, sourceType, sourceId: id }, select: { paye: true, modeReglement: true, montant: true },
    }) : null
    // Même garde que les dépenses : un dossier sans versement actif ne prouve
    // pas le paiement historique (revue du 2026-10-29).
    if (statut === 'vendu' && historique?.paye && Math.abs(historique.montant - total) > 0.005
      && !await suiviReglementActif(tx, userId, cleSourceReglement('vente', sourceType, id))) throw new ErreurVerger('Précisez les versements historiques dans Règlements avant de corriger le montant de cette vente déclarée payée.', 409)
    if (saisie.creerFacture && statut !== 'vendu') throw new ErreurVerger('Seule une vente peut être facturée.')
    const clientId = saisie.clientId === undefined ? courant.clientId : saisie.clientId === null ? null : Number(saisie.clientId)
    const clientNom = nomFicheClient ?? (texte('clientNom') === undefined ? courant.clientNom : texte('clientNom'))
    const q = fruit ? { quantite: fruit.quantite, unite: 'kg' } : quantiteBois(bois!)
    if (statut === 'vendu' && q.quantite <= 0) throw new ErreurVerger('Le lot ne contient aucune quantité vendable.')
    if (saisie.creerFacture) {
      // Taux réduit du territoire pour les fruits : 2,1 % en Guadeloupe, en Martinique et à La Réunion.
      const tauxTVA = fruit ? await tauxFruitsVerger(tx, userId) : TAUX_TVA_BOIS_PAR_DEFAUT
      // Même ventilation que la vente directe, l'aide CA3 et le FEC (FB-E1G6DS).
      const { montantHT: totalHT, montantTVA: totalTVA } = ventilerTTC(total, tauxTVA)
      const textes = bois ? libellesVenteBois({ ...bois, arbreNom: (bois.lotArbres ?? bois.arbre)?.nom }) : null
      const origine = fruit ? cibleDe(fruit) : null
      // L'espèce est celle notée à la pesée, comme sur l'étiquette de caisse.
      const especeVendue = origine ? identiteFruit(fruit!, origine).espece : null
      const description = origine ? `${origine.nom}${especeVendue ? ` - ${especeVendue}` : ''}` : textes!.ligneFacture
      // L'exonération du client est celle de la vente enregistrée, pas celle de
      // sa fiche le jour de la facture : facturer après coup changeait la TVA.
      const clientExonere = await clientExonereDeLaVente(tx, userId, sourceType, id, clientId)
      const f = await creerFacture(tx, { userId, type: 'facture', neeDUneVente: true, clientId, clientNom: clientNom ?? undefined, clientExonere, date: dateVente!, jourVente: dateVente!,
        objet: fruit ? `Vente de ${description}` : textes!.objetFacture,
        totalHT, totalTVA, totalTTC: total, statut: historique?.paye ? 'payee' : 'emise',
        datePaiement: historique?.paye ? dateVente! : null,
        modePaiement: historique ? modePaiementDepuisReglement(historique.modeReglement) : null,
        // Le tarif au kilo convenu, quand il redonne le total (`tarifKg`), pas le quotient du total arrondi :
        // en franchise, 1,875 kg à 5,24 € s'imprimaient à 5,2427 €/kg (fiche du 2026-12-31, même défaut que les légumes).
        lignes: [{ description, quantite: q.quantite, unite: q.unite, prixUnitaire: (tarifKg ?? total / q.quantite) / (1 + tauxTVA / 100), tauxTVA,
          montantHT: totalHT, montantTVA: totalTVA, montantTTC: total,
          articleStockType: type, articleStockId: String(id), categorieComptable: fruit ? 'fruits' : categorieFecBois(bois!.qualiteBois), atelier: 'verger' }],
      })
      factureId = f.id
    }
    const commun = { statut, dateVente, clientId, clientNom, factureId, notes: texte('notes') }
    const updated = fruit
      // Prix, notes et péremption figurent dans le formulaire de la récolte : sa version avance.
      ? await tx.recolteArbre.update({ where: { id, userId }, data: { ...commun, ...INCREMENT_VERSION,
        ...(statut === 'vendu' ? { prixTotal: total, prixKg: tarifKg } : { prixTotal: totalSaisi, prixKg: prixKgSaisi }),
        ...(saisie.datePeremption !== undefined ? { datePeremption: dateRecolteApi(saisie.datePeremption, 'datePeremption') } : {}),
      }, include: { arbre: { select: { id: true, nom: true, type: true, espece: true } }, lotArbres: { select: SELECT_LOT_CIBLE } } })
      : await tx.productionBois.update({ where: { id, userId }, data: { ...commun, destination: statut === 'vendu' ? 'vente' : texte('destination'),
        prixVente: statut === 'vendu' ? total : totalSaisi }, include: { arbre: { select: { id: true, nom: true, type: true, espece: true } }, lotArbres: { select: SELECT_LOT_CIBLE } } })
    await controlerPromessesBoutique(tx, userId, promesses)
    let miroir: { id: number } | null = null
    if (updated.statut === 'vendu') {
      miroir = fruit
        ? await createVenteFromRecolteArbre(userId, { ...fruit, ...commun, quantite: fruit.quantite, prixTotal: total, prixKg: tarifKg }, tx)
        : await createVenteFromProductionBois(userId, { ...bois!, ...commun, prixVente: total }, tx)
    } else if (courant.statut === 'vendu') await deleteAutoEntry(sourceType, id, 'vente', userId, tx)
    if (nouvelleVente && saisie.paye === true) {
      const cible = factureId ? { type: 'Facture' as const, id: factureId } : { type: 'VenteManuelle' as const, id: miroir!.id }
      const paiement = nouveauReglementSchema.safeParse({ ...cible, montant: total, date: dateRecolteApi(saisie.datePaiement, 'datePaiement', dateVente!)!,
        modeReglement: mode.data!, cleIdempotence: `vente-verger:${type}:${id}:${randomUUID()}` })
      if (!paiement.success) throw new ErreurVerger('Règlement invalide. Vérifiez sa date et son mode.', 400, 'datePaiement')
      await ajouterReglementTx(tx, userId, acteurId, paiement.data)
    }
    const warnings = dar?.avertissements ?? []
    const facture = bois && factureId ? await tx.facture.findFirst({ where: { id: factureId, userId },
      select: { id: true, numero: true, type: true, clientNom: true, totalTTC: true, statut: true } }) : null
    return { ...updated, ...(bois ? { facture } : {}), ...(warnings.length ? { warnings } : {}), ...(nouvelleVente && dar ? { avertissementsDar: dar.rappels } : {}) }
  })
  invalidateKpi(userId)
  return resultat
}
