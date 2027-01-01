import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import { actionDocumentSchema, contenuDocumentSchema } from '@/lib/commercial/regles'
import { agirSurDocument, modifierDocument, supprimerBrouillon } from '@/lib/commercial/service'
import { erreurCommerciale } from '@/lib/commercial/http'
import { FicheModifieeAilleurs, lireVersionLue } from '@/lib/api/version-fiche'

interface Params { params: Promise<{ id: string }> }

export async function PUT(request: NextRequest, { params }: Params) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error
  try {
    const { id } = await params
    const corps = await request.json()
    // Version de fiche : l'éditeur resté ouvert ne remplace pas un document modifié ailleurs.
    const lecture = lireVersionLue(corps)
    if (!lecture.ok) return NextResponse.json({ error: lecture.erreur }, { status: 400 })
    // Le schéma du contenu est strict : la version n'en fait pas partie.
    const { versionLue: _versionLue, ...contenu } = (corps ?? {}) as Record<string, unknown>
    void _versionLue
    const d = contenuDocumentSchema.parse(contenu)
    return NextResponse.json({ data: await modifierDocument(session.user.id, id, d, lecture.version) })
  } catch (error) { return error instanceof FicheModifieeAilleurs ? error.reponse() : erreurCommerciale(error) }
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error
  try {
    const { id } = await params
    const corps = await request.json()
    // Version du document que l'écran montrait quand la confirmation s'est ouverte ; le schéma de l'action est strict.
    const lecture = lireVersionLue(corps)
    if (!lecture.ok) return NextResponse.json({ error: lecture.erreur }, { status: 400 })
    const { versionLue: _versionLue, ...action } = (corps ?? {}) as Record<string, unknown>
    void _versionLue
    const d = actionDocumentSchema.parse(action)
    return NextResponse.json({ data: await agirSurDocument(session.user.id, id, d.action, d.dateLivraison, { laitEcarte: d.confirmerLaitEcarte === true, stockPromis: d.confirmerStockPromis === true, misDeCote: d.confirmerMisDeCote === true, dateRetour: d.dateRetour }, lecture.version) })
  } catch (error) { return error instanceof FicheModifieeAilleurs ? error.reponse() : erreurCommerciale(error) }
}

export async function DELETE(request: NextRequest, { params }: Params) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error
  try {
    // La version du brouillon affiché, si l'écran l'envoie : sans corps (ancien écran), rien n'est comparé.
    const lecture = lireVersionLue(await request.json().catch(() => null))
    if (!lecture.ok) return NextResponse.json({ error: lecture.erreur }, { status: 400 })
    await supprimerBrouillon(session.user.id, (await params).id, lecture.version)
    return NextResponse.json({ success: true })
  } catch (error) { return error instanceof FicheModifieeAilleurs ? error.reponse() : erreurCommerciale(error) }
}
