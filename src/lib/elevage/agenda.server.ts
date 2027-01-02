/**
 * Agenda élevage — échéances à venir, agrégées depuis les données déjà en
 * base (GAP P0 « agenda quotidien unifié », review caprin 2026-07-22).
 *
 * Regroupe ce qu'un éleveur doit anticiper mais qui était dispersé dans
 * plusieurs onglets : mises-bas attendues, tarissements, diagnostics de
 * gestation à faire, fins de délai d'attente lait/viande (contrainte
 * sanitaire), soins planifiés / en retard, aliments à réapprovisionner.
 * Aucun modèle nouveau. Tout est scopé userId (multi-tenant).
 *
 * Extrait de `GET /api/elevage/agenda` le 2026-10-09 pour que l'accueil v2
 * (`src/lib/accueil/composition.server.ts`) compose la même liste côté
 * serveur, sans second calcul. La route reste le seul point d'entrée HTTP.
 */

import { ecartJoursCivils } from '@/lib/dates/jours-civils'
import prisma from '@/lib/prisma'
import { chargerAttentesConsolidees } from '@/lib/elevage/attentes-query'
import { chargerFenetresMiseBas } from '@/lib/elevage/fenetre-mise-bas'
import { remiseVente } from '@/lib/elevage/attentes'
import { injectionsHorsSoinsListes, sqlSoinAnimalPresent, whereSoinAnimalPresent } from '@/lib/elevage/soins-a-faire'
import { classerEcheanceSoin, jourCivil, joursAvantEcheance } from '@/lib/elevage/echeances-soins'
import { CATEGORIES_TACHE, nomAnimal, nomLot } from '@/lib/elevage/cible'
import { nommerCibles } from '@/lib/elevage/cible.server'
import { libelleTypeSoin } from '@/lib/elevage/types-soin'
import { vueInjection } from '@/lib/elevage/vue-soin'
import { libelleRetard } from '@/lib/accueil/classement'
import { jourCivilStocke } from '@/lib/jour-civil'
import { hrefEcheanceAdministrative, LIBELLES_CATEGORIE, type EcheanceATraiter } from '@/lib/elevage/echeances-administratives'
import { formatNombre } from '@/lib/format-utils'

export type GraviteEcheance = 'info' | 'attention' | 'urgent'
export type EcheanceElevage = {
  id: string
  kind:
    | 'mise_bas'
    | 'fenetre_mise_bas'
    | 'tarissement'
    | 'diagnostic_gestation'
    | 'attente_lait'
    | 'attente_oeufs'
    | 'attente_viande'
    | 'soin_planifie'
    | 'soin_retard'
    | 'stock_aliment'
    | 'medicament_peremption'
    | 'prophylaxie'
    | 'tache_terrain'
    | 'administratif'
  date: string | null
  joursRestants: number | null
  titre: string
  detail?: string
  gravite: GraviteEcheance
  // QA caprin cms1v3fso — permet à la Tournée d'agir directement sur
  // l'échéance (valider une injection, marquer un soin fait).
  // `version` du soin, ou `vu` de l'injection : renvoyés avec la validation.
  action?: { soinId?: number; version?: number; injectionId?: string; vu?: string; stockMedicamentId?: string; href?: string }
  /** Échéance administrative : de quoi la clore depuis le calendrier. */
  administrative?: EcheanceATraiter
}

const DELAI_DIAGNOSTIC_J = 35 // une saillie « En attente » au-delà → diagnostic à faire

// Jours civils de Paris, pas jours UTC : entre minuit et 1 h (2 h l'été), le
// jour UTC est encore la veille et chaque échéance paraissait un jour plus
// loin (mise bas à J-4 au lieu de J-3, donc pas encore « urgent »).
const jours = (from: Date, to: Date) => Math.round(ecartJoursCivils(from, to))

export interface OptionsAgendaElevage {
  /** Horizon en jours (1 à 90), 21 par défaut. */
  horizonJours?: number
  /** Filière d'atelier (modes d'élevage) ; null = toutes. */
  filiere?: string | null
  /** Instant de référence (tests). */
  maintenant?: Date
}

