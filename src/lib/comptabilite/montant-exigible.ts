import type { Devise } from '@/lib/territoires'
import prisma from '@/lib/prisma'
import { arrondiDevise, arrondiEuros } from './arrondi'
import { chargerMonnaiesVentesBrutes, monnaieVenteBrute, type VenteBrute } from './devise-ecritures'
import { deviseCouranteExploitation } from './devise-reglement'

/** Monnaie d'une vente d'atelier déjà enregistrée ; sans elle, celle de la ferme. */
export async function deviseDeLaVente(userId: string, vente?: VenteBrute | null): Promise<Devise | null> {
  const courante = deviseCouranteExploitation(await prisma.exploitation.findUnique({ where: { userId }, select: { devise: true, territoire: true } }))
  return vente ? monnaieVenteBrute(await chargerMonnaiesVentesBrutes(userId, [vente], courante), vente, courante) : courante
}

/**
 * Ce qu'une vente fait payer : au centime en euros, au franc en francs Pacifique, qui n'ont pas de
 * centimes. 2,75 L à 350 F s'enregistraient à 962,50 F et s'affichaient 963 F : le client payait
 * 963 F, le règlement était refusé, et deux ventes faisaient 1 925 F (FB-GVJI13). L'arrondi se fait
 * une fois, ici : la recette, les règlements et les totaux reprennent ce montant.
 */
export async function montantExigible(userId: string, montant: number, vente?: VenteBrute | null): Promise<number> {
  const auCentime = arrondiEuros(montant)
  // Un montant rond l'est dans les deux monnaies : rien à lire.
  return Number.isInteger(auCentime) ? auCentime : arrondiDevise(montant, await deviseDeLaVente(userId, vente))
}
