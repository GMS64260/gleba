import { verrouillerReglements } from '@/lib/comptabilite/verrou-reglements'
/**
 * API Ventes Manuelles
 * GET/POST/PATCH/DELETE /api/comptabilite/ventes-manuelles
 */

import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { refuserSiBienLie, suivreVenteDuBien } from '@/lib/comptabilite/immobilisations.server'
import { enrichirMiroirsReglements } from '@/lib/comptabilite/projection-reglements'
import { deviseCouranteExploitation } from '@/lib/comptabilite/devise-reglement'
import { monnaieVente, SELECT_CONTEXTE_FISCAL_VENTE } from '@/lib/comptabilite/devise-vente'
import { avecDeviseVersee } from '@/lib/comptabilite/devise-ecritures'
import { lignesAuCentime } from '@/lib/comptabilite/arrondi'
import { sommerParDevise, totalSiUneDevise } from '@/lib/comptabilite/totaux-devise'
import { cleMiroirReglement } from '@/lib/comptabilite/cle-reglement'
import { detacherVersementsAnnules, refusSansJustification, suiviReglementActif } from '@/lib/comptabilite/suivi-reglement-source'
import { ErreurReglement } from '@/lib/comptabilite/monnaie'
import { Prisma } from '@prisma/client'
import { schemaCreationVenteManuelle, refusTotal, updateVenteManuelleSchema } from '@/lib/validations/vente-manuelle'
import { invalidateKpi } from '@/lib/kpi'
import { accorderCredit, REFUS_PAYEE_A_CREDIT } from '@/lib/comptabilite/encaissement-vente'
import { refusPaiementFutur } from '@/lib/comptabilite/paiement-futur'
import { ventilationRetenue } from '@/lib/comptabilite/ventilation-ttc'
import { ventilationSousVerrou } from '@/lib/comptabilite/ventilation-sous-verrou'
import { champsEnvoyes, refusModificationDerivee } from '@/lib/comptabilite/ecriture-derivee'
import { enregistrerReglementVente, ReglementVenteError } from '@/lib/comptabilite/reglement-vente'
import {
  ClientIntrouvableError,
  ensureClientForUser,
  exigerClientDuCompte,
} from '@/lib/comptabilite/ensure-client'
import { bornesPeriode } from '@/lib/api/dates-filtre'
import { arrondiDevise } from '@/lib/comptabilite/arrondi'
import { deviseDeLaVente } from '@/lib/comptabilite/montant-exigible'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'
import { CODE_FICHE_CHANGEE, etatVuPerime, messageFicheChangee } from '@/lib/api/etat-vu'
import { vueEcritureManuelle } from '@/lib/comptabilite/vue-ecriture-manuelle'

