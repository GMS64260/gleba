/**
 * API pour supprimer toutes les données utilisateur
 * DELETE /api/user/delete-data
 */

import { NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { oublierCreations } from '@/lib/api/creation-traces'
import { requireAuthApi } from '@/lib/auth-utils'
import { getUserId, refusSiPasProprietaire } from '@/lib/exploitation/garde-session'
import { MESSAGES_REFUS_DEMO, refusSiCompteDemo } from '@/lib/demo-garde'
import { supprimerMesuresBrutesDuCompte } from '@/lib/capteurs/agregats'
import { refusConservationCaisse } from '@/lib/caisse/conservation'
import { oublierEnvois } from '@/lib/notifications/store'

const RIEN_SUPPRIME = 'Rien n’a été supprimé.'

/** Refus de la base que la personne peut comprendre ; `null` pour une vraie panne. */
function refusDeLaBase(error: unknown): string | null {
  const message = error instanceof Error ? error.message : ''
  if (message.includes('SOURCE_RECOLTE_')) return `Des récoltes ont été mises en vente dans votre boutique en ligne : l’historique de leur stock doit être conservé. ${RIEN_SUPPRIME}`
  if (message.includes('réservé à un marché')) return `Un marché ouvert réserve une partie de votre stock. Clôturez-le, puis recommencez. ${RIEN_SUPPRIME}`
  return null
}

export async function DELETE() {
  const { error, session } = await requireAuthApi()
  if (error) return error
  // Vider l'exploitation n'est jamais le geste d'un compte invité.
  const refus = refusSiPasProprietaire(session)
  if (refus) return refus

  try {
    const userId = getUserId(session)

    // Le compte de démonstration est partagé, identifiants publics : un
    // visiteur pouvait vider la ferme de démonstration pour tous les suivants.
    const refusDemo = await refusSiCompteDemo(userId, MESSAGES_REFUS_DEMO.viderDonnees)
    if (refusDemo) return refusDemo

    // Caisse en vente réelle de moins de six ans : ses recettes, stocks et
    // pièces liées se conservent (LPF L. 102 B, ISCA). Refus explicite.
    const refusCaisse = await refusConservationCaisse(userId, 'donnees')
    if (refusCaisse) return refusCaisse

    // Seules les livraisons lient un lot à une vente à conserver ; une perte ou
    // un usage interne du verger part avec son lot. Une livraison d'œufs, de
    // miel ou de fromage ne compte pas : l'élevage n'est pas effacé.
    const livraisons = await prisma.mouvementStockCommercial.count({
      where: {
        userId,
        nature: 'livraison',
        OR: [{ recolteId: { not: null } }, { fruitId: { not: null } }, { boisId: { not: null } }, { lotTransformeId: { not: null } }],
      },
    })
    if (livraisons) return NextResponse.json({ error: `Des récoltes, des fruits, du bois ou des produits transformés ont été livrés à des clients. Ces lots doivent être conservés avec leur vente. ${RIEN_SUPPRIME}` }, { status: 409 })

    // Supprimer toutes les données utilisateur
    // Ordre important pour respecter les contraintes de clés étrangères
    const results = await prisma.$transaction(async (tx) => {
      // 0. Sorties physiques des lots du verger (pertes, usages internes,
      // fruits transformés) : elles référencent leurs lots sans cascade (revue
      // du 2026-10-30). Puis les produits transformés jamais livrés, issus de
      // ces fruits.
      await tx.mouvementStockCommercial.deleteMany({ where: { userId, nature: { not: 'livraison' } } })
      await oublierCreations(tx, userId)
      await oublierEnvois(tx, userId)
      const lotsTransformes = await tx.lotTransforme.deleteMany({ where: { userId } })
      // Blocages de ces lots, tous supprimés ici ; ceux de l'élevage restent avec leurs lots.
      await tx.blocageLot.deleteMany({ where: { userId, type: { in: ['recolte', 'fruit', 'bois', 'transforme'] } } })

      // 1. Irrigations planifiées (dépendent de cultures)
      const irrigations = await tx.irrigationPlanifiee.deleteMany({
        where: { userId },
      })

      // 2. Récoltes (dépendent de cultures)
      const recoltes = await tx.recolte.deleteMany({
        where: { userId },
      })

      // 2 bis. Sorties de stock et comptages des récoltes : sans leurs lots,
      // ils laissaient un stock d'espèce sans rien derrière (modèle de stock
      // unique, 2026-11-24). Les réglages par espèce (rendement, unité, prix)
      // sont conservés.
      const consommations = await tx.consommation.deleteMany({ where: { userId } })
      await tx.userStockEspece.updateMany({
        where: { userId, OR: [{ inventaire: { not: null } }, { dateInventaire: { not: null } }] },
        data: { inventaire: null, dateInventaire: null },
      })

      // 3. Cultures (dépendent de planches)
      const cultures = await tx.culture.deleteMany({
        where: { userId },
      })

      // 4. Fertilisations (dépendent de planches)
      const fertilisations = await tx.fertilisation.deleteMany({
        where: { userId },
      })

      // 5. Analyses de sol (dépendent de planches)
      const analyses = await tx.analyseSol.deleteMany({
        where: { userId },
      })

      // 6. Planches
      const planches = await tx.planche.deleteMany({
        where: { userId },
      })

      // 7. Objets jardin
      const objets = await tx.objetJardin.deleteMany({
        where: { userId },
      })

      // 8. Arbres et lots d'arbres. Leur bois est conservé, sans eux : un lot
      // entamé est figé par la base tant qu'il a un reliquat, il est donc
      // détaché d'abord.
      const boisEntames = await tx.productionBois.findMany({
        where: { userId, OR: [{ arbreId: { not: null } }, { lotArbresId: { not: null } }], stockDisponibleCommercial: { not: null } },
        select: { id: true, stockDisponibleCommercial: true },
      })
      for (const { id, stockDisponibleCommercial } of boisEntames) {
        await tx.productionBois.update({ where: { id }, data: { stockDisponibleCommercial: null } })
        await tx.productionBois.update({ where: { id }, data: { arbreId: null, lotArbresId: null, effectifConcerne: null, stockDisponibleCommercial } })
      }
      await tx.productionBois.updateMany({ where: { userId, lotArbresId: { not: null } }, data: { lotArbresId: null, effectifConcerne: null } })
      const arbres = await tx.arbre.deleteMany({
        where: { userId },
      })
      // Un lot d'arbres suit la même règle, avec ses récoltes, ses travaux et ses
      // observations : leur clé étrangère ne cascade pas.
      await tx.recolteArbre.deleteMany({ where: { userId, lotArbresId: { not: null } } })
      await tx.operationArbre.deleteMany({ where: { userId, lotArbresId: { not: null } } })
      await tx.observationSante.deleteMany({ where: { userId, lotArbresId: { not: null } } })
      const lotsArbres = await tx.lotArbres.deleteMany({ where: { userId } })
      // Boutures, greffons et porte-greffes de la pépinière, avec leurs comptages.
      const materielVegetal = await tx.materielVegetal.deleteMany({ where: { userId } })
      // Campagnes de plantation, avec leurs rangs, étapes et relevés de reprise
      // (cascade), puis les zones, que plus aucun arbre ne cite.
      const campagnes = await tx.campagnePlantation.deleteMany({ where: { userId } })
      const zonesVerger = await tx.zoneVerger.deleteMany({ where: { userId } })

      // 8 bis. Commandes des clients : des promesses sur ces récoltes, pas des
      // pièces comptables.
      const commandes = await tx.commandeClient.deleteMany({ where: { userId } })

      // 9. Notes
      const notes = await tx.note.deleteMany({
        where: { userId },
      })

      // 10. Trace des saisies faites par une application connectée : elle cite
      // ces données. Les connexions elles-mêmes suivent le compte.
      const saisiesApplications = await tx.actionApplication.deleteMany({ where: { userId } })

      return {
        irrigations: irrigations.count,
        recoltes: recoltes.count,
        consommations: consommations.count,
        cultures: cultures.count,
        fertilisations: fertilisations.count,
        analyses: analyses.count,
        planches: planches.count,
        objets: objets.count,
        arbres: arbres.count,
        lotsArbres: lotsArbres.count,
        materielVegetal: materielVegetal.count,
        campagnes: campagnes.count,
        zonesVerger: zonesVerger.count,
        commandes: commandes.count,
        notes: notes.count,
        saisiesApplications: saisiesApplications.count,
        lotsTransformes: lotsTransformes.count,
      }
    })

    // Capteurs après le reste : si la base refuse l'effacement ci-dessus, leurs
    // mesures sont encore là. Le brut part par lots validés chacun seul (90
    // jours comptent des centaines de milliers de lignes) ; un nouvel essai
    // termine un effacement interrompu.
    const mesuresCapteurs = await supprimerMesuresBrutesDuCompte(userId)
    // Les connecteurs emportent capteurs, positions, agrégats et le brut arrivé
    // entre-temps ; leurs jetons cessent aussitôt de fonctionner.
    const connecteursCapteurs = await prisma.connecteurCapteurs.deleteMany({ where: { userId } })

    const details = { ...results, connecteursCapteurs: connecteursCapteurs.count, mesuresCapteurs }
    const total = Object.values(details).reduce((sum, count) => sum + count, 0)

    return NextResponse.json({
      success: true,
      message: `${total} enregistrement${total > 1 ? 's' : ''} supprimé${total > 1 ? 's' : ''}`,
      details,
    })
  } catch (error) {
    const refusBase = refusDeLaBase(error)
    if (refusBase) return NextResponse.json({ error: refusBase }, { status: 409 })
    console.error('DELETE /api/user/delete-data error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la suppression des données', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}
