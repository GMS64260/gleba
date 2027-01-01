import { verrouillerReglements } from '@/lib/comptabilite/verrou-reglements'
/**
 * API Dépenses Manuelles
 * GET/POST/PATCH/DELETE /api/comptabilite/depenses-manuelles
 */

import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { refuserSiBienLie, suivreAchatDuBien } from '@/lib/comptabilite/immobilisations.server'
import { arrondiEuros, lignesAuCentime } from '@/lib/comptabilite/arrondi'
import { enrichirMiroirsReglements } from '@/lib/comptabilite/projection-reglements'
import { cleMiroirReglement } from '@/lib/comptabilite/cle-reglement'
import { verifierPointageDetaille, suiviReglementActif, detacherVersementsAnnules, refusSansJustification } from '@/lib/comptabilite/suivi-reglement-source'
import { ErreurReglement } from '@/lib/comptabilite/monnaie'
import { categoriesDepenseFiltrees } from '@/lib/comptabilite/plan-comptable-agricole'
import { Prisma } from '@prisma/client'
import { createDepenseManuelleSchema, updateDepenseManuelleSchema } from '@/lib/validations/depense-manuelle'
import { invalidateKpi } from '@/lib/kpi'
import { accorderCredit, REFUS_PAYEE_A_CREDIT } from '@/lib/comptabilite/encaissement-vente'
import { refusPaiementFutur } from '@/lib/comptabilite/paiement-futur'
import { ventilationRetenue } from '@/lib/comptabilite/ventilation-ttc'
import { ventilationSousVerrou } from '@/lib/comptabilite/ventilation-sous-verrou'
import { champsEnvoyes, refusModificationDerivee } from '@/lib/comptabilite/ecriture-derivee'
import { ensureFournisseurForUser } from '@/lib/comptabilite/ensure-fournisseur'
import { MESSAGE_FOURNISSEUR_INACCESSIBLE, fournisseurAccessible } from '@/lib/comptabilite/fournisseur-accessible'
import { bornesPeriode } from '@/lib/api/dates-filtre'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'
import { CODE_FICHE_CHANGEE, etatVuPerime, messageFicheChangee, etatVu } from '@/lib/api/etat-vu'
import { vueEcritureManuelle } from '@/lib/comptabilite/vue-ecriture-manuelle'

