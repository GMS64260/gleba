import { INCREMENT_VERSION } from '@/lib/api/version-fiche'
import { avecDeviseVersee, chargerDevisesDossiers, monnaieParCle } from './devise-ecritures'
import { deviseCouranteExploitation, monnaieFacture } from './devise-reglement'
import { monnaieVente } from './devise-vente'
import { MODES_REGLEMENT, modePaiementDepuisReglement } from '@/lib/validations/reglement'
import { Prisma } from '@prisma/client'
import type { Devise } from '@/lib/territoires'
import type { CibleDeReglement } from '@/lib/validations/reglements'
import { cleFacture, cleMiroirReglement, cleSourceReglement, estAcompteReservation, numeroSansPiece, venteAnnuleePar, type IdentiteMiroir } from './cle-reglement'
import { resoudreCibleEmprunt } from './cibles-emprunt'
import { chargerNetsVentesAnnulees, netVenteAnnulee } from './commandes-annulees'
import { enCentimes, entierCentimes, ErreurReglement } from './monnaie'
import { lireVersementsActifs, versementQuiSolde } from './versement-qui-solde'
export type DbReglement = Prisma.TransactionClient
export interface CibleResolue {
  type: CibleDeReglement['type']
  id: number
  cle: string
  cles: string[]
  sens: 'encaissement' | 'decaissement'
  total: number
  brut: number
  devise: string
  libelle: string
  tiers: string | null
  piece: string
  date: Date
  historiquePaye: boolean
  /** Jour et mode de paiement que porte la pièce : son pointage, tant qu'elle n'a pas de versement détaillé. */
  pointage: { date: Date; mode: string | null }
  /** Premier jour où ce mouvement peut exister (le capital d'un prêt ne se reçoit ni ne se rend avant son versement), et le refus à donner avant. */
  pasAvant?: { jour: string; refus: string }
  /** Vente d'une commande de boutique annulée : plus rien n'est dû par le client. */
  commandeAnnulee?: boolean
  miroir?: {
    nature: 'vente' | 'depense'
    where: { userId: string; id?: number; auto?: boolean; sourceType?: string; sourceId?: number }
  }
}

/** La pièce se règle dans sa devise figée. Illisible, elle ne se devine pas (FB-UNVER4). */
function deviseConnue(devise: Devise | null, piece: 'vente' | 'dépense'): Devise {
  if (!devise) throw new ErreurReglement(`La devise enregistrée sur cette ${piece} est inconnue. Faites vérifier la ${piece} avant de la régler.`)
  return devise
}

