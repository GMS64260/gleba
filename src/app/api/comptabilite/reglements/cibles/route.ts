import { deviseCouranteExploitation, monnaieFacture } from '@/lib/comptabilite/devise-reglement'
import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { chargerSoldesReglements } from '@/lib/comptabilite/reglements'
import { avecDeviseVersee, chargerMonnaiesVentesBrutes, monnaieVenteBrute } from '@/lib/comptabilite/devise-ecritures'
import { monnaieVente } from '@/lib/comptabilite/devise-vente'
import {
  cleFacture,
  cleMiroirReglement,
  cleSourceReglement,
  venteAnnuleePar,
} from '@/lib/comptabilite/cle-reglement'
import { enCentimes, soldeReglement } from '@/lib/comptabilite/monnaie'
import { chargerNetsVentesAnnulees, netVenteAnnulee } from '@/lib/comptabilite/commandes-annulees'
import { ciblesEmprunt } from '@/lib/comptabilite/emprunts.server'
import { whereFournisseurAccessible } from '@/lib/comptabilite/fournisseur-accessible'
import { contientLitteral } from '@/lib/recherche/like'
import { idsSansAccent } from '@/lib/recherche/sans-accent.server'
export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const userId = session.user.id,
    q = (request.nextUrl.searchParams.get('q') || '').trim().slice(0, 100)
  const contient = contientLitteral(q)
  // « helene » retrouve la pièce d'Hélène : un relevé bancaire s'écrit sans accent (même cause que FB-8V5XOQ).
  const trouves = await idsSansAccent(userId, q, ['facture', 'venteElevage', 'vente', 'client', 'depense'])
  const fiches = q
    ? await prisma.fournisseur.findMany({ where: { AND: [whereFournisseurAccessible(userId), { nom: contient }] }, select: { id: true } })
    : []
  const parmi = (ids: string[]) => ({ id: { in: ids.map(Number) } })
  // Le solde d'une réservation se règle ici ; son acompte se suit dans Élevage,
  // sauf annulé : il est à rendre (FB-4CN36I). Écarté dans la requête, il ne
  // prend la place d'aucune autre vente.
  const acomptesAnnules = (await prisma.venteManuelle.findMany({
    where: { userId, auto: true, sourceType: 'reservation_elevage', sourceRef: { endsWith: ':acompte:annulation' } },
    select: { sourceType: true, sourceRef: true },
  })).flatMap((a) => venteAnnuleePar(a)?.sourceRef ?? [])
  const [factures, elevage, ventes, depenses, exploitation] = await Promise.all([
    prisma.facture.findMany({
      where: {
        userId,
        statut: { in: ['emise', 'payee'] },
        type: { not: 'avoir' },
        ...(q
          ? {
              OR: [
                { numero: contient },
                { clientNom: contient },
                parmi(trouves.facture),
              ],
            }
          : {}),
      },
      orderBy: [{ statut: 'asc' }, { date: 'desc' }],
      take: 100,
    }),
    prisma.venteProduit.findMany({
      where: {
        userId,
        annule: false,
        factureId: null,
        ...(q
          ? {
              OR: [
                { description: contient },
                { client: contient },
                parmi(trouves.venteElevage),
              ],
            }
          : {}),
      },
      orderBy: [{ paye: 'asc' }, { date: 'desc' }],
      take: 100,
    }),
    prisma.venteManuelle.findMany({
      where: {
        userId,
        NOT: [
          { auto: true, sourceType: 'vente_produit' },
          // Un ticket de marché se règle et se rembourse à la caisse : proposé ici,
          // il était refusé ensuite, avec un reste fictif après un remboursement.
          { auto: true, sourceType: { in: ['caisse', 'caisse_avoir'] } },
          // Une annulation se règle sur la vente qu'elle annule, comme la somme gardée en indemnité.
          { auto: true, sourceType: 'commande_boutique', sourceRef: { not: null } },
          { auto: true, sourceType: 'reservation_elevage', sourceRef: { contains: ':annulation' } },
          { auto: true, sourceType: 'reservation_elevage', sourceRef: { endsWith: ':acompte', notIn: acomptesAnnules } },
        ],
        // Le formulaire annonce une recherche par numéro, client ou libellé :
        // une recette manuelle se retrouve aussi par son client (saisi ou fiche
        // du même compte) et par son numéro de pièce.
        ...(q
          ? {
              OR: [
                { description: contient },
                { clientNom: contient },
                { numeroPiece: contient },
                { client: { is: { userId, nom: contient } } },
                parmi(trouves.vente),
                { clientId: { in: trouves.client.map(Number) } },
              ],
            }
          : {}),
      },
      include: { client: { select: { nom: true, userId: true } } },
      orderBy: [{ paye: 'asc' }, { date: 'desc' }],
      take: 100,
    }),
    prisma.depenseManuelle.findMany({
      where: {
        userId,
        comptable: true,
        // Une dépense se retrouve aussi par la référence de la facture
        // fournisseur, par son fournisseur et par son numéro de pièce.
        ...(q
          ? {
              OR: [
                { description: contient },
                { refFacture: contient },
                { fournisseurNom: contient },
                { fournisseurId: { in: fiches.map((f) => f.id) } },
                { numeroPiece: contient },
                parmi(trouves.depense),
              ],
            }
          : {}),
      },
      orderBy: [{ paye: 'asc' }, { date: 'desc' }],
      take: 100,
    }),
    prisma.exploitation.findUnique({ where: { userId }, select: { devise: true, territoire: true } }),
  ])
  const sansNom = depenses.flatMap((d) => (d.fournisseurId && !d.fournisseurNom ? [d.fournisseurId] : []))
  const nomsFiches = new Map(sansNom.length
    ? (await prisma.fournisseur.findMany({ where: { AND: [whereFournisseurAccessible(userId), { id: { in: sansNom } }] }, select: { id: true, nom: true } })).map((f) => [f.id, f.nom])
    : [])
  const avoirs = factures.length
    ? await prisma.facture.findMany({
        where: {
          userId,
          type: 'avoir',
          statut: { in: ['emise', 'payee'] },
          factureOrigineId: { in: factures.map((f) => f.id) },
        },
        select: { factureOrigineId: true, totalTTC: true },
      })
    : []
  const credits = new Map<number, number>()
  for (const a of avoirs)
    if (a.factureOrigineId)
      credits.set(
        a.factureOrigineId,
        (credits.get(a.factureOrigineId) || 0) + enCentimes(a.totalTTC),
      )
  // Devise du moment : seulement pour une pièce qui n'en a pas figé une. Une
  // devise illisible ne correspond à aucun compte : la pièce n'est pas proposée.
  const devise = deviseCouranteExploitation(exploitation)
  const [netsAnnulees, monnaiesElevage, ventesEnDevise] = await Promise.all([
    chargerNetsVentesAnnulees(prisma, userId, ventes),
    chargerMonnaiesVentesBrutes(userId, elevage.map((v) => ({ sourceType: 'vente_produit' as const, id: v.id, factureId: null })), devise),
    avecDeviseVersee(userId, ventes, devise),
  ])
  const cibles = [
    ...factures.map((f) => ({
      type: 'Facture',
      devise: monnaieFacture(f.emetteurSnapshot, f.date) ?? '',
      id: f.id,
      cle: cleFacture(f.id),
      libelle: f.numero + ' · ' + f.clientNom,
      sens: 'encaissement',
      total: Math.max(0, enCentimes(f.totalTTC) - (credits.get(f.id) || 0)),
      paye: f.statut === 'payee',
    })),
    ...elevage.map((v) => ({
      type: 'VenteProduit',
      devise: monnaieVenteBrute(monnaiesElevage, { sourceType: 'vente_produit', id: v.id }, devise) ?? '',
      id: v.id,
      cle: cleSourceReglement('vente', 'vente_produit', v.id),
      libelle: v.description || 'Vente ' + v.type + ' · ' + (v.client || ''),
      sens: 'encaissement',
      total: enCentimes(v.prixTotal),
      paye: v.paye,
    })),
    ...ventesEnDevise.map((v) => ({
      type: 'VenteManuelle',
      devise: monnaieVente(v, devise) ?? '',
      id: v.id,
      cle: cleMiroirReglement('vente', v),
      // Le libellé montre ce qui a pu être cherché (pièce, client) pour que la
      // pièce trouvée se reconnaisse dans la liste.
      libelle: [
        v.numeroPiece,
        v.description,
        v.clientNom || (v.client?.userId === userId ? v.client.nom : null),
      ]
        .filter(Boolean)
        .join(' · '),
      sens: 'encaissement',
      total: netVenteAnnulee(netsAnnulees, v) ?? enCentimes(v.montant),
      paye: v.paye,
    })),
    ...depenses.map((d) => ({
      type: 'DepenseManuelle',
      devise,
      id: d.id,
      cle: cleMiroirReglement('depense', d),
      libelle: [
        d.numeroPiece,
        d.description,
        // La clé d'une fiche n'est pas un nom : sans nom saisi, celui de la fiche.
        d.fournisseurNom || nomsFiches.get(d.fournisseurId ?? ''),
        d.refFacture ? 'réf. ' + d.refFacture : null,
      ]
        .filter(Boolean)
        .join(' · '),
      sens: 'decaissement',
      total: enCentimes(d.montant),
      paye: d.paye,
    })),
  ]
  const [suivis, prets] = await Promise.all([chargerSoldesReglements(userId, cibles.map((c) => c.cle)), ciblesEmprunt(userId, q)])
  return NextResponse.json({
    // Un prêt s'ajoute aux pièces : son versement et ses échéances passent aussi en banque.
    data: [...prets.map(({ total, regle, ...c }) => ({ ...c, ...soldeReglement(total, regle, false, true) })), ...cibles.map((c) => {
      const s = suivis.get(c.cle)
      return {
        type: c.type,
        id: c.id,
        libelle: c.libelle,
        sens: c.sens,
        // Une dépense n'a que la devise de son journal ; les autres pièces ont la leur.
        devise: c.type === 'DepenseManuelle' ? (s?.devise ?? c.devise) : c.devise,
        ...soldeReglement(c.total, s?.regleCentimes ?? 0, c.paye, Boolean(s)),
      }
    })],
  })
}
