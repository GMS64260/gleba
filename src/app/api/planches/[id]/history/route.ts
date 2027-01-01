/**
 * API Historique d'une planche
 * GET /api/planches/[id]/history
 */

import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { resoudreIdPlanche } from '@/lib/planches/resolution'
import { PlancheHistory, CultureHistory, FertilisationHistory } from '@/lib/rotation'
import { requireAuthApi } from '@/lib/auth-utils'
import { decoderSegment } from '@/lib/segment-adresse'
import { etatCultureHistorique } from '@/lib/cultures/etat'
import type { UniteQuantite } from '@/lib/recolte/projection'
import { ajouterQuantite, formatQuantiteParUnite, partKg, type QuantiteParUnite } from '@/lib/recolte/quantites'
import { compterLignees } from '@/lib/recolte/lignee'
import { chargerApports } from '@/lib/fertilisation/charger-apports'
import { chargerBilansDePlanche } from '@/lib/fertilisation/charger-bilan'
import { surfaceRetenue } from '@/lib/planches/surface'
import { anneeCivile } from '@/lib/jour-civil'

interface Params {
  params: Promise<{ id: string }>
}

/** Plafond des campagnes remontées pour le bilan, quelle que soit la fenêtre demandée. */
const PROFONDEUR_DES_BILANS = 30

export async function GET(request: NextRequest, { params }: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const { id } = await params
    const plancheId = decoderSegment(id)

    const { searchParams } = new URL(request.url)
    const years = parseInt(searchParams.get('years') || '10', 10)
    const includeFertilisations = searchParams.get('includeFertilisations') !== 'false'

    const currentYear = new Date().getFullYear()
    const minYear = currentYear - years

    // Vérifier que la planche existe et appartient à l'utilisateur.
    // Le paramètre est un identifiant ; le nom reste accepté en repli.
    const resolu = await resoudreIdPlanche(prisma, plancheId, session!.user.id)
    const planche = resolu
      ? await prisma.planche.findUnique({ where: { id: resolu } })
      : null

    if (!planche) {
      return NextResponse.json({ error: 'Planche non trouvée' }, { status: 404 })
    }

    // Récupérer les cultures (use the real PK id)
    const cultures = await prisma.culture.findMany({
      where: {
        plancheId: planche.id,
        userId: session!.user.id,
        annee: { gte: minYear },
      },
      include: {
        espece: {
          include: {
            famille: true,
          },
        },
        variete: true,
        recoltes: {
          orderBy: { date: 'desc' },
        },
      },
      orderBy: [{ annee: 'desc' }, { datePlantation: 'desc' }],
    })

    // Transformer les cultures
    const culturesHistory: CultureHistory[] = cultures.map((c) => {
      // Ventilé par unité : additionner des tiges à des kilos n'a pas de sens.
      const totalParUnite = c.recoltes.reduce<QuantiteParUnite>(
        (acc, r) => ajouterQuantite(acc, (r.unite ?? 'kg') as UniteQuantite, r.quantite),
        {},
      )
      return {
        id: c.id,
        annee: c.annee || currentYear,
        especeId: c.especeId,
        especeNom: c.espece?.nom ?? c.especeId,
        familleId: c.espece.familleId,
        familleNom: c.espece.famille?.id || null,
        familleCouleur: c.espece.famille?.couleur || null,
        dateSemis: c.dateSemis,
        datePlantation: c.datePlantation,
        dateRecolte: c.dateRecolte,
        terminee: c.terminee,
        etat: etatCultureHistorique(c),
        recoltes: c.recoltes.map((r) => ({
          date: r.date,
          quantite: r.quantite,
          unite: r.unite,
        })),
        // Récoltes saisies : un lot scindé par une vente ou une sortie partielle
        // reste une récolte.
        nombreRecoltes: compterLignees(c.recoltes),
        totalRecolte: partKg(totalParUnite),
        totalRecolteTexte: formatQuantiteParUnite(totalParUnite),
      }
    })

    // Apports de la planche : fertilisations saisies au journal et lignes
    // importées, réunies. L'historique ne lisait que les secondes, donc jamais
    // l'apport qu'on venait de noter.
    let fertilisationsHistory: FertilisationHistory[] = []
    if (includeFertilisations) {
      const apports = await chargerApports(prisma, session!.user.id, { depuisAnnee: minYear, plancheIds: [planche.id] })
      fertilisationsHistory = apports.map((a) => ({
        cle: a.cle,
        source: a.source,
        id: a.id,
        date: a.date,
        fertilisantId: a.fertilisantId,
        fertilisantNom: a.libelle,
        quantite: a.quantite,
        unite: a.unite,
        kg: a.kg,
        n: a.n,
        p2o5: a.p2o5,
        k2o: a.k2o,
        nonCalcule: a.nonCalcule,
      }))
    }

    // Années disponibles : cultures ET fertilisations. Une année sans culture
    // mais avec un apport manquait au filtre (équipe debug, D206). Année civile
    // de la ferme, la même que celle du filtre à l'écran.
    const yearsAvailable = [...new Set([
      ...culturesHistory.map((c) => c.annee),
      ...fertilisationsHistory.flatMap((f) => anneeCivile(f.date) ?? []),
    ])].sort((a, b) => b - a)

    // Bilan de fumure de chaque campagne affichable : besoins des cultures, apports, écart. Une vivace
    // plantée il y a trois ans n'a de fiche qu'à son année de plantation et demande pourtant sa fumure
    // chaque année : toute campagne de la fenêtre lue se choisit dès qu'elle a une culture ou un apport,
    // même quand la fiche est plus ancienne que la fenêtre (une aspergeraie de douze ans).
    // Une ancienne fiche sans année se situe par ses dates.
    const debuts = includeFertilisations
      ? (await prisma.culture.aggregate({ where: { plancheId: planche.id, userId: session!.user.id }, _min: { annee: true, datePlantation: true, dateSemis: true } }))._min
      : null
    const anneesDeDebut = debuts ? [debuts.annee, anneeCivile(debuts.datePlantation), anneeCivile(debuts.dateSemis)].flatMap((a) => a ?? []) : []
    const plusAncienne = anneesDeDebut.length > 0 ? Math.min(...anneesDeDebut) : null
    const premiere = Math.max(Math.min(plusAncienne ?? currentYear, ...yearsAvailable, currentYear), minYear, currentYear - PROFONDEUR_DES_BILANS)
    const candidates = [...new Set([...yearsAvailable, ...Array.from({ length: currentYear - premiere + 1 }, (_, i) => premiere + i)])].sort((a, b) => b - a)
    const calcules = includeFertilisations ? await chargerBilansDePlanche(prisma, session!.user.id, planche.id, candidates) : []
    const bilans = calcules.filter((b) => yearsAvailable.includes(b.annee) || b.cultures.length > 0 || b.apports > 0)
    for (const { annee } of bilans) if (!yearsAvailable.includes(annee)) yearsAvailable.push(annee)
    yearsAvailable.sort((a, b) => b - a)

    const response: PlancheHistory = {
      plancheId: planche.nom,
      surfaceM2: surfaceRetenue(planche.largeur, planche.longueur, planche.surface) ?? null,
      cultures: culturesHistory,
      fertilisations: fertilisationsHistory,
      bilans,
      yearsAvailable,
    }

    return NextResponse.json(response)
  } catch (error) {
    console.error('Erreur GET history:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération de l\'historique' },
      { status: 500 }
    )
  }
}
