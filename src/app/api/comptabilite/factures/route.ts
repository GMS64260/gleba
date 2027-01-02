import { verrouillerReglements } from '@/lib/comptabilite/verrou-reglements'
import { tauxEtrangerALaFacture } from '@/lib/comptabilite/taux-avoir'
import { controlerLignesAvoir, type LigneMontants } from '@/lib/comptabilite/plafonds-avoir'
import { ErreurCommerciale, arrondir, montantsLigne } from '@/lib/commercial/regles'
import { verifierLignesStock, verrouillerStocksDesLignes, sortirStockCommercial } from '@/lib/commercial/stock'
import { refusStockElevage } from '@/lib/commercial/http'
import { lireEcartsStatutBio, phraseEcartsStatutBio } from '@/lib/commercial/statut-lignes'
import { exigerStockALaDate } from '@/lib/commercial/solde-date'
import { corpsRefusFromage } from '@/lib/commercial/refus-fromage'
import { corpsRefusStockPromis } from '@/lib/boutique/stock-promis'
import { controlerMisDeCote, ErreurStockMisDeCote } from '@/lib/commandes/mis-de-cote'
/**
 * API Factures
 * GET/POST/PATCH/DELETE /api/comptabilite/factures
 */

import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { ENTETE_CLE_CREATION } from '@/lib/creation-cliente'
import { avecPortees, porteeDeCreation } from '@/lib/api/portee-creation'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { enrichirFacturesReglements } from '@/lib/comptabilite/projection-reglements'
import { Prisma } from '@prisma/client'
import { lireAnnee } from '@/lib/api/annee'
import { creerFacture, montantAvoirsEmis } from '@/lib/facture-utils'
import { invalidateKpi } from '@/lib/kpi'
import { clientDesigneParNom } from '@/lib/comptabilite/rattachement-client'
import { noteLibreDeFacture } from '@/lib/facture-structuree'
import { refusDateAvoir, refusEcheance } from '@/lib/facture-regles'
import { libererDocumentsFactures } from '@/lib/commercial/facture-annulee'
import { reglementDepuisModePaiement } from '@/lib/validations/reglement'
import { lireVersementsActifs } from '@/lib/comptabilite/versement-qui-solde'
import { cleFacture } from '@/lib/comptabilite/cle-reglement'
import { suiviReglementActif, suiviReglementParCle, detacherVersementsAnnules, refusSansJustification } from '@/lib/comptabilite/suivi-reglement-source'
import { projeterFactureCorrigee } from '@/lib/comptabilite/facture-corrigee'
import { enCentimes } from '@/lib/comptabilite/monnaie'
import { deviseCouranteExploitation, monnaieFacture } from '@/lib/comptabilite/devise-reglement'
import { formatNombre, formatMontantDevise } from '@/lib/format-utils'
import { sommerParDevise, totalSiUneDevise } from '@/lib/comptabilite/totaux-devise'
import { refusFiscaliteChangee } from '@/lib/comptabilite/fiscalite-emission'
import { classementsAGarder } from '@/lib/comptabilite/categorie-fec-lecture'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'

/** Ventes que porte la facture. En élevage, une vente ou un abattage annulés gardent leur lien : ils ne comptent plus. */
async function nombreVentesLiees(db: Pick<Prisma.TransactionClient, 'facture' | 'recolte'>, userId: string, id: number) {
  const lien = await db.facture.findUnique({
    where: { id, userId },
    select: { _count: { select: { ventesProduits: { where: { annule: false } }, abattages: { where: { annule: false } }, recoltesArbres: true, productionsBois: true, commandesBoutique: true } } },
  })
  const recoltes = await db.recolte.count({ where: { userId, factureId: id } })
  const compte = lien?._count
  return recoltes + (compte ? compte.ventesProduits + compte.abattages + compte.recoltesArbres + compte.productionsBois + compte.commandesBoutique : 0)
}

/**
 * Une vente ne se supprime qu'une fois sa facture créditée en entier : sans
 * l'avoir, la facture serait de nouveau due alors que la vente n'existe plus.
 */
async function garderAvoirSansVente(db: Prisma.TransactionClient, userId: string, factureId: number) {
  await db.$queryRaw`SELECT id FROM factures WHERE id = ${factureId} AND user_id = ${userId} FOR UPDATE`
  const origine = await db.facture.findFirst({ where: { id: factureId, userId, neeDUneVente: true }, select: { numero: true, totalTTC: true } })
  if (!origine || await nombreVentesLiees(db, userId, factureId)) return
  if (await montantAvoirsEmis(db, userId, factureId) < origine.totalTTC - 0.005) return
  throw new ErreurCommerciale(`La vente de la facture ${origine.numero} n’existe plus : gardez cet avoir. Si la vente a bien eu lieu, enregistrez-la de nouveau.`)
}

