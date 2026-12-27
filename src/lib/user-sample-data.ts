/**
 * Génération de données d'exemple pour les nouveaux utilisateurs
 * Crée : 2 planches, 2 cultures récoltées (annee précédente),
 *        2 cultures en cours avec recoltes (annee en cours), 2 arbres,
 *        irrigations planifiées pour les cultures actives
 *
 * Refonte onboarding 2026-08-17 : ce décor n'est plus créé d'office au signup —
 * il est proposé comme CHOIX à la fin du parcours de configuration, ancré sur
 * la parcelle réelle de l'utilisateur (fini Paris 4ᵉ pour tout le monde) et
 * borné aux modules qu'il a activés (un éleveur pur ne reçoit pas 4 cultures).
 */

import type { Prisma } from "@prisma/client"
import prisma from "@/lib/prisma"
import { PARCELLE_EXEMPLE } from "@/lib/localisation-exemple"
import { productifParDefaut } from "@/lib/tree-care-calendar"
import { dateJourSeul } from "@/lib/jour-civil"

export interface SampleDataOptions {
  /**
   * Parcelle d'ancrage : les planches d'exemple s'y rattachent au lieu de
   * créer la parcelle-décor de Paris. C'est la parcelle géolocalisée à la
   * commune de l'utilisateur, créée par l'étape « exploitation » du parcours.
   */
  parcelleGeoId?: string | null
  /** Planches, cultures, récoltes et irrigations d'exemple (défaut : oui). */
  avecMaraichage?: boolean
  /** Arbres d'exemple (défaut : oui). */
  avecVerger?: boolean
}

/**
 * Tout le décor, ou rien : interrompu au milieu, il laissait un arbre ou une
 * planche seuls, que le parcours prenait ensuite pour une ferme commencée et
 * refusait de compléter.
 */
export async function createSampleDataForUser(
  userId: string,
  options: SampleDataOptions = {},
): Promise<void> {
  await prisma.$transaction((tx) => creerDecor(tx, userId, options), { timeout: 30_000 })
}

