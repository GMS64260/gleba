import { filtreArbresVivants } from "@/lib/verger/arbres-vivants"
/**
 * Matrice de pollinisation du verger — source unique de vérité de l'écran
 * Verger > Pollinisation (groupes effectifs, autofertilité effective,
 * compatibilités dérivées, ploïdie, alertes « sans pollinisateur » et
 * anémophiles).
 *
 * Extrait de GET /api/arbres/pollinisation (lot assistant 2026-08-11) pour
 * être partagé avec l'outil assistant `get_pollinisation` : les compteurs et
 * alertes cités par l'assistant sont exactement ceux de l'écran.
 */

import prisma from '@/lib/prisma'
import {
  doitSignalerSansPollinisateur,
  isAutofertileFallback,
} from '@/lib/pollinisation'
import {
  compatibiliteFloraison,
  floraisonArbre,
  refusPollinisateurFloraison,
  type FloraisonVariete,
} from '@/lib/verger/compatibilite-floraison'
import { choisirVarieteArbre, whereVarietesCandidates } from '@/lib/verger/variete-arbre'
import { TYPES_ARBRE_FRUITIERS } from '@/lib/verger/types-arbre'
import { normalizeReferentielKey, normalizeVarieteName } from '@/lib/normalize'

/**
 * QA cmsoeyth0 — règles d'exclusion d'un pollinisateur, partagées entre la
 * dérivation automatique ci-dessous et la garde serveur de
 * POST /api/arbres/pollinisation (un triploïde était accepté comme
 * pollinisateur « excellent » alors que son pollen est stérile) :
 *   - 'meme_variete' : deux arbres de la même variété sont des clones,
 *     le pollen est auto-incompatible ;
 *   - 'triploide'    : un pollinisateur triploïde a un pollen stérile.
 * `variete` est la variété du référentiel désignée par Arbre.variete (son id
 * quand elle est résolue, voir `src/lib/verger/variete-arbre.ts`).
 */
export function raisonExclusionPollinisateur(params: {
  varietePollinise: string | null
  varietePollinisateur: string | null
  ploidiePollinisateur?: string | null
}): 'meme_variete' | 'triploide' | null {
  // Deux saisies du même nom sont la même variété, quelle que soit la casse :
  // « Belle des Cimes » et « BELLE DES CIMES » levaient l'alerte et autorisaient
  // l'association (revue du 2026-12-31). Un identifiant résolu passe par la même
  // normalisation, sans effet sur lui.
  if (
    params.varietePollinise &&
    params.varietePollinisateur &&
    normalizeVarieteName(params.varietePollinise) === normalizeVarieteName(params.varietePollinisateur)
  ) {
    return 'meme_variete'
  }
  if ((params.ploidiePollinisateur ?? '').toLowerCase().startsWith('tripl')) {
    return 'triploide'
  }
  return null
}

interface ArbreAPolliniser {
  nom: string
  espece: string | null
  variete: string | null
  floraison: string | null
  groupePollinisation: string | null
}
type VarieteAPolliniser = { id: string; ploidie: string | null } & NonNullable<Parameters<typeof floraisonArbre>[1]>

/**
 * Pourquoi cet arbre ne peut pas polliniser l'autre, ou null. Les critères
 * d'une création sont rejoués sur chaque lien déjà enregistré : espèce, variété
 * ou floraison corrigées après coup le démentent de la même façon.
 */
export function refusAssociation(
  pollinise: ArbreAPolliniser,
  pollinisateur: ArbreAPolliniser,
  varietePollinise: VarieteAPolliniser | null,
  varietePollinisateur: VarieteAPolliniser | null,
): string | null {
  // QA cmsjhe5nt — un cerisier ne pollinise pas un pommier. Deux espèces inconnues ne se jugent pas.
  if (pollinise.espece && pollinisateur.espece) {
    if (normalizeReferentielKey(pollinise.espece) !== normalizeReferentielKey(pollinisateur.espece)) {
      return `${pollinise.espece} et ${pollinisateur.espece} sont d'espèces différentes : la pollinisation croisée demande deux arbres de la même espèce.`
    }
  } else if (pollinise.espece || pollinisateur.espece) {
    // QA cmswu5y82 — un arbre sans espèce rendait l'association invérifiable.
    const sansEspece = pollinise.espece ? pollinisateur : pollinise
    return `L'arbre « ${sansEspece.nom} » n'a pas d'espèce renseignée : complétez sa fiche avant d'enregistrer une pollinisation vérifiable.`
  }
  const exclusion = raisonExclusionPollinisateur({
    varietePollinise: varietePollinise?.id ?? pollinise.variete,
    varietePollinisateur: varietePollinisateur?.id ?? pollinisateur.variete,
    ploidiePollinisateur: varietePollinisateur?.ploidie,
  })
  if (exclusion === 'meme_variete') {
    return 'Deux arbres de la même variété sont des clones : la pollinisation croisée demande une variété différente.'
  }
  if (exclusion === 'triploide') {
    return 'Un pollinisateur triploïde a un pollen stérile : choisissez un pollinisateur diploïde.'
  }
  // QA cmvgee5s9 — deux floraisons sans semaine commune ne se rencontrent pas.
  return refusPollinisateurFloraison(
    compatibiliteFloraison(floraisonArbre(pollinise, varietePollinise), floraisonArbre(pollinisateur, varietePollinisateur)),
  )
}

