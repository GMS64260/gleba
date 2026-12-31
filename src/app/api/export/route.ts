/**
 * API Export des données
 * GET /api/export?format=json — potager, objets du plan, arbres du verger et référentiels
 *   (format relu par l'import partiel ; listes nommées à l'écran par src/lib/import/listes-partielles.ts)
 * GET /api/export?format=csv  — archive ZIP, un CSV par table de toutes les données du compte
 */

import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { requireAuthApi } from '@/lib/auth-utils'
import { masquerEntree, visibiliteReferentiel } from '@/lib/referentiel-communaute'
import { refusSiPasProprietaire } from '@/lib/exploitation/garde-session'
import { MESSAGE_MODULE_REFUSE, moduleOuvert } from '@/lib/exploitation/modules-chemins'
import { exporterDonneesTabulaires } from '@/lib/export-tabulaire'
import { sansChamps } from '@/lib/sans-champs'
import { SELECT_FOURNISSEUR_SANS_BANQUE, masquerFournisseurPrive } from '@/lib/comptabilite/fournisseur-public'
import { whereFournisseurAccessible } from '@/lib/comptabilite/fournisseur-accessible'
import { whereFertilisantAccessible } from '@/lib/fertilisation/fertilisant-accessible'

const NOM_SEUL = { select: { nom: true } } as const

