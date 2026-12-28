import type { Prisma } from '@prisma/client'
import { contientLitteral } from '@/lib/recherche/like'
import { idsSansAccent } from '@/lib/recherche/sans-accent.server'
import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { lireAnnee } from '@/lib/api/annee'
import { creationDocumentSchema } from '@/lib/commercial/regles'
import { creerDocument, relationsDocument } from '@/lib/commercial/service'
import { sansFactureAnnulee } from '@/lib/commercial/facture-annulee'
import { erreurCommerciale } from '@/lib/commercial/http'

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error
  try {
    const q = request.nextUrl.searchParams
    const type = q.get('type')
    if (type && type !== 'devis' && type !== 'livraison') return NextResponse.json({ error: 'Type inconnu' }, { status: 400 })
    const { bornes } = lireAnnee(q)
    const page = Math.floor(Math.max(1, Math.min(10000, Number(q.get('page')) || 1)))
    const recherche = q.get('q')?.trim().slice(0, 100)
    const statut = q.get('statut')
    const id = q.get('id')?.slice(0, 80)
    // « helene » retrouve le devis d'Hélène (même cause que FB-8V5XOQ).
    const sansAccent = recherche ? (await idsSansAccent(session.user.id, recherche, ['document'])).document : []
    const where = {
      userId: session.user.id, ...(type ? { type } : {}), ...(id ? { id } : bornes ? { date: bornes } : {}),
      ...(recherche ? { OR: ['numero', 'clientNom', 'objet'].map((champ): Prisma.DocumentCommercialWhereInput => ({ [champ]: contientLitteral(recherche) })).concat(sansAccent.length ? { id: { in: sansAccent } } : []) } : {}),
      ...(statut === 'a_facturer' ? { statut: 'livre', AND: [{ OR: [{ factureId: null }, { facture: { statut: 'annulee' } }] }] } : statut ? { statut } : {}),
    }
    const [data, total] = await Promise.all([
      prisma.documentCommercial.findMany({ where, include: relationsDocument, orderBy: [{ date: 'desc' }, { id: 'desc' }], take: 50, skip: (page - 1) * 50 }),
      prisma.documentCommercial.count({ where }),
    ])
    return NextResponse.json({ data: data.map(sansFactureAnnulee), total, page }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) { return erreurCommerciale(error) }
}

export async function POST(request: NextRequest) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error
  try {
    const d = creationDocumentSchema.parse(await request.json())
    return NextResponse.json({ data: await creerDocument(session.user.id, d.cle, d.contenu, d.commandeId ? { id: d.commandeId, version: d.commandeVersion } : undefined) }, { status: 201 })
  } catch (error) { return erreurCommerciale(error) }
}
