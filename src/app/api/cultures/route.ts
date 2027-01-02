/**
 * API Routes pour les Cultures
 * GET /api/cultures - Liste des cultures (avec filtres, pagination, tri)
 * POST /api/cultures - Créer une culture
 */

import { createHash } from 'node:crypto'
import { contientLitteral } from '@/lib/recherche/like'
import { idsSansAccent } from '@/lib/recherche/sans-accent.server'
import { normalizeReferentielKey } from '@/lib/normalize'
import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import prisma from '@/lib/prisma'
import { createCultureSchema, normaliserDatesCreationCulture, validateCultureDates } from '@/lib/validations'
import { dateJourSeul } from '@/lib/jour-civil'
import { Prisma } from '@prisma/client'
import { requireAuthApi } from '@/lib/auth-utils'
import { getActeurId } from '@/lib/exploitation/garde-session'
import { avertissementsChevauchementPlanche, evaluerOccupationPlanche } from '@/lib/planche-validation'
import { selectCulturesOccupation, vivaceACreer } from '@/lib/planches/occupation'
import { ensurePlaceholderVariete } from '@/lib/varietes'
import { invalidateKpi } from '@/lib/kpi'
import { checkRotationViolation } from '@/lib/rotation-check'
import { estEtatCulture, etatCulture, whereEtatCulture } from '@/lib/cultures/etat'
import { idsCulturesReportees } from '@/lib/cultures/cultures-reportees'
import { ecrituresPassageAFait, ETAPES, type EtatEtapes } from '@/lib/cultures/execution'
import { debutOccupation, finDeCycle, finRecolteDepuisItp } from '@/lib/cultures/fenetre-recolte'
import type { AlerteSaisonCulture } from '@/lib/cultures/saison-culture'
import { whereItpUtilisable } from '@/lib/itp-acces'
import { avertissementItpPlanche, verdictItpPlanche } from '@/lib/cultures/itp-planche'
import { nomAffichableItp } from '@/lib/itp-label'
import { visibiliteReferentiel } from '@/lib/referentiel-communaute'
import { masquerReferentielsEmbarques } from '@/lib/referentiel-embarque'
import { appliquerDecalageItp, decalageItpPourLecteur } from '@/lib/calendrier-climat'
import { zoneEffectiveUser } from '@/lib/terroir'
import { type UniteQuantite } from '@/lib/recolte/projection'
import { ajouterQuantite, arrondirQuantitesPesees, partKg, type QuantiteParUnite } from '@/lib/recolte/quantites'
import { chargerSurchargesRendement, rendementEffectif } from '@/lib/recolte/rendement-effectif'
import { quantiteCultureACreer } from '@/lib/cultures/quantite-plants'
import { lireAnneeFiltre, lireParametresListe } from '@/lib/cultures/pagination-liste'
import { ordonnerPourSaisieRecolte } from '@/lib/cultures/tri-recolte'
import { jourCivilStocke, jourLocalISO } from '@/lib/jour-civil'
import { aIrriguerALaCreation } from '@/lib/cultures/a-irriguer'
import { verrouillerOccupationExploitation } from '@/lib/cultures/occupation-modification'
import { compterLignees } from '@/lib/recolte/lignee'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'

/** Colonnes de `Culture` sur lesquelles la liste peut être triée. */
const TRIS_CULTURE = Object.values(Prisma.CultureScalarFieldEnum)

