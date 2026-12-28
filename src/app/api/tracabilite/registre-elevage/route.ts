/**
 * API Registre d'Elevage - Document reglementaire
 * GET /api/tracabilite/registre-elevage?annee=2026
 *
 * Obligation legale francaise : enregistrement chronologique des entrees,
 * sorties, naissances et deces de tous les animaux.
 */

import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { reconstituerEffectifsLots } from '@/lib/elevage/effectif'
import { mouvementsEffectifRegistre } from '@/lib/elevage/effectif-au-jour.server'
import { animalNeSurExploitation } from '@/lib/elevage/declarations-reglementaires'
import { deviseCouranteExploitation } from '@/lib/comptabilite/devise-reglement'
import { formatMontantDevise, formatNombre } from '@/lib/format-utils'

interface RegistreEntry {
  date: string
  type: 'entree' | 'sortie' | 'naissance' | 'deces' | 'soin'
  animal: string
  espece: string
  identifiant: string
  detail: string
  lot: string
}

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)
    const annee = parseInt(searchParams.get('annee') || new Date().getFullYear().toString())
    const userId = session.user.id
    const startOfYear = new Date(annee, 0, 1)
    const endOfYear = new Date(annee, 11, 31, 23, 59, 59)

    const [animaux, naissances, soins, lots, lotsReformes, abattages, exploitation] = await Promise.all([
      // Tous les animaux avec mouvements dans l'annee
      prisma.animal.findMany({
        where: {
          userId,
          OR: [
            { dateArrivee: { gte: startOfYear, lte: endOfYear } },
            { dateSortie: { gte: startOfYear, lte: endOfYear } },
          ],
        },
        include: {
          especeAnimale: { select: { nom: true } },
          lot: { select: { nom: true } },
          ficheNaissance: { select: { id: true } },
        },
        orderBy: { dateArrivee: 'asc' },
      }),

      // Naissances de l'annee
      prisma.naissanceAnimale.findMany({
        where: {
          userId,
          date: { gte: startOfYear, lte: endOfYear },
        },
        include: {
          mere: {
            select: {
              nom: true,
              identifiant: true,
              especeAnimale: { select: { nom: true } },
            },
          },
        },
        orderBy: { date: 'asc' },
      }),

      // Soins de l'annee (carnet sanitaire)
      prisma.soinAnimal.findMany({
        where: {
          userId,
          fait: true,
          date: { gte: startOfYear, lte: endOfYear },
        },
        include: {
          animal: { select: { nom: true, identifiant: true } },
          lot: { select: { nom: true } },
        },
        orderBy: { date: 'asc' },
      }),

      // Lots avec mouvements
      prisma.lotAnimaux.findMany({
        where: {
          userId,
          dateArrivee: { gte: startOfYear, lte: endOfYear },
        },
        include: {
          especeAnimale: { select: { nom: true } },
        },
        orderBy: { dateArrivee: 'asc' },
      }),

      // Lots réformés dans l'année — sorties omises auparavant (audit #40)
      prisma.lotAnimaux.findMany({
        where: {
          userId,
          dateReforme: { gte: startOfYear, lte: endOfYear },
        },
        include: {
          especeAnimale: { select: { nom: true } },
        },
        orderBy: { dateReforme: 'asc' },
      }),

      // Abattages de l'année (individuels ou par lot) — sorties omises
      // auparavant (audit #40). On exclut les abattages annulés.
      prisma.abattage.findMany({
        where: {
          userId,
          dateAnnulation: null,
          date: { gte: startOfYear, lte: endOfYear },
        },
        include: {
          animal: { select: { nom: true, identifiant: true, especeAnimale: { select: { nom: true } } } },
          lot: { select: { nom: true, especeAnimale: { select: { nom: true } } } },
        },
        orderBy: { date: 'asc' },
      }),
      prisma.exploitation.findUnique({ where: { userId }, select: { devise: true, territoire: true } }),
    ])
    const montant = (valeur: number) => formatMontantDevise(valeur, deviseCouranteExploitation(exploitation))

    // Construire les entrees du registre chronologiquement
    const entries: RegistreEntry[] = []

    // Un événement, une ligne (revue du 2026-11-04) :
    // - un animal abattu est sorti par la ligne de son abattage, plus détaillée ;
    //   sa fiche n'ajoute pas une seconde sortie ;
    // - un petit né sur l'exploitation est entré par la ligne de sa naissance ;
    //   sa fiche n'ajoute pas une « entrée, provenance inconnue ».
    const sortisParAbattage = new Set(abattages.map((ab) => ab.animalId).filter((id): id is number => id != null))

    // Entrees individuelles
    animaux.forEach(a => {
      const neIci = animalNeSurExploitation(a)
      // Né ici avec sa fiche de petit : déjà inscrit par la naissance de sa mère.
      if (a.dateArrivee && a.dateArrivee >= startOfYear && a.dateArrivee <= endOfYear && !(neIci && a.ficheNaissance)) {
        entries.push({
          date: a.dateArrivee.toISOString(),
          // Né ici sans naissance saisie : c'est une naissance, pas une entrée.
          type: neIci ? 'naissance' : 'entree',
          animal: a.nom || '-',
          espece: a.especeAnimale.nom,
          identifiant: a.identifiant || '-',
          detail: neIci
            ? "Né sur l'exploitation"
            : `Provenance : ${a.provenance || 'inconnue'}${a.prixAchat ? ` - ${montant(a.prixAchat)}` : ''}`,
          lot: a.lot?.nom || '-',
        })
      }
      if (a.dateSortie && a.dateSortie >= startOfYear && a.dateSortie <= endOfYear && !sortisParAbattage.has(a.id)) {
        entries.push({
          date: a.dateSortie.toISOString(),
          type: a.statut === 'mort' ? 'deces' : 'sortie',
          animal: a.nom || '-',
          espece: a.especeAnimale.nom,
          identifiant: a.identifiant || '-',
          detail: `${a.statut}${a.causeSortie ? ` - Cause : ${a.causeSortie}` : ''}`,
          lot: a.lot?.nom || '-',
        })
      }
    })

    // Entrees par lot
    lots.forEach(l => {
      // Un lot ouvert vide (quantité initiale 0, crédité par ses naissances)
      // n'a fait entrer aucune tête : pas de ligne d'entrée.
      if (l.dateArrivee && l.quantiteInitiale > 0) {
        entries.push({
          date: l.dateArrivee.toISOString(),
          type: 'entree',
          animal: l.nom || `Lot #${l.id}`,
          espece: l.especeAnimale.nom,
          identifiant: `Lot ${l.quantiteInitiale} tête${l.quantiteInitiale > 1 ? 's' : ''}`,
          detail: `Provenance : ${l.provenance || 'inconnue'}${l.prixAchatTotal ? ` - ${montant(l.prixAchatTotal)}` : ''}`,
          lot: l.nom || `Lot #${l.id}`,
        })
      }
    })

    // Sorties par lot réformé.
    // Revue 2026-10-20 — têtes sorties à la réforme = effectif reconstitué du
    // lot (même règle que la déclaration de sortie,
    // `declarations-reglementaires.server.ts`), pas le compteur stocké
    // `quantiteActuelle`, qui dérive (la mort d'une fiche rattachée ne le
    // décrémente pas : il inscrivait une tête fantôme). L'effectif n'est pas
    // daté, mais un lot ne se réforme qu'une fois son effectif reconstitué
    // soldé (409 LOT_NON_SOLDE de PATCH /api/elevage/lots, sauf forçage) : il
    // vaut donc les têtes restées au lot le jour de la réforme. À 0, les têtes
    // sont sorties par leurs propres mouvements, déjà inscrits : la ligne
    // garde la réforme sans annoncer « 0 tête ».
    const effectifsReformes = await reconstituerEffectifsLots(userId, lotsReformes)
    lotsReformes.forEach(l => {
      if (l.dateReforme) {
        const tetes = effectifsReformes.get(l.id)?.effectifCalcule ?? l.quantiteActuelle
        const libelleTetes = `${tetes} tête${tetes > 1 ? 's' : ''}`
        entries.push({
          date: l.dateReforme.toISOString(),
          type: 'sortie',
          animal: l.nom || `Lot #${l.id}`,
          espece: l.especeAnimale.nom,
          identifiant: tetes > 0 ? `Lot ${libelleTetes}` : 'Lot soldé',
          detail: tetes > 0
            ? `Réforme du lot (${libelleTetes})`
            : 'Réforme du lot : aucune tête restante, sorties inscrites par leurs propres mouvements',
          lot: l.nom || `Lot #${l.id}`,
        })
      }
    })

    // Abattages (sorties)
    abattages.forEach(ab => {
      const espece = ab.animal?.especeAnimale?.nom || ab.lot?.especeAnimale?.nom || '-'
      const nom = ab.animal?.nom || ab.animal?.identifiant || ab.lot?.nom || 'animal'
      entries.push({
        date: ab.date.toISOString(),
        type: 'sortie',
        animal: nom,
        espece,
        identifiant: ab.animal?.identifiant || (ab.lot ? `Lot (${ab.quantite} tête${ab.quantite > 1 ? 's' : ''})` : '-'),
        detail: `Abattage${ab.quantite > 1 ? ` (${ab.quantite} têtes)` : ''} - ${ab.destination}${ab.poidsCarcasse ? ` - ${formatNombre(ab.poidsCarcasse, 3)} kg carcasse` : ''}`,
        lot: ab.lot?.nom || '-',
      })
    })

    // Entrées, sorties et comptages notés en nombre
    for (const m of await mouvementsEffectifRegistre(userId, annee)) {
      const tetes = Math.abs(m.quantite)
      entries.push({
        date: m.date.toISOString(),
        type: m.nature === 'mort' ? 'deces' : m.quantite > 0 ? 'entree' : 'sortie',
        animal: m.lot,
        espece: m.espece,
        identifiant: `Lot (${tetes} tête${tetes > 1 ? 's' : ''})`,
        detail: m.motif,
        lot: m.lot,
      })
    }

    // Naissances
    naissances.forEach(n => {
      entries.push({
        date: n.date.toISOString(),
        type: 'naissance',
        animal: n.mere ? (n.mere.nom || n.mere.identifiant || '-') : '-',
        espece: n.mere?.especeAnimale.nom || '-',
        identifiant: '-',
        detail: `${n.nombreNes} né(s), ${n.nombreVivants} vivant(s)${n.nombreMales ? ` (${n.nombreMales}M/${n.nombreFemelles || 0}F)` : ''}`,
        lot: '-',
      })
    })

    // Soins (carnet sanitaire)
    soins.forEach(s => {
      entries.push({
        date: s.date.toISOString(),
        type: 'soin',
        animal: s.animal ? (s.animal.nom || s.animal.identifiant || '-') : '-',
        espece: '-',
        identifiant: s.animal?.identifiant || '-',
        detail: `${s.type}${s.produit ? ` - ${s.produit}` : ''}${s.description ? ` - ${s.description}` : ''}`,
        lot: s.lot?.nom || '-',
      })
    })

    // Trier chronologiquement
    entries.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())

    // Params utilisateur pour en-tete
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { name: true },
    }).catch((e) => { console.error('GET /api/tracabilite/registre-elevage error:', e); return null })

    return NextResponse.json({
      annee,
      ferme: {
        nom: user?.name || 'Ma ferme',
        siret: '',
        adresse: '',
      },
      entries,
      stats: {
        totalEntrees: entries.filter(e => e.type === 'entree').length,
        totalSorties: entries.filter(e => e.type === 'sortie').length,
        totalNaissances: entries.filter(e => e.type === 'naissance').length,
        totalDeces: entries.filter(e => e.type === 'deces').length,
        totalSoins: entries.filter(e => e.type === 'soin').length,
      },
    })
  } catch (error) {
    console.error('GET /api/tracabilite/registre-elevage error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la génération du registre', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}
