/**
 * Clôtures d'exercice (évolution E63) : les éditions gardées et les années à clore (GET),
 * les contrôles d'une année (GET `?controles=2026`), la clôture (POST).
 *
 * Les états gardés sont ceux que rendent les routes voisines : appelées ici, elles
 * parlent d'une seule voix avec l'écran, dans les deux éditions de Gleba.
 */
import { createHash } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { serviceAutorise } from '@/lib/abonnement/serveur'
import { requireAuthApi } from '@/lib/auth-utils'
import { estCompteDemo } from '@/lib/demo-garde'
import { controlesAvantCloture, soldesDuFec, type BilanLu, type ResumeFec } from '@/lib/comptabilite/cloture'
import { abandonnerCloture, acheverCloture, anneeCourante, faitsDeLAnnee, lireClotures, verrouillerExercice, type EtatFige, type Instantane } from '@/lib/comptabilite/cloture.server'
import { chargerJournalEncaissements } from '@/lib/comptabilite/journal-encaissements.server'
import { ErreurReglement } from '@/lib/comptabilite/monnaie'
import { invalide, refus } from '@/lib/comptabilite/reponses-patrimoine'
import { GET as lireBilan } from '../bilan/route'
import { GET as lireFec } from '../export/fec/route'
import { GET as lireStats } from '../stats/route'
import { GET as lireTva } from '../tva/route'

const clotureSchema = z.object({
  annee: z.number().int().min(2000).max(2100), vus: z.array(z.string().max(40)).max(40), note: z.string().trim().max(500).nullish(),
  // Ce que la préparation montrait (`empreintePreparation`) ; absente d'un écran d'avant la mise à jour.
  empreinte: z.string().max(64).optional(),
})

const CODE_CLOTURE_CHANGEE = 'CLOTURE_CHANGEE'
/** La préparation lue n'est plus celle que le serveur calcule au moment de clore. */
class PreparationChangee extends ErreurReglement {}

/**
 * Ce que la préparation d'une clôture montre : résultat, total du bilan et
 * texte de chaque contrôle, et ce qu'elle figera : le fichier des écritures
 * (une vente et une dépense du même montant se compensent au résultat comme
 * au bilan, pas dans le fichier). La confirmation préparée à 13 € et une vente à
 * vérifier figeait 36 € et deux ventes, saisies entre-temps sur un autre
 * écran : la liste des clés lues (`vus`) était la même (fiche du 2026-12-31).
 * Servie avec les contrôles, rendue telle quelle avec la confirmation, et
 * recalculée sous le verrou de l'exercice.
 */
const empreintePreparation = (bilan: BilanLu, controles: ReturnType<typeof controlesAvantCloture>, ecritures: string | null): string =>
  createHash('sha256').update(JSON.stringify([
    bilan.passif.resultatExercice, bilan.totalActif, controles.map((c) => [c.cle, c.gravite, c.texte]),
    ecritures === null ? null : createHash('sha256').update(ecritures).digest('hex'),
  ])).digest('hex').slice(0, 32)

/** Une route voisine, sur les écritures et non sur l'édition gardée. */
const demande = (request: NextRequest, chemin: string) => new NextRequest(new URL(`/api/comptabilite/${chemin}&direct=1`, request.url))
async function lireEtat<T>(reponse: Response): Promise<T> {
  const corps = await reponse.json().catch(() => null)
  if (!reponse.ok) throw new ErreurReglement([corps?.error ?? 'Un état de l’exercice n’a pas pu être calculé.', corps?.details].filter(Boolean).join(' '), reponse.status === 500 ? 500 : 409)
  return corps as T
}