/** L'écriture n'est plus celle que la liste montrait quand la suppression a été demandée. */
class EcritureChangee extends Error {}
const ECRITURE_CHANGEE = 'Cette vente a été modifiée ailleurs depuis son ouverture : rien n’a été enregistré. Relisez-la avant de la corriger.'

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)
    const categorie = searchParams.get('categorie')
    const dateDebut = searchParams.get('dateDebut')
    const dateFin = searchParams.get('dateFin')
    const paye = searchParams.get('paye')
    const limit = parseInt(searchParams.get('limit') || '100')

    const userId = session.user.id

    const where: Prisma.VenteManuelleWhereInput = { userId }

    if (categorie) where.categorie = categorie
    if (paye !== null && paye !== '') where.paye = paye === 'true'
    if (dateDebut || dateFin) where.date = bornesPeriode(dateDebut, dateFin)

    const [ventes, ventesStats, exploitation] = await Promise.all([
      prisma.venteManuelle.findMany({
        where,
        orderBy: { date: 'desc' },
        take: limit,
      }),
      prisma.venteManuelle.findMany({
        where,
        select: { id: true, auto: true, sourceType: true, sourceId: true, sourceRef: true, montant: true, ...SELECT_CONTEXTE_FISCAL_VENTE },
      }),
      prisma.exploitation.findUnique({ where: { userId }, select: { devise: true, territoire: true } }),
    ])
    // Devise figée de chaque vente, lue par Impayées (QA180 / ADV181).
    const deviseCourante = deviseCouranteExploitation(exploitation)
    const lignes = (await enrichirMiroirsReglements(userId, 'vente', await avecDeviseVersee(userId, lignesAuCentime(ventes, 'montant'), deviseCourante)))
      .map((v) => ({ ...v, monnaie: monnaieVente(v, deviseCourante) }))
    // Même devise que les lignes, sur tout le filtre indépendamment de limit.
    const totalParDevise = sommerParDevise(
      await avecDeviseVersee(userId, lignesAuCentime(ventesStats, 'montant'), deviseCourante), v => monnaieVente(v, deviseCourante), v => v.montant, deviseCourante,
    )

    return NextResponse.json({
      data: lignes,
      stats: {
        total: totalSiUneDevise(totalParDevise),
        totalParDevise,
        count: ventesStats.length,
      },
    })
  } catch (error) {
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('GET /api/comptabilite/ventes-manuelles error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

// La vente gardée sous sa clé peut avoir été supprimée depuis : le réessai le dit, sans la refaire.
export const POST = creationRejouable(creer, {
  encoreLa: async (corps, userId) => {
    const id = corps && typeof corps === 'object' && !Array.isArray(corps) ? corps.id : null
    return typeof id !== 'number' || (await prisma.venteManuelle.count({ where: { id, userId } })) > 0
  },
})

async function creer(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const body = await request.json()
    const devise = await deviseDeLaVente(session.user.id)
    const parsed = schemaCreationVenteManuelle(devise).safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: refusTotal(body?.quantite, body?.prixUnitaire, Number(body?.montant), devise) ?? 'Données invalides', details: parsed.error.flatten() },
        { status: 400 }
      )
    }

    const userId = session.user.id
    const { montant, tauxTVA, ...rest } = parsed.data
    const futur = refusPaiementFutur('vente', rest.paye, rest.date)
    if (futur) return NextResponse.json({ error: futur, champ: 'paye' }, { status: 400 })

    // COM-02 (revue Codex du 2026-11-12) : TTC et taux font foi, HT + TVA = TTC
    // au centime ; une ventilation fournie a déjà été contrôlée par le schéma.
    const { montantHT, montantTVA } = ventilationRetenue(montant, tauxTVA, rest.montantHT, rest.montantTVA)

    // QA Camille 2026-05-15 — Bug #3 : la création était un simple
    // `create` sans transaction, donc une vente avec clientId pointant
    // vers un client inexistant pouvait être persistée et casser la
    // cohérence (ventes liées orphelines). On enveloppe désormais
    // dans une `$transaction` qui valide le clientId au préalable —
    // rollback automatique si le client n'existe pas / n'appartient
    // pas au tenant.
    const vente = await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, session.user.id)
      if (rest.clientId) {
        await exigerClientDuCompte(userId, rest.clientId, tx)
      }
      // QA 2026-05-15 — Bug #6 : auto-création du client si on a juste
      // un clientNom (typiquement saisie rapide marché/AMAP). Le find-
      // or-create est idempotent, donc pas de doublon si le client
      // existait déjà.
      let resolvedClientId: number | null = rest.clientId ?? null
      if (!resolvedClientId && rest.clientNom) {
        resolvedClientId = await ensureClientForUser(
          userId,
          { nom: rest.clientNom },
          tx
        )
      }
      return tx.venteManuelle.create({
        data: {
          userId,
          date: rest.date ?? new Date(),
          categorie: rest.categorie,
          description: rest.description,
          quantite: rest.quantite ?? null,
          unite: rest.unite ?? null,
          prixUnitaire: rest.prixUnitaire ?? null,
          tauxTVA,
          montantHT,
          montantTVA,
          montant,
          clientId: resolvedClientId,
          clientNom: rest.clientNom ?? null,
          module: rest.module ?? null,
          paye: rest.paye,
          notes: rest.notes ?? null,
          journal: rest.journal ?? 'VE',
          modeReglement: rest.modeReglement ?? null,
          numeroPiece: rest.numeroPiece ?? null,
          pjUrl: rest.pjUrl || null,
          tvaInferee: false,
        },
      })
    })

    invalidateKpi(userId)
    return NextResponse.json(vente, { status: 201 })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    // QA 2026-05-15 — Bug #3 : client introuvable = 400 explicite, qui nomme
    // le champ (même refus qu'au PATCH).
    if (error instanceof ClientIntrouvableError) {
      return NextResponse.json({ error: error.message, champ: error.champ }, { status: 400 })
    }
    console.error('POST /api/comptabilite/ventes-manuelles error:', error)
    const msg = error instanceof Error ? error.message : ''
    if (msg.includes('introuvable')) {
      return NextResponse.json({ error: msg }, { status: 400 })
    }
    return NextResponse.json(
      { error: 'Erreur lors de la création', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

/**
 * Quantité, unité et prix unitaire suivent le total (revue du 2026-12-27) : le
 * total changeait seul et 10 kg à 10,55 € faisaient 220 €. Un prix unitaire
 * envoyé doit donner le total ; sans lui, il se déduit du nouveau total.
 */
function mesureSousVerrou(
  courante: { quantite: number | null; prixUnitaire: number | null; montant: number },
  envoyes: ReadonlySet<string>,
  demande: { quantite?: number | null; unite?: string | null; prixUnitaire?: number | null; montant?: number },
  devise: string | null,
) {
  const quantite = envoyes.has('quantite') ? demande.quantite ?? null : courante.quantite
  let prixUnitaire = envoyes.has('prixUnitaire') ? demande.prixUnitaire ?? null : courante.prixUnitaire
  const montant = envoyes.has('montant') ? demande.montant! : courante.montant
  if (['quantite', 'prixUnitaire', 'montant'].some((c) => envoyes.has(c)) && quantite && prixUnitaire != null && arrondiDevise(quantite * prixUnitaire, devise) !== arrondiDevise(montant, devise)) {
    if (envoyes.has('prixUnitaire')) {
      const refus = refusTotal(quantite, prixUnitaire, montant, devise)
      if (refus) throw new ErreurReglement(refus, 400)
    } else prixUnitaire = montant / quantite
  }
  return {
    ...(envoyes.has('quantite') ? { quantite } : {}),
    ...(envoyes.has('unite') ? { unite: demande.unite ?? null } : {}),
    ...(prixUnitaire !== courante.prixUnitaire ? { prixUnitaire } : {}),
  }
}

export async function PATCH(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const body = await request.json()
    const parsed = updateVenteManuelleSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Données invalides', details: parsed.error.flatten() },
        { status: 400 }
      )
    }

    const { id, ...updates } = parsed.data
    // `.partial()` conserve les `.default()` du schéma de création : la sortie
    // de zod contient toujours tauxTVA, paye et journal. Seules les clés du
    // corps brut disent ce que l'appelant a réellement demandé.
    const envoyes = champsEnvoyes(body)

    const existing = await prisma.venteManuelle.findFirst({
      where: { id, userId: session.user.id },
    })

    if (!existing) {
      return NextResponse.json({ error: 'Vente non trouvée' }, { status: 404 })
    }

    // Avant toute écriture (client créé, bien suivi) ; comparée de nouveau sous le verrou plus bas.
    if (etatVuPerime(request, vueEcritureManuelle(existing))) return NextResponse.json({ error: ECRITURE_CHANGEE, code: CODE_FICHE_CHANGEE }, { status: 409 })

    // Une vente dérivée appartient à sa source (récolte, vente d'atelier,
    // commande boutique) : montant, date et périmètre ne se corrigent que là.
    // Le suivi du règlement reste ouvert — `markAsPaid` de l'écran des impayés
    // marque légitimement une vente dérivée comme payée.
    const refus = refusModificationDerivee(existing, envoyes, 'vente')
    if (refus) {
      return NextResponse.json(refus, { status: 400 })
    }

    // Jugé si le paiement ou le jour change : une ancienne écriture déjà ainsi reste corrigeable ailleurs.
    if ((envoyes.has('paye') && updates.paye !== undefined) || updates.date !== undefined) {
      const futur = refusPaiementFutur('vente', envoyes.has('paye') && updates.paye !== undefined ? updates.paye : existing.paye, updates.date ?? existing.date)
      if (futur) return NextResponse.json({ error: futur, champ: 'paye' }, { status: 400 })
    }

    if (updates.paye && updates.modeReglement === 'À crédit') {
      return NextResponse.json({ error: REFUS_PAYEE_A_CREDIT, champ: 'modeReglement' }, { status: 400 })
    }

    // Même contrôle d'appartenance qu'à la création : sans lui, le PATCH
    // rattachait la vente au client d'un autre compte (audit 2026-10-08).
    if (updates.clientId != null) {
      try {
        await exigerClientDuCompte(session.user.id, updates.clientId)
      } catch (e) {
        if (e instanceof ClientIntrouvableError) {
          return NextResponse.json({ error: e.message, champ: e.champ }, { status: 400 })
        }
        throw e
      }
    }

    // Montant et taux sont relus pour recalculer HT/TVA : des nombres, pas des
    // opérations Prisma (`increment`…).
    const updateData: Prisma.VenteManuelleUncheckedUpdateInput & {
      montant?: number
      tauxTVA?: number | null
    } = {}
    if (envoyes.has('paye') && updates.paye !== undefined) updateData.paye = updates.paye
    // Ticket cmsx5xjhn (QA 2026-08-17) — la modale « Corriger l'écriture »
    // envoyait date et catégorie, que ce PATCH ignorait purement et
    // simplement : l'utilisateur voyait « Enregistré » et rien ne changeait.
    // `module` n'était nulle part alors que le schéma l'accepte, et c'est LUI
    // qui décide de la ventilation par module des rapports.
    if (updates.date !== undefined) updateData.date = updates.date
    if (updates.categorie !== undefined) updateData.categorie = updates.categorie
    if (updates.module !== undefined) updateData.module = updates.module
    if (updates.clientNom !== undefined) updateData.clientNom = updates.clientNom
    if (updates.clientId !== undefined) updateData.clientId = updates.clientId ?? null
    // Transactions n'envoie que le nom : la vente suit la fiche de ce client,
    // sinon elle restait comptée chez l'ancien (même règle qu'à la création).
    // Un nom effacé la détache.
    else if (updates.clientNom !== undefined && !updates.clientNom) updateData.clientId = null
    else if (updates.clientNom && updates.clientNom !== existing.clientNom) {
      updateData.clientId = await ensureClientForUser(session.user.id, { nom: updates.clientNom })
    }
    if (updates.notes !== undefined) updateData.notes = updates.notes
    if (updates.description !== undefined) updateData.description = updates.description
    const devise = monnaieVente(existing, await deviseDeLaVente(session.user.id))
    if (updates.montant !== undefined) updateData.montant = updates.montantHT == null && updates.montantTVA == null ? arrondiDevise(updates.montant, devise) : updates.montant
    if (envoyes.has('tauxTVA') && updates.tauxTVA !== undefined) {
      updateData.tauxTVA = updates.tauxTVA
      // Si on modifie le taux manuellement, on ne considère plus la TVA comme inférée.
      updateData.tvaInferee = false
    }
    if (envoyes.has('journal') && updates.journal !== undefined) updateData.journal = updates.journal
    if (updates.modeReglement !== undefined) updateData.modeReglement = updates.modeReglement
    if (updates.numeroPiece !== undefined) updateData.numeroPiece = updates.numeroPiece
    if (updates.pjUrl !== undefined) updateData.pjUrl = updates.pjUrl || null

    await suivreVenteDuBien(prisma, session.user.id, existing.id, updates.date)

    // COM-03 (revue Codex du 2026-11-12) : HT et TVA se recalculent sur
    // l'écriture relue sous le verrou, pas sur la lecture d'avant : deux
    // corrections concurrentes du montant et du taux laissaient sinon une
    // ventilation fausse. Ventilation fournie contrôlée au même endroit (COM-02).
    const vente = await enregistrerReglementVente(session.user.id, existing, (courante) => {
      // Pointée « Payée » sur 18 € affichés, l'écriture portée à 26 € entre-temps était soldée pour 26 € (fiche du
      // 2027-01-01) : la correction vaut pour l'écriture que l'écran montrait. Sans empreinte, comme avant.
      if (etatVuPerime(request, vueEcritureManuelle(courante))) throw new EcritureChangee(ECRITURE_CHANGEE)
      return accorderCredit({
        ...updateData,
        ...mesureSousVerrou(courante, envoyes, updates, devise),
        ...ventilationSousVerrou(courante, envoyes, updateData, updates, 5.5),
      }, courante)
    })

    invalidateKpi(session.user.id)
    return NextResponse.json({ data: vente })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    if (error instanceof EcritureChangee) return NextResponse.json({ error: error.message, code: CODE_FICHE_CHANGEE }, { status: 409 })
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    if (error instanceof ReglementVenteError) {
      return NextResponse.json({ error: error.message, champ: 'paye' }, { status: 409 })
    }
    console.error('PATCH /api/comptabilite/ventes-manuelles error:', error)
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
    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')

    if (!id) {
      return NextResponse.json({ error: 'ID requis' }, { status: 400 })
    }

    const existing = await prisma.venteManuelle.findFirst({
      where: { id: parseInt(id), userId: session.user.id },
    })

    if (!existing) {
      return NextResponse.json({ error: 'Vente non trouvée' }, { status: 404 })
    }

    if (existing.auto) {
      return NextResponse.json(
        { error: 'Cette vente est générée automatiquement. Modifiez ou supprimez la source (récolte, vente produit, abattage) pour la supprimer.' },
        { status: 400 }
      )
    }

    await prisma.$transaction(async (db) => {
      await verrouillerReglements(db, session.user.id)
      await db.$queryRaw`SELECT id FROM ventes_manuelles WHERE id = ${existing.id} AND user_id = ${session.user.id} FOR UPDATE`
      // La réponse vaut pour l'écriture que la liste montrait : corrigée depuis sur un autre poste,
      // elle n'est pas emportée (fiche du 2026-12-31). Relue sous le verrou ; sans empreinte, comme avant.
      const actuelle = await db.venteManuelle.findFirst({ where: { id: existing.id, userId: session.user.id } })
      if (!actuelle) throw new ErreurReglement('Cette écriture a déjà été supprimée.', 404)
      if (etatVuPerime(request, vueEcritureManuelle(actuelle))) throw new EcritureChangee(messageFicheChangee('Cette vente'))
      // Un dossier dont tous les versements sont annulés ne bloque plus la suppression.
      const suivi = await suiviReglementActif(db, session.user.id, cleMiroirReglement('vente', existing))
      if (suivi) throw new ErreurReglement('Régularisez les règlements avant de supprimer cette pièce.')
      // Annulés une autre année, ils ne restent pas seuls au journal.
      const garde = await detacherVersementsAnnules(db, session.user.id, cleMiroirReglement('vente', existing))
      if (garde) throw new ErreurReglement(refusSansJustification('cette vente', garde))
      await refuserSiBienLie(db, session.user.id, { venteId: existing.id })
      await db.venteManuelle.delete({ where: { id: existing.id, userId: session.user.id } })
    })

    invalidateKpi(session.user.id)
    return NextResponse.json({ success: true })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    if (error instanceof EcritureChangee) return NextResponse.json({ error: error.message, code: CODE_FICHE_CHANGEE }, { status: 409 })
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('DELETE /api/comptabilite/ventes-manuelles error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la suppression', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}
