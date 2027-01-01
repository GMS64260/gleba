/**
 * Seed du référentiel de races animales de RENTE (idempotent).
 * Rattache un jeu de races françaises courantes à chaque EspeceAnimale de
 * filière `rente`, selon sa catégorie déduite (volaille / bovin / ovin /
 * caprin / lapin / porc). Réexécutable sans doublon (upsert sur
 * [especeAnimaleId, nom]).
 *
 * Les filières compagnie/équin/NAC ont leur propre seed :
 * `prisma/seed-races-compagnie.ts`. Sans ce filtre, la déduction par mots-clés
 * contaminerait le catalogue NAC (« Cochon d'Inde » → races porcines,
 * « Lapin nain » → races de lapin de chair).
 */

import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

type Categorie = 'volaille' | 'bovin' | 'ovin' | 'caprin' | 'lapin' | 'porc'

const RACES: Record<Categorie, string[]> = {
  volaille: ['Sussex', 'Marans', 'Wyandotte', 'Orpington', 'Leghorn', 'Poule Rousse', 'Bresse Gauloise'],
  bovin: ['Limousine', 'Charolaise', 'Normande', 'Montbéliarde', 'Salers', 'Aubrac', 'Holstein'],
  ovin: ['Lacaune', 'Île-de-France', 'Mérinos', 'Romane', 'Solognote', 'Suffolk'],
  caprin: ['Alpine', 'Saanen', 'Poitevine', 'Rove', 'Provençale'],
  lapin: ['Néo-Zélandais', 'Californien', 'Fauve de Bourgogne', 'Géant des Flandres'],
  porc: ['Large White', 'Landrace', 'Duroc', 'Gascon', 'Cul Noir du Limousin'],
}

function categorieDe(esp: {
  id: string
  nom: string
  type: string
  production: string
  categorieReglementaire: string | null
}): Categorie | null {
  const c = (esp.categorieReglementaire || '').toLowerCase()
  const s = `${esp.id} ${esp.nom} ${esp.type} ${esp.production} ${c}`.toLowerCase()
  // Avant les volailles : « Lapin de chair » portait des races de poule.
  if (c.includes('cunicul') || /lapin/.test(s)) return 'lapin'
  // Des races de poule seulement : une oie ou une dinde n'est ni Sussex ni Marans.
  if (/poule|poulet|coq|pondeuse/.test(s)) return 'volaille'
  if (c.includes('bovin') || /vache|bovin|boeuf|bœuf|veau|génisse|taureau/.test(s)) return 'bovin'
  if (c.includes('ovin') || /mouton|ovin|brebis|agneau|b[eé]lier/.test(s)) return 'ovin'
  if (c.includes('caprin') || /ch[eè]vre|caprin|bouc|chevreau/.test(s)) return 'caprin'
  if (c.includes('porc') || /porc|cochon|truie|verrat/.test(s)) return 'porc'
  return null
}

async function main() {
  // Profils officiels seulement (`userId` nul) : ce semis tourne à chaque
  // démarrage et donnait aussi aux profils créés par un éleveur des races sans
  // propriétaire, donc officielles pour tout le monde (fiche du 2026-12-31).
  const especes = await prisma.especeAnimale.findMany({
    where: { filiere: 'rente', userId: null },
    select: { id: true, nom: true, type: true, production: true, categorieReglementaire: true },
  })

  let créées = 0
  for (const esp of especes) {
    const cat = categorieDe(esp)
    if (!cat) continue
    for (const nom of RACES[cat]) {
      await prisma.raceAnimale.upsert({
        where: { especeAnimaleId_nom: { especeAnimaleId: esp.id, nom } },
        update: {},
        create: { especeAnimaleId: esp.id, nom, aptitudes: [] },
      })
      créées++
    }
  }
  console.log(`✓ Seed races de rente : ${créées} associations race↔espèce upsertées (${especes.length} espèces de rente).`)
}

main()
  .catch((e) => {
    console.error('Seed races échoué:', e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
