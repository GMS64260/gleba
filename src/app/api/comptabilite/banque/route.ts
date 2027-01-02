import { estCompteDemo } from '@/lib/demo-garde'
import { lireJsonBorne } from '@/lib/comptabilite/requete-bornee'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import prisma from '@/lib/prisma'
import { requireAuthApi } from '@/lib/auth-utils'
import { compteBancaireSchema, rapprochementSchema } from '@/lib/validations/reglements'
import {
  compteDTO,
  operationDTO,
  importerReleve,
  rapprocherOperation,
  rapprocherVirement,
  defaireVirement,
  defaireRapprochement,
  noterMouvementEspeces,
  validerOperationRevisee,
} from '@/lib/comptabilite/banque/service'
import {
  connecterCleStripe,
  synchroniserStripe,
  configurationStripe,
  erreurConnexionStripe,
} from '@/lib/comptabilite/banque/stripe'
import { deconnecterStripe } from '@/lib/comptabilite/banque/stripe-oauth'
import { ErreurReglement } from '@/lib/comptabilite/monnaie'
import { decoderReleve } from '@/lib/comptabilite/banque/decodage-releve'
import { enregistrerTentativeImport } from '@/lib/comptabilite/banque/tentatives'
import { verrouillerReglements } from '@/lib/comptabilite/reglements'
import { FAMILLE_ESPECES } from '@/lib/comptabilite/banque/familles-virement'
import { DELAI_GESTE_BANQUE, sansToucherExerciceClos } from '@/lib/comptabilite/banque/exercices-clos'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { ENTETE_CLE_CREATION } from '@/lib/creation-cliente'
const actionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('annuler-virement'), virementId: z.string().min(1).max(100) }),
  z.object({ action: z.literal('defaire-rapprochement'), operationId: z.string().min(1).max(100), reglementId: z.string().min(1).max(100) }),
  z.object({ action: z.literal('especes'), operationId: z.string().min(1).max(100), annuler: z.boolean().default(false) }),
  z.object({ action: z.literal('valider-operation'), operationId: z.string().min(1).max(100) }),
  z.object({
    action: z.literal('virement'),
    sortieId: z.string().min(1).max(100),
    entreeId: z.string().min(1).max(100),
  }),
  compteBancaireSchema.extend({ action: z.literal('compte') }),
  z.object({ action: z.literal('stripe-cle'), cle: z.string().min(20).max(500) }),
  z.object({ action: z.literal('synchroniser'), connexionId: z.string().min(1).max(100) }),
  z.object({ action: z.literal('deconnecter'), connexionId: z.string().min(1).max(100) }),
  z.object({
    action: z.literal('importer'),
    compteId: z.string().min(1).max(100),
    // Octets d'origine du fichier en base64 (1 Mo au plus une fois décodés) ;
    // `csv` (texte déjà décodé) reste accepté pour une page restée ouverte.
    fichier: z
      .string()
      .min(1)
      .max(1_400_000)
      .regex(/^[A-Za-z0-9+/]+={0,2}$/)
      .optional(),
    nomFichier: z.string().max(255).optional(),
    csv: z.string().min(1).max(1_000_000).optional(),
  }),
  z.object({ action: z.literal('rapprocher'), rapprochement: rapprochementSchema }),
  z.object({
    action: z.literal('exclure'),
    operationId: z.string().min(1).max(100),
    motif: z.string().trim().min(3).max(500),
  }),
  z.object({ action: z.literal('retablir'), operationId: z.string().min(1).max(100) }),
])
export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const userId = session.user.id,
    compteId = request.nextUrl.searchParams.get('compteId'),
    curseur = request.nextUrl.searchParams.get('curseur')
  const [comptes, connexions, operations, compteDemo] =
    await Promise.all([
      prisma.compteBancaire.findMany({
        where: { userId, archive: false },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.connexionStripe.findMany({
        where: { userId },
        select: {
          id: true,
          actif: true,
          modeTest: true,
          derniereSynchro: true,
          historiqueComplet: true,
          curseurNouveaux: true,
          // Lu pour l'état d'erreur seulement, jamais renvoyé.
          jetonChiffre: true,
        },
      }),
      prisma.operationBancaire.findMany({
        where: { userId, ...(compteId ? { compteId } : {}) },
        orderBy: [{ date: 'desc' }, { id: 'desc' }],
        take: 101,
        ...(curseur ? { cursor: { id: curseur, userId }, skip: 1 } : {}),
        include: {
          virementsSortants: { select: { id: true } },
          virementsEntrants: { select: { id: true } },
          reglements: {
            where: { userId, annuleLe: null },
            select: { id: true, montantCentimes: true, partieBancaire: true, dossier: { select: { libelle: true } } },
          },
        },
      }),
      estCompteDemo(userId),
    ])
  return NextResponse.json({
    compteDemo,
    comptes: comptes.map(compteDTO),
    connexions: connexions.map((c) => ({
      id: c.id,
      actif: c.actif,
      modeTest: c.modeTest,
      derniereSynchro: c.derniereSynchro,
      resteHistorique: !c.historiqueComplet || Boolean(c.curseurNouveaux),
      erreur: erreurConnexionStripe(c),
    })),
    operations: operations.slice(0, 100).map(operationDTO),
    curseurSuivant: operations.length > 100 ? operations[99].id : null,
    configuration: configurationStripe(),
    peutConnecter:
      session.user.estProprietaireExploitation && !session.user.impersonatedBy && !compteDemo,
  })
}
// Tout import, réussi ou non, est conservé 30 jours avec ses octets d'origine
// (assistance, rejeu d'un lecteur corrigé) : voir tentatives.ts.
async function importerAvecTrace(
  userId: string,
  d: { compteId: string; fichier?: string; nomFichier?: string; csv?: string },
) {
  if (!d.fichier === !d.csv) throw new ErreurReglement('Joignez le fichier du relevé.', 400)
  const octets = d.fichier ? Buffer.from(d.fichier, 'base64') : Buffer.from(d.csv!, 'utf8')
  if (!octets.byteLength) throw new ErreurReglement('Le fichier du relevé est vide.', 400)
  if (octets.byteLength > 1_000_000)
    throw new ErreurReglement('Le relevé doit faire moins de 1 Mo.', 413)
  const trace = {
    userId,
    compteId: d.compteId,
    nomFichier: d.nomFichier,
    octets,
    source: d.fichier ? ('fichier' as const) : ('texte' as const),
  }
  try {
    const r = await importerReleve(userId, d.compteId, d.fichier ? decoderReleve(octets) : d.csv!)
    await enregistrerTentativeImport({
      ...trace,
      statut: 'importe',
      importees: r.importees,
      dejaPresentes: r.dejaPresentes,
    })
    return NextResponse.json(r)
  } catch (e) {
    await enregistrerTentativeImport({
      ...trace,
      statut: e instanceof ErreurReglement ? 'refuse' : 'erreur',
      message: e instanceof ErreurReglement ? e.message : null,
    })
    throw e
  }
}
/**
 * Seule la création d'un compte de relevés se rejoue par sa clé. Sa réponse
 * perdue, « Ajouter » repressé créait un second compte du même nom, impossible
 * à distinguer du premier dans la liste d'import (fiche du 2026-12-31). Le même
 * envoi rend maintenant le compte déjà créé, et l'écran demande s'il en faut un
 * second. Les autres actions (rapprochement, import, virement) ont leurs
 * propres gardes : elles ne passent pas par la trace.
 */
const creerCompteRejouable = creationRejouable(async (request: NextRequest) => (await traiter(request)) ?? NextResponse.json({ error: 'Action inconnue.' }, { status: 400 }))
export async function POST(request: NextRequest) {
  // Un corps d'ajout de compte tient en quelques dizaines d'octets : au-delà, ce n'en est pas un.
  const action = request.headers.get(ENTETE_CLE_CREATION)
    ? await lireJsonBorne(request.clone(), 2_000).then((corps) => (corps as { action?: unknown } | null)?.action, () => null)
    : null
  return action === 'compte' ? creerCompteRejouable(request) : traiter(request)
}

async function traiter(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  if (session.user.peutEcrireExploitation === false || session.user.impersonatedBy)
    return NextResponse.json({ error: 'Cette session est en lecture seule.' }, { status: 403 })
  try {
    const entree = actionSchema.safeParse(await lireJsonBorne(request, 1_450_000))
    if (!entree.success)
      return NextResponse.json(
        { error: 'Données invalides', details: entree.error.flatten() },
        { status: 400 },
      )
    const d = entree.data,
      userId = session.user.id,
      acteurId = session.user.acteurId ?? userId
    if (
      ['stripe-cle', 'deconnecter'].includes(d.action) &&
      (!session.user.estProprietaireExploitation || session.user.impersonatedBy)
    )
      throw new ErreurReglement('Seul le propriétaire peut gérer une connexion Stripe.', 403)
    if (d.action === 'importer' && (await estCompteDemo(userId)))
      throw new ErreurReglement(
        'Créez votre propre compte pour importer un relevé bancaire ; la démonstration est partagée.',
        403,
      )
    if (d.action === 'annuler-virement') return NextResponse.json({ data: await defaireVirement(userId, d.virementId) })
    if (d.action === 'defaire-rapprochement') return NextResponse.json({ data: await defaireRapprochement(userId, d.reglementId, d.operationId) })
    if (d.action === 'especes') { await noterMouvementEspeces(userId, d.operationId, d.annuler); return NextResponse.json({ success: true }) }
    if (d.action === 'valider-operation') { await validerOperationRevisee(userId, d.operationId); return NextResponse.json({ success: true }) }
    if (d.action === 'virement')
      return NextResponse.json({
        data: await rapprocherVirement(userId, acteurId, d.sortieId, d.entreeId),
      })
    if (d.action === 'compte')
      return NextResponse.json(
        {
          data: compteDTO(
            await prisma.compteBancaire.create({ data: { userId, nom: d.nom, devise: d.devise } }),
          ),
        },
        { status: 201 },
      )
    if (d.action === 'stripe-cle')
      return NextResponse.json({ data: await connecterCleStripe(userId, d.cle) })
    if (d.action === 'synchroniser')
      return NextResponse.json(await synchroniserStripe(userId, d.connexionId))
    if (d.action === 'deconnecter')
      return NextResponse.json({ success: true, ...(await deconnecterStripe(userId, d.connexionId)) })
    if (d.action === 'importer') return await importerAvecTrace(userId, d)
    if (d.action === 'rapprocher')
      return NextResponse.json({
        data: await rapprocherOperation(userId, acteurId, d.rapprochement),
      })
    if (d.action === 'exclure' || d.action === 'retablir') {
      await prisma.$transaction(async (db) => {
        await verrouillerReglements(db, userId)
        const op = await db.operationBancaire.findFirst({
          where: { id: d.operationId, userId },
          include: { reglements: { where: { userId, annuleLe: null } } },
        })
        if (!op) throw new ErreurReglement('Opération introuvable.', 404)
        if (d.action === 'exclure' && op.statut !== 'comptabilisee')
          throw new ErreurReglement('Seule une opération comptabilisée peut être exclue.')
        if (
          await db.virementBancaire.count({
            where: { userId, OR: [{ operationSortieId: op.id }, { operationEntreeId: op.id }] },
          })
        )
          throw new ErreurReglement('Ce mouvement appartient à un virement entre comptes.')
        if (op.reglements.length || op.famille === FAMILLE_ESPECES)
          throw new ErreurReglement('Une opération rapprochée ne peut pas être exclue.')
        if (d.action === 'retablir' && op.statut !== 'ignoree')
          throw new ErreurReglement('Cette opération n’est pas exclue.')
        await sansToucherExerciceClos(db, userId, { operations: [op.id] }, () => db.operationBancaire.update({
          where: { id: op.id, userId },
          data: {
            statut: d.action === 'exclure' ? 'ignoree' : 'comptabilisee',
            motifExclusion: d.action === 'exclure' ? d.motif : null,
          },
        }))
      }, DELAI_GESTE_BANQUE)
      return NextResponse.json({ success: true })
    }
  } catch (e) {
    const clos = refusExerciceClos(e)
    if (clos) return clos
    // Erreur inattendue : journalisée côté serveur comme les autres routes.
    // Seule l'erreur l'est, jamais le corps de la requête qui peut porter une
    // clé Stripe (celle-ci n'atteint ni la base ni les messages d'erreur).
    if (!(e instanceof ErreurReglement)) console.error('POST /api/comptabilite/banque error:', e)
    return NextResponse.json(
      {
        error:
          e instanceof ErreurReglement
            ? e.message
            : 'L’opération bancaire n’a pas pu être terminée.',
        // Un rapprochement renvoyé après une réponse perdue : l'écran ferme sa fenêtre sur la liste relue.
        ...(e instanceof ErreurReglement && e.code ? { code: e.code } : {}),
      },
      { status: e instanceof ErreurReglement ? e.status : 500 },
    )
  }
}
