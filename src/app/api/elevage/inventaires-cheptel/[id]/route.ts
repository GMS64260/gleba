/** Inventaire figé, en tableur : ce qui était calculé, ce qui a été compté, le détail et les écarts. */
import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import { csvCell } from '@/lib/elevage/declarations-reglementaires'
import type { ContenuInventaire } from '@/lib/elevage/effectif-au-jour'
import { dispositionDocument } from '@/lib/http/disposition-fichier'
import { jourAffiche } from '@/lib/jour-civil'
import prisma from '@/lib/prisma'

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error
  const inventaire = await prisma.inventaireCheptel.findFirst({ where: { id: (await params).id, userId: session.user.id } })
  if (!inventaire) return NextResponse.json({ error: 'Inventaire introuvable' }, { status: 404 })
  const c = inventaire.contenu as unknown as ContenuInventaire
  // Un lot non compté garde son effectif calculé ; une fiche présente ne se compte pas à part de son lot.
  const compte = c.total + c.lots.reduce((s, l) => s + (l.compte === null ? 0 : l.compte - l.effectif), 0)
  const lignes: unknown[][] = [
    [`Inventaire du cheptel au ${jourAffiche(c.date)}`],
    [`Figé le ${jourAffiche(inventaire.createdAt)}${inventaire.auteur ? ` par ${inventaire.auteur}` : ''}`],
    ...(inventaire.remarque ? [[inventaire.remarque]] : []),
    [`Total calculé par Gleba : ${c.total}`],
    ...(c.lots.some((l) => l.compte !== null) ? [[`Total après comptage : ${compte}`]] : []),
    [`Empreinte SHA-256 : ${inventaire.empreinte}`],
    [],
    ['Type', 'Espèce', 'Identifiant ou lot', 'Nom', 'Sexe', 'Lot', 'Effectif calculé', 'Maximum possible', 'Dont suivis par fiche', 'Compté', 'Écart', 'Motif de l’écart', 'Données incomplètes'],
    ...c.lots.map((l) => ['Lot', l.espece, `lot:${l.id}`, l.nom, '', '', l.effectif, l.maximum, l.nominatifs, l.compte, l.ecart, l.motif, l.avertissements.join(' ')]),
    ...c.animaux.map((a) => ['Animal', a.espece, a.identifiant || `#${a.id}`, a.nom, a.sexe, a.lot, 1]),
    [],
    ['Détail du calcul', 'Lot', 'Date', 'Mouvement', 'Têtes'],
    ...c.lots.flatMap((l) => l.lignes.map((m) => ['', l.nom, jourAffiche(m.jour), m.libelle, m.tetes])),
  ]
  const csv = `\uFEFF${lignes.map((l) => l.map((v) => (typeof v === 'number' ? String(v) : csvCell(v))).join(';')).join('\r\n')}\r\n`
  return new NextResponse(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': dispositionDocument(request, `inventaire-cheptel-${c.date}-fige.csv`), 'Cache-Control': 'private, no-store' } })
}
