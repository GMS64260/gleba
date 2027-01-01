"use client"

/**
 * Les fertilisants d'une ferme : ses propres fiches d'abord (« mon compost », le
 * sac de la coopérative), puis le catalogue Gleba, en lecture. Une fiche du
 * catalogue se reprend avec « Ajouter aux miens » pour l'ajuster à son produit.
 *
 * Retirer une fiche ne perd rien : citée par une fertilisation ou tenue en
 * stock, elle sort seulement des listes de choix et ses apports restent
 * comptés ; le serveur dit après coup si elle a été effacée ou retirée.
 */

import * as React from "react"
import { Pencil, Plus, RotateCcw, Trash2 } from "lucide-react"
import { useSession } from "next-auth/react"

import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { FicheFertilisantDialog, type FicheSaisie } from "@/components/fertilisation/FicheFertilisantDialog"
import { Inconnu } from "@/components/fertilisation/Inconnu"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { EchecChargement } from "@/components/verger/EchecChargement"
import { lireJson, useChargement } from "@/hooks/use-chargement"
import { lignesDe } from "@/hooks/use-listes-de-choix"
import { useToast } from "@/hooks/use-toast"
import { texteTeneurs } from "@/lib/fertilisation/affichage"
import type { FertilisantCatalogue } from "@/lib/fertilisation/apports"
import { libelleNature } from "@/lib/fertilisation/natures"
import { formatNombre } from "@/lib/format-utils"
import { confirmDialog } from "@/lib/global-dialog"
import { normalizeReferentielKey } from "@/lib/normalize"

const URL_FICHES = "/api/stocks/fertilisants"
const COLONNES = 8
const BOUTON_ICONE = "min-h-11 min-w-11 sm:min-h-9 sm:min-w-9"

const lireFiches = (url: string) => async (signal: AbortSignal) =>
  lignesDe<FertilisantCatalogue>(await lireJson<unknown>(url, signal))

/** « 0,8 » ; un tiret lu « non renseigné » pour une valeur inconnue, jamais un zéro. */
function Valeur({ valeur, decimales = 2 }: { valeur: number | null; decimales?: number }) {
  return valeur === null ? <Inconnu /> : <>{formatNombre(valeur, decimales)}</>
}

