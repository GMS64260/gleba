"use client"

/**
 * Fiche d'un fertilisant : création (« mon compost », le sac de la coopérative)
 * ou correction. Les teneurs se saisissent comme sur une étiquette, en % du
 * produit brut ; un champ laissé vide reste inconnu et n'est pas compté.
 *
 * Les nombres partent tels qu'ils sont tapés : le serveur lit « 2,5 », refuse
 * ce qu'il ne sait pas lire et désigne le champ (`champ`), que le formulaire
 * signale et où il ramène le curseur.
 */

import * as React from "react"

import { Button } from "@/components/ui/button"
import { ChampDecimal } from "@/components/ui/champ-decimal"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { SelectNatif } from "@/components/ui/select-natif"
import { CODE_FICHE_CHANGEE } from "@/lib/api/etat-vu"
import type { FertilisantCatalogue } from "@/lib/fertilisation/apports"
import { IDS_NATURES, libelleNature, NATURE_LIQUIDE, NATURES_FERTILISANT, nDisponibleParDefaut } from "@/lib/fertilisation/natures"
import { formatNombre } from "@/lib/format-utils"
import { versChampNombre } from "@/lib/saisie/nombre"

/** Fiche à corriger (avec `id`), ou valeurs de départ d'une création. */
export interface FicheSaisie {
  id?: string
  nom: string
  type?: string | null
  n?: number | null
  p?: number | null
  k?: number | null
  densite?: number | null
  nDisponiblePct?: number | null
  description?: string | null
}

/** Un champ refusé se voit : `aria-invalid` seul ne dessine rien. */
const CHAMP_REFUSE = "aria-[invalid=true]:border-red-600 aria-[invalid=true]:ring-1 aria-[invalid=true]:ring-red-600"

const URL_FICHES = "/api/stocks/fertilisants"
const CHAMPS = ["nom", "type", "n", "p", "k", "densite", "nDisponiblePct", "description"] as const
type Champ = (typeof CHAMPS)[number]
type Refus = { message: string; champ: Champ | null }
/** Nom d'un champ dans une phrase. */
const LIBELLES: Record<Champ, string> = {
  nom: "nom", type: "nature", n: "azote", p: "phosphore", k: "potasse", densite: "densité", nDisponiblePct: "azote disponible", description: "note",
}

const estNature = (type: string | null | undefined) => (IDS_NATURES as readonly string[]).includes(type ?? "")
const partProposee = (type: string) => versChampNombre(nDisponibleParDefaut(type))

function valeursDeDepart(fiche: FicheSaisie | null): Record<Champ, string> {
  // Une ancienne nature en texte libre reste proposée à la correction ; une création repart des six natures.
  const type = fiche?.type && (fiche.id || estNature(fiche.type)) ? fiche.type : ""
  return {
    nom: fiche?.nom ?? "",
    type,
    n: versChampNombre(fiche?.n),
    p: versChampNombre(fiche?.p),
    k: versChampNombre(fiche?.k),
    densite: versChampNombre(fiche?.densite),
    nDisponiblePct: versChampNombre(fiche?.nDisponiblePct),
    description: fiche?.description ?? "",
  }
}

