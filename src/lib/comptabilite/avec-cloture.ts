/**
 * Routes d'état d'un exercice (bilan, résultat, TVA, FEC) : close, l'année rend l'édition
 * gardée ; ouverte derrière une année close, elle reprend ses soldes (évolution E63).
 * `?direct=1` recalcule sans lire l'édition gardée : c'est ainsi que la clôture la compose.
 */
import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import { dispositionTelechargement } from '@/lib/http/disposition-fichier'
import { avecANouveaux, bilanAvecReport, compterEcritures, resumeAvecANouveaux, type BilanLu, type ResumeFec } from './cloture'
import { anneeCourante, cadreExercice, etatFige, lireFecFige, soldesDeCloture, type EtatFige } from './cloture.server'

type Lecture = (request: NextRequest) => Promise<Response>

export function avecCloture(etat: 'bilan' | 'stats' | 'tva' | 'fec', lire: Lecture): Lecture {
  return async (request) => {
    const p = new URL(request.url).searchParams
    const annee = parseInt(p.get(etat === 'fec' ? 'exercice' : 'year') || '', 10) || anneeCourante()
    const { session, error } = await requireAuthApi()
    if (error) return error
    const { figee, ouverture } = await cadreExercice(session.user.id, annee)
    if (figee && p.get('direct') !== '1') {
      const cloture = { id: figee.id, edition: figee.edition, closLe: figee.closLe.toISOString() }
      if (etat === 'fec' && p.get('check') !== '1') {
        const fichier = await lireFecFige(session.user.id, figee.id)
        if (fichier) return reponseFec(fichier.fec!, fichier.fecNom!)
      } else {
        const trimestre = etat === 'tva' ? p.get('trimestre') : null
        const contenu = await etatFige(figee.id, (trimestre ? `tva:${trimestre}` : etat) as EtatFige)
        if (contenu) return NextResponse.json({ ...(contenu as object), cloture })
      }
    }
    const reponse = await lire(request)
    if (!ouverture || !reponse.ok || etat === 'stats' || etat === 'tva') return reponse
    if (etat === 'bilan') {
      const precedent = (await etatFige(ouverture.id, 'bilan')) as BilanLu | undefined, bilan = (await reponse.json()) as BilanLu
      return NextResponse.json(precedent ? bilanAvecReport(bilan, precedent) : bilan)
    }
    const soldes = await soldesDeCloture(ouverture.id)
    if (!soldes.length) return reponse
    if (p.get('check') === '1') return NextResponse.json(resumeAvecANouveaux((await reponse.json()) as ResumeFec, soldes))
    const texte = avecANouveaux(await reponse.text(), soldes, annee), entetes = new Headers(reponse.headers)
    entetes.set('X-FEC-Lignes', String(texte.split('\n').filter(Boolean).length - 1))
    entetes.delete('Content-Length')
    return new NextResponse(texte, { status: 200, headers: entetes })
  }
}

export const reponseFec = (texte: string, nom: string) => new NextResponse(texte, { status: 200, headers: {
  'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': dispositionTelechargement(nom), 'X-FEC-Equilibre': 'OK', 'X-FEC-Lignes': String(texte.split('\n').filter(Boolean).length - 1), 'X-FEC-Ecritures': String(compterEcritures(texte)),
} })
