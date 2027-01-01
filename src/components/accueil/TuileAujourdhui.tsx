"use client"

import * as React from "react"
import Link from "next/link"

import { annulerMutation, annulerRecolte, executerMutation, noterRecolte, rouvrirCulture, terminerCulture } from "@/lib/accueil/client"
import { sousTitreAujourdhui } from "@/lib/accueil/classement"
import { urgencesAccueil } from "@/lib/accueil/urgences"
import type { ElementAujourdhui } from "@/lib/accueil/types"
import { notifierEnregistrement } from "@/lib/notifications-ecran"
import { toast } from "@/hooks/use-toast"
import { BoutonPartagerRecolte } from "@/components/avis/PartagerRecolte"
import { cn } from "@/lib/utils"

import { CLASSES_LIEN_DISCRET } from "./boutons"
import { CocheAnimee } from "./CocheAnimee"
import { DialogueRecolte } from "./DialogueRecolte"
import { LigneRegistre } from "./LigneRegistre"
import { PastilleEtat } from "./PastilleEtat"
import { Tuile, TuileVide } from "./Tuile"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"

/** Lignes visibles avant « Voir les N autres » : huit sur bureau, trois sur téléphone (maquette). */
export const LIGNES_VISIBLES = 8
export const LIGNES_VISIBLES_MOBILE = 3
/** Une ligne cochée reste visible ce temps-là, avec « Annuler », avant de se replier. */
export const DELAI_REPLI_MS = 5000
/** Durée du repli (classe `accueil-sortie`, --d-fast) avant retrait du DOM. */
const DUREE_SORTIE_MS = 140

export interface TuileAujourdhuiProps {
  elements: ElementAujourdhui[]
  /** Sources qui n'ont pas pu être lues : un état vide ne peut pas être affirmé. */
  sourcesEnErreur: string[]
  chargement: boolean
  erreur: string | null
  onReessayer?: () => void
  /** La ligne a quitté la liste (enregistrement confirmé, délai écoulé). */
  onElementFait?: (element: ElementAujourdhui) => void
  /** L'inverse a été rejoué : la ligne doit revenir. */
  onElementRestaure?: (element: ElementAujourdhui) => void
  rang?: number
}

type Phase = "en-cours" | "fait" | "sortie"

function pastillePour(e: ElementAujourdhui): React.ReactNode {
  if (e.etat === "critique") return <PastilleEtat etat="critique" libelle="Urgent" className="hidden sm:inline-flex" />
  if (e.etat === "attention") {
    return (
      <PastilleEtat etat="attention" libelle={e.retardJours > 0 ? "En retard" : "À faire"} className="hidden sm:inline-flex" />
    )
  }
  return null
}