export async function GET(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)
    const format = searchParams.get('format') || 'json'
    const userId = session!.user.id

    // Format CSV : une vraie archive ZIP, un CSV par table de TOUTES les données
    // du compte (élevage, verger, gestion… et plus seulement le potager).
    // Signalement 2026-09-25 : on renvoyait du JSON que l'écran enregistrait
    // sous `.zip`, fichier refusé par l'Utilitaire d'archive de macOS.
    if (format === 'csv') {
      // Comme la sauvegarde complète, l'export emporte toute l'exploitation.
      const refus = refusSiPasProprietaire(session)
      if (refus) return refus
      const { archive } = await exporterDonneesTabulaires(userId)
      const filename = `gleba_export_tableur_${new Date().toISOString().split('T')[0]}.zip`
      return new NextResponse(new Uint8Array(archive), {
        headers: {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Cache-Control': 'private, no-store',
        },
      })
    }

    // L'export JSON emporte planches, cultures, récoltes (maraîchage) et arbres
    // (verger) : refusé au membre dont l'adhésion ferme l'un de ces modules,
    // comme leurs routes d'API (route transversale, donc hors table).
    const restriction = session!.user.modulesExploitation
    if (!moduleOuvert(restriction, 'maraichage') || !moduleOuvert(restriction, 'verger')) {
      return NextResponse.json({ error: MESSAGE_MODULE_REFUSE }, { status: 403 })
    }

    // Référentiels communautaires : on n'exporte que ce que CET utilisateur a le
    // droit de voir. Les `findMany` étaient nus sous un commentaire « partagés
    // entre tous les utilisateurs » qui n'est vrai que du catalogue officiel :
    // les espèces, variétés et ITP PRIVÉS des autres membres partaient dans le
    // fichier téléchargé, avec leur `user_id`. La règle est la même que celle
    // des écrans (src/lib/referentiel-communaute.ts).
    const visible = visibiliteReferentiel(userId)

    // Récupérer toutes les données
    const [
      // Référentiels communautaires (catalogue officiel + partagés + les miens)
      familles,
      fournisseurs,
      especes,
      varietes,
      itps,
      rotations,
      rotationDetails,
      fertilisants,
      associations,
      associationDetails,
      // Données utilisateur (filtrées par userId)
      planches,
      cultures,
      recoltes,
      fertilisations,
      analyses,
      objetsJardin,
      arbres,
    ] = await Promise.all([
      // Référentiels globaux
      prisma.famille.findMany({ orderBy: { id: 'asc' } }),
      // Le catalogue partagé et les fiches de la ferme ; sans IBAN, BIC ni clé RIB
      // (réservés à l'administration sur les fiches partagées).
      prisma.fournisseur.findMany({ where: whereFournisseurAccessible(userId), select: SELECT_FOURNISSEUR_SANS_BANQUE, orderBy: { id: 'asc' } }),
      prisma.espece.findMany({ where: visible, orderBy: { id: 'asc' } }),
      prisma.variete.findMany({ where: visible, orderBy: { id: 'asc' } }),
      prisma.iTP.findMany({ where: visible, orderBy: { id: 'asc' } }),
      prisma.rotation.findMany({ orderBy: { id: 'asc' } }),
      prisma.rotationDetail.findMany({ orderBy: { id: 'asc' } }),
      // Le catalogue Gleba et les fiches de la ferme, jamais celles d'un autre compte.
      prisma.fertilisant.findMany({ where: whereFertilisantAccessible(userId), orderBy: { id: 'asc' } }),
      prisma.association.findMany({ orderBy: { nom: 'asc' } }),
      prisma.associationDetail.findMany({ orderBy: { id: 'asc' } }),
      // Données utilisateur
      prisma.planche.findMany({ where: { userId }, orderBy: { nom: 'asc' }, include: { parcelleGeo: NOM_SEUL } }),
      prisma.culture.findMany({ where: { userId }, orderBy: { id: 'asc' } }),
      prisma.recolte.findMany({ where: { userId }, orderBy: { id: 'asc' } }),
      prisma.fertilisation.findMany({ where: { userId }, orderBy: { id: 'asc' } }),
      prisma.analyseSol.findMany({ where: { userId }, orderBy: { nom: 'asc' } }),
      prisma.objetJardin.findMany({ where: { userId }, orderBy: { id: 'asc' }, include: { parcelleGeo: NOM_SEUL } }),
      prisma.arbre.findMany({ where: { userId }, orderBy: { id: 'asc' }, include: { parcelleGeo: NOM_SEUL, zone: NOM_SEUL } }),
    ])

    // Nettoyer les données utilisateur (supprimer le champ userId pour l'export).
    // La date de création reste : l'import la recopie et reconnaît par elle une
    // ligne déjà là, au lieu de la créer en double (FB-RFW8YY). Une parcelle ou
    // une zone part avec son nom, seul repère dans un autre compte.
    const cleanPlanches = planches.map(({ parcelleGeo, ...p }) => ({ ...sansChamps(p, 'userId'), parcelleNom: parcelleGeo?.nom ?? null }))
    const cleanCultures = cultures.map((c) => sansChamps(c, 'userId', 'updatedAt', 'version'))
    const cleanRecoltes = recoltes.map((r) => sansChamps(r, 'userId', 'version'))
    const cleanFertilisations = fertilisations.map((f) => sansChamps(f, 'userId'))
    const cleanAnalyses = analyses.map((a) => sansChamps(a, 'userId'))
    const cleanObjetsJardin = objetsJardin.map(({ parcelleGeo, ...o }) => ({ ...sansChamps(o, 'userId', 'version'), parcelleNom: parcelleGeo?.nom ?? null }))
    const cleanArbres = arbres.map(({ parcelleGeo, zone, ...a }) => ({
      ...sansChamps(a, 'userId', 'updatedAt', 'version'), parcelleNom: parcelleGeo?.nom ?? null, zoneNom: zone?.nom ?? null,
    }))

    const data = {
      exportDate: new Date().toISOString(),
      version: '1.3',
      // Référentiels globaux
      familles,
      fournisseurs,
      // Revue 2026-10-20 — l'auteur d'une entrée partagée par un autre compte
      // sort sous le marqueur « communaute », jamais son id.
      especes: especes.map((e) => masquerEntree(e, userId)),
      varietes: varietes.map((v) => masquerFournisseurPrive(masquerEntree(v, userId), userId)),
      itps: itps.map((i) => masquerEntree(i, userId)),
      rotations,
      rotationDetails,
      // `userId` distingue une fiche de la ferme (reprise à l'import) du catalogue.
      fertilisants: fertilisants.map((f) => sansChamps(f, 'nomNormalise')),
      associations,
      associationDetails,
      // Données utilisateur
      planches: cleanPlanches,
      cultures: cleanCultures,
      recoltes: cleanRecoltes,
      fertilisations: cleanFertilisations,
      analyses: cleanAnalyses,
      objetsJardin: cleanObjetsJardin,
      arbres: cleanArbres,
    }

    // Statistiques
    const stats = {
      familles: familles.length,
      fournisseurs: fournisseurs.length,
      especes: especes.length,
      varietes: varietes.length,
      itps: itps.length,
      rotations: rotations.length,
      rotationDetails: rotationDetails.length,
      fertilisants: fertilisants.length,
      associations: associations.length,
      associationDetails: associationDetails.length,
      planches: planches.length,
      cultures: cultures.length,
      recoltes: recoltes.length,
      fertilisations: fertilisations.length,
      analyses: analyses.length,
      objetsJardin: objetsJardin.length,
      arbres: arbres.length,
    }

    if (format === 'json') {
      const filename = `gleba_export_${new Date().toISOString().split('T')[0]}.json`

      return new NextResponse(JSON.stringify({ ...data, stats }, null, 2), {
        headers: {
          'Content-Type': 'application/json',
          'Content-Disposition': `attachment; filename="${filename}"`,
        },
      })
    }

    return NextResponse.json({ error: 'Format non supporté. Utilisez json ou csv.' }, { status: 400 })
  } catch (error) {
    console.error('Erreur export:', error)
    return NextResponse.json(
      { error: "Erreur lors de l'export", details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}
