import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import prisma from '@/lib/prisma'
import { requireAuthApi } from '@/lib/auth-utils'
import { pieceDuDossier } from '@/lib/comptabilite/cle-reglement'
import { entierCentimes, ErreurReglement } from '@/lib/comptabilite/monnaie'
import { contientLitteral } from '@/lib/recherche/like'
import { idsSansAccent } from '@/lib/recherche/sans-accent.server'

const rechercheSchema = z.object({
  operationId: z.string().min(1).max(100),
  type: z.enum(['reglements', 'virements']),
  partie: z.enum(['principal', 'frais']).default('principal'),
  q: z.string().trim().max(100).default(''),
  curseur: z.string().min(1).max(100).optional(),
})

/** Recherche paginée dans la devise et le sens du mouvement à rapprocher. */
export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const recherche = rechercheSchema.safeParse(Object.fromEntries(request.nextUrl.searchParams))
  if (!recherche.success)
    return NextResponse.json({ error: 'Recherche invalide.' }, { status: 400 })
  const { operationId, type, partie, q, curseur } = recherche.data,
    userId = session.user.id
  try {
    const op = await prisma.operationBancaire.findFirst({
      where: { id: operationId, userId },
      include: { compte: true, reglements: { where: { userId, annuleLe: null } } },
    })
    if (!op) throw new ErreurReglement('Opération introuvable.', 404)
    const budgetSigne = entierCentimes(
      partie === 'frais' ? -op.fraisCentimes : op.brutCentimes,
    )
    const utilise = op.reglements
      .filter((r) => r.partieBancaire === partie)
      .reduce((n, r) => n + Math.abs(entierCentimes(r.montantCentimes)), 0)
    const budget = Math.max(0, Math.abs(budgetSigne) - utilise)
    const page = {
      take: 51,
      orderBy: [{ date: 'desc' as const }, { id: 'desc' as const }],
      ...(curseur ? { cursor: { id: curseur, userId }, skip: 1 } : {}),
    }
    // Un relevé bancaire s'écrit en capitales, sans accent (même cause que FB-8V5XOQ).
    const trouves = await idsSansAccent(userId, q ?? '', ['reglement', 'dossier', 'operation'])
    if (type === 'reglements') {
      if (!budget) return NextResponse.json({ data: [], curseurSuivant: null })
      const positif = { gt: BigInt(0), lte: BigInt(budget) },
        negatif = { lt: BigInt(0), gte: -BigInt(budget) }
      const lignes = await prisma.reglement.findMany({
        where: {
          userId,
          annuleLe: null,
          operationBancaireId: null,
          // Les espèces restent en caisse (`rapprocherOperation`).
          modeReglement: { not: 'Espèces' },
          dossier: { devise: op.compte.devise },
          OR: [
            {
              dossier: { sens: 'encaissement' },
              montantCentimes: budgetSigne > 0 ? positif : negatif,
            },
            {
              dossier: { sens: 'decaissement' },
              montantCentimes: budgetSigne > 0 ? negatif : positif,
            },
          ],
          ...(q
            ? {
                AND: [
                  {
                    OR: [
                      { reference: contientLitteral(q) },
                      { notes: contientLitteral(q) },
                      { id: { in: trouves.reglement } },
                      { dossierId: { in: trouves.dossier } },
                      {
                        dossier: {
                          OR: [
                            { libelle: contientLitteral(q) },
                            { referencePiece: contientLitteral(q) },
                            // Une pièce lue « VM-12 » a pu être enregistrée « V-12 » (`pieceDuDossier`).
                            { referencePiece: contientLitteral(q.replace(/^([vd])m-/i, '$1-')) },
                            { tiers: contientLitteral(q) },
                          ],
                        },
                      },
                    ],
                  },
                ],
              }
            : {}),
        },
        ...page,
        include: {
          dossier: {
            select: { libelle: true, sens: true, devise: true, referencePiece: true, cibles: { where: { userId }, select: { cle: true, type: true, reference: true } } },
          },
        },
      })
      return NextResponse.json(
        {
          data: lignes
            .slice(0, 50)
            .map((r) => ({
              id: r.id,
              montant: entierCentimes(r.montantCentimes) / 100,
              date: r.date,
              libelle: r.dossier.libelle,
              sens: r.dossier.sens,
              devise: r.dossier.devise,
              reference: r.reference,
              piece: pieceDuDossier(r.dossier),
            })),
          curseurSuivant: lignes.length > 50 ? lignes[49].id : null,
        },
        { headers: { 'Cache-Control': 'private, no-store' } },
      )
    }
    const lignes = await prisma.operationBancaire.findMany({
      where: {
        userId,
        compteId: { not: op.compteId },
        compte: {
          devise: op.compte.devise,
          archive: false,
          OR: [{ connexionStripeId: null }, { connexionStripe: { modeTest: false } }],
        },
        brutCentimes: -op.brutCentimes,
        statut: { in: ['comptabilisee', 'ignoree'] },
        famille: { not: 'especes' },
        aVerifier: false,
        virementsSortants: { none: {} },
        virementsEntrants: { none: {} },
        reglements: { none: { annuleLe: null, partieBancaire: 'principal' } },
        ...(q
          ? {
              OR: [
                { libelle: contientLitteral(q) },
                { referenceExterne: contientLitteral(q) },
                { compte: { nom: contientLitteral(q) } },
                { id: { in: trouves.operation } },
              ],
            }
          : {}),
      },
      ...page,
      include: { compte: { select: { nom: true, devise: true } } },
    })
    return NextResponse.json(
      {
        data: lignes
          .slice(0, 50)
          .map((o) => ({
            id: o.id,
            compteId: o.compteId,
            compteNom: o.compte.nom,
            devise: o.compte.devise,
            date: o.date,
            libelle: o.libelle,
            montant: entierCentimes(o.brutCentimes) / 100,
          })),
        curseurSuivant: lignes.length > 50 ? lignes[49].id : null,
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
    )
  } catch (e) {
    // Nom seul : ne jamais imprimer un libellé ou une recherche bancaire.
    if (!(e instanceof ErreurReglement)) console.error('GET /api/comptabilite/banque/candidats error:', e instanceof Error ? e.name : 'inconnue')
    return NextResponse.json(
      { error: e instanceof ErreurReglement ? e.message : 'Recherche indisponible.' },
      { status: e instanceof ErreurReglement ? e.status : 500 },
    )
  }
}
