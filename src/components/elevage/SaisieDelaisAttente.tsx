"use client"

/**
 * Validation d'un soin depuis un bouton « Fait » : si le serveur refuse faute
 * de délais d'attente, ils sont demandés sur place puis la validation est
 * rejouée. Commun au tableau de bord, au calendrier, à la tournée et à
 * l'onglet Soins.
 */

import * as React from "react"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import type { DelaiAttente } from "@/lib/elevage/delais-saisie-libre"
import { signalerFromagesEcartes } from "@/lib/elevage/signalement-fromages"
import {
  DELAI_ATTENTE_MAX_J, corpsDelaisSaisis, delaisManquantsDuRefus, libelleDelaiAttente,
} from "@/lib/elevage/delais-saisie-ecran"
import { ChampNombre } from "@/components/ui/champ-decimal"

type Demande = {
  manquants: DelaiAttente[]
  libelle?: string
  repondre: (delais: Record<string, number> | null) => void
}

export function useSaisieDelaisAttente() {
  const [demande, setDemande] = React.useState<Demande | null>(null)
  const [saisie, setSaisie] = React.useState<Partial<Record<DelaiAttente, string>>>({})
  // Une question à la fois : une validation groupée peut en poser plusieurs.
  const [file] = React.useState<{ current: Promise<unknown> }>(() => ({ current: Promise.resolve() }))
  const [enCours] = React.useState(() => new Map<string, Promise<Response>>())

  const demander = React.useCallback((manquants: DelaiAttente[], libelle?: string) => {
    const question = file.current.then(
      () => new Promise<Record<string, number> | null>((repondre) => {
        setSaisie({})
        setDemande({ manquants, libelle, repondre })
      }),
    )
    file.current = question
    return question
  }, [file])

  /**
   * PATCH d'une validation de soin ou d'injection. Sur le refus « délais
   * d'attente requis », demande les délais et rejoue ; rend la dernière
   * réponse (le refus d'origine si la saisie est abandonnée). `signaler` reçoit
   * la réponse d'une validation réussie : par défaut, une alerte tout de suite ;
   * une validation groupée les garde pour n'en ouvrir qu'une.
   * Un second appui pendant l'envoi reçoit la même réponse : envoyé à part, il était refusé comme périmé.
   */
  const validerSoin = React.useCallback(
    async (url: string, corps: Record<string, unknown>, libelle?: string, signaler: (reponse: unknown) => void = signalerFromagesEcartes): Promise<Response> => {
      // À la minute : deux appuis successifs ne portent pas la même milliseconde.
      const cle = `${url} ${JSON.stringify(corps, (champ, v) => (champ === "dateRealisee" && typeof v === "string" ? v.slice(0, 16) : v))}`
      const deja = enCours.get(cle)
      if (deja) return (await deja).clone()
      const envoyer = async (delais: Record<string, number> = {}) => {
        const reponse = await fetch(url, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...corps, ...delais }),
        })
        // Un soin validé après coup peut écarter une traite déjà transformée :
        // le tableau de bord, le calendrier, la tournée et l'onglet Soins le
        // disent tous d'ici.
        if (reponse.ok) signaler(await reponse.clone().json().catch(() => null))
        return reponse
      }
      const valider = async () => {
        const reponse = await envoyer()
        if (reponse.status !== 422) return reponse
        const manquants = delaisManquantsDuRefus(reponse.status, await reponse.clone().json().catch(() => null))
        if (!manquants) return reponse
        const delais = await demander(manquants, libelle)
        return delais ? envoyer(delais) : reponse
      }
      const envoi = valider()
      enCours.set(cle, envoi)
      try {
        return (await envoi).clone()
      } finally {
        enCours.delete(cle)
      }
    },
    [demander, enCours],
  )

  const fermer = (delais: Record<string, number> | null) => {
    demande?.repondre(delais)
    setDemande(null)
  }
  const corps = demande ? corpsDelaisSaisis(demande.manquants, saisie) : null

  const dialogue = (
    <Dialog open={demande !== null} onOpenChange={(ouvert) => !ouvert && fermer(null)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Délais d’attente du soin</DialogTitle>
          <DialogDescription>
            {demande?.libelle ? `${demande.libelle} : ` : ""}
            indiquez les délais prescrits par le vétérinaire, 0 s’il n’y en a pas. Le soin sera ensuite marqué fait.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (corps) fermer(corps)
          }}
        >
          {demande?.manquants.map((delai) => (
            <div key={delai}>
              <Label htmlFor={`delai-attente-${delai}`}>{libelleDelaiAttente(delai)}</Label>
              <ChampNombre entier
                id={`delai-attente-${delai}`}
                inputMode="numeric"
                min="0"
                max={DELAI_ATTENTE_MAX_J}
                step="1"
                required
                value={saisie[delai] ?? ""}
                onChange={(e) => setSaisie((prev) => ({ ...prev, [delai]: e.target.value }))}
              />
            </div>
          ))}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => fermer(null)}>
              Annuler
            </Button>
            <Button type="submit" disabled={!corps}>
              Enregistrer et marquer fait
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )

  return { validerSoin, dialogue }
}