export async function resoudreCibleReglement(
  db: DbReglement,
  userId: string,
  demande: CibleDeReglement,
  verrou = false,
): Promise<CibleResolue> {
  const table = {
    Facture: 'factures',
    VenteProduit: 'ventes_produits',
    VenteManuelle: 'ventes_manuelles',
    DepenseManuelle: 'depenses_manuelles',
    Emprunt: 'emprunts',
    EcheanceEmprunt: 'echeances_emprunt',
  }[demande.type]
  if (verrou)
    await db.$queryRaw(
      Prisma.sql`SELECT id FROM ${Prisma.raw(table)} WHERE id = ${demande.id} AND user_id = ${userId} FOR UPDATE`,
    )
  const exploitation = await db.exploitation.findUnique({
    where: { userId },
    select: { devise: true, territoire: true },
  })
  // Devise du moment, la même que dans les indicateurs : seulement pour une
  // pièce qui n'en a pas figé une et n'a encore reçu aucun versement.
  const deviseCourante = deviseCouranteExploitation(exploitation)
  const deviseVente = async (vente: IdentiteMiroir) =>
    deviseConnue(monnaieVente((await avecDeviseVersee(userId, [vente], deviseCourante, db))[0], deviseCourante), 'vente')
  if (demande.type === 'Emprunt' || demande.type === 'EcheanceEmprunt') return resoudreCibleEmprunt(db, userId, { type: demande.type, id: demande.id })
  if (demande.type === 'Facture') {
    const f = await db.facture.findFirst({ where: { id: demande.id, userId } })
    if (!f) throw new ErreurReglement('Pièce introuvable.', 404)
    if (f.type === 'avoir')
      throw new ErreurReglement(
        'Enregistrez le remboursement sur la facture d’origine pour conserver son suivi.',
      )
    if (!['emise', 'payee'].includes(f.statut))
      throw new ErreurReglement('Seule une facture émise peut être réglée.')
    const avoirs = await db.facture.aggregate({
      where: { userId, factureOrigineId: f.id, type: 'avoir', statut: { in: ['emise', 'payee'] } },
      _sum: { totalTTC: true },
    })
    const brut = enCentimes(f.totalTTC)
    const monnaie = monnaieFacture(f.emetteurSnapshot, f.date)
    if (!monnaie) throw new ErreurReglement('La devise historique de cette facture est inconnue. Faites vérifier la facture avant de la régler.')
    return {
      type: 'Facture',
      id: f.id,
      cle: cleFacture(f.id),
      cles: [cleFacture(f.id)],
      sens: 'encaissement',
      total: Math.max(0, brut - enCentimes(avoirs._sum.totalTTC ?? 0)),
      brut,
      devise: monnaie,
      libelle: f.objet || 'Facture ' + f.numero,
      tiers: f.clientNom,
      piece: f.numero,
      date: f.date,
      historiquePaye: f.statut === 'payee',
      pointage: { date: f.datePaiement ?? f.date, mode: f.modePaiement },
    }
  }
  if (demande.type === 'VenteProduit') {
    const v = await db.venteProduit.findFirst({ where: { id: demande.id, userId } })
    if (!v) throw new ErreurReglement('Vente introuvable.', 404)
    if (v.annule) throw new ErreurReglement('Cette vente est annulée.')
    if (v.factureId)
      return resoudreCibleReglement(db, userId, { type: 'Facture', id: v.factureId }, verrou)
    const cle = cleSourceReglement('vente', 'vente_produit', v.id)
    const miroir = { userId, auto: true, sourceType: 'vente_produit', sourceId: v.id }
    // Le mode de paiement et la devise d'une vente d'élevage vivent sur son écriture.
    const ecriture = await db.venteManuelle.findFirst({ where: miroir })
    return {
      type: 'VenteProduit',
      id: v.id,
      cle,
      cles: [cle],
      sens: 'encaissement',
      total: enCentimes(v.prixTotal),
      brut: enCentimes(v.prixTotal),
      devise: await deviseVente(ecriture ?? { ...miroir, id: v.id, sourceRef: null }),
      libelle: v.description || 'Vente ' + v.type,
      tiers: v.client,
      piece: 'ELEV-' + v.id,
      date: v.date,
      historiquePaye: v.paye,
      pointage: { date: v.date, mode: ecriture?.modeReglement ?? null },
      miroir: { nature: 'vente', where: miroir },
    }
  }
  if (demande.type === 'VenteManuelle') {
    const v = await db.venteManuelle.findFirst({ where: { id: demande.id, userId } })
    if (!v) throw new ErreurReglement('Vente introuvable. Actualisez les transactions.', 404)
    if (v.auto && v.sourceType === 'vente_produit' && v.sourceId != null)
      return resoudreCibleReglement(db, userId, { type: 'VenteProduit', id: v.sourceId }, verrou)
    const annulee = v.auto ? venteAnnuleePar(v) : null
    if (annulee) {
      const origine = await db.venteManuelle.findFirst({ where: { userId, auto: true, ...annulee }, select: { id: true } })
      if (!origine) throw new ErreurReglement('La vente que cette écriture annule est introuvable.', 404)
      return resoudreCibleReglement(db, userId, { type: 'VenteManuelle', id: origine.id }, verrou)
    }
    // Ce que son annulation retire à la vente, moins la somme gardée ; `null` si elle n'est pas annulée.
    const net = netVenteAnnulee(await chargerNetsVentesAnnulees(db, userId, [v]), v)
    const annulation = net === undefined ? null : { montant: net / 100 - v.montant }
    // Un acompte annulé se règle ici comme une autre vente annulée : il reste à rendre au client.
    if (v.auto && estAcompteReservation(v) && !annulation)
      throw new ErreurReglement(
        'Les acomptes de réservation se suivent dans Élevage, sur la réservation correspondante.',
      )
    const cle = cleMiroirReglement('vente', v)
    return {
      type: 'VenteManuelle',
      id: v.id,
      cle,
      cles: [cle],
      sens: 'encaissement',
      total: Math.max(0, enCentimes(v.montant) + enCentimes(annulation?.montant ?? 0)),
      brut: enCentimes(v.montant),
      devise: await deviseVente(v),
      libelle: v.description,
      tiers: v.clientNom,
      piece: v.numeroPiece || numeroSansPiece(cle, v.id),
      date: v.date,
      historiquePaye: v.paye,
      pointage: { date: v.date, mode: v.modeReglement },
      ...(annulation && v.sourceType === 'commande_boutique' ? { commandeAnnulee: true } : {}),
      miroir: { nature: 'vente', where: { userId, id: v.id } },
    }
  }
  const d = await db.depenseManuelle.findFirst({ where: { id: demande.id, userId } })
  if (!d) throw new ErreurReglement('Dépense introuvable. Actualisez les transactions.', 404)
  if (!d.comptable)
    throw new ErreurReglement(
      'Ce coût interne est analytique. Réglez la facture fournisseur correspondante.',
    )
  const cle = cleMiroirReglement('depense', d)
  return {
    type: 'DepenseManuelle',
    id: d.id,
    cle,
    cles: [cle],
    sens: 'decaissement',
    total: enCentimes(d.montant),
    brut: enCentimes(d.montant),
    devise: deviseConnue(monnaieParCle(cle, await chargerDevisesDossiers(userId, [cle], db), deviseCourante), 'dépense'),
    libelle: d.description,
    tiers: d.fournisseurNom,
    piece: d.numeroPiece || numeroSansPiece(cle, d.id),
    date: d.date,
    historiquePaye: d.paye,
    pointage: { date: d.date, mode: d.modeReglement },
    miroir: { nature: 'depense', where: { userId, id: d.id } },
  }
}