// GET /api/cultures
export async function GET(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)

    // Pagination et tri, bornés (une valeur inexploitable retombe sur le défaut)
    const { page, pageSize, skip, sortBy, sortOrder } = lireParametresListe(searchParams, {
      taillePageDefaut: 50,
      trisPermis: TRIS_CULTURE,
      triDefaut: 'id',
      ordreDefaut: 'desc',
    })

    // Filtres
    const search = searchParams.get('search') || ''
    const annee = lireAnneeFiltre(searchParams.get('annee'))
    const especeId = searchParams.get('especeId')
    const varieteId = searchParams.get('varieteId') || searchParams.get('variete')
    const plancheId = searchParams.get('plancheId')
    const etat = searchParams.get('etat') // Planifiée, Semée, Plantée, En recolte, Terminée
    // Cultures non terminées seulement (saisie de récolte) : filtrer après
    // coup une page triée par identifiant laissait de côté les plus anciennes.
    const enCours = searchParams.get('enCours') === '1'
    // Saisie de récolte : prêtes à récolter d'abord, sur l'ensemble des
    // cultures et non sur la page reçue. `jour` est le jour du navigateur.
    const triRecolte = searchParams.get('tri') === 'recolte'
    const jourTri = jourCivilStocke(searchParams.get('jour')) ?? jourLocalISO(new Date())

    // Construction du where - FILTRE PAR USER
    const where: Prisma.CultureWhereInput = {
      userId: session!.user.id,
    }

    if (search) {
      // Texte littéral : « % » et « _ » saisis ne sont pas des jokers (D229).
      const motif = contientLitteral(search)
      const cle = normalizeReferentielKey(search)
      where.OR = [
        { espece: { id: motif } },
        { variete: { id: motif } },
        // Espèce ou variété personnelle : identifiant opaque, le nom vit dans `nom`.
        { espece: { nom: motif } },
        { variete: { nom: motif } },
        // « epinard » sans accent, « chou fleur » sans tiret (FB-8V5XOQ).
        ...(cle ? [{ espece: { nomNormalise: contientLitteral(cle) } }, { variete: { nomNormalise: contientLitteral(cle) } }] : []),
        { planche: { nom: motif } },
        { plancheId: { in: (await idsSansAccent(session!.user.id, search, ['planche'])).planche } },
        { notes: motif },
      ]
    }

    // Conditions ajoutées en AND : le OR de `where` est celui de la recherche.
    const conditions: Prisma.CultureWhereInput[] = []

    if (annee != null) {
      // `reportees=1` : l'année en cours montre aussi les cultures des années
      // passées encore en place, celles que comptent ses indicateurs.
      const reportees = searchParams.get('reportees') === '1' ? await idsCulturesReportees(session!.user.id, annee) : []
      if (reportees.length > 0) conditions.push({ OR: [{ annee }, { id: { in: reportees } }] })
      else where.annee = annee
    }

    if (especeId) {
      where.especeId = especeId
    }

    if (varieteId) {
      where.varieteId = varieteId
    }

    if (plancheId) {
      where.plancheId = plancheId
    }

    if (enCours) {
      where.terminee = null
    }

    // Filtre par état (calculé). QA cmsp59tdu — le filtre est le miroir exact
    // de la cascade d'affichage (whereEtatCulture/etatCulture), sinon l'onglet
    // « Planifiées » liste des cultures marquées « En récolte ».
    if (estEtatCulture(etat)) conditions.push(whereEtatCulture(etat))
    if (conditions.length > 0) where.AND = conditions

    // Tri « récolte » : l'ordre dépend du jour, il se calcule donc sur les
    // seuls identifiants et dates, puis la page est lue par identifiants.
    let idsPage: number[] | null = null
    if (triRecolte) {
      const toutes = await prisma.culture.findMany({ where, select: { id: true, dateRecolte: true } })
      idsPage = ordonnerPourSaisieRecolte(toutes, jourTri)
        .slice(skip, skip + pageSize)
        .map((c) => c.id)
    }

    // Requête avec comptage
    const [lues, total] = await Promise.all([
      prisma.culture.findMany({
        where: idsPage ? { ...where, id: { in: idsPage } } : where,
        include: {
          espece: {
            include: { famille: true },
          },
          variete: true,
          itp: true,
          planche: true,
          recoltes: {
            // `unite` : une récolte peut être comptée en tiges, pièces ou
            // bottes depuis le 2026-08-20. Sommer `quantite` sans elle
            // mélangerait les unités dans `totalRecolte`.
            select: { id: true, recolteOrigineId: true, quantite: true, unite: true },
          },
        },
        // Départage par identifiant : sans lui, les ex-aequo d'un tri (même
        // année, même date) changent de page d'une lecture à l'autre.
        ...(idsPage ? {} : { orderBy: sortBy === 'id' ? { id: sortOrder } : [{ [sortBy]: sortOrder }, { id: sortOrder }], skip, take: pageSize }),
      }),
      prisma.culture.count({ where }),
    ])
    const rang = new Map(idsPage?.map((id, index) => [id, index]))
    const cultures = idsPage ? [...lues].sort((a, b) => rang.get(a.id)! - rang.get(b.id)!) : lues

    // Rendement effectif : celui déclaré par la ferme prime sur le catalogue.
    // Résolu ici pour que l'écran de saisie de récolte estime dans la bonne
    // unité sans avoir à interroger une seconde route.
    const surcharges = await chargerSurchargesRendement(
      session!.user.id,
      [...new Set(cultures.map((c) => c.especeId).filter(Boolean))],
    )

    // Ajouter les champs calculés
    const culturesWithComputed = cultures.map((culture) => {
      const recolteParUnite: QuantiteParUnite = {}
      for (const r of culture.recoltes) {
        ajouterQuantite(recolteParUnite, (r.unite ?? 'kg') as UniteQuantite, r.quantite)
      }
      const effectif = rendementEffectif(culture.espece, surcharges.get(culture.especeId))
      return {
      ...culture,
      // Identifiant local stable pour reprendre une pesée, y compris si deux
      // personnes utilisent la même tablette sur la même exploitation.
      ...(triRecolte && {
        porteePesee: createHash('sha256')
          .update(JSON.stringify([getActeurId(session), session!.user.id, culture.id])).digest('hex'),
      }),
      // Récoltes saisies, pas lignes : une sortie partielle scinde un lot.
      _count: { recoltes: compterLignees(culture.recoltes) },
      espece: culture.espece
        ? {
            ...culture.espece,
            rendement: effectif.rendement,
            uniteRendement: effectif.uniteRendement,
            rendementCatalogue: culture.espece.rendement,
            uniteRendementCatalogue: culture.espece.uniteRendement,
            origineRendement: effectif.origine,
          }
        : culture.espece,
      // Calcul de l'état
      etat: etatCulture(culture),
      // Total récolté : part en kilos (nom et sens historiques) + ventilation.
      // Au gramme : c'est un cumul de pesées, pas une estimation.
      totalRecolte: partKg(arrondirQuantitesPesees(recolteParUnite)),
      totalRecolteParUnite: arrondirQuantitesPesees(recolteParUnite),
      // Calcul du type
      type: culture.espece?.vivace
        ? 'Vivace'
        : culture.dateSemis && culture.datePlantation && culture.dateRecolte
          ? 'Semis pépinière'
          : culture.dateSemis && culture.dateRecolte
            ? 'Semis en place'
            : culture.datePlantation && culture.dateRecolte
              ? 'Plant'
              : 'Non défini',
      }
    })

    // Espèce, variété et ITP embarqués : jamais l'id de l'auteur d'une entrée
    // partagée par un autre compte (revue 2026-10-20).
    return NextResponse.json({
      data: masquerReferentielsEmbarques(culturesWithComputed, session!.user.id),
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    })
  } catch (error) {
    console.error('GET /api/cultures error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération des cultures' },
      { status: 500 }
    )
  }
}

