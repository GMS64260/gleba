/**
 * Reprise des surfaces de parcelles arrondies au centième d'hectare avant le
 * 2026-11-13 (règle et raisons : `src/lib/parcelles/reprise-surface.ts`).
 *
 * À blanc par défaut : rien n'est écrit, seuls des comptes sont affichés.
 *
 *   tsx scripts/reprise-surfaces-parcelles.ts                        (à blanc)
 *   tsx scripts/reprise-surfaces-parcelles.ts --appliquer --journal fichier.json
 *
 * Chaque mise à jour revérifie la valeur lue (`updateMany` sur l'identifiant,
 * le propriétaire et l'ancienne surface) : une parcelle modifiée entre la
 * lecture et l'écriture est laissée. Le journal ne porte que des identifiants
 * et des surfaces, et permet le retour arrière.
 */
import { writeFileSync } from 'node:fs'
import { PrismaClient } from '@prisma/client'
import { surfaceAReprendre } from '../src/lib/parcelles/reprise-surface'

const arg = (nom: string) => { const i = process.argv.indexOf(nom); return i >= 0 ? process.argv[i + 1] : undefined }
const appliquer = process.argv.includes('--appliquer')

async function main() {
  const prisma = new PrismaClient()
  try {
    const parcelles = await prisma.parcelleGeo.findMany({
      where: { contenance: null, surface: { not: null } },
      select: { id: true, userId: true, geometry: true, surface: true, contenance: true },
    })
    const reprises = parcelles
      .map((p) => ({ id: p.id, userId: p.userId, avant: p.surface as number, apres: surfaceAReprendre(p) }))
      .filter((p): p is { id: string; userId: string; avant: number; apres: number } => p.apres != null)
    const ecartMaxM2 = reprises.reduce((max, p) => Math.max(max, Math.abs(p.apres - p.avant) * 10_000), 0)
    console.log(`${parcelles.length} parcelles sans contenance lues ; ${reprises.length} à reprendre sur ${new Set(reprises.map((p) => p.userId)).size} comptes ; écart maximal ${ecartMaxM2.toFixed(1)} m²`)
    if (!appliquer) { console.log('Passage à blanc : rien écrit.'); return }
    const journal = arg('--journal')
    if (!journal) throw new Error('--appliquer exige --journal <fichier> : le journal permet le retour arrière.')
    // Le journal ne porte que les surfaces réellement écrites, et il est
    // réécrit après chacune : une interruption laisse un journal fidèle.
    const ecrites: Array<{ id: string; avant: number; apres: number }> = []
    for (const p of reprises) {
      const n = await prisma.parcelleGeo.updateMany({
        where: { id: p.id, userId: p.userId, surface: p.avant, contenance: null },
        data: { surface: p.apres },
      })
      if (n.count !== 1) continue
      ecrites.push({ id: p.id, avant: p.avant, apres: p.apres })
      writeFileSync(journal, JSON.stringify(ecrites, null, 1) + '\n', { mode: 0o600 })
    }
    console.log(`Écrit : ${ecrites.length} surfaces reprises sur ${reprises.length}.`)
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((erreur) => { console.error(erreur); process.exitCode = 1 })