export function FicheFertilisantDialog({ ouvert, fiche, admin = false, retour, onFerme, onEnregistree, onPerimee }: {
  ouvert: boolean
  fiche: FicheSaisie | null
  /** L'équipe Gleba peut ranger une fiche nouvelle au catalogue commun. */
  admin?: boolean
  /**
   * Où rendre le curseur après une création : le bouton qui a ouvert le
   * dialogue va disparaître (« Créer sa fiche » une fois la fiche choisie,
   * « Ajouter aux miens » une fois la liste relue), et le curseur avec lui.
   */
  retour?: () => HTMLElement | null
  onFerme: () => void
  onEnregistree: (fiche: FertilisantCatalogue) => void
  /** La fiche montrée n'est plus celle du serveur : relire la liste d'où elle vient. */
  onPerimee?: () => void
}) {
  const origine = React.useRef<HTMLElement | null>(null)
  const creee = React.useRef(false)
  return (
    <Dialog open={ouvert} onOpenChange={(ouvre) => { if (!ouvre) onFerme() }}>
      <DialogContent
        className="max-w-xl"
        // Ouvert depuis un bouton de ligne ou depuis un autre formulaire : le curseur y revient à la fermeture.
        onOpenAutoFocus={() => {
          origine.current = document.activeElement as HTMLElement | null
          creee.current = false
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          const encoreLa = origine.current && document.contains(origine.current) ? origine.current : null
          const cible = creee.current ? retour?.() ?? encoreLa : encoreLa ?? retour?.() ?? null
          cible?.focus()
        }}
      >
        <DialogHeader>
          <DialogTitle>{fiche?.id ? "Modifier le fertilisant" : "Nouveau fertilisant"}</DialogTitle>
          <DialogDescription>
            Teneurs en % du produit brut, comme sur l’étiquette du sac ou le bulletin d’analyse. Laissez vide ce que vous
            ne connaissez pas : une teneur inconnue n’est pas comptée, elle ne vaut pas zéro.
          </DialogDescription>
        </DialogHeader>
        {ouvert && (
          <Formulaire
            fiche={fiche}
            admin={admin}
            onPerimee={onPerimee}
            onEnregistree={(enregistree) => {
              creee.current = !fiche?.id
              onEnregistree(enregistree)
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function Formulaire({ fiche, admin, onEnregistree, onPerimee }: {
  fiche: FicheSaisie | null
  admin: boolean
  onPerimee?: () => void
  onEnregistree: (fiche: FertilisantCatalogue) => void
}) {
  const id = React.useId()
  // La fiche telle que le serveur l'a servie : celle de l'ouverture, puis celle qu'un refus rend.
  const [base, setBase] = React.useState(fiche)
  const depart = React.useMemo(() => valeursDeDepart(base), [base])
  const [saisie, setSaisie] = React.useState(depart)
  const [partage, setPartage] = React.useState(false)
  const [envoi, setEnvoi] = React.useState(false)
  const [refus, setRefus] = React.useState<Refus | null>(null)
  const modification = !!fiche?.id
  const poser = (champ: Champ, valeur: string) => setSaisie((avant) => ({ ...avant, [champ]: valeur }))

  // Le curseur va au champ refusé : le message seul ne dit pas où corriger sur un petit écran.
  React.useEffect(() => {
    if (refus?.champ) document.getElementById(`${id}-${refus.champ}`)?.focus()
  }, [refus, id])

  const choisirNature = (type: string) => {
    setSaisie((avant) => {
      // La part d'azote suit la nature tant qu'elle n'a pas été saisie à la main.
      const suitLaNature = avant.nDisponiblePct === "" || avant.nDisponiblePct === partProposee(avant.type)
      return { ...avant, type, nDisponiblePct: suitLaNature ? partProposee(type) : avant.nDisponiblePct }
    })
  }

  const envoyer = async (e: React.FormEvent) => {
    e.preventDefault()
    // Ouvert depuis le formulaire d'une intervention : cet envoi ne doit pas l'enregistrer aussi.
    e.stopPropagation()
    if (envoi) return
    setEnvoi(true)
    setRefus(null)
    try {
      // Une correction n'envoie que ce qu'elle change, avec la valeur lue : la note corrigée ici ne ramène pas
      // l'azote corrigé entre-temps au téléphone, et deux corrections du même champ ne s'écrasent pas.
      const changes = CHAMPS.filter((champ) => !modification || saisie[champ] !== depart[champ])
      const corps: Record<string, unknown> = Object.fromEntries(changes.map((champ) => [champ, champ === "type" ? saisie.type || null : saisie[champ]]))
      if (modification) corps.lues = Object.fromEntries(changes.map((champ) => [champ, base?.[champ] ?? null]))
      const reponse = await fetch(URL_FICHES, {
        method: modification ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(modification ? { id: fiche?.id, ...corps } : { ...corps, ...(admin && partage ? { partage: true } : {}) }),
      })
      const json = await reponse.json().catch(() => null)
      if (reponse.status === 409 && json?.code === CODE_FICHE_CHANGEE && json.data) {
        // Les champs corrigés ailleurs prennent leur valeur du moment ; ceux changés ici gardent la saisie, y compris
        // celle faite pendant l'envoi.
        const actuelle = json.data as FertilisantCatalogue, relue = valeursDeDepart(actuelle)
        const ailleurs = CHAMPS.filter((champ) => relue[champ] !== depart[champ]).map((champ) => {
          const lue = champ === "type" ? (actuelle.type ? libelleNature(actuelle.type) : null) : typeof actuelle[champ] === "number" ? relue[champ].replace(".", ",") : actuelle[champ]
          return `${LIBELLES[champ]}, maintenant ${lue ? `« ${lue} »` : "vide"}`
        })
        // La liste d'où vient la fiche date de la même lecture : fermée sans enregistrer, elle resservirait l'ancienne.
        onPerimee?.()

        setBase(actuelle)
        setSaisie((avant) => ({ ...relue, ...Object.fromEntries(CHAMPS.filter((champ) => avant[champ] !== depart[champ]).map((champ) => [champ, avant[champ]])) }))
        setRefus({
          message: `Cette fiche a été modifiée ailleurs depuis son ouverture${ailleurs.length ? ` : ${ailleurs.join(" ; ")}` : ""}. Rien n’a été enregistré. Votre saisie est gardée : enregistrez de nouveau pour la retenir.`,
          champ: null,
        })
        return
      }
      if (!reponse.ok || !json?.data) {
        const champ = CHAMPS.find((c) => c === json?.champ) ?? null
        setRefus({ message: typeof json?.error === "string" ? json.error : "La fiche n’a pas pu être enregistrée. Réessayez.", champ })
        return
      }
      onEnregistree(json.data as FertilisantCatalogue)
    } catch {
      setRefus({ message: "La fiche n’a pas pu être enregistrée : vérifiez votre connexion, puis réessayez.", champ: null })
    } finally {
      setEnvoi(false)
    }
  }

  /** Identifiant, nom, marque du refus et textes qui décrivent le champ (son refus, puis son aide). */
  const signaler = (champ: Champ, aide?: string) => ({
    id: `${id}-${champ}`,
    name: champ,
    className: CHAMP_REFUSE,
    "aria-invalid": refus?.champ === champ || undefined,
    "aria-describedby": [refus?.champ === champ ? `${id}-refus` : null, aide ?? null].filter(Boolean).join(" ") || undefined,
  })
  const refusDe = (champ: Champ) => refus?.champ === champ && (
    <p id={`${id}-refus`} role="alert" className="mt-1 text-sm text-red-700 break-words">{refus.message}</p>
  )
  const teneur = (champ: "n" | "p" | "k", libelle: string, element: string) => (
    <div>
      <Label htmlFor={`${id}-${champ}`}>{libelle} <span className="font-normal text-slate-600">({element}), %</span></Label>
      <ChampDecimal {...signaler(champ)} value={saisie[champ]} onValeur={(v) => poser(champ, v)} />
      {/* Sous son champ : au téléphone, les trois teneurs s'empilent. */}
      {refusDe(champ)}
    </div>
  )
  // Une fiche qui devient liquide, ou cesse de l'être, change l'unité des fertilisations importées qui la citent.
  const avertissementUnite = !modification || (saisie.type === NATURE_LIQUIDE) === (depart.type === NATURE_LIQUIDE)
    ? ""
    : saisie.type === NATURE_LIQUIDE
      ? "Les fertilisations importées avec cette fiche seront lues en litres, et comptées seulement si la densité est renseignée."
      : "Les fertilisations importées avec cette fiche seront lues en kilos, et non plus en litres."
  const ancienneNature = saisie.type !== "" && !estNature(saisie.type)
  const proposee = nDisponibleParDefaut(saisie.type)

  return (
    <form onSubmit={envoyer} onChange={() => setRefus(null)} className="space-y-4">
      <div>
        <Label htmlFor={`${id}-nom`}>Nom</Label>
        <Input {...signaler("nom")} value={saisie.nom} onChange={(e) => poser("nom", e.target.value)} required maxLength={100} autoComplete="off" placeholder="Ex. : Compost du tas nord, Bouchons du commerce" />
        {refusDe("nom")}
      </div>

      <div>
        <Label htmlFor={`${id}-type`}>Nature</Label>
        <SelectNatif {...signaler("type")} value={saisie.type} onChange={(e) => choisirNature(e.target.value)}>
          <option value="">Non précisée</option>
          {ancienneNature && <option value={saisie.type}>{saisie.type} (ancien classement)</option>}
          {NATURES_FERTILISANT.map((nature) => (
            <option key={nature.id} value={nature.id}>{nature.libelle} ({nature.exemples})</option>
          ))}
        </SelectNatif>
        {refusDe("type")}
        {/* Zone toujours présente : un lecteur d'écran n'annonce que ce qui change dans une zone qu'il connaît déjà. */}
        <p role="status" className={avertissementUnite ? "mt-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900" : "sr-only"}>
          {avertissementUnite}
        </p>
      </div>

      <fieldset>
        <legend className="sr-only">Teneurs en % du produit brut</legend>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {teneur("n", "N", "azote")}
          {teneur("p", "P₂O₅", "phosphore")}
          {teneur("k", "K₂O", "potasse")}
        </div>
      </fieldset>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor={`${id}-densite`}>Densité <span className="font-normal text-slate-600">(kg par litre)</span></Label>
          <ChampDecimal {...signaler("densite", `${id}-aide-densite`)} value={saisie.densite} onValeur={(v) => poser("densite", v)} />
          <p id={`${id}-aide-densite`} className="mt-1 text-xs text-slate-600">Sert à compter un apport noté en litres ou en mètres cubes.</p>
          {refusDe("densite")}
        </div>
        <div>
          <Label htmlFor={`${id}-nDisponiblePct`}>Azote disponible la première année <span className="font-normal text-slate-600">(%)</span></Label>
          <ChampDecimal {...signaler("nDisponiblePct", `${id}-aide-azote`)} value={saisie.nDisponiblePct} onValeur={(v) => poser("nDisponiblePct", v)} />
          <p id={`${id}-aide-azote`} className="mt-1 text-xs text-slate-600">
            {proposee === null
              ? "Part de l’azote que la culture peut utiliser l’année de l’apport."
              : `Part de l’azote que la culture peut utiliser l’année de l’apport. Repère pour cette nature : ${formatNombre(proposee)} %.`}
          </p>
          {refusDe("nDisponiblePct")}
        </div>
      </div>

      <div>
        <Label htmlFor={`${id}-description`}>Note <span className="font-normal text-slate-600">(facultative)</span></Label>
        <Input {...signaler("description")} value={saisie.description} onChange={(e) => poser("description", e.target.value)} maxLength={500} autoComplete="off" placeholder="Ex. : tas de l’an dernier, analyse de mars" />
        {refusDe("description")}
      </div>

      {admin && !modification && (
        <label className="flex items-start gap-2 text-sm text-slate-700">
          <input type="checkbox" className="mt-0.5 h-4 w-4" checked={partage} onChange={(e) => setPartage(e.target.checked)} />
          <span>Ranger cette fiche au catalogue Gleba : toutes les fermes la verront.</span>
        </label>
      )}

      {modification && (
        <p className="text-sm text-slate-600">
          Corriger une teneur recalcule aussi les apports déjà notés avec cette fiche. Pour un nouveau lot aux teneurs
          différentes, créez plutôt une autre fiche.
        </p>
      )}

      {refus && !refus.champ && (
        <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{refus.message}</div>
      )}

      <DialogFooter>
        <DialogClose asChild><Button type="button" variant="outline">Annuler</Button></DialogClose>
        <Button type="submit" disabled={envoi}>{envoi ? "Enregistrement…" : modification ? "Enregistrer" : "Créer la fiche"}</Button>
      </DialogFooter>
    </form>
  )
}