async function creerDecor(db: Prisma.TransactionClient, userId: string, options: SampleDataOptions): Promise<void> {
  const avecMaraichage = options.avecMaraichage !== false
  const avecVerger = options.avecVerger !== false
  const currentYear = new Date().getFullYear()
  const lastYear = currentYear - 1
  // Dates au jour seul écrites à minuit UTC, comme une saisie de formulaire :
  // `new Date(a, m, j)` est un minuit LOCAL, stocké la veille à 22:00 ou
  // 23:00 UTC et lu au jour précédent par le Registre de culture (ticket QA
  // cmvnulry1, 2026-10-25). `dansJours` : jour civil local d'aujourd'hui ± n,
  // compté en jours civils (`setDate`) et non en tranches de 24 h, qui
  // glissent d'un jour près de minuit au changement d'heure.
  const jour = (annee: number, mois: number, j: number) => dateJourSeul(new Date(annee, mois, j))
  const dansJours = (n: number) => {
    const d = new Date()
    d.setDate(d.getDate() + n)
    return dateJourSeul(d)
  }
  // 15 novembre de l'année précédente : les deux arbres d'exemple ont donc
  // moins d'un an, et un pommier n'entre en production que vers 3 ans.
  const datePlantationArbres = jour(lastYear, 10, 15)

  if (avecVerger) {
    await creerArbresExemple(db, userId, options.parcelleGeoId ?? null, datePlantationArbres)
  }
  if (!avecMaraichage) return

  // Parcelle d'ancrage des planches : celle de l'utilisateur quand le parcours
  // de configuration l'a créée à SA commune. À défaut (chemin admin,
  // rétro-compat), le décor historique de Paris 4ᵉ — `localisation-exemple.ts`
  // détient ces coordonnées et détecte les comptes qui bâtissent du réel
  // dessus sans les recaler, la météo, la pluie et Hub'Eau en dépendant.
  const parcellePotager = options.parcelleGeoId
    ? { id: options.parcelleGeoId }
    : await db.parcelleGeo.create({
        data: {
          userId,
          ...PARCELLE_EXEMPLE,
        },
      })

  // Créer 2 planches
  const planche1 = await db.planche.create({
    data: {
      nom: "Planche A",
      userId,
      largeur: 1.2,
      longueur: 10,
      surface: 12,
      posX: 2,
      posY: 2,
      rotation2D: 0,
      ilot: "Maraîchage",
      notes: "Planche principale pour les légumes d'été",
      parcelleGeoId: parcellePotager.id,
    },
  })

  const planche2 = await db.planche.create({
    data: {
      nom: "Planche B",
      userId,
      largeur: 1.2,
      longueur: 8,
      surface: 9.6,
      posX: 5,
      posY: 2,
      rotation2D: 0,
      ilot: "Maraîchage",
      notes: "Planche pour les légumes racines",
      parcelleGeoId: parcellePotager.id,
    },
  })

  // Créer 2 cultures récoltées (terminées)
  // Culture 1 : Tomates de l'annee dernière
  const culture1 = await db.culture.create({
    data: {
      userId,
      especeId: "Tomate",
      plancheId: planche1.id,
      annee: lastYear,
      dateSemis: jour(lastYear, 2, 15), // 15 mars
      datePlantation: jour(lastYear, 4, 10), // 10 mai
      dateRecolte: jour(lastYear, 7, 15), // 15 août
      semisFait: true,
      plantationFaite: true,
      recolteFaite: true,
      terminee: "x",
      quantite: 6,
      nbRangs: 2,
      longueur: 5,
      notes: "Bonne récolte, environ 25 kg",
    },
  })

  // Ajouter une recolte pour la culture 1
  await db.recolte.create({
    data: {
      userId,
      especeId: "Tomate",
      cultureId: culture1.id,
      date: jour(lastYear, 7, 15),
      quantite: 25,
      notes: "Première grosse récolte",
    },
  })

  // Culture 2 : Carottes de l'annee dernière
  const culture2 = await db.culture.create({
    data: {
      userId,
      especeId: "Carotte",
      plancheId: planche2.id,
      annee: lastYear,
      dateSemis: jour(lastYear, 3, 1), // 1 avril
      dateRecolte: jour(lastYear, 8, 1), // 1 septembre
      semisFait: true,
      plantationFaite: false, // Semis direct
      recolteFaite: true,
      terminee: "x",
      quantite: 4.8,
      nbRangs: 4,
      longueur: 8,
      notes: "Carottes de bonne taille",
    },
  })

  // Ajouter une recolte pour la culture 2
  await db.recolte.create({
    data: {
      userId,
      especeId: "Carotte",
      cultureId: culture2.id,
      date: jour(lastYear, 8, 1),
      quantite: 12,
      notes: "Environ 12 kg de carottes",
    },
  })

  // Créer 2 cultures en cours (annee actuelle)
  // Culture 3 : Tomates en cours
  const culture3 = await db.culture.create({
    data: {
      userId,
      especeId: "Tomate",
      plancheId: planche1.id,
      annee: currentYear,
      dateSemis: jour(currentYear, 2, 15), // 15 mars
      datePlantation: jour(currentYear, 4, 15), // 15 mai
      // Échéance à venir : sans date de récolte, le tout premier briefing
      // reprochait au compte neuf des « cultures sans échéance » qu'il n'avait
      // pas saisies (constat compte réel du 2026-08-17).
      dateRecolte: dansJours(30),
      semisFait: true,
      plantationFaite: true,
      recolteFaite: false,
      terminee: null,
      quantite: 8,
      nbRangs: 2,
      longueur: 6,
      notes: "Variété cœur de bœuf",
    },
  })

  // Culture 4 : Courgettes en cours
  const culture4 = await db.culture.create({
    data: {
      userId,
      especeId: "Courgette",
      plancheId: planche1.id,
      annee: currentYear,
      dateSemis: jour(currentYear, 3, 15), // 15 avril
      datePlantation: jour(currentYear, 4, 20), // 20 mai
      dateRecolte: dansJours(21), // idem tomate en cours
      semisFait: true,
      plantationFaite: true,
      recolteFaite: false,
      terminee: null,
      quantite: 3,
      nbRangs: 1,
      longueur: 3,
      notes: "3 plants de courgettes vertes",
    },
  })

  // Ajouter des recoltes pour l'annee en cours (pour que le dashboard ait des données)
  await db.recolte.create({
    data: {
      userId,
      especeId: "Tomate",
      cultureId: culture3.id,
      date: dansJours(-21), // ~3 semaines avant (audit #50 : plus de date future)
      quantite: 5.5,
      notes: "Premières tomates de la saison",
    },
  })

  await db.recolte.create({
    data: {
      userId,
      especeId: "Tomate",
      cultureId: culture3.id,
      date: dansJours(-10), // ~10 jours avant (audit #50)
      quantite: 12.3,
      notes: "Belle récolte",
    },
  })

  await db.recolte.create({
    data: {
      userId,
      especeId: "Courgette",
      cultureId: culture4.id,
      date: dansJours(-14), // ~2 semaines avant (audit #50)
      quantite: 8.7,
      notes: "Courgettes bien développées",
    },
  })
}

async function creerArbresExemple(db: Prisma.TransactionClient, userId: string, parcelleGeoId: string | null, datePlantationArbres: Date): Promise<void> {
  // Le catalogue d'une installation neuve n'a pas toutes les espèces : l'arbre
  // garde alors son nom d'espèce, sans lien vers une fiche.
  const auCatalogue = new Set(
    (await db.espece.findMany({ where: { id: { in: ["Pommier", "Cerisier"] } }, select: { id: true } })).map((e) => e.id),
  )
  // Créer 2 arbres fruitiers
  await db.arbre.create({
    data: {
      userId,
      parcelleGeoId,
      nom: "Pommier Golden",
      type: "fruitier",
      especeId: auCatalogue.has("Pommier") ? "Pommier" : null,
      espece: "Pommier",
      variete: "Golden Delicious",
      datePlantation: datePlantationArbres,
      // Le défaut Prisma de la colonne est `true` : les deux arbres d'exemple
      // naissaient « productifs » alors qu'ils sont plantés depuis moins d'un
      // an, et tout compte neuf affichait « 2 fruitiers productifs » (KPI
      // Verger). Constaté le 2026-08-12 sur les comptes du jour.
      productif: productifParDefaut("Pommier", datePlantationArbres),
      posX: 15,
      posY: 8,
      envergure: 3,
      hauteur: 2.5,
      notes: "Planté à l'automne, bonne reprise",
    },
  })

  await db.arbre.create({
    data: {
      userId,
      parcelleGeoId,
      nom: "Cerisier Burlat",
      type: "fruitier",
      especeId: auCatalogue.has("Cerisier") ? "Cerisier" : null,
      espece: "Cerisier",
      variete: "Burlat",
      datePlantation: datePlantationArbres,
      productif: productifParDefaut("Cerisier", datePlantationArbres),
      posX: 20,
      posY: 8,
      envergure: 4,
      hauteur: 3,
      notes: "Variété précoce, fruits sucrés",
    },
  })
}
