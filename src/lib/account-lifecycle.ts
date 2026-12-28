/**
 * Cycle de vie d'un compte — reprise du référentiel par la communauté.
 *
 * Décision produit #2 : lorsqu'un membre est supprimé, ses entrées de référentiel
 * PARTAGÉES à la communauté (partageCommunaute=true) sont réattribuées à la
 * sentinelle « Communauté Gleba » (elles restent visibles et utilisables par les
 * autres membres, badge « Communauté »). Ses entrées PRIVÉES (partageCommunaute=false)
 * restent rattachées à son user_id et sont supprimées par le cascade au delete du
 * compte, sauf celles dont un autre membre se sert déjà : détachées, toujours privées.
 * Aucune fiche privée ne devient publique au départ de son auteur.
 * On appelle donc reprendreReferentielCommunaute() DANS la même transaction, AVANT
 * prisma.user.delete() (cf. src/lib/suppression-compte.ts).
 *
 * Fichier SERVEUR uniquement (utilise Prisma) — ne pas importer côté client.
 */

import { oublierCreations } from '@/lib/api/creation-traces'
import { oublierEnvois } from '@/lib/notifications/store'
import { purgerJournauxStockTx } from '@/lib/caisse/conservation'
import { rm } from 'node:fs/promises'
import path from 'node:path'

import type { Prisma } from '@prisma/client'

/** Id fixe du compte système sentinelle (cf. migration 20260713160000_sentinelle_communaute). */
export const COMMUNAUTE_USER_ID = 'gleba-communaute'

/**
 * Les quatre emplacements de fichiers rattachés à un compte, tous organisés en
 * un dossier par `userId` et montés sur un volume Docker distinct. Le cascade
 * SQL n'emporte que les lignes : sans ce ménage, les fichiers survivraient à la
 * suppression du compte (cf. RGPD et politique Google Play sur la suppression).
 */
function dossiersFichiersUtilisateur(userId: string): string[] {
  const racine = process.cwd()
  return [
    path.join(racine, 'public', 'uploads', userId),
    path.join(racine, 'storage', 'justificatifs', userId),
    path.join(racine, 'storage', 'plan-fonds', userId),
    path.join(racine, 'storage', 'registres', userId),
  ]
}

/**
 * Supprime les fichiers du membre `userId` sur les quatre volumes, et ceux de ses
 * `photos` retirées de l'encyclopédie, qui vivent dans un dossier commun. À appeler
 * APRÈS le commit de la transaction de suppression : un échec disque ne doit pas
 * annuler la suppression en base, qui est ce que l'utilisateur a demandé. Les
 * erreurs sont donc journalisées et le nombre de dossiers effacés est renvoyé.
 */
export async function supprimerFichiersUtilisateur(
  userId: string,
  photos: string[] = []
): Promise<{ dossiersSupprimes: number; echecs: string[] }> {
  const echecs: string[] = []
  let dossiersSupprimes = 0

  for (const url of photos) {
    const fichier = path.join(process.cwd(), 'public', 'uploads', 'referentiel', 'membre', path.basename(url))
    try {
      await rm(fichier, { force: true })
    } catch (error) {
      echecs.push(fichier)
      console.error('supprimerFichiersUtilisateur:', fichier, error)
    }
  }

  for (const dossier of dossiersFichiersUtilisateur(userId)) {
    try {
      await rm(dossier, { recursive: true, force: true })
      dossiersSupprimes++
    } catch (error) {
      echecs.push(dossier)
      console.error('supprimerFichiersUtilisateur:', dossier, error)
    }
  }

  return { dossiersSupprimes, echecs }
}

/**
 * Réattribue à la sentinelle « Communauté Gleba » les entrées de référentiel
 * PARTAGÉES du membre `userId`, sur les 8 référentiels communautaires, puis en
 * détache celles, PRIVÉES, dont d'autres dépendent (elles restent privées).
 * Renvoie le nombre d'entrées partagées reprises. À exécuter dans la transaction
 * de suppression du compte, avant le delete : le reste part en cascade.
 */