export interface AgendaElevage {
  echeances: EcheanceElevage[]
  counts: {
    total: number
    urgent: number
    misesBas: number
    tarissements: number
    attentes: number
    soins: number
    diagnostics: number
    stock: number
    sanitaireReglementaire: number
    tachesTerrain: number
    administratif: number
  }
  horizonJours: number
}

/** Un soin ou une injection de protocole à faire : sa ligne d'agenda, et la bête ou le lot visé. */
export interface SoinAttendu {
  echeance: EcheanceElevage
  /** « Vaccination », « Injection 2/3 » : le titre de l'échéance sans sa cible. */
  libelle: string
  cible: string
  animalId: number | null
  lotId: number | null
}

/**
 * Soins et injections à faire d'ici `horizonJours`, retards compris. Lus par
 * l'agenda et par les bâtiments (`batiments.server.ts`), qui les rangent par lot.
 */
export async function chargerSoinsAttendus(
  userId: string,
  { horizonJours, filiere = null, maintenant: now = new Date() }: OptionsAgendaElevage & { horizonJours: number },
): Promise<SoinAttendu[]> {
  const aujourdhui = jourCivil(now) ?? ''
  const horizon = new Date(now.getTime() + horizonJours * 86_400_000)
  const soinFiliere = filiere
    ? { OR: [{ animal: { especeAnimale: { filiere } } }, { lot: { especeAnimale: { filiere } } }] }
    : {}
  // Soins planifiés (non faits) à échéance ou en retard, d'un animal encore
  // présent (ticket cmv294whk : un animal mort restait à vacciner).
  const soinsPlanifies = await prisma.soinAnimal.findMany({
    where: {
      userId,
      fait: false,
      datePrevue: { not: null, lte: horizon },
      ...soinFiliere,
      AND: [whereSoinAnimalPresent()],
    },
    select: {
      id: true,
      type: true,
      version: true,
      datePrevue: true,
      animal: { select: { id: true, nom: true, identifiant: true } },
      lot: { select: { id: true, nom: true } },
    },
  })
  const injectionsPlanifiees = await prisma.$queryRaw<Array<{
    id: string
    soinId: number
    numero: number
    nombreInjections: number
    soinFait: boolean
    soinDatePrevue: Date | null
    version: number
    statut: string
    datePrevue: Date
    produit: string | null
    type: string
    dose: string | null
    voie: string | null
    finAttenteLait: Date | null
    finAttenteOeufs: Date | null
    finAttenteViande: Date | null
    animalId: number | null
    animalNom: string | null
    animalIdentifiant: string | null
    lotId: number | null
    lotNom: string | null
  }>>`
    SELECT i.id, i.soin_id AS "soinId", i.numero,
           (
             SELECT COUNT(*) FROM injections_soins protocole
             WHERE protocole.soin_id = i.soin_id AND protocole.statut <> 'annulee'
           )::int AS "nombreInjections",
           i.date_prevue AS "datePrevue",
           s.fait AS "soinFait", s.date_prevue AS "soinDatePrevue", s.version, i.statut,
           s.produit, s.type, s.dose, s.voie,
           s.fin_attente_lait AS "finAttenteLait", s.fin_attente_viande AS "finAttenteViande",
           s.fin_attente_oeufs AS "finAttenteOeufs",
           s.animal_id AS "animalId", a.nom AS "animalNom",
           a.identifiant AS "animalIdentifiant", s.lot_id AS "lotId", l.nom AS "lotNom"
    FROM injections_soins i
    JOIN soins_animaux s ON s.id = i.soin_id
    LEFT JOIN animaux a ON a.id = s.animal_id
    LEFT JOIN lots_animaux l ON l.id = s.lot_id
    WHERE i.user_id = ${userId}
      AND i.statut = 'a_faire'
      AND i.date_prevue <= ${horizon}
      AND ${sqlSoinAnimalPresent}
      AND (
        ${filiere}::text IS NULL
        OR a.espece_animale_id IN (SELECT espece_animale FROM especes_animales WHERE filiere = ${filiere})
        OR l.espece_animale_id IN (SELECT espece_animale FROM especes_animales WHERE filiere = ${filiere})
      )
    ORDER BY i.date_prevue
  `

  const attendus: SoinAttendu[] = []
  for (const s of soinsPlanifies) {
    if (!s.datePrevue) continue
    // Même jour civil que les comptes du dashboard et la grille du calendrier.
    const jr = joursAvantEcheance(s.datePrevue, aujourdhui)
    if (jr == null) continue
    const cible = s.animal ? nomAnimal(s.animal) : s.lot ? nomLot(s.lot) : '—'
    const retard = classerEcheanceSoin(s.datePrevue, aujourdhui, horizonJours) === 'en_retard'
    const libelle = libelleTypeSoin(s.type)
    attendus.push({ libelle, cible, animalId: s.animal?.id ?? null, lotId: s.lot?.id ?? null, echeance: {
      id: `soin-${s.id}`,
      kind: retard ? 'soin_retard' : 'soin_planifie',
      date: s.datePrevue.toISOString(),
      joursRestants: jr,
      titre: `${libelle} — ${cible}`,
      detail: libelleRetard(-jr),
      gravite: retard ? 'urgent' : 'info',
      action: { soinId: s.id, version: s.version },
    } })
  }
  // QA cmsqlj7bn — un soin planifié à injection unique produisait DEUX
  // échéances au même jour : celle du soin (boucle ci-dessus) et celle de son
  // unique injection. Le protocole multi-injections, lui, garde le détail de
  // chaque injection, qui porte une information que le soin n'a pas.
  const soinsDejaListes = soinsPlanifies.filter((s) => s.datePrevue).map((s) => s.id)
  for (const injection of injectionsHorsSoinsListes(injectionsPlanifiees, soinsDejaListes)) {
    const jr = joursAvantEcheance(injection.datePrevue, aujourdhui)
    if (jr == null) continue
    const retard = classerEcheanceSoin(injection.datePrevue, aujourdhui, horizonJours) === 'en_retard'
    const cible = injection.animalId
      ? nomAnimal({ id: injection.animalId, nom: injection.animalNom, identifiant: injection.animalIdentifiant })
      : injection.lotId ? nomLot({ id: injection.lotId, nom: injection.lotNom }) : 'Troupeau'
    // Hors protocole, l'unique ligne d'injection EST le soin (parage, tonte,
    // vaccin…) : elle en porte le nom et se valide comme lui, avec les mêmes
    // mots que le tableau de bord (FB-Q6K7A6 : un parage s'annonçait
    // « Injection 1/1 », avec un bouton « Injection faite »). La suite d'un
    // protocole dont la première injection est annulée reste une injection.
    const protocole = injection.nombreInjections > 1 || injection.numero > 1
    const details = [
      injection.produit || (protocole ? libelleTypeSoin(injection.type) : null),
      injection.dose ? `dose ${injection.dose}` : null,
      injection.voie ? `voie ${injection.voie}` : null,
      injection.finAttenteLait
        ? `lait : remise en vente ${remiseVente(injection.finAttenteLait)!.toLocaleDateString('fr-FR')}`
        : null,
      injection.finAttenteOeufs
        ? `œufs : remise en vente ${remiseVente(injection.finAttenteOeufs)!.toLocaleDateString('fr-FR')}`
        : null,
      injection.finAttenteViande
        ? `viande : remise en vente ${remiseVente(injection.finAttenteViande)!.toLocaleDateString('fr-FR')}`
        : null,
    ].filter(Boolean)
    const libelle = protocole ? `Injection ${injection.numero}/${Math.max(injection.numero, injection.nombreInjections)}` : libelleTypeSoin(injection.type)
    attendus.push({ libelle, cible, animalId: injection.animalId, lotId: injection.lotId, echeance: {
      id: protocole ? `injection-${injection.id}` : `soin-${injection.soinId}`,
      kind: retard ? 'soin_retard' : 'soin_planifie',
      date: injection.datePrevue.toISOString(),
      joursRestants: jr,
      titre: `${libelle} — ${cible}`,
      detail: details.join(' · ') || libelleRetard(-jr),
      gravite: retard ? 'urgent' : jr <= 1 ? 'attention' : 'info',
      action: { soinId: injection.soinId, ...(protocole ? { injectionId: injection.id, vu: vueInjection(injection, injection) } : { version: injection.version }) },
    } })
  }
  return attendus
}

