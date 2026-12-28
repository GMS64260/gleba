/** Recettes et charges d'un atelier de l'élevage, ligne à ligne (GET `?annee&atelier`), et leur rattachement (PUT). */
import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import { clientsVisibles } from '@/lib/blocage/http'
import { ErreurReglement } from '@/lib/comptabilite/monnaie'
import { affectationSchema, estCompte, partagerMontant } from '@/lib/elevage/marge-atelier'
import { affecterLignes, chargerLignesElevage } from '@/lib/elevage/marge-atelier.server'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const annee = Number(request.nextUrl.searchParams.get('annee')), atelier = request.nextUrl.searchParams.get('atelier') ?? ''
  if (!Number.isInteger(annee) || annee < 2000 || annee > 2200) return NextResponse.json({ error: 'Année invalide' }, { status: 400 })
  try {
    // La valeur des soins et des rations déjà comptés vient de l'écran, qui l'a calculée.
    const note = (poste: string) => { const n = Number(request.nextUrl.searchParams.get(poste)); return Number.isFinite(n) && n > 0 ? n : 0 }
    const { lignes, decimales } = await chargerLignesElevage(session.user.id, annee, { soins: note('soins'), alimentation: note('alimentation') })
    // Un membre sans accès à la comptabilité lit les montants de son atelier, pas les pièces ni les clients.
    const pieces = clientsVisibles(session)
    const data = lignes.map((l) => (pieces ? l : { ...l, libelle: l.famille, canal: l.canal.replace(/^(Facture|Avoir) .*$/, '$1') })).flatMap((l) => {
      const compte = estCompte(l.rattachement.lien)
      if (atelier === 'non_affecte') return compte ? [] : [{ ...l, part: l.montant }]
      if (!compte) return []
      const part = partagerMontant(l.montant, l.rattachement.parts, decimales).filter((p) => (p.especeId ?? 'commun') === atelier)
      return part.length ? [{ ...l, part: Math.round(part.reduce((s, p) => s + p.montant, 0) * 100) / 100 }] : []
    }).sort((a, b) => b.jour.localeCompare(a.jour))
    return NextResponse.json({ data })
  } catch (e) {
    console.error('GET /api/elevage/economie error:', e)
    return NextResponse.json({ error: 'Le détail n’a pas pu être lu. Réessayez.' }, { status: 500 })
  }
}

export async function PUT(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const lu = affectationSchema.safeParse(await request.json().catch(() => null))
  if (!lu.success) return NextResponse.json({ error: lu.error.issues[0]?.message ?? 'Vérifiez le rattachement.' }, { status: 400 })
  try {
    return NextResponse.json({ data: { lignes: await affecterLignes(session.user.id, session.user.name ?? null, lu.data) } })
  } catch (e) {
    const clos = refusExerciceClos(e)
    if (clos) return clos
    if (e instanceof ErreurReglement) return NextResponse.json({ error: e.message }, { status: e.status })
    console.error('PUT /api/elevage/economie error:', e)
    return NextResponse.json({ error: 'Le rattachement n’a pas abouti. Réessayez.' }, { status: 500 })
  }
}