async function verifierAnnulationFacture(db: Prisma.TransactionClient, userId: string, facture: { id: number; statut: string; type: string; factureOrigineId: number | null }) {
  // Un dossier dont tous les versements sont annulés ne bloque plus l'annulation.
  const reglements = await suiviReglementActif(db, userId, cleFacture(facture.id))
  if (reglements) throw new ErreurCommerciale('Cette facture a des règlements. Régularisez son journal avant de l’annuler.')
  if (facture.statut === 'payee') throw new ErreurCommerciale('Conservez cette facture payée et émettez un avoir pour la régulariser.')
  if (await montantAvoirsEmis(db, userId, facture.id) > 0) throw new ErreurCommerciale('Cette facture est déjà corrigée par un avoir émis. Conservez la facture et ses avoirs pour préserver leur revenu net.')
  if (await nombreVentesLiees(db, userId, facture.id)) throw new ErreurCommerciale('Cette facture porte une vente. Annulez la vente depuis son atelier ou émettez un avoir pour conserver les revenus et les stocks cohérents.')
  if (await db.mouvementStockCommercial.count({ where: { userId, factureId: facture.id } })) throw new ErreurCommerciale('Cette facture correspond à une livraison de stock. Conservez-la et émettez un avoir pour la régulariser. Le retour physique se déclare avec Retour en stock.')
  if (facture.type === 'avoir' && facture.factureOrigineId) await garderAvoirSansVente(db, userId, facture.factureOrigineId)
  // Annulée, la facture sort du journal : ses versements annulés une autre année n'y restent pas seuls.
  const garde = await detacherVersementsAnnules(db, userId, cleFacture(facture.id))
  if (garde) throw new ErreurCommerciale(refusSansJustification('cette facture', garde))
}

async function verrouillerOrigineAvoir(tx: Prisma.TransactionClient, userId: string, id: number) {
  const lignes = await tx.$queryRaw<Array<{ id: number; numero: string; date: Date; total_ttc: number; statut: string; type: string }>>`SELECT id, numero, date, total_ttc, statut, type FROM factures WHERE id = ${id} AND user_id = ${userId} FOR UPDATE`
  const origine = lignes[0]
  if (!origine || origine.type === 'avoir' || !['emise', 'payee'].includes(origine.statut)) throw new ErreurCommerciale('Facture d’origine introuvable, annulée ou invalide pour un avoir.')
  return origine
}

/**
 * Le mode d'une facture réglée est celui de ses versements : la banque et le FEC
 * lisent le journal, le PDF montrait l'autre (revue du 2026-12-27).
 */
async function verifierModeDesVersements(db: Prisma.TransactionClient, userId: string, facture: { id: number; modePaiement: string | null }, voulu: string | null) {
  if ((voulu || null) === (facture.modePaiement || null)) return
  const suivi = await suiviReglementActif(db, userId, cleFacture(facture.id))
  if (!suivi) return
  const mode = reglementDepuisModePaiement(voulu)
  if ((await lireVersementsActifs(db, userId, suivi.dossierId)).some((v) => v.modeReglement !== mode))
    throw new ErreurCommerciale('Les versements de cette facture portent déjà leur mode de paiement. Pour le changer, annulez le versement dans Règlements, puis notez-le de nouveau.')
}

/** Totaux d'une pièce : ceux de ses lignes. Les totaux reçus ne font pas foi (D341, FB-P2ZHOB). */
function totauxDesLignes(lignes: ReadonlyArray<Pick<LigneMontants, 'montantHT' | 'montantTVA' | 'montantTTC'>>) {
  const somme = (cle: 'montantHT' | 'montantTVA' | 'montantTTC') => arrondir(lignes.reduce((s, l) => s + l[cle], 0))
  return { totalHT: somme('montantHT'), totalTVA: somme('montantTVA'), totalTTC: somme('montantTTC') }
}

/**
 * Lignes d'un avoir telles qu'elles s'enregistrent, contrôlées sous le verrou
 * de sa facture : à la création (`id` absent) et à l'émission d'un brouillon.
 */