export async function chargerAgendaElevage(userId: string, options: OptionsAgendaElevage = {}): Promise<AgendaElevage> {
  const horizonJours = Math.min(90, Math.max(1, Math.trunc(options.horizonJours ?? 21) || 21))
  // Scoping par filière d'atelier (modes d'élevage) : ne cible que les
  // échéances liées à un animal/lot de la filière. Les échéances non
  // animales (stock aliments, médicaments, échéances admin) restent globales.
  const filiere = options.filiere ?? null
  const femFiliere = filiere ? { femelle: { especeAnimale: { filiere } } } : {}
  const now = options.maintenant ?? new Date()
  const horizon = new Date(now.getTime() + horizonJours * 86_400_000)

  const [gestantes, enAttente, attentesConsolidees, soinsAttendus, stocksBas, medicaments, prophylaxies, tachesTerrain, echeancesAdmin, fenetresMiseBas] = await Promise.all([
    // Saillies gestantes : mise-bas + tarissement à venir
    prisma.saillie.findMany({
      where: { userId, statut: 'Gestante', ...femFiliere },
      select: {
        id: true,
        dateMiseBasAttendue: true,
        dateTarissementPrevue: true,
        femelle: { select: { id: true, nom: true, identifiant: true } },
      },
    }),
    // Saillies en attente d'un diagnostic de gestation
    prisma.saillie.findMany({
      where: { userId, statut: 'En attente', ...femFiliere },
      select: {
        id: true,
        date: true,
        femelle: { select: { id: true, nom: true, identifiant: true } },
      },
    }),
    // Délais d'attente CONSOLIDÉS par (cible + traitement), ancrés sur la
    // dernière injection — une seule échéance par traitement (QA #2/#9).
    // Attentes lait/viande = notion de rente uniquement → exclues pour une
    // filière compagnie/équin/NAC (sinon un délai « lait » de chèvre fuit
    // dans le calendrier d'un atelier chiens).
    (filiere && filiere !== 'rente')
      ? Promise.resolve([] as Awaited<ReturnType<typeof chargerAttentesConsolidees>>)
      : chargerAttentesConsolidees(userId, now),
    chargerSoinsAttendus(userId, { horizonJours, filiere, maintenant: now }),
    // Aliments dont le stock est ≤ seuil mini (réappro)
    prisma.userStockAliment.findMany({
      where: { userId, stockMin: { not: null } },
      select: { alimentId: true, stock: true, stockMin: true, aliment: { select: { nom: true } } },
    }),
    prisma.stockMedicamentElevage.findMany({
      where: { userId, quantite: { gt: 0 }, datePeremption: { not: null, lte: horizon } },
      select: { id: true, produitId: true, numeroLot: true, datePeremption: true, quantite: true, unite: true, produit: { select: { nom: true } } },
    }),
    prisma.prophylaxieElevage.findMany({
      where: { userId, statut: 'a_faire', datePrevue: { lte: horizon } },
      select: { id: true, type: true, datePrevue: true, organisme: true },
    }),
    prisma.tacheTerrainElevage.findMany({
      where: { userId, actif: true, prochaineEcheance: { lte: horizon } },
      select: { id: true, titre: true, prochaineEcheance: true, priorite: true, categorie: true, animalId: true, lotId: true },
    }).then((taches) => nommerCibles(userId, taches)),
    prisma.echeanceAdministrativeElevage.findMany({
      where: { userId, statut: 'a_faire', dateEcheance: { lte: horizon } },
      select: { id: true, libelle: true, categorie: true, dateEcheance: true, responsable: true, annuelle: true, version: true, suivante: { select: { dateEcheance: true } } },
    }),
    // Fenêtres de mise-bas des campagnes de lutte (friction 2026-08-14) :
    // en monte naturelle de groupe, aucune saillie individuelle n'existe —
    // la campagne est la seule échéance de reproduction calculable.
    chargerFenetresMiseBas(userId, { filiere }),
  ])
  const echeances: EcheanceElevage[] = []

  for (const s of gestantes) {
    if (s.dateMiseBasAttendue) {
      const jr = jours(now, s.dateMiseBasAttendue)
      // Revue 2026-09-28 — la borne basse de 30 j faisait disparaître une
      // gestation jamais soldée (9 saillies « Gestante » d'un éleveur réel,
      // mise-bas attendue en mars 2024, qu'aucun écran ne signalait plus).
      // Un retard n'a pas de borne basse : la ligne reste, nommée comme une
      // régularisation à faire, jusqu'à la naissance ou la correction.
      if (jr <= horizonJours) {
        echeances.push({
          id: `mb-${s.id}`,
          kind: 'mise_bas',
          date: s.dateMiseBasAttendue.toISOString(),
          joursRestants: jr,
          titre: jr < 0 ? `Mise-bas dépassée — ${nomAnimal(s.femelle)}` : `Mise-bas — ${nomAnimal(s.femelle)}`,
          detail: jr < 0
            ? `attendue il y a ${-jr} j : enregistrer la naissance ou corriger la saillie (Reproduction)`
            : libelleRetard(-jr),
          gravite: jr <= 3 ? 'urgent' : 'attention',
        })
      }
    }
    if (s.dateTarissementPrevue) {
      const jr = jours(now, s.dateTarissementPrevue)
      if (jr <= horizonJours && jr >= -3) {
        echeances.push({
          id: `tar-${s.id}`,
          kind: 'tarissement',
          date: s.dateTarissementPrevue.toISOString(),
          joursRestants: jr,
          titre: `Tarissement — ${nomAnimal(s.femelle)}`,
          detail: jr < 0 ? 'à programmer (dépassé)' : libelleRetard(-jr),
          gravite: jr <= 7 ? 'attention' : 'info',
        })
      }
    }
  }

  // Une ligne par campagne dont la fenêtre est à venir ou en cours. Pendant
  // la fenêtre, joursRestants = 0 : la surveillance est due chaque jour.
  for (const fenetre of fenetresMiseBas) {
    const jrDebut = jours(now, fenetre.debut)
    const jrFin = jours(now, fenetre.fin)
    if (jrFin < 0) continue
    const enCours = jrDebut <= 0
    const femelles = fenetre.nbFemelles > 0 ? ` · ${fenetre.nbFemelles} femelles` : ''
    echeances.push({
      id: `fmb-${fenetre.campagneId}`,
      kind: 'fenetre_mise_bas',
      date: fenetre.debut.toISOString(),
      joursRestants: enCours ? 0 : jrDebut,
      titre: `Mises bas — ${fenetre.nom}`,
      detail: enCours
        ? `fenêtre estimée en cours jusqu'au ${fenetre.fin.toLocaleDateString('fr-FR')}${femelles}`
        : `fenêtre estimée du ${fenetre.debut.toLocaleDateString('fr-FR')} au ${fenetre.fin.toLocaleDateString('fr-FR')}${femelles}`,
      gravite: enCours ? 'urgent' : jrDebut <= 7 ? 'attention' : 'info',
    })
  }

  for (const s of enAttente) {
    const jr = jours(s.date, now) // âge de la saillie en jours
    if (jr >= DELAI_DIAGNOSTIC_J) {
      echeances.push({
        id: `diag-${s.id}`,
        kind: 'diagnostic_gestation',
        date: s.date.toISOString(),
        joursRestants: null,
        titre: `Diagnostic de gestation — ${nomAnimal(s.femelle)}`,
        detail: `sailli il y a ${jr} j, statut encore « En attente »`,
        gravite: 'attention',
      })
    }
  }

  // Ticket QA caprin cmrz0q7ty (2026-07-24) — l'agenda affichait « jusqu'au
  // {finAttente} » (dernier jour d'écart) alors que le dashboard et le registre
  // Soins affichent « remise en vente le {finAttente + 1} » (1er jour autorisé).
  // Les deux étaient corrects mais avec des points de référence opposés, d'où
  // un décalage d'un jour perçu. On aligne l'agenda sur la convention canonique
  // partagée : la date de remise en vente (`remiseVente`, déjà utilisée par
  // /api/elevage/attentes).
  // L'alerte tient jusqu'à la remise en vente (lendemain de la fin du délai).
  // Comparée à la fin elle-même, souvent à minuit, elle disparaissait dès le
  // matin du DERNIER jour du délai, alors que le produit n'est pas encore
  // vendable ce jour-là (revue du 2026-11-04).
  for (const a of attentesConsolidees) {
    // QA caprin cms1vbkl4 — le label consolidé est la boucle ; on préfixe le
    // nom quand il existe pour une reconnaissance immédiate.
    const cible = a.cible.nom && a.cible.nom !== a.cible.label
      ? `${a.cible.nom} · ${a.cible.label}`
      : a.cible.label
    if (a.finAttenteLait && remiseVente(a.finAttenteLait)! > now) {
      const rv = remiseVente(a.finAttenteLait)!
      echeances.push({
        id: `att-lait-${a.key}`,
        kind: 'attente_lait',
        date: rv.toISOString(),
        joursRestants: jours(now, rv),
        titre: `Lait non commercialisable — ${cible}`,
        detail: `remise en vente le ${rv.toLocaleDateString('fr-FR')}`,
        gravite: 'urgent',
      })
    }
    // QA 2026-07-30 — Retrait des œufs : sans cette échéance, un traitement
    // sur des pondeuses n'apparaissait nulle part dans l'agenda.
    if (a.finAttenteOeufs && remiseVente(a.finAttenteOeufs)! > now) {
      const rv = remiseVente(a.finAttenteOeufs)!
      echeances.push({
        id: `att-oeufs-${a.key}`,
        kind: 'attente_oeufs',
        date: rv.toISOString(),
        joursRestants: jours(now, rv),
        titre: `Œufs non commercialisables — ${cible}`,
        detail: `remise en vente le ${rv.toLocaleDateString('fr-FR')}`,
        gravite: 'urgent',
      })
    }
    if (a.finAttenteViande && remiseVente(a.finAttenteViande)! > now) {
      const rv = remiseVente(a.finAttenteViande)!
      echeances.push({
        id: `att-viande-${a.key}`,
        kind: 'attente_viande',
        date: rv.toISOString(),
        joursRestants: jours(now, rv),
        titre: `Viande non commercialisable — ${cible}`,
        detail: `remise en vente le ${rv.toLocaleDateString('fr-FR')}`,
        gravite: 'attention',
      })
    }
  }

  echeances.push(...soinsAttendus.map((s) => s.echeance))

  for (const st of stocksBas) {
    if (st.stockMin == null) continue
    if (Number(st.stock) <= Number(st.stockMin)) {
      echeances.push({
        id: `stock-${st.alimentId}`,
        kind: 'stock_aliment',
        date: null,
        joursRestants: null,
        titre: `Réapprovisionner — ${st.aliment?.nom || st.alimentId}`,
        detail: `stock ${formatNombre(Number(st.stock), 1)} kg, seuil ${formatNombre(Number(st.stockMin), 1)} kg`,
        gravite: 'attention',
      })
    }
  }

  for (const med of medicaments) {
    if (!med.datePeremption) continue
    const jr = jours(now, med.datePeremption)
    // Signalement 2026-09-25 — l'alerte nommait le produit par son identifiant
    // technique et ne menait nulle part : l'éleveur ne retrouvait pas la saisie.
    echeances.push({
      id: `med-${med.id}`, kind: 'medicament_peremption',
      date: med.datePeremption.toISOString(), joursRestants: jr,
      titre: `Médicament à contrôler — ${med.produit?.nom ?? med.produitId}, lot ${med.numeroLot}`,
      detail: `${formatNombre(Number(med.quantite), 3)} ${med.unite} en stock${jr < 0 ? ` · périmé depuis ${-jr} j` : jr === 0 ? ' · périme aujourd’hui' : ` · péremption dans ${jr} j`} · registre sanitaire & pharmacie : corriger la date ou mettre au rebut`,
      gravite: jr <= 0 ? 'urgent' : 'attention',
      action: { stockMedicamentId: med.id, href: '/elevage?tab=alimentation&sub=registre' },
    })
  }
  for (const p of prophylaxies) {
    const jr = jours(now, p.datePrevue)
    echeances.push({
      id: `pro-${p.id}`, kind: 'prophylaxie', date: p.datePrevue.toISOString(), joursRestants: jr,
      titre: `Prophylaxie — ${p.type}`,
      detail: `${p.organisme || 'organisme à préciser'} · ${libelleRetard(-jr)}`,
      gravite: jr < 0 ? 'urgent' : 'attention',
    })
  }
  for (const t of tachesTerrain) {
    const jr = jours(now, t.prochaineEcheance)
    echeances.push({
      id: `terrain-${t.id}`, kind: 'tache_terrain', date: t.prochaineEcheance.toISOString(), joursRestants: jr,
      titre: `Tournée — ${t.titre}${t.cible ? ` — ${t.cible}` : ''}`, detail: CATEGORIES_TACHE[t.categorie] ?? t.categorie,
      gravite: t.priorite === 'urgente' || jr < 0 ? 'urgent' : t.priorite === 'haute' ? 'attention' : 'info',
    })
  }
  for (const admin of echeancesAdmin) {
    const jr = jours(now, admin.dateEcheance)
    echeances.push({
      id: `admin-${admin.id}`, kind: 'administratif', date: admin.dateEcheance.toISOString(), joursRestants: jr,
      titre: `${LIBELLES_CATEGORIE[admin.categorie] ?? admin.categorie} — ${admin.libelle}`,
      detail: [libelleRetard(-jr), admin.responsable].filter(Boolean).join(' · '),
      gravite: jr < 0 ? 'urgent' : jr <= 7 ? 'attention' : 'info',
      action: { href: hrefEcheanceAdministrative(admin.id) },
      administrative: { id: admin.id, libelle: admin.libelle, dateEcheance: jourCivilStocke(admin.dateEcheance)!, annuelle: admin.annuelle, version: admin.version, suivante: jourCivilStocke(admin.suivante?.dateEcheance) },
    })
  }

  // Le contrat `jours=21` s'applique aussi aux sources qui calculent leur
  // propre fenêtre (notamment les délais lait/viande). Sans ce filtre final,
  // une remise en vente à J+28 apparaissait dans « Prochaines échéances
  // (21 jours) » et gonflait le compteur d'urgences.
  const echeancesDansHorizon = echeances.filter(
    (e) => e.joursRestants == null || e.joursRestants <= horizonJours,
  )

  // QA caprin cms1v9o67 — tri STRICTEMENT chronologique : retards en tête
  // (joursRestants négatifs), puis échéances futures par date croissante.
  // Avant, la gravité primait sur la date : une remise en vente lait du
  // 20 août (« urgent ») passait devant une injection du 28 juillet
  // (« info ») — risque de rater une injection d'antibiotique. La gravité
  // ne sert plus que de départage à date égale.
  const rangGravite: Record<GraviteEcheance, number> = { urgent: 0, attention: 1, info: 2 }
  echeancesDansHorizon.sort((a, b) => {
    const ja = a.joursRestants ?? Number.POSITIVE_INFINITY
    const jb = b.joursRestants ?? Number.POSITIVE_INFINITY
    if (ja !== jb) return ja - jb
    if (rangGravite[a.gravite] !== rangGravite[b.gravite]) return rangGravite[a.gravite] - rangGravite[b.gravite]
    return (a.date ?? '').localeCompare(b.date ?? '')
  })

  const counts = {
    total: echeancesDansHorizon.length,
    urgent: echeancesDansHorizon.filter((e) => e.gravite === 'urgent').length,
    misesBas: echeancesDansHorizon.filter((e) => e.kind === 'mise_bas' || e.kind === 'fenetre_mise_bas').length,
    tarissements: echeancesDansHorizon.filter((e) => e.kind === 'tarissement').length,
    attentes: echeancesDansHorizon.filter((e) => e.kind === 'attente_lait' || e.kind === 'attente_viande').length,
    soins: echeancesDansHorizon.filter((e) => e.kind === 'soin_planifie' || e.kind === 'soin_retard').length,
    diagnostics: echeancesDansHorizon.filter((e) => e.kind === 'diagnostic_gestation').length,
    stock: echeancesDansHorizon.filter((e) => e.kind === 'stock_aliment').length,
    sanitaireReglementaire: echeancesDansHorizon.filter((e) => e.kind === 'medicament_peremption' || e.kind === 'prophylaxie').length,
    tachesTerrain: echeancesDansHorizon.filter((e) => e.kind === 'tache_terrain').length,
    administratif: echeancesDansHorizon.filter((e) => e.kind === 'administratif').length,
  }

  return { echeances: echeancesDansHorizon, counts, horizonJours }
}