export async function computePollinisationVerger(userId: string) {
  // Récupérer tous les arbres fruitiers avec infos pollinisation
  const arbres = await prisma.arbre.findMany({
    where: {
      ...filtreArbresVivants(userId),
      // Types qui produisent des fruits, lianes comprises (kiwi dioïque :
      // un pied mâle est indispensable) — liste unique, QA 2026-10-19.
      type: { in: [...TYPES_ARBRE_FRUITIERS] },
    },
    select: {
      id: true,
      nom: true,
      espece: true,
      especeId: true,
      variete: true,
      floraison: true,
      groupePollinisation: true,
      autofertile: true,
      pollinisateursCompat: {
        where: { arbrePollinisateur: filtreArbresVivants(userId) },
        include: {
          arbrePollinisateur: {
            select: { id: true, nom: true, espece: true, especeId: true, variete: true, floraison: true, groupePollinisation: true },
          },
        },
      },
      pollinisateurDe: {
        where: { arbrePollinise: filtreArbresVivants(userId) },
        include: {
          arbrePollinise: {
            select: { id: true, nom: true, espece: true, variete: true },
          },
        },
      },
    },
    orderBy: { nom: "asc" },
  })

  // Feedback Marc 2026-05-16 — V2 Bug 6 : on dérive des suggestions
  // de pollinisateurs intra-verger quand aucune association n'est
  // saisie. Critères :
  //   - même espèce (Pommier × Pommier)
  //   - variété distincte (Golden ≠ Reinette grise)
  //   - floraisons compatibles : `compatibiliteFloraison`
  //     (src/lib/verger/compatibilite-floraison.ts), périodes saisies sur la
  //     variété d'abord, groupes A-D ensuite, présomption si rien n'est connu
  //   - on ne propose pas un arbre triploïde comme pollinisateur

  // Variété du référentiel de chaque arbre (ploïdie, groupe, floraison).
  // QA 2026-10-19 — résolue par id OU par libellé dans l'espèce de l'arbre :
  // une variété personnelle (id = cuid) affectée par son nom n'était jamais
  // retrouvée, ses semaines de floraison restaient donc ignorées.
  // Un pollinisateur peut être d'un autre type (pommier d'ornement) : sa variété se lit aussi.
  const dansLaListe = new Set(arbres.map((a) => a.id))
  const pollinisateursAilleurs = arbres
    .flatMap((a) => a.pollinisateursCompat.map((p) => p.arbrePollinisateur))
    .filter((p) => !dansLaListe.has(p.id))
  const varietesCandidates = await prisma.variete.findMany({
    where: whereVarietesCandidates([...arbres, ...pollinisateursAilleurs], userId),
    select: {
      id: true,
      nom: true,
      nomNormalise: true,
      especeId: true,
      userId: true,
      ploidie: true,
      groupePollinisation: true,
      semaineFloraison: true,
      dureeFloraison: true,
    },
  })
  const varieteMap = new Map(
    [...arbres, ...pollinisateursAilleurs].map((a) => [a.id, choisirVarieteArbre(a, varietesCandidates, userId)] as const),
  )
  // Même lecture que la garde de POST /api/arbres/pollinisation (QA cmvgee5s9).
  const floraisonDe = (a: typeof arbres[number]): FloraisonVariete =>
    floraisonArbre(a, varieteMap.get(a.id) ?? null)

  const compatibilitesDerivees = new Map<number, Array<{
    id: number
    nom: string
    espece: string | null
    variete: string | null
    raison: string
    /**
     * QA cmsw9e88e (2026-08-16) — 'verifiee' quand les floraisons des DEUX
     * variétés sont connues (périodes saisies, à défaut groupes) et
     * compatibles ; 'presumee' quand la donnée manque. Une présomption ne doit
     * plus être affichée comme une compatibilité prouvée.
     */
    certitude: 'verifiee' | 'presumee'
  }>>()
  // Bug cmp8sk552 (Marc 2026-05-16) — fallback variétés auto-fertiles
  // (Mirabelle de Nancy, Reine-Claude d'Oullins, Framboisier…) qui
  // restaient classées "Sans pollinisateur" car flag autofertile=false.
  const estAutofertile = (a: typeof arbres[number]) =>
    a.autofertile || isAutofertileFallback(a.variete)

  const estAnemophile = (a: typeof arbres[number]) => {
    const esp = (a.espece || "").toLowerCase()
    return (
      esp.includes("noyer") ||
      esp.includes("châtaignier") || esp.includes("chataignier") ||
      esp.includes("pistachier") ||
      esp.includes("olivier") ||
      esp.includes("noisetier")
    )
  }

  for (const a of arbres) {
    if (estAutofertile(a)) continue
    if (!a.espece) continue
    const va = varieteMap.get(a.id) ?? null
    const floraisonA = floraisonDe(a)
    const candidats: Array<{ id: number; nom: string; espece: string | null; variete: string | null; raison: string; certitude: 'verifiee' | 'presumee' }> = []
    for (const b of arbres) {
      if (b.id === a.id) continue
      if (!b.espece || normalizeReferentielKey(b.espece) !== normalizeReferentielKey(a.espece)) continue
      const vb = varieteMap.get(b.id) ?? null
      // même clone ou triploïde (pollen stérile) — règle partagée avec la
      // garde serveur de POST /api/arbres/pollinisation (QA cmsoeyth0)
      if (
        raisonExclusionPollinisateur({
          varietePollinise: va?.id ?? a.variete,
          varietePollinisateur: vb?.id ?? b.variete,
          ploidiePollinisateur: vb?.ploidie,
        })
      ) continue
      // Périodes de floraison saisies sur les variétés (2026-10-07) : quand les
      // deux sont connues, elles priment sur le groupe du catalogue. QA
      // cmsw9e88e — une présomption (donnée manquante) n'est jamais affichée
      // comme une compatibilité vérifiée.
      const compat = compatibiliteFloraison(floraisonA, floraisonDe(b))
      if (!compat.compatible) continue
      candidats.push({
        id: b.id,
        nom: b.nom,
        espece: b.espece,
        variete: b.variete,
        raison: `Même espèce, ${compat.raison}`,
        certitude: compat.certitude,
      })
    }
    if (candidats.length) compatibilitesDerivees.set(a.id, candidats)
  }

  // QA cmvgee5s9, puis revue du 2026-12-27 — une association enregistrée puis
  // démentie (floraison, variété, espèce ou ploïdie corrigées ensuite) comptait
  // encore et éteignait l'alerte. Le lien reste, avec son motif, sans compter.
  const arbreParId = new Map(
    [...pollinisateursAilleurs, ...arbres].map((a) => [a.id, a as ArbreAPolliniser] as const),
  )
  const motifAssociationDementie = (a: typeof arbres[number], pollinisateurId: number): string | null => {
    const pollinisateur = arbreParId.get(pollinisateurId)
    if (!pollinisateur) return null
    return refusAssociation(a, pollinisateur, varieteMap.get(a.id) ?? null, varieteMap.get(pollinisateurId) ?? null)
  }
  const pollinisateursExplicitesValides = (a: typeof arbres[number]) =>
    a.pollinisateursCompat.filter((p) => !motifAssociationDementie(a, p.arbrePollinisateurId)).length

  // Bug cms67gg8m (2026-07-29) — « anémophile » décrit le transport
  // du pollen, pas la présence d'une variété compatible. Les noyers
  // Franquette sans autre variété doivent donc apparaître dans ce KPI.
  const alertes = arbres
    .filter(
      (a) =>
        doitSignalerSansPollinisateur({
          autofertile: estAutofertile(a),
          nombrePollinisateursExplicites: pollinisateursExplicitesValides(a),
          hasPollinisateurDerive: compatibilitesDerivees.has(a.id),
          modePollinisation: estAnemophile(a) ? "anémophile" : null,
        })
    )
    .map((a) => ({
      id: a.id,
      nom: a.nom,
      espece: a.espece,
      variete: a.variete,
      floraison: a.floraison,
      groupePollinisation: a.groupePollinisation,
    }))

  // Bug feedback testeur 2026-05-25 (cmplk71ec) — Alertes spécifiques
  // aux anémophiles : il faut au minimum 2 individus de variétés
  // différentes pour assurer la pollinisation croisée (protogynie).
  // Si un seul individu d'une variété donnée → flag distinct.
  const especesAnemo = new Map<string, Set<string>>() // espece → set(variete)
  for (const a of arbres) {
    if (!estAnemophile(a) || !a.espece) continue
    const espece = normalizeReferentielKey(a.espece)
    if (!especesAnemo.has(espece)) especesAnemo.set(espece, new Set())
    if (a.variete) especesAnemo.get(espece)!.add(normalizeVarieteName(a.variete))
  }
  const alertesAnemophiles = arbres
    .filter((a) => estAnemophile(a))
    .filter((a) => {
      if (!a.espece) return false
      const varietes = especesAnemo.get(normalizeReferentielKey(a.espece))
      return !varietes || varietes.size < 2
    })
    .map((a) => ({
      id: a.id,
      nom: a.nom,
      espece: a.espece,
      variete: a.variete,
      raison: "Espèce anémophile (pollinisation par le vent) — prévoir au moins 2 variétés différentes pour assurer la pollinisation croisée.",
    }))

  // Toutes les associations
  const associations = await prisma.pollinisationArbre.findMany({
    where: {
      arbrePollinise: { userId },
    },
    include: {
      arbrePollinise: {
        select: { id: true, nom: true, espece: true, variete: true },
      },
      arbrePollinisateur: {
        select: { id: true, nom: true, espece: true, variete: true },
      },
    },
  })

  // Bug #15 — Le tableau UI utilisait `arbre.autofertile` brut et
  // ignorait les compatibilités dérivées : 1 ligne "Oui" alors que
  // le compteur en montrait 7, et 17 "Aucun !" alors que l'encart
  // n'en signalait que 4. On expose pour chaque arbre les flags
  // effectifs (autofertile + dérivés) calculés ici, pour que la table
  // s'aligne sur les compteurs.
  // QA 2026-07-30 — La colonne Groupe affichait « - » pour 49 arbres dont la
  // variété porte pourtant un groupe au référentiel : le repli variété
  // n'était utilisé que pour dériver les paires compatibles, jamais exposé.
  // Le groupe propre à l'arbre reste prioritaire (une migration de 2026-05 a
  // rempli des valeurs qui peuvent différer du référentiel).
  const arbresEnrichis = arbres.map((a) => {
    const varieteReferentiel = varieteMap.get(a.id) ?? null
    const groupeReferentiel = varieteReferentiel?.groupePollinisation ?? null
    // QA 2026-10-19 — la colonne Floraison ne lisait que le champ de l'arbre :
    // la période saisie sur la variété est exposée et prime à l'affichage.
    const periodeFloraison = floraisonDe(a).periode
    const groupeEffectif = a.groupePollinisation ?? groupeReferentiel
    // QA cmsw9e88e — distinguer les dérivations prouvées (deux groupes
    // connus) des présomptions (donnée manquante) pour que l'UI n'affiche
    // plus « À associer (auto) / groupes compatibles » sans données.
    const derives = compatibilitesDerivees.get(a.id)
    const certitudeDerive = derives
      ? derives.some((c) => c.certitude === 'verifiee')
        ? ('verifiee' as const)
        : ('presumee' as const)
      : null
    return {
      ...a,
      // Chaque association porte le motif qui la dément, ou null.
      pollinisateursCompat: a.pollinisateursCompat.map((p) => ({
        ...p,
        motifRevision: motifAssociationDementie(a, p.arbrePollinisateurId),
      })),
      /** Associations explicites que rien ne dément. */
      nombrePollinisateursValides: pollinisateursExplicitesValides(a),
      autofertileEffectif: estAutofertile(a),
      hasPollinisateurDerive: compatibilitesDerivees.has(a.id),
      pollinisateurDeriveCertitude: certitudeDerive,
      groupePollinisationEffectif: groupeEffectif,
      groupePollinisationSource: a.groupePollinisation
        ? ('arbre' as const)
        : groupeReferentiel
          ? ('referentiel' as const)
          : null,
      // QA cmsnnw18k — la ploïdie était chargée et utilisée en interne
      // (exclusion des triploïdes comme pollinisateurs) mais jamais
      // exposée : impossible de savoir à l'écran qu'un Jonagold est
      // triploïde et exige deux pollinisateurs diploïdes.
      ploidie: varieteReferentiel?.ploidie ?? null,
      /** Id de la variété du référentiel désignée par l'arbre, ou null. */
      varieteId: varieteReferentiel?.id ?? null,
      /** Période de floraison saisie sur la variété (semaine ISO + durée), ou null. */
      periodeFloraison,
    }
  })
  return {
    arbres: arbresEnrichis,
    associations,
    alertes,
    alertesAnemophiles,
    // Feedback Marc 2026-05-16 — V2 Bug 6 : on expose les paires
    // détectées automatiquement pour que l'UI puisse proposer
    // "Associer ces pollinisateurs en 1 clic".
    compatibilitesDerivees: Object.fromEntries(compatibilitesDerivees.entries()),
    stats: {
      totalArbres: arbres.length,
      autofertiles: arbres.filter(estAutofertile).length,
      sansPollinisateur: alertes.length,
      anemophiles: arbres.filter(estAnemophile).length,
      anemophilesSeuls: alertesAnemophiles.length,
      avecCompatibiliteAuto: compatibilitesDerivees.size,
    },
  }
}
