"use client"

/**
 * Multiplier et réserve : boutures en pépinière, greffons et porte-greffes
 * disponibles. Chaque geste est daté ; le solde se calcule, il ne se saisit pas.
 */

import * as React from "react"
import Link from "next/link"
import { Printer } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { SelectNatif } from "@/components/ui/select-natif"
import { ListesNonLues } from "@/components/ui/listes-non-lues"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { EchecChargement } from "@/components/verger/EchecChargement"
import { lignesDe, lireListesDeChoix, useListesDeChoix } from "@/hooks/use-listes-de-choix"
import { useToast } from "@/hooks/use-toast"
import { urlApercu } from "@/lib/apercu-document"
import { confirmDialog } from "@/lib/global-dialog"
import { todayLocalISO } from "@/lib/format-utils"
import { jourAffiche, jourCivilStocke } from "@/lib/jour-civil"
import { normalizeReferentielKey } from "@/lib/normalize"
import { libelleArbreChoix, type ArbreChoix } from "@/lib/verger/choix-arbre"
import { controleConseille } from "@/lib/verger/greffes"
import { TYPES_ARBRE } from "@/lib/verger/types-arbre"
import {
  LIBELLES_MOUVEMENT_MATERIEL, MOUVEMENTS_PAR_NATURE, NATURES_MATERIEL, libelleNature, phraseSolde, prochainControleApres, sortieJumelle,
  type BilanMateriel, type NatureMateriel, type TypeMouvementMateriel,
} from "@/lib/verger/materiel-vegetal"

interface Mouvement { id: number; materielId: number; type: TypeMouvementMateriel; quantite: number; date: string; etat: string | null; motif: string | null; greffeId: number | null; createdAt: string }
export interface LotMateriel {
  id: number
  nom: string
  nature: NatureMateriel
  espece: string
  variete: string | null
  porteGreffeId: string | null
  porteGreffeRef: { nom: string } | null
  arbreSource: { id: number; nom: string } | null
  provenance: string | null
  datePrelevement: string
  dateMiseEnCulture: string | null
  emplacement: string | null
  technique: string | null
  substrat: string | null
  conditions: string | null
  quantiteInitiale: number
  prochainControle: string | null
  notes: string | null
  closLe: string | null
  mouvements: Mouvement[]
  arbresIssus: { id: number; nom: string }[]
  lotsIssus: { id: number; nom: string; effectif: number }[]
  bilan: BilanMateriel
}

const NOUVEAU: Record<NatureMateriel, { bouton: string; titre: string; quantite: string; date: string }> = {
  bouture: { bouton: "Bouturer", titre: "Nouveau lot de boutures", quantite: "Nombre de boutures *", date: "Prélevées le *" },
  greffon: { bouton: "Ajouter des greffons", titre: "Nouveau lot de greffons", quantite: "Nombre de greffons *", date: "Prélevés ou reçus le *" },
  porte_greffe: { bouton: "Ajouter des porte-greffes", titre: "Nouveau lot de porte-greffes", quantite: "Nombre de plants *", date: "Reçus ou arrachés le *" },
}

const GESTES: Record<TypeMouvementMateriel, string> = {
  enracinement: "Boutures enracinées", perte: "Perte ou mise à l’écart", repiquage: "Repiquage en place", utilisation: "Greffe sur table", correction: "Correction du compte",
}

type Ouverture = { genre: "fiche"; nature: NatureMateriel; lot: LotMateriel | null } | { genre: "geste"; lot: LotMateriel }