async function lireControles(request: NextRequest, userId: string, annee: number, etats: { bilan: BilanLu; tva: { details?: { nbInfereesDeductibles?: number; nbInfereesCollectees?: number } } }) {
  const essai = await lireFec(demande(request, `export/fec?exercice=${annee}&check=1`)), fichier = await lireFec(demande(request, `export/fec?exercice=${annee}`))
  const [faits, journal] = await Promise.all([faitsDeLAnnee(userId, annee), chargerJournalEncaissements(userId, new Date(annee, 0, 1), new Date(annee, 11, 31, 23, 59, 59, 999))])
  const resume = essai.ok ? ((await essai.json()) as ResumeFec & { validation: { erreursParEcriture?: { piece: string }[] } }) : null
  let fec: Parameters<typeof controlesAvantCloture>[0]['fec'], texte: string | null = null
  if (resume && !resume.validation.equilibre) fec = { lu: true, equilibre: false, pieces: [...new Set(resume.validation.erreursParEcriture?.map((e) => e.piece) ?? [])] }
  else if (!fichier.ok) {
    const corps = await fichier.json().catch(() => null)
    if (fichier.status >= 500) throw new ErreurReglement('Le fichier des écritures n’a pas pu être composé. Réessayez.', 500)
    fec = { lu: false, motif: String(corps?.details ?? corps?.error ?? 'il n’a pas pu être composé.') }
  } else { fec = { lu: true, equilibre: true, pieces: [] }; texte = await fichier.text() }
  const nom = /filename="([^"]+)"/.exec(fichier.headers.get('Content-Disposition') ?? '')?.[1] ?? `FEC${annee}1231.txt`
  const controles = controlesAvantCloture({ annee, bilan: etats.bilan, fec, ...faits,
    depensesSupposees: etats.tva.details?.nbInfereesDeductibles ?? 0, ventesSupposees: etats.tva.details?.nbInfereesCollectees ?? 0,
    payesSansDate: journal.mouvements.filter((m) => m.certitude === 'a_qualifier').length })
  return { controles, fec: texte ? { nom, texte } : null, fecAbsent: fec.lu ? undefined : fec.motif }
}

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  try {
    const demandee = request.nextUrl.searchParams.get('controles')
    // Sans l'offre Complet, les années closes se relisent et se rouvrent ; en clore une autre passe par les états qu'elle comprend.
    const gestion = await serviceAutorise(session.user.id, 'gestion')
    if (!demandee) return NextResponse.json({ data: { ...(await lireClotures(session.user.id)), proprietaire: session.user.estProprietaireExploitation, gestion } })
    if (!gestion) return NextResponse.json({ error: 'Clore une année fait partie de l’offre Complet.' }, { status: 403 })
    const annee = Number(demandee)
    if (!Number.isInteger(annee) || annee < 2000 || annee >= anneeCourante()) return NextResponse.json({ error: 'Choisissez un exercice terminé.' }, { status: 400 })
    const [bilan, tva] = await Promise.all([lireBilan(demande(request, `bilan?year=${annee}`)).then(lireEtat<BilanLu>), lireTva(demande(request, `tva?year=${annee}`)).then(lireEtat<object>)])
    const { controles, fec } = await lireControles(request, session.user.id, annee, { bilan, tva })
    return NextResponse.json({ data: { annee, controles, resultat: bilan.passif.resultatExercice, totalBilan: bilan.totalActif, empreinte: empreintePreparation(bilan, controles, fec?.texte ?? null) } })
  } catch (e) { return refus(e, 'GET /api/comptabilite/clotures') }
}

export const POST = creationRejouable(clore)
async function clore(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  if (await estCompteDemo(session.user.id)) return NextResponse.json({ error: 'Le compte de démonstration ne se clôt pas : ses écritures reviennent chaque nuit.' }, { status: 403 })
  const lu = clotureSchema.safeParse(await request.json().catch(() => null))
  if (!lu.success) return invalide(lu.error)
  const { annee, vus, note } = lu.data, userId = session.user.id
  let id: number | null = null
  try {
    id = await verrouillerExercice(userId, annee, session.user.name ?? null, note || null)
    const [bilan, stats, ...tva] = await Promise.all([
      lireBilan(demande(request, `bilan?year=${annee}`)).then(lireEtat<BilanLu>), lireStats(demande(request, `stats?year=${annee}`)).then(lireEtat<object>),
      ...['', '&trimestre=1', '&trimestre=2', '&trimestre=3', '&trimestre=4'].map((t) => lireTva(demande(request, `tva?year=${annee}${t}`)).then(lireEtat<object>)),
    ])
    const { controles, fec, fecAbsent } = await lireControles(request, userId, annee, { bilan, tva: tva[0] })
    const bloquant = controles.find((c) => c.gravite === 'bloquant')
    if (bloquant) throw new ErreurReglement(bloquant.texte)
    if (controles.some((c) => c.gravite === 'a_verifier' && !vus.includes(c.cle))) throw new ErreurReglement('Les points à vérifier ont changé depuis leur lecture. Relisez-les avant de clore.')
    if (lu.data.empreinte !== undefined && lu.data.empreinte !== empreintePreparation(bilan, controles, fec?.texte ?? null)) {
      throw new PreparationChangee('Le résultat ou les points à vérifier ont changé depuis leur lecture : une écriture a été saisie entre-temps. Rien n’est clos. Relisez les contrôles avant de clore.')
    }
    const etats: Partial<Record<EtatFige, unknown>> = { bilan, stats, tva: tva[0], 'tva:1': tva[1], 'tva:2': tva[2], 'tva:3': tva[3], 'tva:4': tva[4] }
    const instantane: Instantane = { etats, controles, ...(fecAbsent ? { fecAbsent } : {}) }
    if (fec) instantane.etats.fec = await lireFec(demande(request, `export/fec?exercice=${annee}&check=1`)).then(lireEtat<object>)
    await acheverCloture(userId, id, instantane, fec, fec ? soldesDuFec(fec.texte) : [])
    return NextResponse.json({ data: { id, annee } }, { status: 201 })
  } catch (e) {
    if (id !== null) await abandonnerCloture(userId, id).catch((x) => console.error('Clôture non abandonnée :', x))
    if (e instanceof PreparationChangee) return NextResponse.json({ error: e.message, code: CODE_CLOTURE_CHANGEE }, { status: 409 })
    return refus(e, 'POST /api/comptabilite/clotures')
  }
}