export async function montantRegleDossier(db: DbReglement, userId: string, dossierId: string) {
  const somme = await db.reglement.aggregate({
    where: { userId, dossierId, annuleLe: null },
    _sum: { montantCentimes: true },
  })
  return entierCentimes(somme._sum.montantCentimes ?? BigInt(0))
}

/** Paiement à écrire sur la pièce. `mode` absent : elle garde le sien. */
interface EtatPaiement {
  paye: boolean
  date: Date | null
  mode?: string | null
  /** Le journal a rendu au client tout ce qu'il avait reçu. */
  rembourse?: boolean
}

/**
 * État de la pièce d'après les versements actifs de son dossier : seul ce journal
 * compte, pas l'ordre de saisie. `modeSansVersement` : le mode à rendre à la
 * pièce quand l'annulation d'une saisie vide le journal (FB-2XUJ87).
 */
export async function projeterEtatReglement(
  db: DbReglement,
  userId: string,
  cible: CibleResolue,
  dossierId: string,
  modeSansVersement?: string | null,
) {
  const versements = await lireVersementsActifs(db, userId, dossierId)
  const regle = versements.reduce((n, v) => n + entierCentimes(v.montantCentimes), 0)
  const solde = versementQuiSolde(versements, cible.total, cible.brut)
  // Réglée en partie, la pièce montre le mode de la dernière somme reçue.
  const affiche = solde ?? versements.filter((v) => v.montantCentimes > 0).at(-1)
  await ecrireEtatPaiement(db, userId, cible, {
    // Une facture créditée en entier sans rien avoir encaissé est soldée, pas payée.
    paye: cible.type === 'Facture' ? !!solde : regle >= cible.total,
    date: solde?.date ?? null,
    mode: affiche ? affiche.modeReglement : modeSansVersement,
    rembourse: regle === 0 && versements.length > 0,
  })
}

/**
 * Tout le détail d'une pièce déjà « payée » est annulé : elle retrouve le jour
 * et le mode de son pointage (FB-URVLQZ). Un dossier ouvert avant que Gleba les
 * garde ne les connaît pas : la pièce reste payée, telle qu'elle est écrite.
 */
export async function rendrePointage(
  db: DbReglement,
  userId: string,
  cible: CibleResolue,
  dossier: { datePaiementDeclaree: Date | null; modePaiementDeclare: string | null },
) {
  await ecrireEtatPaiement(db, userId, cible, {
    paye: true,
    ...(dossier.datePaiementDeclaree
      ? { date: dossier.datePaiementDeclaree, mode: dossier.modePaiementDeclare }
      : { date: cible.pointage.date }),
  })
}

/** Une facture range son mode sous une autre clé que le journal et les écritures (« especes » pour « Espèces »). */
const modeDeFacture = (mode: string | null) =>
  (MODES_REGLEMENT as readonly (string | null)[]).includes(mode) ? modePaiementDepuisReglement(mode) : mode

async function ecrireEtatPaiement(
  db: DbReglement,
  userId: string,
  cible: CibleResolue,
  { paye, date, mode, rembourse }: EtatPaiement,
) {
  if (cible.type === 'Facture') {
    await db.facture.update({
      where: { id: cible.id, userId },
      data: {
        statut: paye ? 'payee' : 'emise',
        datePaiement: paye ? date : null,
        ...(mode === undefined ? {} : { modePaiement: modeDeFacture(mode) }),
      },
    })
    await db.venteProduit.updateMany({ where: { userId, factureId: cible.id }, data: { paye } })
    await db.commandeBoutique.updateMany({
      where: { userId, factureId: cible.id },
      data: { paiementStatut: paye ? 'Confirmé' : 'En attente' },
    })
  } else if (cible.type === 'VenteProduit') {
    await db.venteProduit.updateMany({
      where: { id: cible.id, userId, annule: false, factureId: null },
      // « Payée » figure dans le formulaire de la vente : sa version avance.
      data: { paye, ...INCREMENT_VERSION },
    })
  }
  if (cible.miroir) {
    const data = { paye, ...(mode === undefined ? {} : { modeReglement: mode }) }
    if (cible.miroir.nature === 'vente') {
      await db.venteManuelle.updateMany({ where: cible.miroir.where, data })
      if (cible.commandeAnnulee) {
        // Une commande annulée ne redevient ni « Confirmé » ni « En attente » :
        // son journal dit seulement si le client a été remboursé.
        await db.commandeBoutique.updateMany({
          where: { userId, venteManuelleId: cible.id, statut: 'annulee' },
          data: { paiementStatut: rembourse ? 'Remboursé' : 'Annulé' },
        })
      } else if (cible.type === 'VenteManuelle')
        await db.commandeBoutique.updateMany({
          where: { userId, venteManuelleId: cible.id },
          data: { paiementStatut: paye ? 'Confirmé' : 'En attente' },
        })
    } else await db.depenseManuelle.updateMany({ where: cible.miroir.where, data })
  }
}
