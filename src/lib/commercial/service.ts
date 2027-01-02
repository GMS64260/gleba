import { randomUUID } from 'node:crypto'
import { Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { FicheModifieeAilleurs, INCREMENT_VERSION, versionFichePerimee, type VersionLue } from '@/lib/api/version-fiche'
import { adresseDeFiche, identiteAcheteur, lieuDeLAdresseFigee } from '@/lib/comptabilite/rattachement-client'
import { creerFacture, emetteurAu, type EmetteurSnapshot } from '@/lib/facture-utils'
import { refusIdentiteClient } from '@/lib/validations/client'
import { jourParisIso } from '@/lib/comptabilite/regime-tva-historique'
import { formatMontantDevise } from '@/lib/format-utils'
import { dateIsoFacture, formatJourPiece } from '@/lib/facture-regles'
import { ajusterStatut, lireSuivi, verrouillerCommande } from '@/lib/commandes/livraisons'
import { recalerCommandeRouverte, verrouillerAffectations } from '@/lib/commandes/service'
import { controlerMisDeCote } from '@/lib/commandes/mis-de-cote'
import { formatQuantite } from '@/lib/recolte/quantites'
import { estAHonorer, toutLivre } from '@/lib/commandes/regles'
import {
  arrondir, calculerDocument, dateCivile, ErreurCommerciale, ErreurFiscaliteChangee, factureSansTaxe,
  transitionDocument, verifierSourcesFacturables, type ContenuDocument,
} from './regles'
import { sansFactureAnnulee } from './facture-annulee'
import { lignesAuStatutDuJour, lireEcartsStatutBio, phraseEcartsStatutBio } from './statut-lignes'
import { exigerStockALaDate } from './solde-date'

import { refuserLotsRetenus } from './lots-retenus'
import { verifierLignesStock, verrouillerStocksDesLignes, sortirStockCommercial, retournerStockCommercial } from './stock'

type Tx = Prisma.TransactionClient
export const relationsDocument = {
  mouvementsStock: { select: { id: true, origineRetourId: true, quantite: true, sourceNom: true, unite: true, articleStockType: true, articleStockId: true } },
  lignes: { orderBy: { ordre: 'asc' as const } },
  facture: { select: { id: true, numero: true, statut: true } },
  devisOrigine: { select: { id: true, numero: true } },
  bonLivraison: { select: { id: true, numero: true, statut: true } },
  commandeClient: { select: { id: true, clientId: true, clientNom: true, statut: true } },
} satisfies Prisma.DocumentCommercialInclude
export type DocumentComplet = Prisma.DocumentCommercialGetPayload<{ include: typeof relationsDocument }>

async function verrouiller(tx: Tx, userId: string, ids: string[]) {
  await tx.$queryRaw`SELECT id FROM documents_commerciaux WHERE user_id = ${userId} AND id IN (${Prisma.join([...ids].sort())}) ORDER BY id FOR UPDATE`
}

async function lire(tx: Tx, userId: string, id: string) {
  const d = await tx.documentCommercial.findFirst({ where: { id, userId }, include: relationsDocument })
  if (!d) throw new ErreurCommerciale('Document introuvable', 404)
  return sansFactureAnnulee(d)
}

/**
 * Jour dont le régime de TVA fait foi : celui de la livraison d'un bon, même
 * notée après un changement (CGI, art. 269 ; BOI-TVA-DECLA-40-10-20). À venir ou
 * inconnu, celui d'aujourd'hui ; un devis n'a rien livré.
 */
const jourDeLivraison = (type: string, livraison: Date | null | undefined) =>
  type === 'livraison' && livraison && dateIsoFacture(livraison) < jourParisIso(new Date()) ? livraison : null

async function preparer(tx: Tx, userId: string, contenu: ContenuDocument) {
  // Le rattachement ne doit pas retirer une référence entre sa vérification
  // et l'enregistrement du bon/devis qui l'engage.
  await verrouillerStocksDesLignes(tx, userId, contenu.lignes)
  const client = await tx.client.findFirst({ where: { id: contenu.clientId, userId, actif: true } })
  if (!client) throw new ErreurCommerciale('Choisissez une fiche client active de votre exploitation', 400)
  // Le document fige cette identité : contradictoire, elle passait jusqu'à la facture (revue du 2026-12-28).
  const refusIdentite = refusIdentiteClient(client)
  if (refusIdentite) throw new ErreurCommerciale(`La fiche client « ${client.nom} » est à corriger avant d’établir ce document. ${refusIdentite.message}`)
  const emetteur = await emetteurAu(tx, userId, jourDeLivraison(contenu.type, contenu.dateLivraison ? dateCivile(contenu.dateLivraison) : null))
  // La caisse ne se lit que sur un bon, pour un lot de récolte : ailleurs, elle ne désigne rien.
  const lignesLues = contenu.lignes.map((l) => ({ ...l, caisse: (contenu.type === 'livraison' && l.articleStockType === 'recolte' && l.caisse) || null }))
  const montants = calculerDocument(await verifierLignesStock(tx, userId, lignesLues, dateCivile(contenu.dateLivraison ?? contenu.date)), factureSansTaxe(emetteur.regimeTva) || client.exonererTVA, emetteur.devise)
  if (montants.totalTTC <= 0 || montants.totalTTC > 1_000_000_000) throw new ErreurCommerciale('Le total doit être positif et inférieur à un milliard', 400)
  return {
    type: contenu.type,
    clientId: client.id,
    clientNom: client.nom,
    clientAdresse: adresseDeFiche(client) || null,
    clientEmail: client.email,
    ...identiteAcheteur(client),
    clientExonere: client.exonererTVA,
    date: dateCivile(contenu.date),
    dateValidite: contenu.type === 'devis' && contenu.dateValidite ? dateCivile(contenu.dateValidite) : null,
    dateLivraison: contenu.dateLivraison ? dateCivile(contenu.dateLivraison) : null,
    objet: contenu.objet,
    notes: contenu.notes || null,
    categorieOperation: contenu.categorieOperation,
    adresseLivraison: contenu.adresseLivraison || adresseDeFiche(client) || null,
    emetteurSnapshot: emetteur as unknown as Prisma.InputJsonValue,
    ...montants,
  }
}

/** Séquence dédiée aux documents, sous le même verrou que la numérotation des factures. */
async function numeroDocument(tx: Tx, userId: string, type: string) {
  const exercice = Number(dateIsoFacture(new Date()).slice(0, 4))
  const typeSeq = type === 'devis' ? 'DEVIS' : 'LIVRAISON'
  const prefixe = `${type === 'devis' ? 'D' : 'BL'}-${exercice}-`
  await tx.$executeRaw`INSERT INTO sequences_facture (id, user_id, exercice, type, prochain_num, prefixe, format, created_at, updated_at)
    VALUES (${randomUUID()}, ${userId}, ${exercice}, ${typeSeq}, 1, ${prefixe}, '%04d', NOW(), NOW())
    ON CONFLICT (user_id, exercice, type) DO NOTHING`
  const [sequence] = await tx.$queryRaw<Array<{ prochain_num: number }>>`SELECT prochain_num FROM sequences_facture
    WHERE user_id = ${userId} AND exercice = ${exercice} AND type = ${typeSeq} FOR UPDATE`
  const [existant] = await tx.$queryRaw<Array<{ maximum: number | null }>>`SELECT MAX(SUBSTRING(numero FROM '([0-9]+)$')::int) AS maximum
    FROM (SELECT numero FROM documents_commerciaux WHERE user_id = ${userId}
      UNION ALL SELECT numero FROM factures WHERE user_id = ${userId}) n
    WHERE numero LIKE ${`${prefixe}%`} AND numero ~ '[0-9]+$'`
  const n = Math.max(sequence.prochain_num, Number(existant.maximum || 0) + 1)
  await tx.sequenceFacture.update({ where: { userId_exercice_type: { userId, exercice, type: typeSeq } }, data: { prochainNum: n + 1 } })
  return `${prefixe}${String(n).padStart(4, '0')}`
}

/**
 * Un bon livre la commande de SON client : établi au nom d'un autre, sa
 * livraison soldait la commande du premier (revue du 2026-12-27). Une commande
 * dont la fiche client a été supprimée n'a plus de client à comparer.
 */
function verifierClientDeLaCommande(commande: { clientId: number | null; clientNom: string } | null, clientId: number) {
  if (!commande?.clientId || commande.clientId === clientId) return
  throw new ErreurCommerciale(`Ce bon livre la commande de ${commande.clientNom} : il reste à son nom. Pour un autre client, créez un bon sans passer par cette commande.`)
}

async function verifierCommandeALivrer(tx: Tx, userId: string, { id, version }: CommandeALivrer, contenu: ContenuDocument) {
  const commande = await verrouillerCommande(tx, userId, id)
  if (!commande) throw new ErreurCommerciale('Commande introuvable', 404)
  if (contenu.type !== 'livraison') throw new ErreurCommerciale('Une commande se livre avec un bon de livraison', 400)
  if (!estAHonorer(commande.statut)) throw new ErreurCommerciale('Cette commande est déjà livrée ou annulée. Rouvrez-la depuis l’écran Commandes avant de préparer son bon.')
  verifierClientDeLaCommande(commande, contenu.clientId)
  // Bon préparé depuis une commande changée entre-temps : ses quantités sont celles d'avant.
  if (version !== undefined && version !== commande.version) throw new ErreurCommerciale('Cette commande a changé depuis l’ouverture de ce bon. Rouvrez-la depuis l’écran Commandes pour préparer le bon à jour.')
  // Deux écrans ouverts sur la même commande : le second bon livrerait tout une seconde fois.
  const { produits } = await lireSuivi(tx, userId, commande)
  if (produits.every((p) => p.aPreparer === 0)) throw new ErreurCommerciale('Tout ce que demande cette commande est déjà livré ou sur un bon de livraison. Ouvrez ce bon depuis l’écran Commandes.')
  if (version !== undefined || !commande.bons.length) return
  // Copie d'un bon annulé ou retourné : ses quantités datent d'avant les autres bons.
  const lignes = contenu.lignes.map((l) => ({ ...l, articleStockType: l.articleStockType ?? null, articleStockId: l.articleStockId ?? null, caisse: l.caisse ?? null }))
  const avec = await lireSuivi(tx, userId, { ...commande, bons: [...commande.bons, { id: '', numero: '', statut: 'brouillon', dateLivraison: null, lignes }] })
  avec.produits.forEach((p, i) => {
    const { enBon, aPreparer } = produits[i]
    if (p.enBon > enBon && p.enBon - enBon > aPreparer + 1e-6) throw new ErreurCommerciale(`Il reste ${formatQuantite(aPreparer, p.unite)} de « ${p.produit} » à livrer pour cette commande : le reste est déjà parti ou sur un autre bon. Réduisez la quantité, ou préparez ce bon depuis l’écran Commandes.`)
  })
}

/** Un bon créé, corrigé, annulé ou supprimé change ce qu'il reste à préparer : un écran resté ouvert doit relire la commande. */
const noterBonDeCommande = (tx: Tx, userId: string, id: string, bonId?: string) =>
  tx.commandeClient.updateMany({ where: { id, userId }, data: { ...(bonId && { bonId }), ...INCREMENT_VERSION } })

/** Commande d'un client (#14) dont un bon est né ; `version` : celle que l'écran a lue. */
export type CommandeALivrer = { id: string; version?: number }

/** Une commande se livre en un ou plusieurs bons, tant qu'il en reste à préparer. */
export async function creerDocument(userId: string, cle: string, contenu: ContenuDocument, commande?: CommandeALivrer) {
  return prisma.$transaction(async (tx) => {
    // Sérialise le double envoi avant tout effet ; une reprise rend le même brouillon.
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${`${userId}:${cle}`}, 0))`
    const existant = await tx.documentCommercial.findUnique({ where: { userId_cleCreation: { userId, cleCreation: cle } }, include: relationsDocument })
    // Réponse perdue, puis formulaire corrigé : le brouillon reprend la dernière
    // saisie. Le premier contenu était rendu comme s'il venait d'être enregistré.
    // Mais seulement tant que personne ne l'a modifié depuis (`rejeu`).
    if (existant) {
      // Le document avant la commande, comme partout ailleurs, et relu sous son verrou : lu sans lui, le
      // rejeu comparait une version que le PUT d'un autre poste était en train de remplacer, puis
      // écrasait sa correction (contre-revue du 2026-12-31).
      await verrouiller(tx, userId, [existant.id])
      const d = await lire(tx, userId, existant.id)
      if (d.statut === 'brouillon' && d.type === contenu.type) return remplacerBrouillon(tx, userId, d, contenu, true)
      // Émis, livré ou annulé depuis le premier envoi : identique, le rejeu le rend ; corrigé entre-temps
      // sur ce poste, il répondait 201 et la correction se perdait sans un mot.
      if (memeSaisieBrute(contenu, d)) return d
      throw new ErreurCommerciale('Votre premier envoi était bien enregistré, et ce document n’est plus un brouillon. Rien n’est remplacé : vérifiez-le dans la liste.')
    }
    if (commande) await verifierCommandeALivrer(tx, userId, commande, contenu)
    const { lignes, ...data } = await preparer(tx, userId, contenu)
    const cree = await tx.documentCommercial.create({ data: {
      ...data, userId, cleCreation: cle, numero: `BR-${cle}`,
      ...(commande && { commandeId: commande.id }),
      lignes: { create: lignes },
    }, include: relationsDocument })
    // `bonId` : ce que la version précédente lit encore, le temps d'un retour en arrière.
    if (commande) await noterBonDeCommande(tx, userId, commande.id, cree.id)
    return cree
  }, { timeout: 15_000 })
}

/**
 * Le document, qui n'est plus un brouillon, porte-t-il ce que cet envoi répète ? Comparé sur la saisie
 * elle-même, sans repasser par `preparer` : ses contrôles (stock, fiche client) jugent une création, et
 * l'émission a pu compléter le document (jour de livraison, adresse). Sa date n'est pas comparée :
 * l'émission la remplace par son propre instant.
 */
function memeSaisieBrute(contenu: ContenuDocument, d: DocumentComplet): boolean {
  const jour = (v: Date | null | undefined) => v?.toISOString() ?? null
  if (d.type !== contenu.type || d.clientId !== contenu.clientId) return false
  if ((d.objet ?? '') !== contenu.objet || (d.notes ?? '') !== (contenu.notes ?? '')) return false
  // Biens ou services : corrigé entre le premier envoi et le rejeu, ce n'est plus la même saisie.
  if (contenu.categorieOperation && d.categorieOperation && d.categorieOperation !== contenu.categorieOperation) return false
  if (contenu.dateLivraison && jour(d.dateLivraison) !== jour(dateCivile(contenu.dateLivraison))) return false
  if (contenu.type === 'devis' && contenu.dateValidite && jour(d.dateValidite) !== jour(dateCivile(contenu.dateValidite))) return false
  if (contenu.adresseLivraison && (d.adresseLivraison ?? '') !== contenu.adresseLivraison) return false
  return d.lignes.length === contenu.lignes.length && contenu.lignes.every((l, i) => {
    const e = d.lignes[i]
    return e.description === l.description && e.quantite === l.quantite && e.unite === l.unite && e.prixUnitaire === l.prixUnitaire
      && (d.clientExonere || e.tauxTVA === 0 || e.tauxTVA === l.tauxTVA)
      && (e.articleStockType ?? null) === (l.articleStockType ?? null) && (e.articleStockId ?? null) === (l.articleStockId ?? null)
  })
}

/** Ce que la personne a saisi, tel qu'il s'enregistre : reconnaît un envoi répété à l'identique. */
const saisie = (
  d: { clientId: number | null; date: Date; dateValidite?: Date | null; dateLivraison?: Date | null; objet?: string | null; notes?: string | null; categorieOperation?: string | null; adresseLivraison?: string | null; totalTTC: number },
  lignes: ReadonlyArray<{ description: string; quantite: number; unite: string; prixUnitaire: number; tauxTVA: number; articleStockType?: string | null; articleStockId?: string | null; caisse?: string | null }>,
) => JSON.stringify([
  d.clientId, d.date.toISOString(), d.dateValidite?.toISOString() ?? null, d.dateLivraison?.toISOString() ?? null, d.objet ?? null, d.notes ?? null, d.categorieOperation ?? null, d.adresseLivraison ?? null, d.totalTTC,
  lignes.map((l) => [l.description, l.quantite, l.unite, l.prixUnitaire, l.tauxTVA, l.articleStockType ?? null, l.articleStockId ?? null, l.caisse ?? null]),
])

/**
 * `rejeu` : l'envoi de création répété (même clé), après une réponse perdue.
 * Identique au brouillon, il le rend tel quel. Différent, il ne le remplace que
 * si personne ne l'a modifié depuis sa création : le formulaire corrigé sur le
 * même poste. Modifié entre-temps (au bureau, pendant que le téléphone
 * attendait), le réessai du téléphone ramenait 5 kg à 2 kg sans un mot (fiche
 * du 2026-12-31) : il est refusé, et la correction se fait sur le brouillon relu.
 */
async function remplacerBrouillon(tx: Tx, userId: string, d: DocumentComplet, contenu: ContenuDocument, rejeu = false) {
  // La commande avant le stock, que `preparer` verrouille : même ordre qu'à la livraison d'un bon.
  if (d.commandeId) await verrouillerCommande(tx, userId, d.commandeId)
  verifierClientDeLaCommande(d.commandeClient, contenu.clientId)
  const { lignes, ...data } = await preparer(tx, userId, contenu)
  if (rejeu) {
    if (saisie(d, d.lignes) === saisie(data, lignes)) return d
    if (d.version > 0) throw new ErreurCommerciale('Votre premier envoi était bien enregistré, et ce brouillon a été modifié depuis. Rien n’est remplacé : rouvrez-le depuis la liste pour le vérifier, puis corrigez-le avec « Modifier ».')
  }
  if (d.commandeId) await noterBonDeCommande(tx, userId, d.commandeId)
  return tx.documentCommercial.update({ where: { id: d.id }, data: { ...data, ...INCREMENT_VERSION, lignes: { deleteMany: {}, create: lignes } }, include: relationsDocument })
}

export async function modifierDocument(userId: string, id: string, contenu: ContenuDocument, versionLue?: VersionLue) {
  return prisma.$transaction(async (tx) => {
    await verrouiller(tx, userId, [id])
    const d = await lire(tx, userId, id)
    // Version de fiche, relue sous le verrou de ligne : le PUT remplace tout le document, lignes comprises.
    if (versionFichePerimee(versionLue, d)) throw new FicheModifieeAilleurs('Document', d.version)
    if (d.statut !== 'brouillon' || d.devisOrigineId) throw new ErreurCommerciale('Seul un brouillon créé directement est modifiable. Dupliquez ce document pour le réviser.')
    if (contenu.type !== d.type) throw new ErreurCommerciale('Le type du document ne se modifie pas', 400)
    return remplacerBrouillon(tx, userId, d, contenu)
  })
}

/** Bon établi au nom d'un autre client avant que ce soit refusé : il ne sert pas cette commande. */
const sertUnAutreClient = (d: DocumentComplet) => !!d.commandeClient?.clientId && d.commandeClient.clientId !== d.clientId

/**
 * `confirmations.laitEcarte` : livraison confirmée d'un fromage au lait écarté
 * (revue du 2026-12-19) ; `stockPromis` : d'un stock promis à la boutique ;
 * `misDeCote` : d'un lot gardé pour une autre commande.
 */
export async function agirSurDocument(userId: string, id: string, action: string, livraison?: string, confirmations: { laitEcarte?: boolean; stockPromis?: boolean; misDeCote?: boolean; dateRetour?: string } = {}, versionLue?: VersionLue): Promise<DocumentComplet> {
  return prisma.$transaction(async (tx) => {
    await verrouiller(tx, userId, [id])
    const d = await lire(tx, userId, id)
    // La confirmation vaut pour le document affiché : émis sur le téléphone à 6 €, le bon corrigé entre-temps
    // au bureau partait numéroté à 15 € (fiche du 2026-12-31). Sans version (ancien écran), comme avant.
    if (versionFichePerimee(versionLue, d)) throw new FicheModifieeAilleurs('Document', d.version)
    const statut = transitionDocument(d, action)
    // Tant qu'un écart de TVA se corrige : avant le numéro, puis avant la sortie de stock.
    if (action === 'emettre' && await tvaChangee(tx, userId, d))
      throw new ErreurCommerciale('La TVA de ce client ou de votre exploitation a changé depuis ce brouillon. Ouvrez-le avec « Modifier », vérifiez ses taux et enregistrez-le : ses montants seront recalculés. Émettez-le ensuite.')
    if (action === 'livrer' && await tvaChangee(tx, userId, d, livraison ? dateCivile(livraison) : null))
      throw new ErreurCommerciale('La TVA de ce client ou de votre exploitation a changé depuis ce bon. Annulez-le puis dupliquez-le : le nouveau bon garde vos prix hors taxes, avec la TVA à jour' + (d.commandeClient ? ', et livre la même commande.' : '.'))
    // Même principe pour le statut bio : un lot déclassé depuis le brouillon ne part pas sous l'ancienne mention.
    const exigerStatutBioAJour = async () => {
      const ecarts = await lireEcartsStatutBio(tx, userId, d.lignes)
      if (ecarts.length) {
        throw new ErreurCommerciale(action === 'emettre'
          ? `Le statut bio d’un lot a changé depuis ce brouillon (${phraseEcartsStatutBio(ecarts)}). Ouvrez-le avec « Modifier » et enregistrez-le : il reprendra le statut du lot. Émettez-le ensuite.`
          : `Le statut bio d’un lot a changé depuis ce bon (${phraseEcartsStatutBio(ecarts)}). Annulez-le puis dupliquez-le : le nouveau bon reprend le statut du lot` + (d.commandeClient ? ', et livre la même commande.' : '.'))
      }
    }
    if (action === 'emettre' || action === 'livrer') await exigerStatutBioAJour()
    const data: Prisma.DocumentCommercialUpdateInput = { statut }
    // La commande avant le stock, comme à la création d'un bon : deux gestes ne s'attendent pas l'un l'autre.
    // Un retour rend du reste à la commande et recale ses caisses, rouverte ou non : le verrou de la feuille de préparation se prend avant le sien.
    if (action === 'retourner' && d.commandeId) await verrouillerAffectations(tx, userId)
    const commande = (action === 'livrer' || action === 'retourner') && d.commandeId ? await verrouillerCommande(tx, userId, d.commandeId) : null
    if (action === 'emettre' && await identiteContradictoire(tx, userId, d))
      throw new ErreurCommerciale(`Ce brouillon porte une identité contradictoire pour ${d.clientNom} (SIRET, SIREN ou numéro de TVA). Vérifiez sa fiche client, puis ouvrez ce brouillon avec « Modifier » et enregistrez-le : il reprendra la fiche.`)
    if (action === 'emettre') {
      await verrouillerStocksDesLignes(tx, userId, d.lignes)
      await refuserLotsRetenus(tx, userId, d.lignes, d.dateLivraison ?? new Date(), {
        refus: 'Ce document reste en brouillon', suite: 'Ouvrez-le avec « Modifier » pour choisir un autre lot, ou émettez-le quand celui-ci pourra de nouveau être vendu.',
      })
      data.numero = await numeroDocument(tx, userId, d.type)
      data.date = new Date()
    }
    if (action === 'accepter') data.dateAcceptation = new Date()
    if (action === 'livrer') {
      if (!livraison || livraison > dateIsoFacture(new Date())) throw new ErreurCommerciale('Indiquez la date réelle de livraison, aujourd’hui ou avant', 400)
      data.dateLivraison = dateCivile(livraison)
      await controlerMisDeCote(tx, userId, d.lignes, { sauf: d.commandeId, confirme: confirmations.misDeCote })
      // Bon antidaté : le lot doit couvrir la quantité à cette date et depuis, pas seulement aujourd'hui.
      await verrouillerStocksDesLignes(tx, userId, d.lignes.filter((l) => l.articleStockType || l.articleStockId))
      // Relu sous le verrou des lots : un déclassement validé entre les deux lectures ne part pas en AB.
      await exigerStatutBioAJour()
      await exigerStockALaDate(tx, userId, d.lignes, dateCivile(livraison))
      await sortirStockCommercial(tx, userId, d.lignes, { documentId: d.id, numero: d.numero, date: dateCivile(livraison), confirmerLaitEcarte: confirmations.laitEcarte === true, confirmerStockPromis: confirmations.stockPromis === true })
    }
    if (action === 'retourner') {
      // Retour d'un autre jour qu'aujourd'hui (bon saisi par erreur, marchandise
      // revenue la semaine passée) : ses mouvements portent ce jour-là. Daté du
      // jour de saisie, il interdisait de refaire le bon à sa vraie date (revue
      // du 2026-12-31, RETOUR).
      const jourRetour = confirmations.dateRetour, aujourdhui = dateIsoFacture(new Date())
      const autreJour = jourRetour && jourRetour !== aujourdhui ? jourRetour : null
      if (autreJour) {
        if (autreJour > aujourdhui) throw new ErreurCommerciale('Indiquez la date réelle du retour, aujourd’hui ou avant', 400)
        if (d.dateLivraison && autreJour < dateIsoFacture(d.dateLivraison)) throw new ErreurCommerciale(`Ce bon a été livré le ${formatJourPiece(d.dateLivraison)} : son retour ne peut pas le précéder.`, 400)
      }
      await retournerStockCommercial(tx, userId, { documentId: d.id, dateRetour: autreJour ? dateCivile(autreJour) : undefined })
    }
    if (action === 'livrer' && sertUnAutreClient(d)) {
      data.commandeClient = { disconnect: true }
      await tx.commandeClient.updateMany({ where: { userId, bonId: id }, data: { bonId: null } })
    }
    if (action === 'annuler' && d.commandeId) await noterBonDeCommande(tx, userId, d.commandeId)
    // Un retour rouvre la commande que ses bons avaient close, pas celle close à la main.
    const complete = action === 'retourner' && commande !== null && toutLivre(await lireSuivi(tx, userId, commande))
    const suite = await tx.documentCommercial.update({ where: { id }, data, include: relationsDocument })
    if ((action !== 'livrer' && action !== 'retourner') || !suite.commandeId) return suite
    if (await ajusterStatut(tx, userId, suite.commandeId, complete, action === 'retourner')) await recalerCommandeRouverte(tx, userId, suite.commandeId)
    return lire(tx, userId, id)
  })
}

/** `versionLue` : celle du brouillon affiché ; corrigé depuis sur un autre poste, il n'est pas supprimé. */
export async function supprimerBrouillon(userId: string, id: string, versionLue?: VersionLue) {
  return prisma.$transaction(async (tx) => {
    await verrouiller(tx, userId, [id])
    const d = await lire(tx, userId, id)
    if (versionFichePerimee(versionLue, d)) throw new FicheModifieeAilleurs('Document', d.version)
    if (d.statut !== 'brouillon' || d.bonLivraison || d.factureId) throw new ErreurCommerciale('Seul un brouillon sans document lié peut être supprimé')
    if (d.commandeId) await noterBonDeCommande(tx, userId, d.commandeId)
    await tx.documentCommercial.delete({ where: { id } })
  })
}

export async function convertirEnLivraison(userId: string, id: string) {
  return prisma.$transaction(async (tx) => {
    await verrouiller(tx, userId, [id])
    const d = await lire(tx, userId, id)
    if (d.bonLivraison) return lire(tx, userId, d.bonLivraison.id)
    if (d.type !== 'devis' || d.statut !== 'accepte' || d.factureId || d.categorieOperation !== 'biens') throw new ErreurCommerciale('Choisissez un devis de biens accepté et non facturé')
    if (await tvaChangee(tx, userId, d)) throw new ErreurCommerciale('La TVA de ce client ou de votre exploitation a changé depuis ce devis. Dupliquez-le pour proposer les montants à jour.')
    const ecartsBio = await lireEcartsStatutBio(tx, userId, d.lignes)
    if (ecartsBio.length) throw new ErreurCommerciale(`Le statut bio d’un lot a changé depuis ce devis (${phraseEcartsStatutBio(ecartsBio)}). Dupliquez-le : le nouveau devis reprend le statut du lot.`)
    await verrouillerStocksDesLignes(tx, userId, d.lignes)
    await refuserLotsRetenus(tx, userId, d.lignes, d.dateLivraison ?? new Date(), {
      refus: 'Aucun bon n’est créé', suite: 'Dupliquez ce devis pour proposer un autre lot, ou préparez le bon quand celui-ci pourra de nouveau être vendu.',
    })
    const numero = await numeroDocument(tx, userId, 'livraison')
    return tx.documentCommercial.create({ data: {
      userId, cleCreation: randomUUID(), numero, type: 'livraison', statut: 'emis', devisOrigineId: d.id,
      clientId: d.clientId, clientNom: d.clientNom, clientAdresse: d.clientAdresse, clientEmail: d.clientEmail,
      clientSiret: d.clientSiret, clientSiren: d.clientSiren, clientTvaIntra: d.clientTvaIntra, clientExonere: d.clientExonere,
      objet: d.objet, notes: d.notes, categorieOperation: d.categorieOperation, adresseLivraison: d.adresseLivraison, dateLivraison: d.dateLivraison,
      emetteurSnapshot: d.emetteurSnapshot as Prisma.InputJsonValue,
      totalHT: d.totalHT, totalTVA: d.totalTVA, totalTTC: d.totalTTC,
      lignes: { create: d.lignes.map((l) => ({ ordre: l.ordre, description: l.description, quantite: l.quantite, unite: l.unite,
        prixUnitaire: l.prixUnitaire, tauxTVA: l.tauxTVA, montantHT: l.montantHT, montantTVA: l.montantTVA, montantTTC: l.montantTTC, statutBio: l.statutBio, articleStockType: l.articleStockType, articleStockId: l.articleStockId })) },
    }, include: relationsDocument })
  })
}

/** Ce qui décide des montants d'une pièce : TVA facturée ou non, et devise. Passer du réel simplifié au réel normal n'y change rien. */
const fiscaliteDocument = (d: Pick<DocumentComplet, 'emetteurSnapshot' | 'clientExonere'>) => {
  const e = d.emetteurSnapshot as unknown as EmetteurSnapshot
  return { sansTaxe: factureSansTaxe(e.regimeTva) || d.clientExonere, devise: e.devise }
}
const fiscaliteActuelle = (emetteur: EmetteurSnapshot, client: { exonererTVA: boolean }) => ({ sansTaxe: factureSansTaxe(emetteur.regimeTva) || client.exonererTVA, devise: emetteur.devise })

/** SIRET, SIREN et numéro de TVA que le document porte ne désignent pas la même entreprise, ou pas un client de ce type. */
async function identiteContradictoire(tx: Tx, userId: string, d: Pick<DocumentComplet, 'clientId' | 'clientSiret' | 'clientSiren' | 'clientTvaIntra'>) {
  const client = d.clientId ? await tx.client.findFirst({ where: { id: d.clientId, userId }, select: { type: true } }) : null
  return client !== null && refusIdentiteClient({ type: client.type, siret: d.clientSiret, siren: d.clientSiren, tvaIntra: d.clientTvaIntra }) !== null
}

/** La facture de ce document serait refusée : la TVA ou la devise a changé depuis sa préparation. `livraison` : jour où un bon est livré. */
async function tvaChangee(tx: Tx, userId: string, d: DocumentComplet, livraison: Date | null = d.dateLivraison) {
  const client = d.clientId ? await tx.client.findFirst({ where: { id: d.clientId, userId } }) : null
  if (!client) return false
  const [avant, apres] = [fiscaliteDocument(d), fiscaliteActuelle(await emetteurAu(tx, userId, jourDeLivraison(d.type, livraison)), client)]
  return avant.sansTaxe !== apres.sansTaxe || avant.devise !== apres.devise
}

type ConfirmationsFacture = { laitEcarte?: boolean; stockPromis?: boolean; misDeCote?: boolean; fiscalite?: boolean; tauxTVA?: 2.1 | 5.5 | 10 | 20; tauxParLigne?: Record<string, 2.1 | 5.5 | 10 | 20> }

/**
 * Documents tels qu'ils se facturent. Un bon suit le régime du jour de sa
 * livraison : il ne change que si l'exonération de son client a changé, ou s'il
 * a été établi avec le régime d'un autre jour. Un devis suit celui
 * d'aujourd'hui. L'exploitant accepte ici les montants recalculés, prix hors
 * taxes inchangés ; la note de la facture garde ceux du document.
 */
function documentsALaTvaDuJour(docs: DocumentComplet[], apres: { sansTaxe: boolean; devise: string }, { fiscalite, tauxTVA, tauxParLigne }: ConfirmationsFacture) {
  if (docs.some((d) => fiscaliteDocument(d).devise !== apres.devise)) throw new ErreurCommerciale('La devise de votre exploitation a changé depuis ce document : ses montants ne se convertissent pas. Créez la facture depuis « Nouvelle facture ».')
  if (docs.every((d) => fiscaliteDocument(d).sansTaxe === apres.sansTaxe)) return { docs, trace: '' }
  // Un taux par ligne : miel à 5,5 % et bougies à 20 % ne se taxent pas ensemble.
  const tauxChoisi = (l: { id: string }) => tauxParLigne?.[l.id] ?? tauxTVA
  const lignesSansTaux = apres.sansTaxe ? [] : docs.flatMap((d) => d.lignes.filter((l) => !l.tauxTVA && !tauxChoisi(l)).map((l) => ({ id: l.id, description: l.description })))
  const recalcules = docs.map((d) => ({ ...d, ...calculerDocument(d.lignes.map((l) => ({ ...l, tauxTVA: (l.tauxTVA || tauxChoisi(l) || 0) as ContenuDocument['lignes'][number]['tauxTVA'] })) as unknown as ContenuDocument['lignes'], apres.sansTaxe, apres.devise) }) as unknown as DocumentComplet)
  const montant = (ds: DocumentComplet[]) => formatMontantDevise(arrondir(ds.reduce((s, d) => s + d.totalTTC, 0)), apres.devise === 'XPF' ? 'XPF' : 'EUR')
  const motif = `Établi avec une autre TVA, ${docs.length > 1 ? 'ces documents totalisent' : 'ce document totalise'} ${montant(docs)}.`
  const tauxManquant = lignesSansTaux.length > 0
  if (!fiscalite || tauxManquant) {
    throw new ErreurFiscaliteChangee(tauxManquant
      ? `${motif} La vente est maintenant soumise à la TVA : choisissez le taux de chaque ligne, il s’ajoute à vos prix hors taxes.`
      : `${motif} Avec la TVA de cette vente, la facture sera de ${montant(recalcules)}, prix hors taxes inchangés.`, lignesSansTaux)
  }
  return { docs: recalcules, trace: `${docs.map((d) => d.numero).join(', ')} : ${montant(docs)} à l’origine, montant recalculé après un changement de TVA.` }
}

export async function facturerDocuments(userId: string, ids: string[], echeance: string, confirmations: ConfirmationsFacture = {}) {
  return prisma.$transaction(async (tx) => {
    await verrouiller(tx, userId, ids)
    const lus = (await tx.documentCommercial.findMany({ where: { userId, id: { in: ids } }, orderBy: [{ dateLivraison: 'asc' }, { id: 'asc' }], include: relationsDocument })).map(sansFactureAnnulee)
    let docs = lus
    if (docs.length !== ids.length) throw new ErreurCommerciale('Document introuvable', 404)
    if (docs.every((d) => d.factureId && d.factureId === docs[0].factureId)) {
      return tx.facture.findFirstOrThrow({ where: { id: docs[0].factureId!, userId }, include: { lignes: true, client: true } })
    }
    verifierSourcesFacturables(docs)
    if (echeance < dateIsoFacture(new Date())) throw new ErreurCommerciale('L’échéance ne peut pas précéder la date de facture', 400)
    const premier = docs[0]
    const client = await tx.client.findFirst({ where: { id: premier.clientId!, userId } })
    // Bons d'un même mois livrés de part et d'autre d'un changement de régime : deux factures.
    const emetteurs = await Promise.all(docs.map((d) => emetteurAu(tx, userId, jourDeLivraison(d.type, d.dateLivraison))))
    const emetteur = emetteurs.at(-1)!
    if (new Set(emetteurs.map((e) => factureSansTaxe(e.regimeTva))).size > 1) throw new ErreurCommerciale('Votre régime de TVA a changé entre ces livraisons. Facturez séparément les bons livrés avant et après ce changement.')
    if (!client) throw new ErreurCommerciale('La fiche de ce client n’existe plus. Créez la facture depuis « Nouvelle facture ».')
    const aJour = documentsALaTvaDuJour(docs, fiscaliteActuelle(emetteur, client), confirmations)
    docs = aJour.docs
    const lignesDesDocuments = docs.flatMap((d) => d.lignes.map((l) => ({
      // Un bon se cite par le jour de sa livraison, un devis par le sien : sa livraison n'est encore qu'une prévision,
      // et « D-2026-0001 du 2027-01-03 » datait de la semaine suivante un devis du 31 décembre (fiche du 2026-12-31).
      description: `${d.numero}${d.type === 'devis' ? ` du ${dateIsoFacture(d.date)}` : d.dateLivraison ? ` du ${dateIsoFacture(d.dateLivraison)}` : ''} : ${l.description}`,
      quantite: l.quantite, unite: l.unite, prixUnitaire: l.prixUnitaire, tauxTVA: l.tauxTVA,
      montantHT: l.montantHT, montantTVA: l.montantTVA, montantTTC: l.montantTTC, statutBio: l.statutBio, articleStockType: l.articleStockType, articleStockId: l.articleStockId,
    })))
    // Un lot déclassé après la livraison : le bon reste, la facture porte le statut du lot et le dit.
    // Un devis facturé directement n'a rien livré : il se juge plus bas, sous le verrou des lots.
    const auStatutDuJour = premier.type === 'devis' ? { lignes: lignesDesDocuments, trace: '' } : await lignesAuStatutDuJour(tx, userId, lignesDesDocuments)
    const lignes = auStatutDuJour.lignes
    if (lignes.length > 300) throw new ErreurCommerciale('Regroupez moins de bons : 300 lignes au plus par facture', 400)
    const notes = [aJour.trace, auStatutDuJour.trace, ...docs.map((d) => [d.numero, d.adresseLivraison ? `Livraison : ${d.adresseLivraison}` : '', d.notes].filter(Boolean).join('\n'))].filter(Boolean).join('\n\n')
    // Seules les conditions saisies comptent : le numéro ajouté devant bloquait un bon livré, déjà seul (revue du 2026-12-27).
    if (docs.length > 1 && docs.reduce((n, d) => n + (d.notes?.length ?? 0), 0) > 5000) throw new ErreurCommerciale('Les conditions de ces bons dépassent 5 000 caractères ensemble. Facturez-les séparément.', 400)
    if (premier.type === 'devis') {
      await verrouillerStocksDesLignes(tx, userId, lignes)
      // Même refus qu'à la conversion en bon : le client a accepté ce statut, et rien n'est encore livré.
      const ecartsBio = await lireEcartsStatutBio(tx, userId, lignes)
      if (ecartsBio.length) throw new ErreurCommerciale(`Le statut bio d’un lot a changé depuis ce devis (${phraseEcartsStatutBio(ecartsBio)}). Dupliquez-le : le nouveau devis reprend le statut du lot.`)
      await controlerMisDeCote(tx, userId, lignes, { confirme: confirmations.misDeCote })
    }
    const facture = await creerFacture(tx, {
      userId, type: 'facture', statut: 'emise', clientId: premier.clientId,
      objet: docs.length === 1 ? premier.objet : `Livraisons ${docs.map((d) => d.numero).join(', ')}`,
      dateEcheance: dateCivile(echeance), notes, categorieOperation: premier.categorieOperation,
      // Facturé directement, un devis livre le jour de sa facture (le stock sort plus bas à cette date) : la pièce
      // ne porte pas comme livraison faite le jour qui n'était que prévu.
      dateLivraison: premier.type === 'devis' ? null : docs.at(-1)!.dateLivraison, jourVente: jourDeLivraison(premier.type, docs.at(-1)!.dateLivraison),
      totalHT: arrondir(docs.reduce((s, d) => s + d.totalHT, 0)),
      totalTVA: arrondir(docs.reduce((s, d) => s + d.totalTVA, 0)),
      totalTTC: arrondir(docs.reduce((s, d) => s + d.totalTTC, 0)), lignes,
    })
    if (premier.type === 'devis') {
      await sortirStockCommercial(tx, userId, facture.lignes, { factureId: facture.id, numero: facture.numero, date: new Date(), confirmerLaitEcarte: confirmations.laitEcarte === true, confirmerStockPromis: confirmations.stockPromis === true })
    } else {
      await tx.mouvementStockCommercial.updateMany({ where: { userId, documentId: { in: ids } }, data: { factureId: facture.id } })
    }
    // Le changement d'une fiche client ne réécrit pas l'identité contractuelle :
    // celle des documents fait foi ; code postal, ville, pays et type de
    // client, que le document ne porte pas, sont figés par `creerFacture`
    // depuis la fiche lue à la facturation (BX03).
    // Celle du document est contradictoire (établi avant le contrôle, fiche
    // corrigée depuis) : la fiche, déjà contrôlée, donne les identifiants.
    const identite = await identiteContradictoire(tx, userId, premier) ? identiteAcheteur(client)
      : { clientSiret: premier.clientSiret, clientSiren: premier.clientSiren, clientTvaIntra: premier.clientTvaIntra }
    const resultat = await tx.facture.update({ where: { id: facture.id }, data: {
      clientNom: premier.clientNom, clientAdresse: premier.clientAdresse, clientEmail: premier.clientEmail?.trim() || null, ...identite,
      // L'adresse du document vient avec son code postal et sa ville, pas avec ceux de la fiche d'aujourd'hui.
      ...(lieuDeLAdresseFigee(premier.clientAdresse, client) ?? {}),
    }, include: { lignes: true, client: true } })
    await tx.documentCommercial.updateMany({ where: { userId, id: { in: [...ids, ...docs.flatMap((d) => d.devisOrigineId ? [d.devisOrigineId] : [])] } }, data: { factureId: facture.id } })
    return resultat
  }, { timeout: 20_000 })
}