export async function reprendreReferentielCommunaute(
  tx: Prisma.TransactionClient,
  userId: string
): Promise<{ reprises: number }> {
  // Ordonner une suppression et une publication simultanées : la publication
  // prend un verrou KEY SHARE sur ce même auteur avant d'inscrire sa version.
  await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${userId} FOR UPDATE`
  // L'historique documentaire reste utile, mais sa signature ne doit pas
  // identifier un compte supprimé. L'auteur et la proposition d'origine sont
  // détachés ici : les clés SetNull le feraient aussi, mais selon l'ordre des
  // cascades de la base, l'une des deux peut faire échouer la suppression.
  await tx.revisionEncyclopedie.updateMany({
    where: { authorId: userId },
    data: { signature: 'Ancien membre', authorId: null, contributionId: null },
  })
  const cible = { userId: COMMUNAUTE_USER_ID }

  const partagees = { userId, partageCommunaute: true }
  const privees = { userId, partageCommunaute: false }

  // Étape 1 — la variété « Non spécifiée » d'une espèce naît d'office, avec le
  // partage de l'espèce, et reste marquée partagée quand son auteur ou la
  // modération retire l'espèce. Elle suit son espèce : personne ne l'a proposée,
  // et elle la ramenait dans le catalogue commun (revue du 2026-12-22).
  await tx.variete.updateMany({
    where: { ...partagees, isPlaceholder: true, espece: privees },
    data: { partageCommunaute: false },
  })

  // Étape 2 — réattribuer à la sentinelle toutes les entrées PARTAGÉES du membre.
  const resultats = await Promise.all([
    tx.espece.updateMany({ where: partagees, data: cible }),
    tx.variete.updateMany({ where: partagees, data: cible }),
    tx.iTP.updateMany({ where: partagees, data: cible }),
    tx.porteGreffe.updateMany({ where: partagees, data: cible }),
    tx.essenceBocagere.updateMany({ where: partagees, data: cible }),
    tx.essenceForestiere.updateMany({ where: partagees, data: cible }),
    tx.especeAnimale.updateMany({ where: partagees, data: cible }),
    tx.raceAnimale.updateMany({ where: partagees, data: cible }),
  ])

  // Étape 3 — détacher du compte les fiches PRIVÉES dont d'AUTRES dépendent :
  // partagées un temps, puis repassées en privé, comme y invite la politique de
  // confidentialité avant une suppression. Une espèce citée par les cultures, les
  // récoltes, les sorties de stock ou les animaux d'un autre membre (clés
  // `Restrict`) faisait échouer toute la suppression du compte. Un itinéraire
  // devenait public, avec son espèce, et le reste partait chez lui en silence :
  // variété de ses cultures, porte-greffe de ses arbres (`SetNull`), ses variétés,
  // ses races et ses stocks (`Cascade`). La fiche passe à la sentinelle et RESTE privée : son auteur
  // l'avait retirée du partage, elle n'y revient pas. Les enfants d'abord : une
  // fois repris, ils comptent parmi les usages du parent. Un itinéraire partagé à
  // l'étape 2 garde ainsi son espèce privée, au lieu d'un tiret au catalogue.
  // `purgerFichesDetachees` efface ces fiches quand plus personne ne s'en sert.
  const chezUnAutre = { some: { userId: { not: userId } } }
  // `not` écarte les lignes sans auteur : le catalogue officiel se nomme à part.
  const dUnAutreAuteur = { some: { OR: [{ userId: null }, { userId: { not: userId } }] } }
  await tx.iTP.updateMany({
    where: { ...privees, OR: [{ cultures: chezUnAutre }, { rotationsDetails: { some: {} } }] },
    data: cible,
  })
  await tx.variete.updateMany({
    where: { ...privees, OR: [{ cultures: chezUnAutre }, { userStocks: chezUnAutre }] },
    data: cible,
  })
  await tx.raceAnimale.updateMany({ where: { ...privees, animaux: chezUnAutre }, data: cible })
  await tx.porteGreffe.updateMany({
    where: { ...privees, OR: [{ arbres: chezUnAutre }, { campagnes: chezUnAutre }] },
    data: cible,
  })
  await tx.espece.updateMany({
    where: {
      ...privees,
      OR: [
        { cultures: chezUnAutre },
        { recoltes: chezUnAutre },
        { consommations: chezUnAutre },
        { arbres: chezUnAutre },
        { campagnesPlantation: chezUnAutre },
        { userStocks: chezUnAutre },
        { varietes: dUnAutreAuteur },
        { itps: dUnAutreAuteur },
      ],
    },
    data: cible,
  })
  await tx.especeAnimale.updateMany({
    where: {
      ...privees,
      OR: [
        { animaux: chezUnAutre },
        { lots: chezUnAutre },
        { campagnes: chezUnAutre },
        { races: dUnAutreAuteur },
      ],
    },
    data: cible,
  })

  return { reprises: resultats.reduce((n, r) => n + r.count, 0) }
}

/**
 * Efface les fiches détachées d'un compte supprimé (étape 3) dont plus personne ne
 * se sert : elles n'étaient gardées que pour cela, et leurs notes n'ont plus de
 * raison de rester. Jouée chaque nuit (`purgerDonneesExpirees`). Une fiche que la
 * modération a retirée reste tant que son signalement existe ; une espèce qui
 * porte des contributions à l'encyclopédie ou une association officielle aussi.
 */
export async function purgerFichesDetachees(db: Prisma.TransactionClient): Promise<number> {
  const signalees = await db.signalement.findMany({
    where: { statut: { not: 'rejete' } },
    select: { refId: true },
    distinct: ['refId'],
  })
  const detachees = { userId: COMMUNAUTE_USER_ID, partageCommunaute: false, id: { notIn: signalees.map((s) => s.refId) } }
  const aucun = { none: {} }
  // Les enfants d'abord : une variété ou une race oubliée retient son espèce.
  const purges = [
    await db.iTP.deleteMany({ where: { ...detachees, cultures: aucun, rotationsDetails: aucun } }),
    await db.variete.deleteMany({ where: { ...detachees, cultures: aucun, userStocks: aucun } }),
    await db.raceAnimale.deleteMany({ where: { ...detachees, animaux: aucun } }),
    await db.porteGreffe.deleteMany({ where: { ...detachees, arbres: aucun, campagnes: aucun } }),
    await db.espece.deleteMany({
      where: {
        ...detachees,
        cultures: aucun,
        recoltes: aucun,
        consommations: aucun,
        arbres: aucun,
        campagnesPlantation: aucun,
        userStocks: aucun,
        varietes: aucun,
        itps: aucun,
        associationDetails: aucun,
        medias: aucun,
        contributionsEncyclopedie: aucun,
        revisionsEncyclopedie: aucun,
        discussionsEncyclopedie: aucun,
      },
    }),
    await db.especeAnimale.deleteMany({
      where: { ...detachees, animaux: aucun, lots: aucun, campagnes: aucun, races: aucun, delaisProduitsVeterinaires: aucun },
    }),
  ]
  return purges.reduce((n, p) => n + p.count, 0)
}

/**
 * Retire de l'encyclopédie les photos du membre qui ne s'y voient pas (jamais
 * publiées, ou sur une fiche privée, d'un autre membre ou détachée), et toutes celles des espèces
 * qui partent avec lui : la cascade n'emporte que leurs lignes. Rend les fichiers,
 * à effacer après la validation. À jouer après la reprise. Les autres photos
 * publiées restent : leur crédit a été accepté sous CC BY 4.0.
 */
export async function retirerPhotosReferentiel(tx: Prisma.TransactionClient, userId: string): Promise<string[]> {
  const retirees = await tx.$queryRaw<{ url: string; miniature_url: string | null }[]>`
    DELETE FROM "medias_referentiel" m USING "especes" e
     WHERE e."espece" = m."espece_id" AND m."source" = 'MEMBRE'
       AND (e."user_id" = ${userId}
         OR (m."contributeur_id" = ${userId}
           AND (m."statut" <> 'VALIDE' OR (e."user_id" IS NOT NULL AND NOT e."partage_communaute"))))
    RETURNING m."url", m."miniature_url"`
  return retirees.flatMap((p) => (p.miniature_url ? [p.url, p.miniature_url] : [p.url]))
}

/**
 * Supprime les données du compte que la cascade SQL n'atteint pas.
 *
 * Neuf tables d'élevage portent `user_id` sans clé étrangère (migrations de
 * juillet 2026 : pesées, réservations avec nom, courriel et téléphone des
 * acquéreurs, tests de santé, pedigrees, rations, prophylaxies, tâches de
 * terrain et leurs réalisations, historique des lots), et les aliments privés
 * portent leur propriétaire dans `owner_user_id`, sans relation. La suppression
 * d'un compte, par le membre comme par l'administration, comptait sur la
 * cascade de `users` : ces lignes survivaient alors que l'écran annonçait
 * « définitivement supprimés » (revue du 2026-11-04).
 *
 * À appeler dans la transaction de suppression, APRÈS `user.delete` : les
 * consommations d'aliments du compte sont alors parties en cascade, et un
 * aliment privé encore référencé ailleurs (clé `Restrict`) est laissé plutôt
 * que de faire échouer la suppression du compte.
 */
export async function supprimerDonneesSansCleEtrangere(
  tx: Prisma.TransactionClient,
  userId: string
): Promise<number> {
  const resultats = await Promise.all([
    tx.pesee.deleteMany({ where: { userId } }),
    tx.reservationElevage.deleteMany({ where: { userId } }),
    tx.testSanteElevage.deleteMany({ where: { userId } }),
    tx.pedigreeElevage.deleteMany({ where: { userId } }),
    tx.planRation.deleteMany({ where: { userId } }),
    tx.prophylaxieElevage.deleteMany({ where: { userId } }),
    tx.realisationTacheElevage.deleteMany({ where: { userId } }),
    tx.tacheTerrainElevage.deleteMany({ where: { userId } }),
    tx.historiqueLotAnimal.deleteMany({ where: { userId } }),
  ])
  const aliments = await tx.aliment.deleteMany({
    where: { ownerUserId: userId, consommations: { none: {} } },
  })
  // Historique de stock de la boutique : journaux sans clé étrangère, que
  // seule cette purge retire une fois le compte supprimé (équipe debug, D78).
  await purgerJournauxStockTx(tx, userId)
  await oublierCreations(tx, userId)
  await oublierEnvois(tx, userId)
  return resultats.reduce((n, r) => n + r.count, 0) + aliments.count
}