export function TuileAujourdhui({
  elements,
  sourcesEnErreur,
  chargement,
  erreur,
  onReessayer,
  onElementFait,
  onElementRestaure,
  rang,
}: TuileAujourdhuiProps) {
  const peutEcrire = usePeutEcrire()
  const [toutVoir, setToutVoir] = React.useState(false)
  const [phases, setPhases] = React.useState<Record<string, Phase>>({})
  const [retires, setRetires] = React.useState<Set<string>>(() => new Set())
  const minuteries = React.useRef<Map<string, number[]>>(new Map())
  /** Ligne dont on saisit la quantité récoltée, et récoltes créées (pour « Annuler »). */
  const [recolteEnSaisie, setRecolteEnSaisie] = React.useState<ElementAujourdhui | null>(null)
  const recoltesCreees = React.useRef<Map<string, number | null>>(new Map())
  const [derniereRecolte, setDerniereRecolte] = React.useState<{ id: number; elementId: string; nom: string } | null>(null)
  /** Cultures terminées sans récolte depuis la liste (pour « Annuler »). */
  const culturesTerminees = React.useRef<Set<string>>(new Set())

  React.useEffect(() => {
    const m = minuteries.current
    return () => {
      m.forEach((ids) => ids.forEach((id) => window.clearTimeout(id)))
    }
  }, [])

  const poserPhase = (id: string, phase: Phase | null) =>
    setPhases((p) => {
      const suivant = { ...p }
      if (phase === null) delete suivant[id]
      else suivant[id] = phase
      return suivant
    })

  const annulerMinuteries = (id: string) => {
    minuteries.current.get(id)?.forEach((t) => window.clearTimeout(t))
    minuteries.current.delete(id)
  }

  const programmerRepli = (e: ElementAujourdhui) => {
    const t1 = window.setTimeout(() => {
      poserPhase(e.id, "sortie")
      const t2 = window.setTimeout(() => {
        setRetires((r) => new Set(r).add(e.id))
        poserPhase(e.id, null)
        minuteries.current.delete(e.id)
        onElementFait?.(e)
      }, DUREE_SORTIE_MS)
      minuteries.current.set(e.id, [t2])
    }, DELAI_REPLI_MS)
    minuteries.current.set(e.id, [t1])
  }

  const annuler = async (e: ElementAujourdhui) => {
    const mutation = e.action.mutation
    const saisie = e.action.saisieRecolte
    if (!mutation && !saisie) return
    annulerMinuteries(e.id)
    const resultat = saisie
      ? culturesTerminees.current.has(e.id)
        ? await rouvrirCulture(saisie.cultureId)
        : await annulerRecolte(saisie, recoltesCreees.current.get(e.id) ?? null)
      : await annulerMutation(mutation!)
    if (!resultat.ok) {
      toast({ variant: "destructive", title: "Annulation impossible", description: resultat.error ?? "L'enregistrement est conservé." })
      // La ligne est déjà cochée : on reprend le repli là où il en était.
      if (!retires.has(e.id)) programmerRepli(e)
      return
    }
    poserPhase(e.id, null)
    setRetires((r) => {
      if (!r.has(e.id)) return r
      const suivant = new Set(r)
      suivant.delete(e.id)
      return suivant
    })
    onElementRestaure?.(e)
    setDerniereRecolte(current => current?.elementId === e.id ? null : current)
  }

  const confirmerRecolte = async (quantite: number) => {
    const e = recolteEnSaisie
    const saisie = e?.action.saisieRecolte
    if (!e || !saisie || phases[e.id]) return
    poserPhase(e.id, "en-cours")
    const resultat = await noterRecolte(saisie, quantite)
    if (!resultat.ok) {
      poserPhase(e.id, null)
      if (resultat.unite) setRecolteEnSaisie({ ...e, action: { ...e.action, saisieRecolte: { ...saisie, unite: resultat.unite } } })
      toast({ variant: "destructive", title: resultat.titre ?? "Récolte non enregistrée", description: resultat.error, ...(resultat.incertain ? { duration: 30_000 } : {}) })
      return
    }
    setRecolteEnSaisie(null)
    recoltesCreees.current.set(e.id, resultat.recolteId)
    if (resultat.recolteId !== null) setDerniereRecolte({ id: resultat.recolteId, elementId: e.id, nom: saisie.especeNom })
    poserPhase(e.id, "fait")
    // Un seul message tient à l'écran : l'avertissement y remplace le détail.
    notifierEnregistrement({
      titre: "Récolte notée",
      detail: resultat.avertissement ?? `${quantite.toLocaleString("fr-FR")} ${saisie.unite} · ${saisie.especeNom}${saisie.plancheNom ? ` · ${saisie.plancheNom}` : ""}`,
      annuler: () => annuler(e),
      recolte: resultat.reponse,
    })
    programmerRepli(e)
  }

  const terminerSansRecolte = async () => {
    const e = recolteEnSaisie
    const saisie = e?.action.saisieRecolte
    if (!e || !saisie || phases[e.id]) return
    poserPhase(e.id, "en-cours")
    const resultat = await terminerCulture(saisie.cultureId)
    if (!resultat.ok) {
      poserPhase(e.id, null)
      toast({ variant: "destructive", title: "Culture non terminée", description: resultat.error ?? "Erreur réseau" })
      return
    }
    setRecolteEnSaisie(null)
    culturesTerminees.current.add(e.id)
    poserPhase(e.id, "fait")
    notifierEnregistrement({
      titre: "Culture terminée sans récolte",
      detail: `${saisie.especeNom}${saisie.plancheNom ? ` · ${saisie.plancheNom}` : ""}`,
      annuler: () => annuler(e),
    })
    programmerRepli(e)
  }

  const marquerFait = async (e: ElementAujourdhui) => {
    if (e.action.saisieRecolte && !phases[e.id]) {
      setRecolteEnSaisie(e)
      return
    }
    const mutation = e.action.mutation
    if (!mutation || phases[e.id]) return
    poserPhase(e.id, "en-cours")
    const resultat = await executerMutation(mutation)
    if (!resultat.ok) {
      poserPhase(e.id, null)
      toast({ variant: "destructive", title: "Non enregistré", description: resultat.error ?? "Erreur réseau" })
      return
    }
    poserPhase(e.id, "fait")
    notifierEnregistrement({ titre: mutation.titre, detail: mutation.detail, annuler: () => annuler(e) })
    programmerRepli(e)
  }

  const ouverts = elements.filter((e) => !retires.has(e.id))
  const urgences = urgencesAccueil(ouverts)
  const visibles = toutVoir ? ouverts : ouverts.slice(0, LIGNES_VISIBLES)
  const reste = ouverts.length - visibles.length

  let corps: React.ReactNode
  if (chargement) {
    corps = (
      <ul className="divide-y divide-lin-doux" aria-label="Chargement de la liste du jour">
        {[0, 1, 2, 3].map((i) => (
          <li key={i} className="flex items-center gap-3 px-3 py-3">
            <span className="h-9 w-1 rounded-sm bg-lin" />
            <span className="h-4 w-2/3 rounded bg-lin-doux motion-safe:animate-pulse" />
          </li>
        ))}
      </ul>
    )
  } else if (erreur) {
    corps = (
      <TuileVide
        message={`Impossible de lire la liste du jour : ${erreur}`}
        action={
          onReessayer && (
            <button type="button" onClick={onReessayer} className={CLASSES_LIEN_DISCRET}>
              Réessayer
            </button>
          )
        }
      />
    )
  } else if (ouverts.length === 0) {
    corps =
      sourcesEnErreur.length > 0 ? (
        <TuileVide
          message={`Rien à signaler dans ce qui a pu être lu. Sources indisponibles : ${sourcesEnErreur.join(", ")}.`}
          action={
            onReessayer && (
              <button type="button" onClick={onReessayer} className={CLASSES_LIEN_DISCRET}>
                Réessayer
              </button>
            )
          }
        />
      ) : (
        <TuileVide
          message="Rien d'urgent aujourd'hui. Le calendrier garde le détail de la semaine."
          action={
            <Link href="/taches" className={CLASSES_LIEN_DISCRET}>
              Ouvrir le calendrier
            </Link>
          }
        />
      )
  } else {
    corps = (
      <>
        <div role="list">
          {visibles.map((e, index) => {
            const phase = phases[e.id]
            // Au-delà de la troisième ligne, masqué sur téléphone tant que la liste n'est pas dépliée.
            const repliMobile = !toutVoir && index >= LIGNES_VISIBLES_MOBILE ? "max-lg:hidden" : undefined
            if (phase === "fait" || phase === "sortie") {
              return (
                <LigneRegistre
                  key={e.id}
                  role="listitem"
                  etat="ok"
                  titre={e.titre}
                  meta={e.meta}
                  className={cn(phase === "sortie" && "accueil-sortie", repliMobile)}
                  pastille={<PastilleEtat etat="ok" libelle="Fait" icone={CocheAnimee} />}
                  action={{ libelle: "Annuler", onClick: () => annuler(e) }}
                />
              )
            }
            return (
              <LigneRegistre
                key={e.id}
                role="listitem"
                etat={e.etat}
                titre={e.titre}
                meta={e.meta}
                className={repliMobile}
                pastille={pastillePour(e)}
                action={
                  // En consultation, le geste serait refusé : la ligne s'ouvre là où elle se lit.
                  (e.action.mutation || e.action.saisieRecolte) && !peutEcrire
                    ? { libelle: "Ouvrir", href: e.action.href ?? "/taches" }
                    : e.action.mutation || e.action.saisieRecolte
                    ? { libelle: e.action.libelle, onClick: () => marquerFait(e), disabled: phase === "en-cours" }
                    : { libelle: e.action.libelle, href: e.action.href }
                }
              />
            )
          })}
        </div>
        {!toutVoir && ouverts.length > LIGNES_VISIBLES_MOBILE && (
          <div className="border-t border-lin-doux px-3 py-1 lg:hidden">
            <button type="button" onClick={() => setToutVoir(true)} className={CLASSES_LIEN_DISCRET}>
              Voir {ouverts.length - LIGNES_VISIBLES_MOBILE === 1 ? "la dernière" : `les ${ouverts.length - LIGNES_VISIBLES_MOBILE} autres`}
            </button>
          </div>
        )}
        {reste > 0 && (
          <div className="hidden border-t border-lin-doux px-3 py-1 lg:block">
            <button type="button" onClick={() => setToutVoir(true)} className={CLASSES_LIEN_DISCRET}>
              Voir {reste === 1 ? "la dernière" : `les ${reste} autres`}
            </button>
          </div>
        )}
        {sourcesEnErreur.length > 0 && (
          <p className="border-t border-lin-doux px-4 py-2 text-xs text-ardoise">
            Non lu aujourd&rsquo;hui : {sourcesEnErreur.join(", ")}.
          </p>
        )}
      </>
    )
  }

  return (
    <Tuile
      idTuile="aujourdhui"
      titre="Aujourd'hui"
      sousTitre={chargement ? "lecture en cours" : erreur ? "indisponible" : [sousTitreAujourdhui(ouverts.length), urgences.nombre > 0 ? urgences.libelle : null].filter(Boolean).join(" · ")}
      largeur={7}
      hauteur={2}
      rang={rang}
    >
      {corps}
      {derniereRecolte && <div className="flex flex-wrap items-center justify-between gap-2 border-t border-lin-doux px-4 py-3 text-sm"><span>Récolte enregistrée · {derniereRecolte.nom}</span><BoutonPartagerRecolte recolteId={derniereRecolte.id} /></div>}
      <DialogueRecolte
        saisie={recolteEnSaisie?.action.saisieRecolte ?? null}
        enCours={recolteEnSaisie ? phases[recolteEnSaisie.id] === "en-cours" : false}
        onFermer={() => setRecolteEnSaisie(null)}
        onConfirmer={confirmerRecolte}
        onTerminer={terminerSansRecolte}
      />
    </Tuile>
  )
}
