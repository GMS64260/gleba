"use client"

/**
 * Travaux d'un arbre sur sa fiche : ce qui vient et ce qui a été fait, toutes
 * années confondues. Une ligne ouvre son dossier complet, corrections comprises.
 */

import * as React from "react"
import Link from "next/link"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { DetailOperationDialog } from "@/components/verger/DetailOperationDialog"
import { EchecChargement } from "@/components/verger/EchecChargement"
import { useDevise } from "@/hooks/use-devise"
import { formatMontantDevise, formatNombre, symboleDevise } from "@/lib/format-utils"
import { jourAffiche } from "@/lib/jour-civil"
import { statutOperationArbre, type StatutOperationArbre } from "@/lib/operation-arbre-statut"
import { dateReferenceOperationArbre } from "@/lib/verger/annee-operation"
import { notesLisibles, type OperationDetail } from "@/lib/verger/detail-operation"
import { lienOperationsArbre } from "@/lib/verger/lien-operations-arbre"
import { libelleOperationArbre } from "@/lib/verger/operation-label"

/** Lignes visibles avant « Voir les N interventions ». */
const APERCU = 5

const ETATS: Partial<Record<StatutOperationArbre, string>> = {
  a_confirmer: "À décider", en_retard: "En retard", fenetre_depassee: "Fenêtre dépassée", soldee: "Soldée",
}

/** `onRecoltes` : une récolte pesée, reliée ou détachée ici ; l'écran relit les siennes. */
export function OperationsDeLArbre({ arbreId, onRecoltes }: { arbreId: number; onRecoltes?: () => void }) {
  const devise = useDevise()
  const [operations, setOperations] = React.useState<OperationDetail[] | null>(null)
  const [echec, setEchec] = React.useState(false)
  const [tentative, setTentative] = React.useState(0)
  const [ouverteId, setOuverteId] = React.useState<number | null>(null)
  const montant = (valeur: number) => (devise === null ? "—" : formatMontantDevise(valeur, devise))

  React.useEffect(() => {
    let perimee = false
    setEchec(false)
    fetch(`/api/arbres/operations?arbreId=${arbreId}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((lues: OperationDetail[]) => { if (!perimee) setOperations(lues) })
      .catch(() => { if (!perimee) setEchec(true) })
    return () => { perimee = true }
  }, [arbreId, tentative])

  if (echec) return <EchecChargement message="Les travaux de cet arbre n’ont pas pu être lus." onReessayer={() => setTentative((n) => n + 1)} />
  if (!operations) return <p className="text-sm text-muted-foreground">Chargement…</p>

  const jour = (op: OperationDetail) => dateReferenceOperationArbre(op)?.getTime() ?? 0
  const ouvertes = operations.filter((op) => !op.fait && !op.abandonneeLe).sort((a, b) => jour(a) - jour(b))
  const passees = ouvertes.filter((op) => statutOperationArbre(op) === "fenetre_depassee")
  const closes = operations.filter((op) => op.fait || op.abandonneeLe).sort((a, b) => jour(b) - jour(a) || b.id - a.id)
  return (
    <div className="space-y-6">
      <Interventions titre="Déjà fait" vide="Aucun travail réalisé sur cet arbre." operations={closes} onOuvrir={setOuverteId} />
      <Interventions titre="À venir" vide="Rien de prévu." operations={ouvertes.filter((op) => !passees.includes(op))} onOuvrir={setOuverteId} />
      {passees.length > 0 && <Interventions titre="Saison passée, sans suite notée" vide="" operations={passees} onOuvrir={setOuverteId} />}
      <Button asChild variant="outline" className="h-11">
        <Link href={lienOperationsArbre(arbreId, new Date().getFullYear())}>Noter ou filtrer dans Opérations</Link>
      </Button>
      <DetailOperationDialog
        operation={operations.find((op) => op.id === ouverteId) ?? null}
        symbole={devise === null ? "—" : symboleDevise(devise)}
        montant={montant}
        onClose={() => setOuverteId(null)}
        onSaved={(maj) => {
          setOperations((liste) => liste && liste.map((op) => (op.id === maj.id ? { ...op, ...maj } : op)))
          if (maj.recoltes) onRecoltes?.()
        }}
        onDeleted={(id) => { setOuverteId(null); setOperations((liste) => liste && liste.filter((op) => op.id !== id)) }}
        onPerimee={() => setTentative((n) => n + 1)}
      />
    </div>
  )
}

function Interventions({ titre, vide, operations, onOuvrir }: { titre: string; vide: string; operations: OperationDetail[]; onOuvrir: (id: number) => void }) {
  const [toutes, setToutes] = React.useState(false)
  const id = React.useId()
  return (
    <section aria-labelledby={id}>
      <h3 id={id} className="mb-2 text-sm font-medium">{titre}</h3>
      {operations.length === 0 ? <p className="text-sm text-muted-foreground">{vide}</p> : (
        <ul className="divide-y rounded-md border">
          {(toutes ? operations : operations.slice(0, APERCU)).map((op) => {
            const etat = ETATS[statutOperationArbre(op)]
            const kilos = (op.recoltes ?? []).reduce((total, r) => total + r.quantite, 0)
            const suite = [op.description, op.produit, kilos > 0 && `${formatNombre(kilos, 3)} kg pesés`, notesLisibles(op.notes)].filter(Boolean).join(", ")
            return (
              <li key={op.id}>
                <button type="button" className="flex min-h-11 w-full flex-wrap items-start justify-between gap-x-3 gap-y-1 px-3 py-2 text-left text-sm hover:bg-papier focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sauge" onClick={() => onOuvrir(op.id)}>
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{libelleOperationArbre(op.type)}</span>
                    {suite && <span className="line-clamp-2 break-words text-muted-foreground">{suite}</span>}
                  </span>
                  <span className="shrink-0 text-right">
                    {jourAffiche(dateReferenceOperationArbre(op), "sans date")}
                    {etat && <Badge variant="outline" className="ml-2">{etat}</Badge>}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {operations.length > APERCU && (
        <Button type="button" variant="link" className="h-11 px-0" aria-expanded={toutes} onClick={() => setToutes(!toutes)}>
          {toutes ? "Voir moins" : `Voir les ${operations.length} interventions`}
        </Button>
      )}
    </section>
  )
}