export function MesFertilisants() {
  const peutEcrire = usePeutEcrire()
  const { data: session } = useSession()
  const admin = session?.user?.role === "ADMIN"
  const { toast } = useToast()
  const [retirees, setRetirees] = React.useState(false)
  const url = retirees ? `${URL_FICHES}?inactifs=1` : URL_FICHES
  const lecteur = React.useMemo(() => lireFiches(url), [url])
  const { donnees, erreur, enChargement, recharger } = useChargement(url, lecteur)
  // `null` : dialogue fermé ; sinon la fiche à corriger, ou les valeurs de départ d'une création.
  const [saisie, setSaisie] = React.useState<FicheSaisie | null>(null)
  const boutonNouveau = React.useRef<HTMLButtonElement>(null)

  const fiches = donnees ?? []
  const miennes = fiches.filter((f) => f.personnel)
  const catalogue = fiches.filter((f) => !f.personnel)
  const nomsMiens = new Set(miennes.map((f) => normalizeReferentielKey(f.nom)))

  // Après un retrait ou une remise, la ligne change et son bouton disparaît : le curseur va à
  // « Nouveau fertilisant ». Après un refus de la question, il revient au bouton qui l'a posée
  // (la fenêtre de confirmation n'a pas de déclencheur à qui le rendre).
  const retirer = async (fiche: FertilisantCatalogue, bouton: HTMLElement | null) => {
    const question = fiche.personnel
      ? `« ${fiche.nom} » ne sera plus proposé dans vos listes. Si une fertilisation ou un stock l’utilise, la fiche est gardée et ses apports restent comptés ; sinon elle est effacée.`
      : `Retirer « ${fiche.nom} » du catalogue Gleba, pour toutes les fermes ? Les apports déjà notés avec cette fiche restent comptés.`
    if (!(await confirmDialog(question, {
      title: fiche.personnel ? "Retirer ce fertilisant ?" : "Retirer du catalogue ?",
      confirmLabel: "Retirer",
      variant: "warning",
    }))) {
      bouton?.focus()
      return
    }
    try {
      const reponse = await fetch(`${URL_FICHES}?id=${encodeURIComponent(fiche.id)}`, { method: "DELETE" })
      const corps = await reponse.json().catch(() => null)
      if (!reponse.ok) throw new Error(typeof corps?.error === "string" ? corps.error : "")
      toast(corps?.supprime
        ? { title: "Fertilisant effacé" }
        : { title: "Fertilisant retiré des listes", description: "Ses apports restent comptés. Il se retrouve avec « Afficher les fiches retirées »." })
      boutonNouveau.current?.focus()
      void recharger()
    } catch (e) {
      toast({ variant: "destructive", title: "Erreur", description: (e instanceof Error && e.message) || "Ce fertilisant n’a pas pu être retiré. Vérifiez votre connexion, puis réessayez." })
    }
  }

  const remettre = async (fiche: FertilisantCatalogue) => {
    try {
      const reponse = await fetch(URL_FICHES, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: fiche.id, actif: true }),
      })
      const corps = await reponse.json().catch(() => null)
      if (!reponse.ok) throw new Error(typeof corps?.error === "string" ? corps.error : "")
      toast({ title: "Fertilisant remis dans les listes" })
      boutonNouveau.current?.focus()
      void recharger()
    } catch (e) {
      toast({ variant: "destructive", title: "Erreur", description: (e instanceof Error && e.message) || "Ce fertilisant n’a pas pu être remis dans les listes. Réessayez." })
    }
  }

  const ligne = (fiche: FertilisantCatalogue) => {
    const modifiable = peutEcrire && (fiche.personnel || admin)
    const nature = libelleNature(fiche.type)
    // Sous la largeur d'un ordinateur, les colonnes masquées se lisent sous le nom.
    const resume = [
      nature,
      `N-P₂O₅-K₂O ${texteTeneurs(fiche)}`,
      fiche.densite !== null && `densité ${formatNombre(fiche.densite, 2)} kg/L`,
      fiche.nDisponiblePct !== null && `azote disponible ${formatNombre(fiche.nDisponiblePct)} %`,
    ].filter(Boolean).join(" · ")
    return (
      <TableRow key={fiche.id} className={fiche.actif ? "" : "text-muted-foreground"}>
        <TableCell className="max-w-0 font-medium md:max-w-none">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="break-words [overflow-wrap:anywhere]">{fiche.nom}</span>
            {!fiche.actif && <Badge variant="outline">Retirée des listes</Badge>}
          </div>
          <div className="mt-0.5 break-words text-xs font-normal text-muted-foreground [overflow-wrap:anywhere] lg:hidden">{resume}</div>
          {fiche.description && <div className="mt-0.5 break-words text-xs font-normal text-muted-foreground [overflow-wrap:anywhere]">{fiche.description}</div>}
        </TableCell>
        <TableCell className="hidden lg:table-cell">{nature || <Valeur valeur={null} />}</TableCell>
        <TableCell className="hidden text-right tabular-nums lg:table-cell"><Valeur valeur={fiche.n} /></TableCell>
        <TableCell className="hidden text-right tabular-nums lg:table-cell"><Valeur valeur={fiche.p} /></TableCell>
        <TableCell className="hidden text-right tabular-nums lg:table-cell"><Valeur valeur={fiche.k} /></TableCell>
        <TableCell className="hidden text-right tabular-nums lg:table-cell"><Valeur valeur={fiche.densite} /></TableCell>
        <TableCell className="hidden text-right tabular-nums lg:table-cell"><Valeur valeur={fiche.nDisponiblePct} decimales={0} /></TableCell>
        <TableCell className="w-px whitespace-nowrap text-right">
          <div className="flex justify-end gap-1">
            {!fiche.personnel && peutEcrire && !nomsMiens.has(normalizeReferentielKey(fiche.nom)) && (
              <Button
                variant="outline" size="sm" className="min-h-11 sm:min-h-9"
                aria-label={`Ajouter aux miens : ${fiche.nom}`}
                // Rien n'est créé avant l'envoi du formulaire : la ferme y ajuste d'abord les valeurs à son produit.
                onClick={() => setSaisie({ nom: fiche.nom, type: fiche.type, n: fiche.n, p: fiche.p, k: fiche.k, densite: fiche.densite, nDisponiblePct: fiche.nDisponiblePct, description: fiche.description })}
              >
                <Plus className="mr-1 h-4 w-4" aria-hidden="true" /><span className="sm:hidden">Ajouter</span><span className="hidden sm:inline">Ajouter aux miens</span>
              </Button>
            )}
            {modifiable && (
              <>
                {!fiche.actif && (
                  <Button variant="ghost" size="sm" className={BOUTON_ICONE} aria-label={`Remettre ${fiche.nom} dans les listes`} title="Remettre dans les listes" disabled={!peutEcrire} onClick={() => void remettre(fiche)}>
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  </Button>
                )}
                <Button variant="ghost" size="sm" className={BOUTON_ICONE} aria-label={`Modifier ${fiche.nom}`} title="Modifier" onClick={() => setSaisie({ ...fiche })}>
                  <Pencil className="h-4 w-4" aria-hidden="true" />
                </Button>
                {fiche.actif && (
                  <Button variant="ghost" size="sm" className={BOUTON_ICONE} aria-label={`Retirer ${fiche.nom}`} title="Retirer" disabled={!peutEcrire} onClick={(e) => void retirer(fiche, e.currentTarget)}>
                    <Trash2 className="h-4 w-4 text-red-600" aria-hidden="true" />
                  </Button>
                )}
              </>
            )}
          </div>
        </TableCell>
      </TableRow>
    )
  }

  const groupe = (titre: string, precision: string, lignes: FertilisantCatalogue[], vide: React.ReactNode) => (
    <TableBody>
      <TableRow className="bg-muted/50 hover:bg-muted/50">
        <th scope="rowgroup" colSpan={COLONNES} className="px-2 py-2 text-left">
          <span className="text-sm font-semibold text-foreground">{titre}</span>
          <span className="ml-2 text-xs font-normal text-muted-foreground">{precision}</span>
        </th>
      </TableRow>
      {lignes.length > 0 ? lignes.map(ligne) : (
        <TableRow><TableCell colSpan={COLONNES} className="py-6 text-center text-muted-foreground">{vide}</TableCell></TableRow>
      )}
    </TableBody>
  )

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-prose text-sm text-slate-700">
          Les teneurs d’une fiche servent à compter l’azote (N), le phosphore (P₂O₅) et la potasse (K₂O) de chaque
          fertilisation notée avec elle. Elles se lisent en % du produit brut, comme sur une étiquette.
        </p>
        {peutEcrire && (
          <Button ref={boutonNouveau} size="sm" onClick={() => setSaisie({ nom: "" })}>
            <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
            Nouveau fertilisant
          </Button>
        )}
      </div>

      <label className="flex w-fit items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" className="h-4 w-4" checked={retirees} onChange={(e) => setRetirees(e.target.checked)} />
        Afficher les fiches retirées
      </label>

      {erreur ? (
        <EchecChargement message="Les fertilisants n’ont pas pu être lus." onReessayer={() => void recharger()} />
      ) : donnees === null || (enChargement && fiches.length === 0) ? (
        <div className="space-y-2" aria-busy="true">
          {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-11 w-full" />)}
        </div>
      ) : (
        <div className="rounded-lg border bg-white">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Fertilisant</TableHead>
                <TableHead className="hidden lg:table-cell">Nature</TableHead>
                <TableHead className="hidden text-right lg:table-cell">N, %</TableHead>
                <TableHead className="hidden text-right lg:table-cell">P₂O₅, %</TableHead>
                <TableHead className="hidden text-right lg:table-cell">K₂O, %</TableHead>
                <TableHead className="hidden text-right lg:table-cell">Densité, kg/L</TableHead>
                <TableHead className="hidden text-right lg:table-cell">N disponible, %</TableHead>
                <TableHead className="w-px"><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            {groupe(
              "Mes fertilisants",
              "Visibles de votre ferme seulement.",
              miennes,
              <span className="mx-auto block max-w-prose">
                Aucune fiche à vous pour l’instant. Créez celle de votre compost, de votre fumier ou d’un sac du commerce,
                ou reprenez une fiche du catalogue avec « Ajouter aux miens » pour l’ajuster à votre produit.
              </span>,
            )}
            {groupe(
              "Catalogue Gleba",
              "Valeurs moyennes : un produit analysé peut s’en écarter.",
              catalogue,
              "Le catalogue ne propose aucune fiche.",
            )}
          </Table>
        </div>
      )}

      <FicheFertilisantDialog
        ouvert={saisie !== null}
        fiche={saisie}
        admin={admin}
        retour={() => boutonNouveau.current}
        onFerme={() => setSaisie(null)}
        onPerimee={() => void recharger()}
        onEnregistree={(fiche) => {
          toast({ title: saisie?.id ? "Fertilisant modifié" : "Fertilisant créé", description: fiche.nom })
          setSaisie(null)
          void recharger()
        }}
      />
    </div>
  )
}