async function lignesAvoirControlees<L extends LigneMontants & { quantite: number; prixUnitaire: number }>(
  tx: Prisma.TransactionClient, userId: string,
  avoir: { id?: number; factureOrigineId: number; date: Date; lignes: readonly L[] },
): Promise<L[]> {
  const origine = await verrouillerOrigineAvoir(tx, userId, avoir.factureOrigineId)
  const refusDate = refusDateAvoir(origine, avoir.date)
  if (refusDate) throw new ErreurCommerciale(refusDate, 400)
  const autresAvoirs: Prisma.FactureWhereInput = {
    userId, type: 'avoir', factureOrigineId: avoir.factureOrigineId, statut: { not: 'annulee' },
    ...(avoir.id ? { id: { not: avoir.id } } : {}),
  }
  const cumul = await tx.facture.aggregate({ where: autresAvoirs, _sum: { totalTTC: true } })
  if ((cumul._sum.totalTTC ?? 0) + totauxDesLignes(avoir.lignes).totalTTC > Number(origine.total_ttc) + 0.01) {
    throw new ErreurCommerciale('Le total des avoirs dépasserait le montant de la facture d’origine')
  }
  // COM-04 (revue Codex du 2026-11-12) : plafonds par taux. Un avoir total au
  // seul premier taux d'une facture multi-taux retirait trop de TVA collectée.
  const montants = { tauxTVA: true, montantHT: true, montantTVA: true, montantTTC: true, description: true } as const
  const [lignesOrigine, lignesAvoirs] = await Promise.all([
    tx.ligneFacture.findMany({ where: { factureId: avoir.factureOrigineId }, select: montants }),
    tx.ligneFacture.findMany({ where: { facture: autresAvoirs }, select: montants }),
  ])
  return controlerLignesAvoir(lignesOrigine, lignesAvoirs, avoir.lignes)
}

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)
    // Revue 2026-09-28 : `year=all` (impayés de tous les exercices).
    const { bornes } = lireAnnee(searchParams, 'year')
    const statut = searchParams.get('statut')
    const type = searchParams.get('type')
    const clientId = searchParams.get('clientId')
    const limite = parseInt(searchParams.get('limit') ?? '', 10)
    // Une facture désignée (`?id=`) se retrouve quel que soit son exercice.
    const id = searchParams.get('id')
    if (id !== null && !/^[1-9]\d{0,8}$/.test(id)) {
      return NextResponse.json({ error: 'Facture inconnue' }, { status: 400 })
    }

    const userId = session.user.id

    const where: Prisma.FactureWhereInput = { userId }
    if (id !== null) where.id = Number(id)
    else if (bornes) where.date = { ...bornes }
    if (statut) where.statut = statut
    if (type) where.type = type
    if (clientId) where.clientId = parseInt(clientId)

    const factures = await prisma.facture.findMany({
      where,
      orderBy: { date: 'desc' },
      ...(limite > 0 ? { take: limite } : {}),
      include: {
        client: { select: { id: true, nom: true } },
        lignes: true,
        mouvementsStock: { select: { quantite: true } },
        documentsCommerciaux: { where: { userId }, select: { id: true, numero: true, type: true } },
      },
    })

    // Ticket cmsx5zhke (QA 2026-08-17) — un avoir portait le numéro de sa
    // facture d'origine RECOPIÉ dans son objet à la création. Les deux numéros
    // de facture du compte de démonstration ont été échangés le 2026-08-17 par
    // une reprise de données : le libellé figé désignait alors la mauvaise
    // facture, donc le mauvais client, alors que `facture_origine_id` et
    // `client_id` étaient justes. On expose la relation pour que l'écran lise
    // le numéro courant au lieu d'un texte gelé (règle du brain : un libellé
    // n'est jamais une clé).
    const origineIds = [
      ...new Set(
        factures
          .filter((f) => f.factureOrigineId != null)
          .map((f) => f.factureOrigineId as number),
      ),
    ]
    const origines = origineIds.length
      ? await prisma.facture.findMany({
          where: { userId, id: { in: origineIds } },
          select: { id: true, numero: true, clientId: true, clientNom: true, date: true },
        })
      : []
    const origineParId = new Map(origines.map((o) => [o.id, o]))
    const data = await enrichirFacturesReglements(userId, factures.map((f) =>
      f.factureOrigineId != null
        ? { ...f, factureOrigine: origineParId.get(f.factureOrigineId) ?? null }
        : f,
    ))

    // Totaux des ventes, comme `getKpiCompta` (FB-V0HJFA) : pièces émises ou
    // payées, un avoir en moins, chacune dans sa devise figée. Deux devises :
    // pas de total unique, seulement `…ParDevise`.
    const exploitation = await prisma.exploitation.findUnique({ where: { userId }, select: { devise: true, territoire: true } })
    const comptees = factures.filter((f) => ['emise', 'payee'].includes(f.statut))
    const parDevise = (cle: 'totalHT' | 'totalTTC') => sommerParDevise(
      comptees,
      (f) => monnaieFacture(f.emetteurSnapshot, f.date),
      (f) => (f.type === 'avoir' ? -1 : 1) * f[cle],
      deviseCouranteExploitation(exploitation),
    )
    const totalHTParDevise = parDevise('totalHT')
    const totalTTCParDevise = parDevise('totalTTC')
    const stats = {
      total: factures.length,
      totalHT: totalSiUneDevise(totalHTParDevise),
      totalTTC: totalSiUneDevise(totalTTCParDevise),
      totalHTParDevise,
      totalTTCParDevise,
      parStatut: {
        brouillon: factures.filter(f => f.statut === 'brouillon').length,
        emise: factures.filter(f => f.statut === 'emise').length,
        payee: factures.filter(f => f.statut === 'payee').length,
        annulee: factures.filter(f => f.statut === 'annulee').length,
      },
    }

    // `porteeAvoirs` : base sous laquelle l'écran garde, facture par facture, la clé d'un avoir envoyé jusqu'à
    // sa réponse. Réponse perdue, page rechargée, la même remise ressaisie émettait un second avoir (fiche du
    // 2026-12-31).
    return avecPortees(NextResponse.json({ data, stats, porteeAvoirs: porteeDeCreation('avoir', session) }), session, ['/api/comptabilite/factures'])
  } catch (error) {
    if (error instanceof ErreurCommerciale) return NextResponse.json({ error: error.message, ...(error instanceof ErreurStockMisDeCote && { code: error.code }) }, { status: error.status })
    console.error('GET /api/comptabilite/factures error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

// La pièce gardée sous sa clé peut avoir été supprimée ou annulée depuis : le réessai le dit, sans la refaire.
export const POST = creationRejouable(creer, {
  encoreLa: async (corps, userId) => {
    const id = corps && typeof corps === 'object' && !Array.isArray(corps) ? (corps.data as { id?: unknown } | null)?.id : null
    return typeof id !== 'number' || (await prisma.facture.count({ where: { id, userId, statut: { not: 'annulee' } } })) > 0
  },
})

async function creer(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const body = await request.json()
    // POSTREVIEW — Validation Zod stricte (avant : parseFloat || 0 silencieux)
    const userId = session.user.id
    const [{ schemaCreationFacture }, exploitation] = await Promise.all([
      import('@/lib/validations/facture'),
      prisma.exploitation.findUnique({ where: { userId }, select: { devise: true, territoire: true } }),
    ])
    const devise = deviseCouranteExploitation(exploitation)
    const parsed = schemaCreationFacture(devise).safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Données invalides', details: parsed.error.flatten() },
        { status: 400 }
      )
    }
    const d = parsed.data
    const refusDates = refusEcheance({ ...d, date: d.date ?? new Date() })
    if (refusDates) return NextResponse.json({ error: refusDates, champ: 'dateEcheance' }, { status: 400 })

    // Audit compta 2026-06 — avoirs bornés côté serveur : un avoir doit
    // référencer une facture d'origine du même compte, émise ou payée, et la
    // somme des avoirs ne peut pas dépasser le montant de la facture d'origine
    // (sinon revenus/TVA négatifs arbitraires).
    // Facturation électronique : un avoir suit la catégorie d'opération de sa
    // facture d'origine quand l'appelant ne la précise pas (le zod vaut
    // « biens » par défaut, sans distinguer l'absence de la valeur).
    let categorieOperation: string = d.categorieOperation
    if (d.type === 'avoir') {
      if (!d.factureOrigineId) {
        return NextResponse.json(
          { error: "Un avoir doit référencer une facture d'origine (factureOrigineId)" },
          { status: 400 }
        )
      }
      const origine = await prisma.facture.findFirst({
        where: { id: d.factureOrigineId, userId },
        select: { id: true, numero: true, type: true, statut: true, date: true, emetteurSnapshot: true, totalTTC: true, categorieOperation: true, lignes: { select: { tauxTVA: true } } },
      })
      if (!origine || origine.type === 'avoir' || !['emise', 'payee'].includes(origine.statut)) {
        return NextResponse.json(
          { error: "Facture d'origine introuvable, annulée ou invalide pour un avoir" },
          { status: 400 }
        )
      }
      const avoirsExistants = await prisma.facture.aggregate({
        where: { userId, type: 'avoir', factureOrigineId: origine.id, statut: { not: 'annulee' } },
        _sum: { totalTTC: true },
      })
      const dejaAvoir = avoirsExistants._sum.totalTTC ?? 0
      const { totalTTC } = totauxDesLignes(d.lignes)
      if (dejaAvoir + totalTTC > origine.totalTTC + 0.01) {
        const monnaie = monnaieFacture(origine.emetteurSnapshot, origine.date)
        const enDevise = (n: number) => (monnaie ? formatMontantDevise(n, monnaie) : n.toFixed(2).replace('.', ','))
        return NextResponse.json(
          {
            error: `Le total des avoirs (${enDevise(dejaAvoir + totalTTC)}) dépasserait le montant de la facture ${origine.numero} (${enDevise(origine.totalTTC)})`,
          },
          { status: 400 }
        )
      }
      // Un avoir annule tout ou partie d'une facture : ses lignes portent les
      // taux de TVA de cette facture. Le taux était libre et l'écran proposait
      // 5,5 % : un avoir sur une facture à 20 % réduisait la TVA collectée de
      // 5,5 % seulement, et le chiffre d'affaires hors taxe d'autant trop.
      const tauxOrigine = [...new Set(origine.lignes.map((l) => l.tauxTVA))]
      const tauxEtranger = tauxEtrangerALaFacture(tauxOrigine, d.lignes)
      if (tauxEtranger !== null) {
        return NextResponse.json(
          {
            error: `Le taux de TVA d'un avoir est celui de la facture d'origine (${tauxOrigine.map((t) => `${formatNombre(t, 2)} %`).join(', ')}), pas ${formatNombre(tauxEtranger, 2)} %.`,
            champ: 'tauxTVA',
            tauxFactureOrigine: tauxOrigine,
          },
          { status: 400 },
        )
      }
      if (body.categorieOperation === undefined) categorieOperation = origine.categorieOperation
    }

    // Ticket cmvfljaru (2026-10-19, décision de revue) — fiche client. La
    // route ne devine pas : un `clientId` fourni fait foi (son identité est
    // figée par creerFacture : SIRET, SIREN, TVA intracommunautaire, et son
    // exonération de TVA s'applique), `null` = facture sans fiche, choix
    // explicite de l'écran. Absent, la facture part sans fiche ; mais si le
    // nom saisi désigne exactement UNE fiche active, la route refuse plutôt
    // que de produire, sans le dire, une facture sans SIRET pour un client
    // professionnel connu (ou de rattacher une fiche que personne n'a vue).
    const clientId: number | null = d.clientId ?? null
    // 2026-10-23 — une fiche d'un autre compte (ou disparue) était ignorée en
    // silence par `creerFacture` : facture émise sans client ni SIRET, sans
    // un mot. Le refus nomme le champ.
    if (clientId != null) {
      const fiche = await prisma.client.findFirst({ where: { id: clientId, userId }, select: { id: true } })
      if (!fiche) {
        return NextResponse.json({ error: 'Client introuvable', champ: 'clientId' }, { status: 400 })
      }
    }
    if (d.clientId === undefined && d.type !== 'avoir' && d.clientNom?.trim()) {
      const fiches = await prisma.client.findMany({
        where: { userId, actif: true },
        select: { id: true, nom: true },
      })
      const fiche = clientDesigneParNom(fiches, d.clientNom)
      if (fiche) {
        return NextResponse.json(
          {
            error: `Une fiche client porte ce nom (« ${fiche.nom} ») : choisissez-la ou facturez sans fiche.`,
            champ: 'clientId',
            clientIdPropose: fiche.id,
          },
          { status: 409 }
        )
      }
    }

    // Transaction atomique : verrouillage de l'origine + plafond des avoirs
    // + numéro facture + création. Le contrôle effectué plus haut améliore le
    // message rapide, celui-ci garantit l'invariant sous concurrence.
    // La clé de l'envoi fait foi : celle du formulaire reste la même quand la personne répond « En ajouter un
    // second », et la première facture revenait, annoncée enregistrée, sans que la seconde existe.
    const envoi = request.headers.get(ENTETE_CLE_CREATION)
    const cleStock = envoi && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(envoi) ? envoi : d.cleCreationStock
    const facture = await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, session.user.id)
      if (d.lignes.some((l) => l.articleStockType || l.articleStockId)) {
        if (categorieOperation === 'services') throw new ErreurCommerciale('Choisissez Biens ou Biens et services pour les produits liés au stock.', 400)
        if (d.type !== 'facture' || d.statut === 'annulee') throw new ErreurCommerciale('Les stocks se lient à une facture de vente, pas à un avoir ou un acompte.', 400)
        if (!d.cleCreationStock) throw new ErreurCommerciale('Actualisez le formulaire avant de facturer ces stocks.', 400)
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`gleba:facture-stock:${userId}:${cleStock}`}))`
        const existante = await tx.facture.findUnique({ where: { userId_cleCreationStock: { userId, cleCreationStock: cleStock! } }, include: { lignes: true, client: true } })
        if (existante) return existante
      }
      // Sérialise aussi le brouillon avec un rattachement de produit : sa
      // référence ne doit pas disparaître entre validation et enregistrement.
      await verrouillerStocksDesLignes(tx, userId, d.lignes)
      const lignesRecues = await verifierLignesStock(tx, userId, d.lignes, d.dateLivraison ?? d.date ?? new Date())
      // D341 — les montants reçus de l'écran ne font pas foi : la pièce est
      // recalculée ici, avec l'arrondi des devis et des bons. Un avoir, saisi
      // en TTC puis ventilé par taux, garde les siens une fois contrôlés.
      const factureOrigineId = d.type === 'avoir' ? d.factureOrigineId : null
      const lignesValidees = factureOrigineId
        ? await lignesAvoirControlees(tx, userId, { factureOrigineId, date: d.date ?? new Date(), lignes: lignesRecues })
        : lignesRecues.map((l) => ({ ...l, ...montantsLigne(l.quantite, l.prixUnitaire, l.tauxTVA, devise) }))
      const creee = await creerFacture(tx, {
        cleCreationStock: cleStock,
        userId,
        type: d.type,
        clientId,
        clientNom: d.clientNom,
        clientAdresse: d.clientAdresse ?? null,
        date: d.date ?? new Date(),
        dateEcheance: d.dateEcheance ?? null,
        objet: d.objet,
        ...totauxDesLignes(lignesValidees),
        statut: d.statut,
        modePaiement: d.modePaiement ?? null,
        factureOrigineId: d.factureOrigineId ?? null,
        notes: d.notes ?? null,
        mentionsLegales: d.mentionsLegales ?? null,
        categorieOperation,
        dateLivraison: d.dateLivraison ?? null,
        adresseLivraison: d.adresseLivraison || null,
        codePostalLivraison: d.codePostalLivraison || null,
        villeLivraison: d.villeLivraison || null,
        paysLivraison: d.paysLivraison || null,
        lignes: lignesValidees.map((l) => ({
          description: l.description,
          quantite: l.quantite,
          unite: l.unite,
          prixUnitaire: l.prixUnitaire,
          tauxTVA: l.tauxTVA,
          montantHT: l.montantHT,
          montantTVA: l.montantTVA,
          montantTTC: l.montantTTC,
          statutBio: l.statutBio ?? null,
          articleStockType: l.articleStockType, articleStockId: l.articleStockId,
        })),
      })
      if (d.type === 'facture' && ['emise', 'payee'].includes(d.statut)) await controlerMisDeCote(tx, userId, creee.lignes, { confirme: d.confirmerMisDeCote })
      // Facture antidatée : le lot doit couvrir la quantité à cette date et depuis (même règle qu'un bon livré).
      if (d.type === 'facture' && ['emise', 'payee'].includes(d.statut)) await exigerStockALaDate(tx, userId, creee.lignes, d.dateLivraison ?? creee.date)
      if (d.type === 'facture' && ['emise', 'payee'].includes(d.statut)) await sortirStockCommercial(tx, userId, creee.lignes, { factureId: creee.id, numero: creee.numero, date: d.dateLivraison ?? creee.date, confirmerLaitEcarte: d.confirmerLaitEcarte === true, confirmerStockPromis: d.confirmerStockPromis === true })
      if (factureOrigineId && ['emise', 'payee'].includes(d.statut)) await projeterFactureCorrigee(tx, userId, factureOrigineId)
      return creee
    }, { timeout: 30_000 })

    invalidateKpi(session.user.id)
    return NextResponse.json({ data: facture }, { status: 201 })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    // Fromage au lait écarté (422 confirmable) ou à DLC dépassée (409).
    const refusFromage = corpsRefusFromage(error) ?? corpsRefusStockPromis(error)
    if (refusFromage) return NextResponse.json(refusFromage.corps, { status: refusFromage.status })
    const refusElevage = refusStockElevage(error)
    if (refusElevage) return refusElevage
    if (error instanceof ErreurCommerciale) return NextResponse.json({ error: error.message, ...(error instanceof ErreurStockMisDeCote && { code: error.code }) }, { status: error.status })
    console.error('POST /api/comptabilite/factures error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la création', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

export async function PATCH(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const body = await request.json()
    const { id, ...updateData } = body

    if (!id) {
      return NextResponse.json({ error: 'ID requis' }, { status: 400 })
    }

    const existing = await prisma.facture.findFirst({
      where: { id: parseInt(id), userId: session.user.id },
    })

    if (!existing) {
      return NextResponse.json({ error: 'Facture non trouvée' }, { status: 404 })
    }

    // Audit compta 2026-06 — machine à états : avant, toute transition était
    // acceptée (annulee→payee, emise→brouillon avec re-réservation de numéro,
    // brouillon→payee sans numéro définitif ni snapshot, statut arbitraire).
    if (updateData.statut !== undefined) {
      const TRANSITIONS: Record<string, string[]> = {
        brouillon: ['emise', 'payee'], // payee direct passe par le circuit d'émission
        emise: ['payee', 'annulee'],
        // emise = correction de pointage. Une facture payée ne s'annule jamais
        // (verifierAnnulationFacture) : elle se régularise par un avoir.
        payee: ['emise'],
        annulee: [],
      }
      const autorisees = TRANSITIONS[existing.statut] ?? []
      if (!autorisees.includes(updateData.statut)) {
        return NextResponse.json(
          {
            error: `Transition de statut invalide : ${existing.statut} → ${updateData.statut}`,
            details: autorisees.length
              ? `Transitions possibles : ${autorisees.join(', ')}`
              : 'Une facture annulée ne change plus de statut',
          },
          { status: 409 }
        )
      }
      if (updateData.statut === 'annulee' && await prisma.mouvementStockCommercial.count({ where: { userId: session.user.id, factureId: existing.id } })) return NextResponse.json({ error: 'Cette facture correspond à une livraison de stock. Conservez-la et émettez un avoir pour la régulariser. Le retour physique se déclare avec Retour en stock.' }, { status: 409 })
    }

    // POSTREVIEW — Transition brouillon → émise (ou payée directe) :
    // 1. Réserver un VRAI numéro via SequenceFacture (lock FOR UPDATE)
    // 2. Re-snapshot Exploitation (le régime fiscal/TVA peut avoir changé
    //    entre le brouillon et l'émission)
    // 3. Le tout dans une transaction Prisma pour atomicité
    const isEmission =
      existing.statut === 'brouillon' && ['emise', 'payee'].includes(updateData.statut)

    // Facturation électronique (lot 1) : la catégorie d'opération et la
    // livraison sont des mentions, pas des montants ; elles restent
    // corrigeables tant que la facture n'est pas annulée (les factures émises
    // avant le 2026-10-13 valent « biens » par défaut).
    const CHAMPS_MENTIONS = ['categorieOperation', 'dateLivraison', 'adresseLivraison', 'codePostalLivraison', 'villeLivraison', 'paysLivraison'] as const
    const mentionsFournies = CHAMPS_MENTIONS.filter((k) => updateData[k] !== undefined)
    let mentions: Record<string, unknown> = {}
    if (mentionsFournies.length) {
      if (existing.statut === 'annulee') {
        return NextResponse.json({ error: 'Une facture annulée ne se modifie plus' }, { status: 409 })
      }
      const { mentionsFactureSchema } = await import('@/lib/validations/facture')
      const parsedMentions = mentionsFactureSchema.safeParse(updateData)
      if (!parsedMentions.success) {
        return NextResponse.json({ error: 'Données invalides', details: parsedMentions.error.flatten() }, { status: 400 })
      }
      mentions = Object.fromEntries(
        mentionsFournies.map((k) => {
          const v = parsedMentions.data[k]
          return [k, k === 'dateLivraison' ? v ?? null : v || null]
        }),
      )
    }

    // Ticket cmvflhyyu (2026-10-19) — les notes saisies figurent sur le PDF et
    // dans le Factur-X : elles font partie du document, donc ne changent plus
    // une fois la facture émise (corriger passe par un avoir), comme les
    // montants. Un brouillon reste modifiable.
    // Même normalisation que le texte imprimé (`noteLibreDeFacture` : vide
    // ≡ absent, espaces ignorés) ; un brouillon valide ses notes comme le POST.
    if (updateData.notes !== undefined && existing.statut === 'brouillon') {
      const { notesFactureSchema } = await import('@/lib/validations/facture')
      const parsedNotes = notesFactureSchema.safeParse(updateData.notes)
      if (!parsedNotes.success) {
        return NextResponse.json(
          { error: parsedNotes.error.issues[0]?.message ?? 'Notes invalides', champ: 'notes' },
          { status: 400 }
        )
      }
    }
    if (
      updateData.notes !== undefined &&
      existing.statut !== 'brouillon' &&
      noteLibreDeFacture({ notes: typeof updateData.notes === 'string' ? updateData.notes : null, objet: existing.objet ?? null }) !==
        noteLibreDeFacture({ notes: existing.notes ?? null, objet: existing.objet ?? null })
    ) {
      return NextResponse.json(
        {
          error: "Notes non modifiables : elles figurent sur la facture émise. Émettez un avoir puis une nouvelle facture pour les corriger.",
          champ: 'notes',
        },
        { status: 409 }
      )
    }

    if (updateData.modePaiement !== undefined && updateData.modePaiement !== null && (typeof updateData.modePaiement !== 'string' || updateData.modePaiement.length > 50)) {
      return NextResponse.json({ error: 'Mode de paiement invalide', champ: 'modePaiement' }, { status: 400 })
    }
    // Un brouillon prend le jour de son émission : son échéance doit pouvoir suivre.
    let dateEcheance: Date | null | undefined
    if (updateData.dateEcheance !== undefined) {
      if (existing.statut !== 'brouillon') {
        return NextResponse.json({ error: 'L’échéance figure sur la facture émise : elle ne change plus.', champ: 'dateEcheance' }, { status: 409 })
      }
      dateEcheance = updateData.dateEcheance ? new Date(updateData.dateEcheance) : null
      if (dateEcheance && !Number.isFinite(dateEcheance.getTime())) {
        return NextResponse.json({ error: 'Échéance invalide', champ: 'dateEcheance' }, { status: 400 })
      }
    }

    const facture = await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, session.user.id)
      await tx.$queryRaw`SELECT id FROM factures WHERE id = ${existing.id} AND user_id = ${session.user.id} FOR UPDATE`
      const courante = await tx.facture.findFirstOrThrow({ where: { id: existing.id, userId: session.user.id }, include: { lignes: true, client: true } })
      if (courante.statut !== existing.statut) {
        if (courante.statut === updateData.statut) return courante
        throw new ErreurCommerciale('Cette facture a changé. Actualisez la liste.')
      }
      if (updateData.statut === 'annulee') {
        await verifierAnnulationFacture(tx, session.user.id, courante)
        await libererDocumentsFactures(tx, session.user.id, courante.id)
      }
      if (updateData.statut === 'payee' || updateData.statut === 'emise') {
        const suivi = await suiviReglementParCle(tx, session.user.id, cleFacture(courante.id))
        if (suivi) {
          const du = Math.max(0, enCentimes(courante.totalTTC) - enCentimes(await montantAvoirsEmis(tx, session.user.id, courante.id)))
          if ((updateData.statut === 'payee') !== (suivi.regle >= du)) throw new ErreurCommerciale('Cette facture a un journal de règlements. Ajoutez ou corrigez ses versements depuis Règlements.')
        }
      }
      const data: Prisma.FactureUncheckedUpdateInput = { ...(mentions as Prisma.FactureUncheckedUpdateInput) }
      if (updateData.statut !== undefined) {
        data.statut = updateData.statut
        if (updateData.statut === 'payee') data.datePaiement = new Date()
        // Retour payée → émise : le paiement pointé était une erreur
        if (existing.statut === 'payee' && updateData.statut === 'emise') data.datePaiement = null
      }
      if (updateData.modePaiement !== undefined) {
        await verifierModeDesVersements(tx, session.user.id, courante, updateData.modePaiement)
        data.modePaiement = updateData.modePaiement
      }
      if (dateEcheance !== undefined) data.dateEcheance = dateEcheance
      // Notes : écrites sur un brouillon seulement (émise : refusées plus haut si
      // le texte imprimé change, inutiles sinon).
      if (updateData.notes !== undefined && existing.statut === 'brouillon') data.notes = updateData.notes

      if (isEmission) {
        const dateEmission = new Date()
        // Avant tout numéro définitif : émise ainsi, elle ne s'exporterait plus.
        const refusDates = refusEcheance({ type: courante.type, statut: updateData.statut, date: dateEmission, dateEcheance: dateEcheance !== undefined ? dateEcheance : courante.dateEcheance })
        if (refusDates) throw new ErreurCommerciale(`${refusDates} Indiquez la nouvelle échéance en émettant ce brouillon.`, 400)
        if (courante.type === 'avoir' && courante.factureOrigineId) {
          const lignes = await lignesAvoirControlees(tx, session.user.id, { id: courante.id, factureOrigineId: courante.factureOrigineId, date: dateEmission, lignes: courante.lignes })
          for (const l of lignes) await tx.ligneFacture.update({ where: { id: l.id }, data: { prixUnitaire: l.prixUnitaire, montantHT: l.montantHT, montantTVA: l.montantTVA, montantTTC: l.montantTTC } })
          const { totauxParTaux } = await import('@/lib/facture-utils')
          Object.assign(data, totauxDesLignes(lignes), { totauxParTauxTva: totauxParTaux(lignes) })
        }
        // Import dynamique pour rester compatible avec les autres branches PATCH
        const { reserverProchainNumeroForEmission, snapshotEmetteurPiece } = await import('@/lib/facture-utils')
        // Instantanés de l'émetteur et de l'acheteur pris AVANT de réserver un
        // numéro : une fiscalité changée depuis le brouillon arrête l'émission
        // (COM-01, revue Codex du 2026-11-12), lignes, totaux et mentions ayant
        // été calculés pour l'ancienne.
        // Un avoir garde l'instantané (devise comprise) de sa facture d'origine.
        const emetteur = await snapshotEmetteurPiece(tx, session.user.id, courante)
        // L'identité complète de l'acheteur est figée au même moment que celle
        // de l'émetteur (BX03) : fiche lue à l'émission, ou instantané de la
        // facture d'origine pour un avoir. Son exonération est celle de la
        // création directe (`acheteurPiece`) : un avoir suit la TVA de son
        // origine, jamais l'exonération actuelle de la fiche.
        const { acheteurPiece } = await import('@/lib/comptabilite/acheteur-piece')
        const acheteur = await acheteurPiece(tx, session.user.id, courante)
        const refusFiscal = refusFiscaliteChangee(courante, emetteur, acheteur.exonere)
        if (refusFiscal) throw new ErreurCommerciale(refusFiscal)
        await verrouillerStocksDesLignes(tx, session.user.id, courante.lignes)
        if (courante.type === 'facture') {
          // Un lot déclassé depuis le brouillon ne se facture pas sous son ancienne
          // mention (revue du 2026-12-31, DOC) ; « Modifier » relit le statut du lot.
          const ecartsBio = await lireEcartsStatutBio(tx, session.user.id, courante.lignes)
          if (ecartsBio.length) throw new ErreurCommerciale(`Le statut bio d’un lot a changé depuis ce brouillon (${phraseEcartsStatutBio(ecartsBio)}). Ouvrez-le avec « Modifier » et enregistrez-le : il reprendra le statut du lot. Émettez-le ensuite.`)
          await exigerStockALaDate(tx, session.user.id, courante.lignes, courante.dateLivraison ?? dateEmission)
        }
        const exercice = dateEmission.getFullYear()
        const typeSeq = existing.type === 'avoir' ? 'AVOIR' : 'FACTURE'
        const { numero } = await reserverProchainNumeroForEmission(tx, session.user.id, exercice, typeSeq)
        data.numero = numero
        if (courante.type === 'facture') await controlerMisDeCote(tx, session.user.id, courante.lignes, { confirme: updateData.confirmerMisDeCote === true })
        if (courante.type === 'facture') await sortirStockCommercial(tx, session.user.id, courante.lignes, { factureId: courante.id, numero, date: courante.dateLivraison ?? dateEmission, confirmerLaitEcarte: updateData.confirmerLaitEcarte === true, confirmerStockPromis: updateData.confirmerStockPromis === true })
        data.date = dateEmission
        // Le compte et l'atelier de chaque ligne se figent à l'émission, comme à la création directe.
        const classements = await classementsAGarder(tx, session.user.id, courante.lignes)
        for (const [i, ligne] of courante.lignes.entries()) {
          const garde = classements[i]
          if (garde) await tx.ligneFacture.update({ where: { id: ligne.id }, data: garde })
        }
        // La garde partagée a validé l'émission (ou repris l'origine de l'avoir).
        data.emetteurSnapshot = emetteur as unknown as Prisma.InputJsonValue
        Object.assign(data, acheteur.instantane, { clientId: acheteur.clientId, acheteurFigeLe: acheteur.fige ? dateEmission : null })
      }

      // TICKET cmsogchrf — le pointage « payée » se propage aux ventes sources
      // liées (relation factureId), sinon la vente reste affichée impayée dans
      // Transactions alors que sa facture est soldée. La sync inverse
      // vente→facture existe déjà (api/elevage/ventes). Parmi les sources
      // liables à une facture, seul VenteProduit porte un champ `paye`
      // (RecolteArbre/ProductionBois n'ont qu'un statut, sans notion de
      // règlement) ; VenteProduit n'a pas de datePaiement.
      if (updateData.statut === 'payee' || updateData.statut === 'emise') {
        await tx.venteProduit.updateMany({
          where: { factureId: existing.id, userId: session.user.id },
          data: { paye: updateData.statut === 'payee' },
        })
      }

      const modifiee = await tx.facture.update({
        where: { id: parseInt(id) },
        data,
        include: { lignes: true, client: true },
      })
      if (courante.type === 'avoir' && courante.factureOrigineId && (isEmission || updateData.statut === 'annulee'))
        await projeterFactureCorrigee(tx, session.user.id, courante.factureOrigineId)
      return modifiee
    })

    invalidateKpi(session.user.id)
    return NextResponse.json({ data: facture })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    const refusFromage = corpsRefusFromage(error) ?? corpsRefusStockPromis(error)
    if (refusFromage) return NextResponse.json(refusFromage.corps, { status: refusFromage.status })
    const refusElevage = refusStockElevage(error)
    if (refusElevage) return refusElevage
    if (error instanceof ErreurCommerciale) return NextResponse.json({ error: error.message, ...(error instanceof ErreurStockMisDeCote && { code: error.code }) }, { status: error.status })
    console.error('PATCH /api/comptabilite/factures error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la modification', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

export async function DELETE(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const id = new URL(request.url).searchParams.get('id')
    if (!id) return NextResponse.json({ error: 'ID requis' }, { status: 400 })
    const userId = session.user.id
    const action = await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, session.user.id)
      // Même verrou que l'émission et les avoirs : relire le statut après
      // attente évite de supprimer un brouillon devenu une facture émise.
      await tx.$queryRaw`SELECT id FROM factures WHERE id = ${parseInt(id)} AND user_id = ${userId} FOR UPDATE`
      const existing = await tx.facture.findFirst({ where: { id: parseInt(id), userId } })
      if (!existing) throw new ErreurCommerciale('Facture non trouvée', 404)
      if (existing.statut === 'brouillon') {
        await tx.facture.delete({ where: { id: existing.id, userId } })
        return 'deleted'
      }
      if (existing.statut === 'annulee') return 'cancelled'
      await verifierAnnulationFacture(tx, userId, existing)
      await libererDocumentsFactures(tx, userId, existing.id)
      await tx.facture.update({ where: { id: existing.id, userId }, data: { statut: 'annulee' } })
      if (existing.type === 'avoir' && existing.factureOrigineId) await projeterFactureCorrigee(tx, userId, existing.factureOrigineId)
      return 'cancelled'
    })
    invalidateKpi(userId)
    return NextResponse.json({ success: true, action })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    if (error instanceof ErreurCommerciale) return NextResponse.json({ error: error.message, ...(error instanceof ErreurStockMisDeCote && { code: error.code }) }, { status: error.status })
    console.error('DELETE /api/comptabilite/factures error:', error)
    return NextResponse.json({ error: 'Erreur lors de l’annulation', details: 'Erreur interne du serveur' }, { status: 500 })
  }
}
