/**
 * API Route pour les cultures prévues
 * GET /api/planification/cultures-prevues
 */

import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi, getUserId } from '@/lib/auth-utils'
import { lireAnnee } from '@/lib/api/annee'
import { getCulturesPrevuesEtEtapesNonSuivies } from '@/lib/planification'
import { vueProposition } from '@/lib/rotation/vue-proposition'
import { chargerChevauchementsSaison } from '@/lib/cultures/chevauchements-planche'
import { nomAffichableItp } from '@/lib/itp-label'
import prisma from '@/lib/prisma'

export async function GET(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const userId = getUserId(session)
    const { searchParams } = new URL(request.url)

    // Année illisible (« abc », vide) : année courante, jamais NaN en base.
    const { annee } = lireAnnee(searchParams)
    const groupByDemande = searchParams.get('groupBy')
    const groupBy = groupByDemande === 'ilot' || groupByDemande === 'planche' ? groupByDemande : 'espece'
    const especeId = searchParams.get('especeId') || undefined
    const ilot = searchParams.get('ilot') || undefined
    const plancheId = searchParams.get('plancheId') || undefined

    const { cultures: culturesPrevues, etapesNonSuivies, cyclesSuggeres } = await getCulturesPrevuesEtEtapesNonSuivies(userId, annee, {
      especeId,
      ilot,
      plancheId,
      // Cette route alimente les listes et compteurs d'inventaire annuel :
      // une culture « En récolte » ou terminée doit y rester visible.
      includeAllCultures: true,
    })

    // Grouper selon le parametre
    let data = culturesPrevues
    const stats = {
      total: culturesPrevues.length,
      existantes: culturesPrevues.filter(c => c.existante).length,
      aCreer: culturesPrevues.filter(c => !c.existante).length,
      // QA cmv2r2rl8 — étapes de rotation de l'année que la planche ne suit pas
      // (occupée par d'autres espèces) : hors des listes, mais comptées.
      etapesNonSuivies: etapesNonSuivies.length,
      surfaceTotale: culturesPrevues.reduce((sum, c) => sum + c.surface, 0),
      parEspece: {} as Record<string, number>,
      parIlot: {} as Record<string, number>,
    }

    // Calculer les stats par espece et ilot
    for (const culture of culturesPrevues) {
      if (culture.especeId) {
        stats.parEspece[culture.especeId] = (stats.parEspece[culture.especeId] || 0) + 1
      }
      const ilotKey = culture.ilot || 'Sans ilot'
      stats.parIlot[ilotKey] = (stats.parIlot[ilotKey] || 0) + 1
    }

    // Trier selon le groupement
    if (groupBy === 'espece') {
      data = [...culturesPrevues].sort((a, b) => {
        const especeCompare = (a.especeId || '').localeCompare(b.especeId || '')
        if (especeCompare !== 0) return especeCompare
        return a.plancheId.localeCompare(b.plancheId)
      })
    } else if (groupBy === 'ilot') {
      data = [...culturesPrevues].sort((a, b) => {
        const ilotCompare = (a.ilot || '').localeCompare(b.ilot || '')
        if (ilotCompare !== 0) return ilotCompare
        return a.plancheId.localeCompare(b.plancheId)
      })
    } else if (groupBy === 'planche') {
      data = [...culturesPrevues].sort((a, b) => a.plancheId.localeCompare(b.plancheId))
    }

    // Seule la vue par planches dit si la planche est déjà prise, saison précédente comprise.
    const chevauchements = groupBy === 'planche'
      ? await chargerChevauchementsSaison(prisma, userId, annee, culturesPrevues, cyclesSuggeres)
      : null

    // Résoudre un NOM lisible pour les FK especeId / itpId : pour une entrée
    // perso, la FK est un cuid opaque, le nom affichable est dans `nom` (pour
    // l'officiel, nom = id). On construit des Map id→nom (même motif que la Map
    // de couleurs des espèces ailleurs dans la planification) et on expose
    // especeNom / itpNom en plus — sans toucher especeId (clé de group/tri).
    const lignesNommees = [...culturesPrevues, ...etapesNonSuivies]
    const especeIds = [...new Set(lignesNommees.map(c => c.especeId).filter(Boolean) as string[])]
    const itpIds = [...new Set(lignesNommees.map(c => c.itpId).filter(Boolean) as string[])]
    const [especes, itps] = await Promise.all([
      especeIds.length
        ? prisma.espece.findMany({ where: { id: { in: especeIds } }, select: { id: true, nom: true } })
        : Promise.resolve([]),
      itpIds.length
        ? prisma.iTP.findMany({
            where: { id: { in: itpIds } },
            select: {
              id: true, nom: true, userId: true, especeId: true, modeDemarrage: true, typePlanche: true,
              espece: { select: { id: true, nom: true } },
            },
          })
        : Promise.resolve([]),
    ])
    const especeNomMap = new Map(especes.map(e => [e.id, e.nom]))
    // Même nom que la liste des itinéraires, pas l'identifiant « Tomate-ete-serre ».
    const itpNomMap = new Map(itps.map(i => [i.id, nomAffichableItp(i)]))

    const dataAvecNoms = data.map(c => ({
      ...c,
      // Ce que cette ligne montre, à rendre avec sa création (`vueProposition`).
      vue: vueProposition(c),
      especeNom: c.especeId ? (especeNomMap.get(c.especeId) ?? c.especeId) : null,
      itpNom: c.itpId ? (itpNomMap.get(c.itpId) ?? c.itpId) : null,
      ...(chevauchements && {
        chevauche: (chevauchements.get(c) ?? []).map(({ especeId, nom, saison, du, au }) => ({
          especeId, especeNom: nom ?? (especeId ? especeNomMap.get(especeId) ?? especeId : null), saison, du, au,
        })),
      }),
    }))

    const etapesNonSuiviesAvecNoms = etapesNonSuivies.map(e => ({
      ...e,
      vue: vueProposition(e),
      especeNom: e.especeId ? (especeNomMap.get(e.especeId) ?? e.especeId) : null,
      itpNom: e.itpId ? (itpNomMap.get(e.itpId) ?? e.itpId) : null,
    }))

    return NextResponse.json({
      data: dataAvecNoms,
      etapesNonSuivies: etapesNonSuiviesAvecNoms,
      stats,
      annee,
      groupBy,
    })
  } catch (error) {
    console.error('GET /api/planification/cultures-prevues error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération des cultures prévues', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}