export function ReserveVegetale() {
  const peutEcrire = usePeutEcrire()
  const { toast } = useToast()
  const [lots, setLots] = React.useState<LotMateriel[] | null>(null)
  const [echec, setEchec] = React.useState(false)
  const [lecture, setLecture] = React.useState(0)
  const [ouverture, setOuverture] = React.useState<Ouverture | null>(null)
  const relire = React.useCallback(() => setLecture((n) => n + 1), [])

  React.useEffect(() => {
    let perimee = false
    setEchec(false)
    fetch("/api/arbres/materiel")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((lus: LotMateriel[]) => { if (!perimee) setLots(lus) })
      .catch(() => { if (!perimee) setEchec(true) })
    return () => { perimee = true }
  }, [lecture])

  // Étiquette flashée ou rappel de contrôle : `#materiel-12` amène au lot.
  const pretes = lots !== null
  React.useEffect(() => {
    if (!pretes || !window.location.hash.startsWith("#materiel-")) return
    const cible = document.getElementById(window.location.hash.slice(1))
    cible?.closest("details")?.setAttribute("open", "")
    cible?.scrollIntoView({ block: "start" })
    cible?.focus({ preventScroll: true })
  }, [pretes])

  const changer = async (lot: LotMateriel, method: "PATCH" | "DELETE", titre: string, corps?: unknown, chemin = "") => {
    try {
      const res = await fetch(`/api/arbres/materiel/${lot.id}${chemin}`, { method, ...(corps ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) } : {}) })
      const lu = await res.json().catch(() => null)
      if (res.ok) toast({ title: titre })
      else toast({ variant: "destructive", title: "Rien n’a changé", description: lu?.error || "Réessayez dans un instant." })
    } catch {
      toast({ variant: "destructive", title: "Rien n’a changé", description: "Vérifiez votre connexion, puis réessayez." })
    }
    relire()
  }
  const annulerGeste = async (lot: LotMateriel, m: Mouvement) => {
    const autres = lots?.filter((l) => l.id !== lot.id) ?? []
    const jumelle = sortieJumelle(m, autres.flatMap((l) => l.mouvements))
    const avec = jumelle ? ` La sortie notée en même temps sur « ${autres.find((l) => l.id === jumelle.materielId)!.nom} » est annulée aussi.` : ""
    if (await confirmDialog(`${LIBELLES_MOUVEMENT_MATERIEL[m.type]} : ${Math.abs(m.quantite)}, le ${jourAffiche(m.date)}.${avec}`, { title: "Annuler ce geste ?", confirmLabel: "Annuler le geste", cancelLabel: "Le garder", variant: "warning" })) {
      await changer(lot, "DELETE", "Geste annulé", undefined, `/mouvements?mouvementId=${m.id}`)
    }
  }
  const supprimer = async (lot: LotMateriel) => {
    if (await confirmDialog(`Le lot « ${lot.nom} » n’a encore aucun mouvement : il disparaîtra.`, { title: "Supprimer ce lot ?", confirmLabel: "Supprimer", cancelLabel: "Le garder" })) await changer(lot, "DELETE", "Lot supprimé")
  }

  const enCours = lots?.filter((l) => !l.closLe) ?? [], termines = lots?.filter((l) => l.closLe) ?? []
  const carte = (lot: LotMateriel) => (
    <li key={lot.id} id={`materiel-${lot.id}`} tabIndex={-1} className="scroll-mt-24 space-y-2 rounded-lg border bg-white p-4 text-sm focus:outline-none focus:ring-1 focus:ring-sauge">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h4 className="min-w-0 break-words font-medium">{lot.nom}</h4>
        <Badge variant="outline">{libelleNature(lot.nature)}</Badge>
      </div>
      <p className="font-medium">{phraseSolde(lot.nature, lot.bilan)}</p>
      <p className="break-words text-xs text-muted-foreground">
        {[[lot.espece, lot.variete].filter(Boolean).join(" "), lot.porteGreffeRef?.nom, `${lot.quantiteInitiale} le ${jourAffiche(lot.datePrelevement)}`,
          lot.dateMiseEnCulture && `en culture le ${jourAffiche(lot.dateMiseEnCulture)}`, lot.provenance, lot.emplacement, lot.technique, lot.substrat, lot.conditions,
          lot.prochainControle && !lot.closLe && `à contrôler le ${jourAffiche(lot.prochainControle)}`, lot.closLe && `terminé le ${jourAffiche(lot.closLe)}`].filter(Boolean).join(", ")}
      </p>
      {lot.arbreSource && <p className="text-xs">Pied donneur : <Link className="underline" href={`/verger/${lot.arbreSource.id}`}>{lot.arbreSource.nom}</Link></p>}
      {lot.notes && <p className="whitespace-pre-wrap break-words text-xs">{lot.notes}</p>}
      {(lot.mouvements.length > 0 || lot.arbresIssus.length > 0 || lot.lotsIssus.length > 0) && (
        <details>
          <summary className="flex min-h-11 cursor-pointer items-center">Comptages et filiation</summary>
          <ul className="divide-y border-t">
            {lot.mouvements.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-1">
                <span className="min-w-0 break-words">{jourAffiche(m.date)} : {m.type === "correction" && m.quantite > 0 ? "+" : ""}{m.quantite}, {LIBELLES_MOUVEMENT_MATERIEL[m.type].toLocaleLowerCase("fr")}{m.motif ? ` (${m.motif})` : ""}</span>
                {peutEcrire && !m.greffeId && <Button type="button" size="sm" variant="ghost" className="h-11" onClick={() => void annulerGeste(lot, m)}>Annuler</Button>}
              </li>
            ))}
          </ul>
          {(lot.arbresIssus.length > 0 || lot.lotsIssus.length > 0) && (
            <p className="flex flex-wrap gap-x-3 pt-2 text-xs">Issus de ce lot :
              {lot.lotsIssus.map((l) => <Link key={`lot-${l.id}`} className="underline" href={`/verger?tab=arbres#lot-${l.id}`}>lot {l.nom} ({l.effectif})</Link>)}
              {lot.arbresIssus.map((a) => <Link key={a.id} className="underline" href={`/verger/${a.id}`}>{a.nom}</Link>)}
            </p>
          )}
        </details>
      )}
      <div className="flex flex-wrap gap-2">
        {peutEcrire && !lot.closLe && <Button type="button" className="h-11" onClick={() => setOuverture({ genre: "geste", lot })}>Noter un comptage ou un geste</Button>}
        <Button asChild variant="outline" className="h-11">
          <a href={urlApercu(`/api/arbres/materiel/${lot.id}/etiquette`, `Étiquette : ${lot.nom}`)} target="_blank" rel="noreferrer"><Printer className="mr-1 h-4 w-4" aria-hidden="true" />Étiquette</a>
        </Button>
        {peutEcrire && <Button type="button" variant="outline" className="h-11" onClick={() => setOuverture({ genre: "fiche", nature: lot.nature, lot })}>Modifier</Button>}
        {peutEcrire && <Button type="button" variant="ghost" className="h-11" onClick={() => void changer(lot, "PATCH", lot.closLe ? "Lot rouvert" : "Lot terminé", { closLe: lot.closLe ? null : todayLocalISO() })}>{lot.closLe ? "Rouvrir" : "Terminer"}</Button>}
        {peutEcrire && lot.mouvements.length === 0 && <Button type="button" variant="ghost" className="h-11" onClick={() => void supprimer(lot)}>Supprimer</Button>}
      </div>
    </li>
  )

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-lg font-semibold">Multiplier et réserve</h3>
        <p className="text-sm text-muted-foreground">Boutures en pépinière, greffons et porte-greffes à greffer. Rien de tout cela ne compte dans les arbres du verger.</p>
      </div>
      {peutEcrire && (
        <div className="flex flex-wrap gap-2">
          {(["bouture", "greffon", "porte_greffe"] as const).map((nature, i) => (
            <Button key={nature} type="button" variant={i === 0 ? "default" : "outline"} className="h-11" onClick={() => setOuverture({ genre: "fiche", nature, lot: null })}>{NOUVEAU[nature].bouton}</Button>
          ))}
        </div>
      )}
      {echec ? <EchecChargement message="La réserve n’a pas pu être lue." onReessayer={relire} />
        : lots === null ? <p className="text-sm text-muted-foreground">Chargement…</p>
        : lots.length === 0 ? <p className="text-sm text-muted-foreground">Aucun lot en réserve ni en pépinière.</p>
        : (
          <>
            {NATURES_MATERIEL.map(({ value, label }) => {
              const duGenre = enCours.filter((l) => l.nature === value)
              return duGenre.length > 0 && (
                <section key={value} aria-label={label} className="space-y-2">
                  <h3 className="text-sm font-medium">{label}</h3>
                  <ul className="grid gap-3 lg:grid-cols-2">{duGenre.map(carte)}</ul>
                </section>
              )
            })}
            {termines.length > 0 && (
              <details className="rounded-lg border">
                <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-medium">Lots terminés ({termines.length})</summary>
                <ul className="grid gap-3 border-t p-3 lg:grid-cols-2">{termines.map(carte)}</ul>
              </details>
            )}
          </>
        )}
      <Dialog open={ouverture !== null} onOpenChange={(o) => !o && setOuverture(null)}>
        <DialogContent className="max-w-lg">
          {ouverture?.genre === "fiche" && <FicheLot nature={ouverture.nature} lot={ouverture.lot} onClose={() => setOuverture(null)} onFait={relire} />}
          {ouverture?.genre === "geste" && <NoterGeste lot={ouverture.lot} porteGreffes={enCours.filter((l) => l.nature === "porte_greffe" && l.bilan.disponible > 0)} onClose={() => setOuverture(null)} onFait={relire} />}
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** Envoi d'un formulaire de la réserve ; le refus reste affiché. */
function useEnvoi() {
  const [envoi, setEnvoi] = React.useState(false)
  const [erreur, setErreur] = React.useState<string | null>(null)
  const envoyer = async (url: string, method: "POST" | "PATCH", corps: unknown): Promise<unknown | null> => {
    if (envoi) return null
    setEnvoi(true)
    setErreur(null)
    try {
      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) })
      const lu = await res.json().catch(() => null)
      if (res.ok) return lu ?? {}
      setErreur(lu?.error || "Enregistrement refusé. Réessayez.")
    } catch {
      setErreur("Enregistrement impossible. Vérifiez votre connexion, puis réessayez.")
    } finally {
      setEnvoi(false)
    }
    return null
  }
  return { envoi, erreur, setErreur, envoyer }
}