/** L'écriture n'est plus celle que la liste montrait quand la suppression a été demandée. */
class EcritureChangee extends Error {}
const ECRITURE_CHANGEE = 'Cette dépense a été modifiée ailleurs depuis son ouverture : rien n’a été enregistré. Relisez-la avant de la corriger.'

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

    const where: Prisma.DepenseManuelleWhereInput = { userId }

    if (categorie) where.categorie = { in: categoriesDepenseFiltrees(categorie) }
    if (paye !== null && paye !== '') where.paye = paye === 'true'
    if (dateDebut || dateFin) where.date = bornesPeriode(dateDebut, dateFin)

    const [depenses, toutes] = await Promise.all([
      prisma.depenseManuelle.findMany({
        where,
        orderBy: { date: 'desc' },
        take: limit,
      }),
      prisma.depenseManuelle.findMany({ where, select: { montant: true } }),
    ])

    return NextResponse.json({
      data: await enrichirMiroirsReglements(userId, 'depense', lignesAuCentime(depenses, 'montant')),
      stats: {
        // Chaque dépense au centime avant la somme, comme au FEC (FB-88N2JL).
        total: arrondiEuros(lignesAuCentime(toutes, 'montant').reduce((somme, d) => somme + d.montant, 0)),
        count: toutes.length,
      },
    })
  } catch (error) {
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('GET /api/comptabilite/depenses-manuelles error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

// La dépense gardée sous sa clé peut avoir été supprimée depuis : le réessai le dit, sans la refaire.
export const POST = creationRejouable(creer, {
  encoreLa: async (corps, userId) => {
    const id = corps && typeof corps === 'object' && !Array.isArray(corps) ? corps.id : null
    return typeof id !== 'number' || (await prisma.depenseManuelle.count({ where: { id, userId } })) > 0
  },
})

async function creer(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const body = await request.json()
    const parsed = createDepenseManuelleSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Données invalides', details: parsed.error.flatten() },
        { status: 400 }
      )
    }

    const userId = session.user.id
    const { montant, tauxTVA, ...rest } = parsed.data
    const futur = refusPaiementFutur('depense', rest.paye, rest.date)
    if (futur) return NextResponse.json({ error: futur, champ: 'paye' }, { status: 400 })

    // COM-02 (revue Codex du 2026-11-12) : TTC et taux font foi, HT + TVA = TTC
    // au centime ; une ventilation fournie a déjà été contrôlée par le schéma.
    const { montantHT, montantTVA } = ventilationRetenue(montant, tauxTVA, rest.montantHT, rest.montantTVA)

    // Fiche choisie : seulement une des siennes ou du catalogue partagé. Son nom
    // s'écrit sur la dépense, qui le garde si la fiche change ou disparaît.
    const fiche = rest.fournisseurId ? await fournisseurAccessible(userId, rest.fournisseurId) : null
    if (rest.fournisseurId && !fiche) return NextResponse.json({ error: MESSAGE_FOURNISSEUR_INACCESSIBLE }, { status: 400 })

    // QA 2026-05-15 — Bug #11 : un nom saisi seul (saisie rapide) rattache la
    // dépense à la fiche de ce nom, s'il y en a une.
    const depense = await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, session.user.id)
      let resolvedFournisseurId: string | null = fiche?.id ?? null
      if (!resolvedFournisseurId && rest.fournisseurNom) {
        resolvedFournisseurId = await ensureFournisseurForUser(
          userId,
          { nom: rest.fournisseurNom },
          tx
        )
      }
      return tx.depenseManuelle.create({
        data: {
          userId,
          date: rest.date ?? new Date(),
          categorie: rest.categorie,
          description: rest.description,
          tauxTVA,
          montantHT,
          montantTVA,
          montant,
          module: rest.module ?? null,
          fournisseurId: resolvedFournisseurId,
          fournisseurNom: rest.fournisseurNom ?? fiche?.nom ?? null,
          refFacture: rest.refFacture ?? null,
          paye: rest.paye,
          dateEcheance: rest.dateEcheance ?? null,
          notes: rest.notes ?? null,
          journal: rest.journal ?? 'AC',
          modeReglement: rest.modeReglement ?? null,
          numeroPiece: rest.numeroPiece ?? null,
          pjUrl: rest.pjUrl || null,
          tvaInferee: false,
        },
      })
    })

    invalidateKpi(userId)
    return NextResponse.json(depense, { status: 201 })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('POST /api/comptabilite/depenses-manuelles error:', error)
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
    const parsed = updateDepenseManuelleSchema.safeParse(body)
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

    const existing = await prisma.depenseManuelle.findFirst({
      where: { id, userId: session.user.id },
    })

    if (!existing) {
      return NextResponse.json({ error: 'Dépense non trouvée' }, { status: 404 })
    }

    // Avant toute écriture (fournisseur créé) ; comparée de nouveau sous le verrou plus bas.
    const partageLu = etatVu(request) === null ? null : await prisma.repartitionCharge.findFirst({ where: { userId: session.user.id, depenseId: id, remplaceeLe: null }, select: { id: true } })
    if (etatVuPerime(request, vueEcritureManuelle(existing, partageLu?.id ?? null))) return NextResponse.json({ error: ECRITURE_CHANGEE, code: CODE_FICHE_CHANGEE }, { status: 409 })

    // Une dépense dérivée appartient à sa source : son montant, sa date et son
    // périmètre ne se corrigent que là. Le suivi du règlement reste ouvert
    // (l'écran des impayés marque légitimement `paye` sur une ligne dérivée).
    const refus = refusModificationDerivee(existing, envoyes, 'depense')
    if (refus) {
      return NextResponse.json(refus, { status: 400 })
    }

    // Jugé si le paiement ou le jour change : une ancienne écriture déjà ainsi reste corrigeable ailleurs.
    if ((envoyes.has('paye') && updates.paye !== undefined) || updates.date !== undefined) {
      const futur = refusPaiementFutur('depense', envoyes.has('paye') && updates.paye !== undefined ? updates.paye : existing.paye, updates.date ?? existing.date)
      if (futur) return NextResponse.json({ error: futur, champ: 'paye' }, { status: 400 })
    }

    if (updates.paye && updates.modeReglement === 'À crédit') {
      return NextResponse.json({ error: REFUS_PAYEE_A_CREDIT, champ: 'modeReglement' }, { status: 400 })
    }

    // Montant et taux sont relus pour recalculer HT/TVA : des nombres, pas des
    // opérations Prisma (`increment`…).
    const updateData: Prisma.DepenseManuelleUncheckedUpdateInput & {
      montant?: number
      tauxTVA?: number | null
    } = {}
    if (envoyes.has('paye') && updates.paye !== undefined) updateData.paye = updates.paye
    if (updates.date !== undefined) updateData.date = updates.date
    if (updates.categorie !== undefined) updateData.categorie = updates.categorie
    // Ticket cmsx5xjhn — `module` était accepté par le schéma et jeté par le
    // handler : impossible de réimputer une charge, alors que ce champ décide
    // de la ventilation du compte de résultat.
    if (updates.module !== undefined) updateData.module = updates.module
    if (updates.description !== undefined) updateData.description = updates.description
    if (updates.montant !== undefined) updateData.montant = updates.montant
    if (envoyes.has('tauxTVA') && updates.tauxTVA !== undefined) {
      updateData.tauxTVA = updates.tauxTVA
      updateData.tvaInferee = false
    }
    if (updates.fournisseurNom !== undefined) updateData.fournisseurNom = updates.fournisseurNom
    if (updates.fournisseurId !== undefined) {
      if (updates.fournisseurId && updates.fournisseurId !== existing.fournisseurId) {
        const fiche = await fournisseurAccessible(session.user.id, updates.fournisseurId)
        if (!fiche) return NextResponse.json({ error: MESSAGE_FOURNISSEUR_INACCESSIBLE }, { status: 400 })
        if (updates.fournisseurNom === undefined) updateData.fournisseurNom = fiche.nom
      }
      updateData.fournisseurId = updates.fournisseurId
    }
    // Même règle que pour le client d'une vente : la dépense suit le nom corrigé.
    else if (updates.fournisseurNom !== undefined && !updates.fournisseurNom) updateData.fournisseurId = null
    else if (updates.fournisseurNom && updates.fournisseurNom !== existing.fournisseurNom) {
      updateData.fournisseurId = await ensureFournisseurForUser(session.user.id, { nom: updates.fournisseurNom })
    }
    if (updates.refFacture !== undefined) updateData.refFacture = updates.refFacture
    if (updates.dateEcheance !== undefined) updateData.dateEcheance = updates.dateEcheance ?? null
    if (updates.notes !== undefined) updateData.notes = updates.notes
    if (envoyes.has('journal') && updates.journal !== undefined) updateData.journal = updates.journal
    if (updates.modeReglement !== undefined) updateData.modeReglement = updates.modeReglement
    if (updates.numeroPiece !== undefined) updateData.numeroPiece = updates.numeroPiece
    if (updates.pjUrl !== undefined) updateData.pjUrl = updates.pjUrl || null

    const depense = await prisma.$transaction(async (db) => {
      await verrouillerReglements(db, session.user.id)
      await db.$queryRaw`SELECT id FROM depenses_manuelles WHERE id = ${id} AND user_id = ${session.user.id} FOR UPDATE`
      const courante = await db.depenseManuelle.findFirst({ where: { id, userId: session.user.id } })
      if (!courante) throw new ErreurReglement('Écriture introuvable. Actualisez les transactions.', 404)
      // Pointée « Payée » sur 18 € affichés, l'écriture portée à 26 € entre-temps était soldée pour 26 € (fiche du
      // 2027-01-01) : la correction vaut pour l'écriture que l'écran montrait. Sans empreinte, comme avant.
      const partage = etatVu(request) === null ? null : await db.repartitionCharge.findFirst({ where: { userId: session.user.id, depenseId: id, remplaceeLe: null }, select: { id: true } })
      if (etatVuPerime(request, vueEcritureManuelle(courante, partage?.id ?? null))) throw new EcritureChangee(ECRITURE_CHANGEE)
      await suivreAchatDuBien(db, session.user.id, id, { categorie: updates.categorie, date: updates.date })
      const retenu = accorderCredit(updateData, courante)
      const projection = await verifierPointageDetaille(db, session.user.id, cleMiroirReglement('depense', courante), updateData.montant ?? courante.montant, typeof retenu.paye === 'boolean' ? retenu.paye : undefined, { voulu: retenu.modeReglement as string | null | undefined, actuel: courante.modeReglement })
      // Ramenée à zéro, la pièce ne justifie plus ses versements annulés une autre année, comme supprimée.
      if (courante.montant > 0 && (updateData.montant ?? courante.montant) <= 0) {
        const garde = await detacherVersementsAnnules(db, session.user.id, cleMiroirReglement('depense', courante))
        if (garde) throw new ErreurReglement(refusSansJustification('cette dépense', garde))
      }
      // COM-03 (revue Codex du 2026-11-12) : HT et TVA se recalculent sur
      // l'écriture relue sous le verrou ; ventilation fournie contrôlée ici (COM-02).
      const ventilation = ventilationSousVerrou(courante, envoyes, updateData, updates, 20)
      if (updateData.montant !== undefined || updateData.tauxTVA !== undefined || updates.montantHT !== undefined) {
        const apres = { ...courante, ...(updateData.montant !== undefined && { montant: updateData.montant }), ...(updateData.tauxTVA != null && { tauxTVA: updateData.tauxTVA }), ...ventilation } as { date: Date; montant: number; montantHT: number | null; tauxTVA: number }
        await suivreAchatDuBien(db, session.user.id, id, {}, apres)
      }
      return db.depenseManuelle.update({ where: { id, userId: session.user.id }, data: { ...retenu, ...ventilation, ...projection } })
    })

    invalidateKpi(session.user.id)
    return NextResponse.json(depense)
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    if (error instanceof EcritureChangee) return NextResponse.json({ error: error.message, code: CODE_FICHE_CHANGEE }, { status: 409 })
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      return NextResponse.json({ error: 'Cette écriture a été régénérée ou supprimée. Rechargez les transactions avant de la corriger.' }, { status: 409 })
    }
    console.error('PATCH /api/comptabilite/depenses-manuelles error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la mise à jour', details: "Erreur interne du serveur" },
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

    const existing = await prisma.depenseManuelle.findFirst({
      where: { id: parseInt(id), userId: session.user.id },
    })

    if (!existing) {
      return NextResponse.json({ error: 'Dépense non trouvée' }, { status: 404 })
    }

    if (existing.auto) {
      return NextResponse.json(
        { error: 'Cette dépense est générée automatiquement. Modifiez ou supprimez la source (intervention) pour la supprimer.' },
        { status: 400 }
      )
    }

    await prisma.$transaction(async (db) => {
      await verrouillerReglements(db, session.user.id)
      await db.$queryRaw`SELECT id FROM depenses_manuelles WHERE id = ${existing.id} AND user_id = ${session.user.id} FOR UPDATE`
      // La réponse vaut pour l'écriture que la liste montrait : corrigée depuis sur un autre poste,
      // elle n'est pas emportée (fiche du 2026-12-31). Relue sous le verrou ; sans empreinte, comme avant.
      const actuelle = await db.depenseManuelle.findFirst({ where: { id: existing.id, userId: session.user.id } })
      if (!actuelle) throw new ErreurReglement('Cette écriture a déjà été supprimée.', 404)
      const partage = await db.repartitionCharge.findFirst({ where: { userId: session.user.id, depenseId: existing.id, remplaceeLe: null }, select: { id: true } })
      if (etatVuPerime(request, vueEcritureManuelle(actuelle, partage?.id ?? null))) throw new EcritureChangee(messageFicheChangee('Cette dépense'))
      // Un dossier dont tous les versements sont annulés ne bloque plus la suppression.
      const suivi = await suiviReglementActif(db, session.user.id, cleMiroirReglement('depense', existing))
      if (suivi) throw new ErreurReglement('Régularisez les règlements avant de supprimer cette pièce.')
      // Annulés une autre année, ils ne restent pas seuls au journal.
      const garde = await detacherVersementsAnnules(db, session.user.id, cleMiroirReglement('depense', existing))
      if (garde) throw new ErreurReglement(refusSansJustification('cette dépense', garde))
      await refuserSiBienLie(db, session.user.id, { depenseId: existing.id })
      await db.depenseManuelle.delete({ where: { id: existing.id, userId: session.user.id } })
    })

    invalidateKpi(session.user.id)
    return NextResponse.json({ success: true })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    if (error instanceof EcritureChangee) return NextResponse.json({ error: error.message, code: CODE_FICHE_CHANGEE }, { status: 409 })
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('DELETE /api/comptabilite/depenses-manuelles error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la suppression', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}