// POST /api/cultures
/** La place lue avant le verrou a été prise par une création concurrente. */
class OccupationPriseEntreTemps extends Error {}

// La culture gardée sous sa clé peut avoir été supprimée depuis : ressaisie, elle est alors créée de nouveau.
// Sa portée part avec les lectures des écrans qui la créent (`GET /api/planches`, `GET /api/especes`) :
// réponse perdue, formulaire rechargé, le même semis ressaisi comptait deux fois (fiche du 2026-12-31).
export const POST = creationRejouable(creer, {
  encoreLa: async (corps, userId) => {
    const id = corps && typeof corps === 'object' && !Array.isArray(corps) ? corps.id : null
    return typeof id !== 'number' || (await prisma.culture.count({ where: { id, userId } })) > 0
  },
})

async function creer(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const body = await request.json()

    // Validation
    const validationResult = createCultureSchema.safeParse(body)
    if (!validationResult.success) {
      console.error('❌ Zod validation failed:', validationResult.error.flatten())
      return NextResponse.json(
        { error: 'Données invalides', details: validationResult.error.flatten() },
        { status: 400 }
      )
    }

    const data = validationResult.data

    // Parité avec le PUT (fix efa206f) : un input type=date envoie
    // « YYYY-MM-DD », Prisma exige un DateTime — normaliser avant insertion.
    // Ticket QA cmvnulry1 (2026-10-25) : un instant reçu (« 2027-04-11T22:00Z »,
    // minuit à Paris) est ramené à son jour civil, écrit à minuit UTC.
    const champDateInvalide = normaliserDatesCreationCulture(data)
    if (champDateInvalide) {
      return NextResponse.json(
        { error: `Date invalide pour ${champDateInvalide}` },
        { status: 400 }
      )
    }

    // Friction 2026-08-23 — une culture peut naître avec un semis ou une
    // plantation déjà réalisés (case « déjà fait » des formulaires de
    // création). La création devient alors un chemin de complétion comme les
    // autres et passe par le même SSOT : une étape faite ne porte jamais une
    // date future — elle est recalée au jour courant et le plan mémorisé,
    // exactement comme au PATCH rapide (lib/cultures/execution.ts).
    const etatCreation: EtatEtapes = {
      dateSemis: (data.dateSemis as Date | null) ?? null,
      datePlantation: (data.datePlantation as Date | null) ?? null,
      dateRecolte: (data.dateRecolte as Date | null) ?? null,
    }
    for (const etape of ETAPES) {
      if (data[etape] === true) {
        Object.assign(data, ecrituresPassageAFait(etatCreation, etape))
      }
    }

    // Vérifier que l'espèce existe ET qu'elle est visible par cet utilisateur.
    //
    // L'ITP était résolu sous la règle « visible et actif » ; l'espèce l'était
    // par un `findUnique` nu, donc une culture pouvait être rattachée à l'espèce
    // PRIVÉE d'un autre membre — et la réponse en renvoyait la fiche.
    const espece = await prisma.espece.findFirst({
      where: { AND: [{ id: data.especeId }, visibiliteReferentiel(session!.user.id)] },
    })

    if (!espece) {
      return NextResponse.json(
        { error: `L'espèce « ${data.especeId} » n'est pas disponible : introuvable ou privée.` },
        { status: 400 }
      )
    }

    // La variété doit être visible ET appartenir à CETTE espèce.
    //
    // Elle n'était vérifiée nulle part : un POST avec
    // { especeId: 'Carotte', varieteId: 'Tomate Marmande' } créait une culture
    // « Carotte / Tomate Marmande », affichée telle quelle dans la liste et sur
    // la planche, et l'écran Semences lisait ensuite le stock de graines de la
    // tomate pour une carotte.
    if (data.varieteId) {
      const variete = await prisma.variete.findFirst({
        where: {
          AND: [
            { id: data.varieteId, especeId: data.especeId },
            visibiliteReferentiel(session!.user.id),
          ],
        },
        select: { id: true },
      })
      if (!variete) {
        return NextResponse.json(
          {
            error: `La variété « ${data.varieteId} » n'est pas disponible pour l'espèce « ${data.especeId} » : introuvable, privée, ou rattachée à une autre espèce.`,
          },
          { status: 400 }
        )
      }
    }

    // PROMPT 12 — Détection de violation de rotation.
    // Le client envoie `confirmRotation: true` pour ignorer le warning et créer
    // quand même (la culture est alors flaggée rotation_violee=true).
    const confirmRotation = body.confirmRotation === true
    const rotationCheck = await checkRotationViolation(
      data.plancheId ?? null,
      data.especeId,
      data.annee ?? new Date().getFullYear(),
      session!.user.id
    )
    if (rotationCheck && !confirmRotation) {
      return NextResponse.json(
        {
          warning: rotationCheck.message,
          rotationViolation: rotationCheck,
        },
        { status: 409 }
      )
    }

    // Récupérer l'ITP si fourni (pour validation dates et calcul stock).
    //
    // La lecture était un `findUnique` nu : n'importe quel identifiant faisait
    // l'affaire, y compris l'itinéraire PRIVÉ d'un autre membre (que la réponse
    // aurait ensuite exposé via `include: { itp }`) ou un itinéraire retiré du
    // service. La règle appliquée partout ailleurs dans le référentiel —
    // visible ET actif — vaut aussi pour ce chemin d'écriture.
    let itp = null
    if (data.itpId) {
      itp = await prisma.iTP.findFirst({
        where: { AND: [{ id: data.itpId }, whereItpUtilisable(session!.user.id)] },
        select: {
          id: true,
          nom: true,
          especeId: true,
          modeDemarrage: true,
          // Conduite imposée, confrontée au type de la planche (ticket cmv4z6yhg).
          typePlanche: true,
          userId: true,
          zoneClimat: true,
          semaineSemis: true,
          semainePlantation: true,
          semaineRecolte: true,
          // Fenêtre de récolte (2026-08-26) : ces deux champs existaient au
          // référentiel — 767 ITP sur 773 portent une durée — et n'étaient lus
          // par aucun chemin du maraîchage.
          semaineRecolteFin: true,
          dureeRecolte: true,
          // Fenêtre d'implantation et opération (2026-10-25) : l'alerte de
          // saison compare la date d'implantation saisie à cette fenêtre.
          semaineImplantationDebut: true,
          semaineImplantationFin: true,
          implantation: true,
          espacementRangs: true,
          nbGrainesPlant: true,
          doseSemis: true,
        },
      })
      if (!itp) {
        return NextResponse.json(
          {
            error: `L'itinéraire technique « ${data.itpId} » n'est pas disponible : introuvable, privé, ou retiré du service.`,
          },
          { status: 400 }
        )
      }
      if (itp.especeId && itp.especeId !== data.especeId) {
        return NextResponse.json(
          { error: "Choisissez un itinéraire technique de la même espèce que la culture.", champ: 'itpId' },
          { status: 400 }
        )
      }
    }

    // Les dates proposées par les formulaires sont calculées sur les semaines
    // TRANSPOSÉES vers la zone de l'exploitation (`/api/itps?calibre=1`). Les
    // comparer aux semaines brutes de la source produisait un écart mécanique
    // pouvant franchir la tolérance de ±28 jours, donc un avertissement
    // « hors fenêtre ITP » sur des dates que l'application venait elle-même de
    // préremplir. On valide dans le même référentiel que celui affiché.
    const itpCalibre = itp
      ? appliquerDecalageItp(
          itp,
          decalageItpPourLecteur(
            itp,
            await zoneEffectiveUser(prisma, session!.user.id),
            session!.user.id
          )
        )
      : null

    // Fenêtre de récolte (2026-08-26) : le client peut la fournir, sinon elle se
    // DÉRIVE de l'itinéraire — `dureeRecolte`, à défaut le couple
    // `semaineRecolte`/`semaineRecolteFin`. La dérivation se fait sur l'ITP
    // CALIBRÉ, dans le même référentiel de semaines que les dates préremplies.
    // Sans référentiel qui dise la durée, on ne pose rien : une fenêtre inventée
    // repousserait silencieusement une échéance réelle.
    if (data.finRecolte == null) {
      const finDerivee = finRecolteDepuisItp(
        (data.dateRecolte as Date | null) ?? null,
        itpCalibre ?? itp
      )
      // Dérivée en jours locaux (`setDate`) : ramenée au jour seul, comme les
      // dates reçues (cmvnulry1).
      if (finDerivee) data.finRecolte = dateJourSeul(finDerivee)
    }

    // Ticket QA cmvnpkkhp (2026-10-25) — l'assistant « Semer » n'envoyait pas
    // la quantité qu'il affichait (« ~159 plants ») : la culture naissait sans
    // nombre de plants, quand Planification > Plants le recalculait depuis les
    // rangs, la longueur et l'espacement. La route déduit la quantité absente
    // par la même règle que tous les écrans, quel que soit le client.
    data.quantite = quantiteCultureACreer(data)

    // Audit Marc 2026-05-14 — Bug 04 : remonter les warnings dates/ITP
    // au client (non bloquant). Le client peut alors afficher un toast
    // explicite "Semis le 01/06 hors fenêtre ITP recommandée (mars–avril)".
    const dateWarnings: string[] = []
    // Date d'implantation hors de la fenêtre de l'ITP (2026-10-25, aubergine
    // plantée un 25 octobre) : non bloquant, renvoyé structuré pour l'écran.
    let alerteSaison: AlerteSaisonCulture | null = null
    // Sans aucune date, la culture n'entre ni au calendrier ni dans les tâches :
    // le dire, au lieu de laisser croire qu'elle est planifiée.
    if (!data.dateSemis && !data.datePlantation && !data.dateRecolte) {
      dateWarnings.push(
        "Cette culture n'a aucune date : elle n'apparaîtra ni dans le calendrier ni dans les tâches. Ajoutez une date de semis ou de plantation sur sa fiche."
      )
    } else {
      try {
        const annee = data.annee || new Date().getFullYear()
        const dateValidation = validateCultureDates({
          dateSemis: data.dateSemis,
          datePlantation: data.datePlantation,
          dateRecolte: data.dateRecolte,
          finRecolte: data.finRecolte,
          itp: itpCalibre,
          annee,
        })

        // Les erreurs étaient seulement journalisées : une récolte antérieure à
        // la plantation, ou un semis postérieur, passaient sans le moindre
        // signal (friction constatée le 2026-07-30). On refuse désormais.
        if (!dateValidation.valid) {
          return NextResponse.json(
            {
              error: dateValidation.errors.join(' '),
              errors: dateValidation.errors,
            },
            { status: 400 }
          )
        }
        dateWarnings.push(...dateValidation.warnings)
        alerteSaison = dateValidation.alerteSaison
      } catch (validationError) {
        console.error('Erreur validation dates:', validationError)
      }
    }

    // Relecture de l'occupation sous le verrou de création (voir la transaction
    // plus bas) : rend le message de refus si la place a été prise entre-temps.
    let recontroleOccupation: ((tx: Prisma.TransactionClient) => Promise<string | null>) | null = null

    // Valider l'occupation de la planche si plancheId fourni
    if (data.plancheId) {
      const planche = await prisma.planche.findFirst({
        where: {
          id: data.plancheId,
          userId: session!.user.id,
        },
        include: {
          cultures: {
            where: { terminee: null },
            select: selectCulturesOccupation,
          },
        },
      })

      // Ticket QA cmv4z6yhg — un ITP « sous abri » posé sur une planche de
      // plein champ (ou l'inverse) est dit, sans bloquer : l'écran l'a déjà
      // signalé, l'assistant et les imports passent aussi par ici. Une planche
      // sans type ne déclenche rien côté serveur (la plupart n'en ont pas).
      if (planche && itp) {
        const avis = avertissementItpPlanche(verdictItpPlanche(itp, planche), {
          itp: nomAffichableItp(itp),
          planche: planche.nom || planche.id,
        })
        if (avis) dateWarnings.push(avis)
      }

      // BUG #12 (audit Marc 2026-05-15) : détection chevauchement de
      // dates sur la même planche. Avant : Tomate (01/03–10/07) et
      // Concombre (25/05–25/07) pouvaient cohabiter sur A1 sans aucune
      // alerte. Désormais on remonte un warning non-bloquant qui
      // s'affiche en toast comme les warnings ITP.
      // Période demandée : sert au warning de chevauchement ci-dessous ET au
      // calcul d'occupation de la planche (QA cmsp5927v).
      // Occupation à partir de la plantation quand elle est datée (semis en
      // pépinière, hors planche), sinon du semis.
      const newStart = debutOccupation(data)
      // La FIN du cycle est la fin de fenêtre de récolte quand elle existe, pas
      // la date de début. Avant ce correctif, une aubergine récoltée pendant 18
      // semaines libérait sa planche le lendemain de sa première date : ni le
      // warning de chevauchement ni le calcul d'occupation ne la voyaient plus.
      const newEnd = finDeCycle({
        dateRecolte: (data.dateRecolte as Date | null) ?? null,
        finRecolte: (data.finRecolte as Date | null) ?? null,
      })

      // revue-adv-183 : une nouvelle vivace occupe la planche sans fin de
      // cycle, comme ses voisines. `espece` est l'espèce réelle de la
      // culture, déjà lue dans le référentiel visible du compte.
      const vivace = vivaceACreer(espece.vivace)

      if (planche) {
        dateWarnings.push(...avertissementsChevauchementPlanche({
          culturesEnPlace: planche.cultures,
          debut: newStart,
          fin: newEnd,
          vivace,
        }))
      }

      if (planche) {
        // QA cmsqla9c2 — pas d'espacement inventé : sans espacement entre rangs
        // dans l'ITP (déjà lu plus haut sous la règle « visible et actif »), on
        // prévient au lieu de refuser. QA cmsp5927v — seules comptent les
        // cultures dont le cycle chevauche la période demandée. QA cmv2r1v63 —
        // règle partagée avec l'aperçu de l'assistant (evaluerOccupationPlanche).
        const verdict = evaluerOccupationPlanche({
          planche: { largeur: planche.largeur, longueur: planche.longueur },
          culturesEnPlace: planche.cultures,
          espacementRangs: itp?.espacementRangs ?? null,
          nbRangs: data.nbRangs,
          longueur: data.longueur,
          debut: newStart,
          fin: newEnd,
          vivace,
        })

        if (verdict.verifie && verdict.possible) {
          const plancheId = planche.id
          const dimensions = { largeur: planche.largeur, longueur: planche.longueur }
          const espacementRangs = itp?.espacementRangs ?? null
          recontroleOccupation = async (tx) => {
            const culturesEnPlace = await tx.culture.findMany({
              where: { plancheId, terminee: null },
              select: selectCulturesOccupation,
            })
            const relu = evaluerOccupationPlanche({
              planche: dimensions,
              culturesEnPlace,
              espacementRangs,
              nbRangs: data.nbRangs,
              longueur: data.longueur,
              debut: newStart,
              fin: newEnd,
              vivace,
            })
            return relu.verifie && !relu.possible ? (relu.message ?? "Largeur insuffisante") : null
          }
        }

        if (!verdict.verifie) {
          dateWarnings.push(verdict.avertissement)
          if (verdict.longueurExcedentaire) dateWarnings.push(verdict.longueurExcedentaire)
        } else if (!verdict.possible) {
          return NextResponse.json(
            {
              // On nomme l'origine du chiffre : la suggestion « réduire
              // l'espacement » parlait d'une valeur portée par l'itinéraire
              // technique, que l'utilisateur confondait avec le champ
              // « Espacement » du formulaire (espacement SUR le rang).
              error: `${verdict.message}. Espacement entre rangs de l'itinéraire technique : ${verdict.espacementRangs} cm.`,
              suggestions: verdict.ajustements.map(s => s.message),
              // Forme structurée : l'écran propose « Réduire à 2 rangs » comme
              // une action, sans relire le texte.
              ajustements: verdict.ajustements,
              details: {
                largeurPlanche: planche.largeur,
                largeurOccupee: verdict.largeurOccupee,
                largeurDisponible: verdict.largeurDisponible,
                largeurNecessaire: verdict.largeurNecessaire,
                espacementRangsItp: verdict.espacementRangs,
              },
            },
            { status: 400 }
          )
        }
      }
    }

    // Sans choix explicite, une espèce gourmande en eau est marquée à irriguer.
    const aIrriguer = aIrriguerALaCreation(data.aIrriguer, espece)

    // Vérifier que les foreign keys existent avant création
    // `itp` a déjà été résolu plus haut sous la règle « visible et actif » :
    // une seconde lecture sans cette règle réintroduirait la faille corrigée.

    if (data.plancheId) {
      const plancheExists = await prisma.planche.findUnique({
        where: { id: data.plancheId, userId: session!.user.id }
      })
      if (!plancheExists) {
        // Debug: vérifier si planche existe pour un autre user
        const plancheAnyUser = await prisma.planche.findUnique({
          where: { id: data.plancheId }
        })
        console.error(`❌ Planche not found for user: ${data.plancheId}`)
        console.error(`   Exists for another user?: ${!!plancheAnyUser}`)
        console.error(`   Current userId: ${session!.user.id}`)
        return NextResponse.json(
          { error: `Planche "${data.plancheId}" introuvable pour votre compte` },
          { status: 400 }
        )
      }
    }

    // Création + décrément stock dans une transaction atomique
    const culture = await prisma.$transaction(async (tx) => {
      // Même verrou consultatif que la création par lot (`creerCulturesBatch`) :
      // deux créations simultanées sur une exploitation passent l'une après
      // l'autre, et la seconde relit l'occupation de la planche après la
      // première au lieu de se fier à une lecture faite avant le verrou.
      await verrouillerOccupationExploitation(tx, session!.user.id)
      const refus = recontroleOccupation ? await recontroleOccupation(tx) : null
      if (refus) throw new OccupationPriseEntreTemps(refus)

      // Si pas de variété fournie : assigner le placeholder "Non spécifiée"
      // de l'espèce (créé à la demande). Aucune Culture ne reste sans variete.
      const varieteId = data.varieteId ?? (await ensurePlaceholderVariete(data.especeId, tx))

      // Création avec userId. rotationViolee=true si l'utilisateur a confirmé
      // malgré le warning (PROMPT 12).
      const newCulture = await tx.culture.create({
        data: {
          ...data,
          varieteId,
          userId: session!.user.id,
          aIrriguer,
          rotationViolee: rotationCheck !== null,
        },
        include: {
          espece: true,
          variete: true,
          itp: true,
          planche: true,
        },
      })

      // Le stock de semences n'est PAS débité à la création.
      //
      // Il l'était, et trois comportements se contredisaient pour un même
      // geste : le formulaire débitait des grammes, l'écran Semences
      // recalculait ensuite le besoin de cette même culture EN ENTIER et le
      // soustrayait du stock déjà débité (« à commander » surévalué du montant
      // déjà consommé), la suppression de la culture ne restituait jamais rien,
      // et le chemin « Créer les cultures » ne débitait pas du tout. Le stock
      // ne représentait plus rien.
      //
      // Un seul comptable désormais : l'écran Planification > Semences, qui
      // calcule le besoin de l'année par `calculerBesoin` (marge de sécurité
      // et taux de germination compris) et le confronte au stock saisi. Le
      // stock reste ce que l'utilisateur déclare détenir ; l'écran dit ce qu'il
      // manque. Ne pas réintroduire de décrément ici sans traiter d'un même
      // geste la restitution au DELETE et la double facturation de l'écran.

      return newCulture
    })

    invalidateKpi(session!.user.id)

    // Audit Marc 2026-05-14 — Bug 04 : warnings remontés non bloquants
    const reponse = masquerReferentielsEmbarques(culture, session!.user.id)
    return NextResponse.json(
      {
        ...reponse,
        ...(dateWarnings.length > 0 ? { warnings: dateWarnings } : {}),
        ...(alerteSaison ? { alerteSaison } : {}),
      },
      { status: 201 }
    )
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    if (error instanceof OccupationPriseEntreTemps) {
      return NextResponse.json(
        { error: `${error.message}. Une autre culture vient d'être créée sur cette planche : rechargez et réessayez.` },
        { status: 409 }
      )
    }
    console.error('POST /api/cultures error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la création de la culture' },
      { status: 500 }
    )
  }
}
