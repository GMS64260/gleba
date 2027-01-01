/**
 * Script de seed pour la base de données Gleba
 * Exécuter avec: npx ts-node prisma/seed.ts
 */

import { PrismaClient } from "@prisma/client"
import { nomEtCleReferentiel, normalizeReferentielKey } from '../src/lib/normalize'
import { REPERES_ESPECES, TYPE_SANS_FUMURE } from '../src/lib/fertilisation/reperes-especes'
import {
  familles,
  fournisseurs,
  destinations,
  fertilisants,
  especes,
  varietes,
  itps,
  rotations,
  rotationsDetails,
  planches,
  generateCultures,
  generateRecoltes,
  arbres,
  objetsJardin,
} from "./seed-data"

const prisma = new PrismaClient()

function envValue(name: string, fallback: string): string {
  const raw = (process.env[name] || fallback).trim()
  const hasMatchingQuotes =
    (raw.startsWith('"') && raw.endsWith('"')) ||
    (raw.startsWith("'") && raw.endsWith("'"))
  return hasMatchingQuotes ? raw.slice(1, -1) : raw
}

async function main() {
  const userId = "admin"

  console.log("Début du seed...")

  // Créer les utilisateurs
  const bcrypt = await import("bcryptjs")

  // Admin : les installations historiques peuvent avoir un id différent de
  // "admin". Chercher aussi par l'adresse configurée évite de créer un second
  // administrateur à chaque seed. Docker --env-file peut en outre conserver
  // des guillemets littéraux, que l'on retire avant toute comparaison.
  const adminEmail = envValue("ADMIN_EMAIL", "admin@gleba.local").toLowerCase()
  const adminName = envValue("ADMIN_NAME", "Administrateur")
  const adminPassword = envValue("ADMIN_PASSWORD", "changeme")
  const [adminById, adminByEmail] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, role: true },
    }),
    prisma.user.findUnique({
      where: { email: adminEmail },
      select: { id: true, email: true, role: true },
    }),
  ])

  if (adminById && adminByEmail && adminById.id !== adminByEmail.id) {
    throw new Error(
      "Un autre compte utilise déjà l'adresse configurée pour l'administrateur",
    )
  }

  const existingAdmin = adminById ?? adminByEmail
  if (existingAdmin) {
    if (existingAdmin.role !== "ADMIN") {
      throw new Error("Le compte configuré comme administrateur existe sans le rôle ADMIN")
    }
    // Un administrateur existant n'est jamais modifié au démarrage : le réactiver
    // à chaque redémarrage annulait une désactivation de sécurité en lui rendant
    // son ancien mot de passe. Seul le compte provisoire de migration est converti.
    if (existingAdmin.email === "migration-admin@gleba.invalid") {
      await prisma.user.update({
        where: { id: existingAdmin.id },
        data: {
          active: true,
          emailVerified: true,
          email: adminEmail,
          name: adminName,
          password: await bcrypt.hash(adminPassword, 12),
        },
      })
    }
    console.log("✓ Utilisateur admin déjà présent")
  } else {
    const hashedPasswordAdmin = await bcrypt.hash(adminPassword, 12)
    await prisma.user.create({
      data: {
        id: userId,
        email: adminEmail,
        password: hashedPasswordAdmin,
        name: adminName,
        role: "ADMIN",
        active: true,
        emailVerified: true,
      },
    })
    console.log("✓ Utilisateur admin créé")
  }

  // Demo (utilisateur normal pour tests)
  const hashedPasswordDemoReal = await bcrypt.hash("demo2026", 12)
  const demoUser = await prisma.user.upsert({
    where: { email: "demo@gleba.fr" },
    update: { active: true, emailVerified: true },
    create: {
      email: "demo@gleba.fr",
      password: hashedPasswordDemoReal,
      name: "Compte Démo",
      role: "USER",
      active: true,
      emailVerified: true,
    },
  })
  const demoUserId = demoUser.id
  console.log("✓ Utilisateur démo déjà présent ou créé")

  // Familles — propage nomFr en cas de mise à jour pour rester aligné
  // avec la migration agronomique (audit Marc 2026-05-14).
  for (const f of familles) {
    await prisma.famille.upsert({
      where: { id: f.id },
      update: { nomFr: (f as { nomFr?: string }).nomFr },
      create: f,
    })
  }
  console.log(`✓ Familles: ${familles.length}`)

  // Fournisseurs
  for (const f of fournisseurs) {
    await prisma.fournisseur.upsert({ where: { id: f.id }, update: {}, create: { ...f, ...nomEtCleReferentiel(f.id) } })
  }
  console.log(`✓ Fournisseurs: ${fournisseurs.length}`)

  // Destinations
  for (const d of destinations) {
    await prisma.destination.upsert({ where: { id: d.id }, update: {}, create: d })
  }
  console.log(`✓ Destinations: ${destinations.length}`)

  // Fertilisants
  for (const f of fertilisants) {
    await prisma.fertilisant.upsert({ where: { id: f.id }, update: {}, create: { ...f, nomNormalise: normalizeReferentielKey(f.nom) } })
  }
  console.log(`✓ Fertilisants: ${fertilisants.length}`)

  // Espèces
  for (const e of especes) {
    await prisma.espece.upsert({
      where: { id: e.id },
      update: {},
      create: {
        id: e.id,
        type: e.type,
        familleId: e.familleId || null,
        rendement: e.rendement || null,
        vivace: e.vivace || false,
        besoinN: e.besoinN || null,
        besoinEau: e.besoinEau || null,
        couleur: e.couleur || null,
      },
    })
  }
  console.log(`✓ Espèces: ${especes.length}`)

  // Repères de fumure : posés là où le catalogue n'en a pas encore, jamais par-dessus une valeur de l'équipe.
  const sansRepere = { userId: null, besoinNKgHa: null, besoinP2o5KgHa: null, besoinK2oKgHa: null }
  for (const [id, besoinNKgHa, besoinP2o5KgHa, besoinK2oKgHa, besoinRendementRef] of REPERES_ESPECES) {
    await prisma.espece.updateMany({ where: { id, ...sansRepere }, data: { besoinNKgHa, besoinP2o5KgHa, besoinK2oKgHa, besoinRendementRef } })
  }
  await prisma.espece.updateMany({ where: { type: TYPE_SANS_FUMURE, ...sansRepere }, data: { besoinNKgHa: 0, besoinP2o5KgHa: 0, besoinK2oKgHa: 0 } })
  console.log(`✓ Repères de fumure: ${REPERES_ESPECES.length}`)

  // Variétés
  const { normalizeVarieteName } = await import("../src/lib/normalize")
  for (const v of varietes) {
    const nomNormalise = normalizeVarieteName(v.id)
    // L'unicité des variétés officielles porte sur (espèce, nom normalisé),
    // pas sur l'identifiant : chercher par le seul `id` faisait échouer tout
    // le seed (P2002) dès qu'une variété officielle de même nom existait sous
    // un autre identifiant (fusion de doublons, casse ou accent différents),
    // à chaque démarrage du conteneur, et rien de ce qui suit n'était joué.
    const existante = await prisma.variete.findFirst({
      where: { OR: [{ id: v.id }, { userId: null, especeId: v.especeId, nomNormalise }] },
      select: { id: true },
    })
    if (existante) continue
    await prisma.variete.create({
      data: {
        id: v.id,
        // `nom` est le libellé AFFICHÉ ; pour une entrée officielle il vaut son
        // identifiant. Il était omis ici alors que les 364 variétés officielles
        // de production le portent toutes : une base neuve était la seule à
        // exposer des variétés sans libellé (constaté le 2026-08-26).
        nom: v.id,
        nomNormalise,
        especeId: v.especeId,
        fournisseurId: v.fournisseurId || null,
        nbGrainesG: v.nbGrainesG || null,
        bio: v.bio || false,
        description: v.description || null,
      },
    })
  }
  console.log(`✓ Variétés: ${varietes.length}`)

  // ITPs
  for (const itp of itps) {
    // Même précaution que pour les variétés : un itinéraire officiel de même
    // nom sous un autre identifiant n'est pas recréé en double.
    const cle = normalizeReferentielKey(itp.id)
    const existant = await prisma.iTP.findFirst({
      where: { OR: [{ id: itp.id }, { userId: null, nomNormalise: cle }] },
      select: { id: true },
    })
    if (existant) continue
    await prisma.iTP.create({
      data: {
        id: itp.id,
        // Le libellé et sa clé de dédup, sans quoi l'entrée est affichée par son
        // identifiant brut et échappe à la recherche normalisée. La migration
        // `catalogue_cle_technique` avait rempli les lignes EXISTANTES ; ce seed,
        // rejoué à chaque démarrage du conteneur, créait sans ces colonnes.
        nom: itp.id,
        nomNormalise: cle,
        especeId: itp.especeId || null,
        semaineSemis: itp.semaineSemis || null,
        semainePlantation: itp.semainePlantation || null,
        semaineRecolte: itp.semaineRecolte || null,
        dureePepiniere: itp.dureePepiniere || null,
        dureeCulture: itp.dureeCulture || null,
        nbRangs: itp.nbRangs || null,
        espacement: itp.espacement || null,
      },
    })
  }
  console.log(`✓ ITPs: ${itps.length}`)

  // Rotations
  for (const r of rotations) {
    await prisma.rotation.upsert({ where: { id: r.id }, update: {}, create: r })
  }
  console.log(`✓ Rotations: ${rotations.length}`)

  // Rotation Details
  for (const rd of rotationsDetails) {
    const existing = await prisma.rotationDetail.findFirst({
      where: { rotationId: rd.rotationId, annee: rd.annee },
    })
    // Itinéraire non créé plus haut (homonyme officiel sous un autre
    // identifiant) : le détail est laissé de côté plutôt que d'arrêter le seed.
    const itinerairePresent = !rd.itpId || (await prisma.iTP.count({ where: { id: rd.itpId } })) > 0
    if (!existing && itinerairePresent) {
      await prisma.rotationDetail.create({ data: rd })
    }
  }
  console.log(`✓ Rotation Details: ${rotationsDetails.length}`)

  // Planches DEMO (3 planches simples)
  const planchesDemo = [
    {
      nom: "Demo-A",
      largeur: 1.2,
      longueur: 10,
      surface: 12,
      ilot: "Maraîchage",
      type: "Plein champ",
      irrigation: "Goutte-à-goutte",
      typeSol: "Limoneux",
      retentionEau: "Moyenne",
      posX: 0,
      posY: 0
    },
    {
      nom: "Demo-B",
      largeur: 0.8,
      longueur: 8,
      surface: 6.4,
      ilot: "Maraîchage",
      type: "Plein champ",
      irrigation: "Manuel",
      typeSol: "Sableux",
      retentionEau: "Faible",
      posX: 1.5,
      posY: 0
    },
    {
      nom: "Serre-Demo",
      largeur: 1.0,
      longueur: 6,
      surface: 6,
      ilot: "Serre",
      type: "Serre",
      irrigation: "Goutte-à-goutte",
      typeSol: "Mixte",
      retentionEau: "Moyenne",
      posX: 0,
      posY: 10
    },
  ]

  // Données d'exemple : une seule fois. Le seed est rejoué à chaque démarrage
  // du conteneur ; il s'arrêtait jusqu'ici sur une erreur d'unicité à la
  // première planche de démonstration, erreur avalée par le script de
  // démarrage. C'est ce plantage qui évitait de recréer les cultures, récoltes
  // et arbres d'exemple à chaque redémarrage : l'arrêt est désormais explicite
  // et le seed sort proprement.
  const exempleDejaSeme =
    (await prisma.planche.count({ where: { userId: demoUserId, nom: { in: planchesDemo.map((p) => p.nom) } } })) > 0
    || (await prisma.culture.count({ where: { userId: { in: [userId, demoUserId] } } })) > 0
  if (exempleDejaSeme) {
    console.log("✓ Données d'exemple déjà présentes : rien à recréer")
    console.log("\n✅ Seed terminé avec succès!")
    return
  }

  // Planches d'exemple du compte administrateur : derrière la même garde que
  // les autres données d'exemple, pour qu'un redémarrage ne recrée jamais une
  // planche que l'administrateur a renommée ou supprimée.
  for (const p of planches) {
    const existing = await prisma.planche.findFirst({ where: { nom: p.id, userId } })
    if (!existing) {
      await prisma.planche.create({
        data: {
          nom: p.id,
          userId,
          rotationId: p.rotationId || null,
          largeur: p.largeur || null,
          longueur: p.longueur || null,
          surface: p.largeur && p.longueur ? p.largeur * p.longueur : null,
          posX: p.posX || null,
          posY: p.posY || null,
          planchesInfluencees: p.planchesInfluencees || null,
          ilot: p.ilot || null,
          notes: p.notes || null,
        },
      })
    }
  }
  console.log(`✓ Planches admin: ${planches.length}`)

  for (const p of planchesDemo) {
    await prisma.planche.create({
      data: { ...p, userId: demoUserId },
    })
  }
  console.log(`✓ Planches demo: ${planchesDemo.length}`)

  // Build planche name → cuid map for culture FK resolution
  const plancheNameToId: Record<string, string> = {}
  const allSeededPlanches = await prisma.planche.findMany({
    where: { userId },
    select: { id: true, nom: true },
  })
  for (const p of allSeededPlanches) {
    plancheNameToId[p.nom] = p.id
  }

  // Cultures ADMIN
  const cultures = generateCultures(userId)
  for (const c of cultures) {
    const resolvedPlancheId = c.plancheId ? plancheNameToId[c.plancheId] || c.plancheId : null
    await prisma.culture.create({ data: { ...c, plancheId: resolvedPlancheId } })
  }
  console.log(`✓ Cultures admin: ${cultures.length}`)

  // Cultures DEMO (simples pour tester)
  const culturesDemo = [
    {
      userId: demoUserId,
      especeId: "Tomate",
      varieteId: null, // Pas de variété pour simplifier
      plancheId: "Serre-Demo",
      annee: 2026,
      dateSemis: new Date("2026-03-15"),
      datePlantation: new Date("2026-05-01"),
      dateRecolte: new Date("2026-07-15"),
      nbRangs: 2,
      longueur: 5,
      aIrriguer: true,
      semisFait: true,
      plantationFaite: true,
    },
    {
      userId: demoUserId,
      especeId: "Laitue",
      varieteId: null, // Pas de variété spécifique
      plancheId: "Demo-A",
      annee: 2026,
      dateSemis: new Date("2026-04-01"),
      datePlantation: new Date("2026-04-20"),
      dateRecolte: new Date("2026-06-01"),
      nbRangs: 3,
      longueur: 8,
      aIrriguer: true,
      semisFait: true,
      plantationFaite: true,
    },
    {
      userId: demoUserId,
      especeId: "Carotte",
      varieteId: null,
      plancheId: "Demo-B",
      annee: 2026,
      dateSemis: new Date("2026-03-20"),
      dateRecolte: new Date("2026-07-01"),
      nbRangs: 4,
      longueur: 6,
      aIrriguer: true,
      semisFait: true,
    },
  ]

  // Build demo planche name → cuid map
  const demoPlanches = await prisma.planche.findMany({
    where: { userId: demoUserId },
    select: { id: true, nom: true },
  })
  const demoPlancheNameToId: Record<string, string> = {}
  for (const p of demoPlanches) {
    demoPlancheNameToId[p.nom] = p.id
  }

  for (const c of culturesDemo) {
    const resolvedPlancheId = c.plancheId ? demoPlancheNameToId[c.plancheId] || c.plancheId : null
    await prisma.culture.create({ data: { ...c, plancheId: resolvedPlancheId } })
  }
  console.log(`✓ Cultures demo: ${culturesDemo.length}`)

  // Récoltes
  const recoltesData = generateRecoltes(cultures)
  let recoltesCount = 0

  for (const [key, recoltesList] of Object.entries(recoltesData)) {
    const parts = key.split("-")
    const annee = parseInt(parts[0])
    const especeId = parts[1]

    const culture = await prisma.culture.findFirst({
      where: { userId, annee, especeId },
      orderBy: { id: "asc" },
    })

    if (culture) {
      for (const recolteGroup of recoltesList) {
        for (let i = 0; i < recolteGroup.dates.length; i++) {
          await prisma.recolte.create({
            data: {
              userId,
              especeId,
              cultureId: culture.id,
              date: new Date(recolteGroup.dates[i]),
              quantite: recolteGroup.quantites[i],
            },
          })
          recoltesCount++
        }
      }
    }
  }
  console.log(`✓ Récoltes: ${recoltesCount}`)

  // Arbres
  for (const a of arbres) {
    await prisma.arbre.create({
      data: {
        userId,
        nom: a.nom,
        type: a.type,
        espece: a.espece,
        variete: a.variete || null,
        portGreffe: a.portGreffe || null,
        datePlantation: a.datePlantation || null,
        posX: a.posX,
        posY: a.posY,
        envergure: a.envergure || 2,
        hauteur: a.hauteur || null,
        etat: a.etat || null,
        pollinisateur: a.pollinisateur || null,
      },
    })
  }
  console.log(`✓ Arbres: ${arbres.length}`)

  // Objets jardin
  for (const o of objetsJardin) {
    await prisma.objetJardin.create({
      data: {
        userId,
        nom: o.nom || null,
        type: o.type,
        largeur: o.largeur,
        longueur: o.longueur,
        posX: o.posX,
        posY: o.posY,
        rotation2D: o.rotation2D || 0,
        couleur: o.couleur || null,
        notes: o.notes || null,
      },
    })
  }
  console.log(`✓ Objets jardin: ${objetsJardin.length}`)

  console.log("\n✅ Seed terminé avec succès!")
}

main()
  .catch((e) => {
    console.error("Erreur:", e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