/** Une liste d'un des deux formulaires ; `null` tant qu'elle n'est pas lue. Sans adresse, rien n'est lu. */
function useListe<T>(nom: string, url: string | null) {
  const [lignes, setLignes] = React.useState<T[] | null>(null)
  const listes = useListesDeChoix(React.useCallback((encoreUtile) => {
    setLignes(null)
    return url ? lireListesDeChoix({ [nom]: { url, recevoir: (json) => setLignes(lignesDe<T>(json)) } }, encoreUtile) : Promise.resolve([])
  }, [nom, url]))
  return { lignes, listes }
}

type ArbreSource = ArbreChoix & { espece: string | null; variete: string | null; etat?: string | null }

function FicheLot({ nature, lot, onClose, onFait }: { nature: NatureMateriel; lot: LotMateriel | null; onClose: () => void; onFait: () => void }) {
  const { toast } = useToast()
  const { envoi, erreur, setErreur, envoyer } = useEnvoi()
  const [saisie, setSaisie] = React.useState(() => {
    const jour = todayLocalISO()
    return {
      nom: lot?.nom ?? "", espece: lot?.espece ?? "", variete: lot?.variete ?? "", arbreSourceId: lot?.arbreSource ? String(lot.arbreSource.id) : "", provenance: lot?.provenance ?? "",
      quantiteInitiale: lot ? String(lot.quantiteInitiale) : "", datePrelevement: jourCivilStocke(lot?.datePrelevement) ?? jour, dateMiseEnCulture: jourCivilStocke(lot?.dateMiseEnCulture) ?? (lot || nature !== "bouture" ? "" : jour),
      emplacement: lot?.emplacement ?? "", porteGreffeId: lot?.porteGreffeId ?? "", technique: lot?.technique ?? "", substrat: lot?.substrat ?? "", conditions: lot?.conditions ?? "",
      prochainControle: jourCivilStocke(lot?.prochainControle) ?? (lot || nature !== "bouture" ? "" : controleConseille(jour)), notes: lot?.notes ?? "",
    }
  })
  const sources = useListe<ArbreSource>("arbres du verger", nature === "porte_greffe" ? null : "/api/arbres")
  const arbres = sources.lignes ?? []
  const references = useListe<{ id: string; nom: string }>("porte-greffes de cette espèce", nature === "porte_greffe" && saisie.espece.trim() ? `/api/verger/porte-greffes?especeId=${encodeURIComponent(saisie.espece.trim())}` : null)
  // Choisi puis non relu (espèce retouchée, lecture ratée), il reste à l'écran et part tel quel.
  const [choisi, setChoisi] = React.useState<{ id: string; nom: string } | null>(null)
  // Un porte-greffe d'une autre espèce n'est plus proposé : il ne part pas non plus.
  const memeEspece = lot !== null && normalizeReferentielKey(saisie.espece) === normalizeReferentielKey(lot.espece)
  const porteGreffes = [
    ...(memeEspece && lot.porteGreffeId && !references.lignes?.some((r) => r.id === lot.porteGreffeId) ? [{ id: lot.porteGreffeId, nom: lot.porteGreffeRef?.nom ?? "Porte-greffe enregistré" }] : []),
    ...(references.lignes ?? (choisi && choisi.id !== lot?.porteGreffeId ? [choisi] : [])),
  ]
  const porteGreffeId = porteGreffes.some((r) => r.id === saisie.porteGreffeId) ? saisie.porteGreffeId : ""
  // Mort ou retiré, le pied donneur enregistré n'est plus dans la liste.
  const sourceAbsente = lot?.arbreSource && !arbres.some((a) => a.id === lot.arbreSource!.id) ? lot.arbreSource : null
  // Déjà notée à côté d'un pied donneur, la provenance reste sous les yeux.
  const provenanceVisible = !saisie.arbreSourceId || Boolean(lot?.provenance)
  const id = React.useId()
  const mots = NOUVEAU[nature]
  const noter = (champs: Partial<typeof saisie>) => setSaisie((s) => ({ ...s, ...champs }))
  const texte = (champ: "nom" | "espece" | "variete" | "provenance" | "emplacement" | "technique" | "substrat" | "conditions", libelle: string, exemple?: string, obligatoire = false) => (
    <div>
      <Label htmlFor={`${id}-${champ}`}>{libelle}{obligatoire ? " *" : ""}</Label>
      <Input id={`${id}-${champ}`} required={obligatoire} className="h-11" value={saisie[champ]} onChange={(e) => noter({ [champ]: e.target.value })} placeholder={exemple} />
    </div>
  )
  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault()
    const affiche = { ...saisie, porteGreffeId, provenance: provenanceVisible ? saisie.provenance : "" }
    const corps = { ...Object.fromEntries(Object.entries(affiche).map(([cle, v]) => [cle, v === "" ? null : v])), quantiteInitiale: Number(saisie.quantiteInitiale), ...(lot ? {} : { nature }) }
    if (!(await envoyer(lot ? `/api/arbres/materiel/${lot.id}` : "/api/arbres/materiel", lot ? "PATCH" : "POST", corps))) return
    toast({ title: lot ? "Lot modifié" : "Lot enregistré", description: lot ? undefined : "Son étiquette s’imprime depuis sa carte." })
    onFait()
    onClose()
  }
  return (
    <>
      <DialogHeader>
        <DialogTitle className="pr-6">{lot ? `Modifier « ${lot.nom} »` : mots.titre}</DialogTitle>
        <DialogDescription>{nature === "bouture" ? "Le lot reste en pépinière jusqu’au repiquage : aucun arbre n’est créé." : "Le lot reste en réserve jusqu’à son utilisation."}</DialogDescription>
      </DialogHeader>
      <form onChange={() => setErreur(null)} onSubmit={enregistrer} className="space-y-3">
        <ListesNonLues listes={nature === "porte_greffe" ? references.listes : sources.listes} />
        {nature !== "porte_greffe" && (arbres.length > 0 || sourceAbsente) && (
          <div>
            <Label htmlFor={`${id}-source`}>{nature === "bouture" ? "Pied mère" : "Pied donneur"}</Label>
            <SelectNatif id={`${id}-source`} className="h-11" value={saisie.arbreSourceId} onChange={(e) => {
              const arbre = arbres.find((a) => String(a.id) === e.target.value)
              noter({ arbreSourceId: e.target.value, ...(arbre?.espece && !saisie.espece ? { espece: arbre.espece } : {}), ...(arbre?.variete && !saisie.variete ? { variete: arbre.variete } : {}) })
            }}>
              <option value="">Origine extérieure</option>
              {sourceAbsente && <option value={sourceAbsente.id}>{sourceAbsente.nom}{sources.lignes ? " (plus en place)" : ""}</option>}
              {arbres.map((a) => <option key={a.id} value={a.id}>{libelleArbreChoix(a)}</option>)}
            </SelectNatif>
          </div>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {texte("espece", "Espèce", nature === "bouture" ? "Figuier" : "Pommier", true)}
          {nature === "porte_greffe" ? (
            <div>
              <Label htmlFor={`${id}-pg`}>Porte-greffe</Label>
              <SelectNatif id={`${id}-pg`} className="h-11" value={porteGreffeId} onChange={(e) => { setChoisi(porteGreffes.find((r) => r.id === e.target.value) ?? null); noter({ porteGreffeId: e.target.value }) }}>
                <option value="">Non précisé</option>
                {porteGreffes.map((r) => <option key={r.id} value={r.id}>{r.nom}</option>)}
              </SelectNatif>
            </div>
          ) : texte("variete", "Variété")}
          {texte("nom", "Nom du lot", "Figuier 2027", true)}
          <div>
            <Label htmlFor={`${id}-quantite`}>{mots.quantite}</Label>
            <ChampNombre id={`${id}-quantite`} entier required min="1" className="h-11" value={saisie.quantiteInitiale} onChange={(e) => noter({ quantiteInitiale: e.target.value })} />
          </div>
          <div>
            <Label htmlFor={`${id}-date`}>{mots.date}</Label>
            <Input id={`${id}-date`} type="date" required max={todayLocalISO()} className="h-11" value={saisie.datePrelevement} onChange={(e) => noter({ datePrelevement: e.target.value })} />
          </div>
          {nature !== "greffon" && (
            <div>
              <Label htmlFor={`${id}-culture`}>{nature === "bouture" ? "Mises en bouture le" : "Mis en pépinière le"}</Label>
              <Input id={`${id}-culture`} type="date" min={saisie.datePrelevement} max={todayLocalISO()} className="h-11" value={saisie.dateMiseEnCulture} onChange={(e) => noter({ dateMiseEnCulture: e.target.value })} />
            </div>
          )}
          {provenanceVisible && texte("provenance", "Provenance", "Pépinière, échange")}
          {texte("emplacement", nature === "greffon" ? "Lieu de conservation" : "Emplacement", nature === "greffon" ? "Cave, sable humide" : "Châssis nord")}
          <div>
            <Label htmlFor={`${id}-controle`}>Prochain contrôle</Label>
            <Input id={`${id}-controle`} type="date" className="h-11" value={saisie.prochainControle} onChange={(e) => noter({ prochainControle: e.target.value })} />
          </div>
        </div>
        <details className="rounded-md border" open={Boolean(lot && (lot.technique || lot.substrat || lot.conditions || lot.notes))}>
          <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-medium">Technique et notes</summary>
          <div className="grid grid-cols-1 gap-3 border-t p-3 sm:grid-cols-2">
            {texte("technique", "Technique", nature === "bouture" ? "Bois sec, à talon" : undefined)}
            {texte("substrat", "Substrat")}
            {texte("conditions", "Conditions", "Sous abri, à l’ombre")}
            <div className="sm:col-span-2">
              <Label htmlFor={`${id}-notes`}>Notes</Label>
              <Textarea id={`${id}-notes`} rows={2} value={saisie.notes} onChange={(e) => noter({ notes: e.target.value })} />
            </div>
          </div>
        </details>
        {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" className="h-11" disabled={envoi} onClick={onClose}>Annuler</Button>
          <Button type="submit" className="h-11" disabled={envoi}>{envoi ? "Enregistrement…" : "Enregistrer"}</Button>
        </DialogFooter>
      </form>
    </>
  )
}

function NoterGeste({ lot, porteGreffes, onClose, onFait }: { lot: LotMateriel; porteGreffes: LotMateriel[]; onClose: () => void; onFait: () => void }) {
  const { envoi, erreur, setErreur, envoyer } = useEnvoi()
  const [bilan, setBilan] = React.useState(lot.bilan)
  const [fait, setFait] = React.useState<string | null>(null)
  const gestes = MOUVEMENTS_PAR_NATURE[lot.nature]
  const [saisie, setSaisie] = React.useState(() => ({
    type: gestes[0], quantite: "", date: todayLocalISO(), etat: lot.bilan.attente > 0 ? "attente" : "enracinee", motif: "",
    creer: "", base: lot.nom, typeArbre: "", parcelleGeoId: "", porteGreffeLotId: "",
  }))
  // Rendez-vous enregistré, et celui que la personne a choisi dans ce formulaire.
  const [prevu, setPrevu] = React.useState(() => jourCivilStocke(lot.prochainControle))
  const [controleChoisi, setControleChoisi] = React.useState<string | null>(null)
  const id = React.useId()
  const noter = (champs: Partial<typeof saisie>) => { setSaisie((s) => ({ ...s, ...champs })); setFait(null) }
  const sortie = saisie.type === "repiquage" || saisie.type === "utilisation"
  const parcelles = useListe<{ id: string; nom: string }>("parcelles", sortie ? "/api/parcelles" : null)
  const traitees = saisie.type === "enracinement" || (saisie.type === "perte" && saisie.etat === "attente") ? Number(saisie.quantite) || 0 : 0
  const prochainControle = controleChoisi ?? prochainControleApres(prevu, saisie.date, bilan.attente - traitees)
  const memeEspece = (l: LotMateriel) => normalizeReferentielKey(l.espece) === normalizeReferentielKey(lot.espece)
  const compatibles = porteGreffes.filter((l) => l.id !== lot.id && memeEspece(l)), autres = porteGreffes.filter((l) => l.id !== lot.id && !memeEspece(l))
  const option = (l: LotMateriel) => <option key={l.id} value={l.id}>{[l.nom, l.porteGreffeRef?.nom, l.espece, phraseSolde(l.nature, l.bilan)].filter(Boolean).join(", ")}</option>

  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault()
    const lu = await envoyer(`/api/arbres/materiel/${lot.id}/mouvements`, "POST", {
      type: saisie.type, quantite: Number(saisie.quantite), date: saisie.date, etat: saisie.etat, motif: saisie.motif || null, prochainControle: prochainControle || null,
      ...(saisie.type === "utilisation" && saisie.porteGreffeLotId ? { porteGreffeLotId: Number(saisie.porteGreffeLotId) } : {}),
      ...(sortie && saisie.creer ? { creation: { genre: saisie.creer, base: saisie.base, type: saisie.typeArbre || null, parcelleGeoId: saisie.parcelleGeoId || null } } : {}),
    }) as { bilan: BilanMateriel; creation: { genre: "arbres" | "lot"; nombre: number; nom?: string } | null } | null
    if (!lu) return
    setBilan(lu.bilan)
    setPrevu(prochainControle || null)
    setControleChoisi(null)
    // La fenêtre reste ouverte : 20 enracinées, puis 6 perdues, se notent à la suite.
    setFait([`Noté : ${LIBELLES_MOUVEMENT_MATERIEL[saisie.type].toLocaleLowerCase("fr")}, ${saisie.quantite}.`,
      lu.creation && (lu.creation.genre === "lot" ? `Lot « ${lu.creation.nom} » créé au verger.` : `${lu.creation.nombre} fiche${lu.creation.nombre > 1 ? "s" : ""} créée${lu.creation.nombre > 1 ? "s" : ""} au verger.`)].filter(Boolean).join(" "))
    setSaisie((s) => ({ ...s, quantite: "", motif: "", creer: "" }))
    onFait()
  }
  return (
    <>
      <DialogHeader>
        <DialogTitle className="pr-6">« {lot.nom} »</DialogTitle>
        <DialogDescription>{phraseSolde(lot.nature, bilan)}, sur {lot.quantiteInitiale} au départ.</DialogDescription>
      </DialogHeader>
      <form onChange={() => setErreur(null)} onSubmit={enregistrer} className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor={`${id}-type`}>Geste *</Label>
            <SelectNatif id={`${id}-type`} className="h-11" value={saisie.type} onChange={(e) => noter({ type: e.target.value as TypeMouvementMateriel })}>
              {gestes.map((g) => <option key={g} value={g}>{GESTES[g]}</option>)}
            </SelectNatif>
          </div>
          <div>
            <Label htmlFor={`${id}-quantite`}>{saisie.type === "correction" ? "Écart (négatif pour retirer) *" : "Nombre *"}</Label>
            <ChampNombre key={saisie.type === "correction" ? "ecart" : "nombre"} id={`${id}-quantite`} entier required negatif={saisie.type === "correction"} min={saisie.type === "correction" ? undefined : "1"} className="h-11" value={saisie.quantite} onChange={(e) => noter({ quantite: e.target.value })} />
          </div>
          <div>
            <Label htmlFor={`${id}-date`}>Date *</Label>
            <Input id={`${id}-date`} type="date" required min={jourCivilStocke(lot.datePrelevement) ?? undefined} max={todayLocalISO()} className="h-11" value={saisie.date} onChange={(e) => noter({ date: e.target.value })} />
          </div>
          {lot.nature === "bouture" && (saisie.type === "perte" || saisie.type === "correction") && (
            <div>
              <Label htmlFor={`${id}-etat`}>Parmi *</Label>
              <SelectNatif id={`${id}-etat`} className="h-11" value={saisie.etat} onChange={(e) => noter({ etat: e.target.value })}>
                <option value="attente">Celles en attente</option>
                <option value="enracinee">Les enracinées</option>
              </SelectNatif>
            </div>
          )}
          {!sortie && (
            <div>
              <Label htmlFor={`${id}-motif`}>Motif</Label>
              <Input id={`${id}-motif`} className="h-11" value={saisie.motif} onChange={(e) => noter({ motif: e.target.value })} />
            </div>
          )}
          <div>
            <Label htmlFor={`${id}-controle`}>Prochain contrôle</Label>
            <Input id={`${id}-controle`} type="date" className="h-11" value={prochainControle} onChange={(e) => { setControleChoisi(e.target.value); setFait(null) }} />
          </div>
        </div>
        {saisie.type === "utilisation" && lot.nature !== "porte_greffe" && (
          <div>
            <Label htmlFor={`${id}-pg`}>Porte-greffes utilisés</Label>
            <SelectNatif id={`${id}-pg`} className="h-11" value={saisie.porteGreffeLotId} onChange={(e) => noter({ porteGreffeLotId: e.target.value })}>
              <option value="">Hors réserve</option>
              {compatibles.length > 0 && <optgroup label={`Même espèce (${lot.espece})`}>{compatibles.map(option)}</optgroup>}
              {autres.length > 0 && <optgroup label="Autres espèces">{autres.map(option)}</optgroup>}
            </SelectNatif>
            <p className="mt-1.5 text-xs text-muted-foreground">Une greffe sur un arbre en place se note depuis sa fiche, avec « Greffer ».</p>
          </div>
        )}
        {saisie.creer && <ListesNonLues listes={parcelles.listes} suite="" />}
        {sortie && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor={`${id}-creer`}>Au verger</Label>
              <SelectNatif id={`${id}-creer`} className="h-11" value={saisie.creer} onChange={(e) => noter({ creer: e.target.value })}>
                <option value="">Ne rien créer</option>
                <option value="arbres">Créer une fiche par arbre</option>
                <option value="lot">Créer un lot</option>
              </SelectNatif>
            </div>
            {saisie.creer && (
              <>
                <div>
                  <Label htmlFor={`${id}-parcelle`}>Parcelle{saisie.creer === "lot" ? " *" : ""}</Label>
                  <SelectNatif id={`${id}-parcelle`} required={saisie.creer === "lot"} className="h-11" value={saisie.parcelleGeoId} onChange={(e) => noter({ parcelleGeoId: e.target.value })}>
                    <option value="">{saisie.creer === "lot" ? "Choisir" : "Aucune"}</option>
                    {parcelles.lignes?.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
                  </SelectNatif>
                </div>
                {saisie.creer === "arbres" && (
                  <div>
                    <Label htmlFor={`${id}-type-arbre`}>Type d’arbre</Label>
                    <SelectNatif id={`${id}-type-arbre`} className="h-11" value={saisie.typeArbre} onChange={(e) => noter({ typeArbre: e.target.value })}>
                      <option value="">Selon l’espèce</option>
                      {TYPES_ARBRE.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                    </SelectNatif>
                  </div>
                )}
                <div className={saisie.creer === "arbres" ? undefined : "sm:col-span-2"}>
                  <Label htmlFor={`${id}-base`}>{saisie.creer === "lot" ? "Nom du lot *" : "Nom commun *"}</Label>
                  <Input id={`${id}-base`} required maxLength={80} className="h-11" value={saisie.base} onChange={(e) => noter({ base: e.target.value })} />
                </div>
              </>
            )}
          </div>
        )}
        {fait && <p role="status" className="rounded-md border border-lin bg-papier px-3 py-2 text-sm">{fait}</p>}
        {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" className="h-11" disabled={envoi} onClick={onClose}>{fait ? "Terminé" : "Annuler"}</Button>
          <Button type="submit" className="h-11" disabled={envoi}>{envoi ? "Enregistrement…" : "Noter"}</Button>
        </DialogFooter>
      </form>
    </>
  )
}
