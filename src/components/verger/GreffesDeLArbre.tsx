"use client"

/**
 * Greffes d'un arbre : une fiche par tentative, regroupées par branche. Une
 * nouvelle tentative garde l'ancienne ; la variété de l'arbre ne change jamais.
 */

import * as React from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { SelectNatif } from "@/components/ui/select-natif"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { EchecChargement } from "@/components/verger/EchecChargement"
import { useToast } from "@/hooks/use-toast"
import { confirmDialog } from "@/lib/global-dialog"
import { todayLocalISO } from "@/lib/format-utils"
import { jourAffiche, jourCivilStocke } from "@/lib/jour-civil"
import { libelleCourtOperation } from "@/lib/operation-arbre-statut"
import { lignesDe, lireListesDeChoix, useListesDeChoix } from "@/hooks/use-listes-de-choix"
import { ListesNonLues } from "@/components/ui/listes-non-lues"
import { chronologieGreffes, controleConseille, libelleResultatGreffe, METHODES_GREFFE, peutRegreffer, RESULTATS_GREFFE, type ResultatGreffe } from "@/lib/verger/greffes"
import { phraseSolde, type BilanMateriel } from "@/lib/verger/materiel-vegetal"

interface GreffeAffichee {
  id: number
  date: string
  varieteGreffon: string
  provenance: string | null
  methode: string | null
  emplacement: string | null
  nombreGreffons: number
  prochainControle: string | null
  resultat: string
  dateResultat: string | null
  notes: string | null
  precedenteId: number | null
  materiel: { id: number; nom: string } | null
}
interface LotGreffons { id: number; nom: string; nature: string; variete: string | null; espece: string; closLe: string | null; bilan: BilanMateriel }
interface GestePrevu { id: number; type: string; fait: boolean; abandonneeLe?: string | null; description: string | null; datePrevue: string | null; aConfirmer?: boolean }

export interface ArbreAGreffer { id: number; nom: string; espece: string | null; variete: string | null; porteGreffe: string; retire: boolean }

type Ouverture = { genre: "greffer"; precedente: GreffeAffichee | null } | { genre: "controler"; greffe: GreffeAffichee }

const TONS: Record<string, string> = {
  a_controler: "border-slate-300 bg-slate-50 text-slate-700", reussie: "border-green-300 bg-green-50 text-green-800",
  partielle: "border-amber-300 bg-amber-50 text-amber-900", echouee: "border-red-300 bg-red-50 text-red-800",
}

export function GreffesDeLArbre({ arbre, ouvrirSaisie, onSaisieOuverte }: {
  arbre: ArbreAGreffer
  /** « Greffer » touché en tête de fiche : la saisie s'ouvre d'office. */
  ouvrirSaisie: boolean
  onSaisieOuverte: () => void
}) {
  const peutEcrire = usePeutEcrire()
  const { toast } = useToast()
  const [greffes, setGreffes] = React.useState<GreffeAffichee[] | null>(null)
  const [echec, setEchec] = React.useState(false)
  const [lecture, setLecture] = React.useState(0)
  const [ouverture, setOuverture] = React.useState<Ouverture | null>(null)

  React.useEffect(() => {
    let perimee = false
    setEchec(false)
    fetch(`/api/arbres/greffes?arbreId=${arbre.id}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((lues: GreffeAffichee[]) => { if (!perimee) setGreffes(lues) })
      .catch(() => { if (!perimee) setEchec(true) })
    return () => { perimee = true }
  }, [arbre.id, lecture])

  React.useEffect(() => {
    if (!ouvrirSaisie) return
    setOuverture({ genre: "greffer", precedente: null })
    onSaisieOuverte()
  }, [ouvrirSaisie, onSaisieOuverte])

  const fermer = (relire: boolean) => { setOuverture(null); if (relire) setLecture((n) => n + 1) }
  const supprimer = async (g: GreffeAffichee) => {
    const accepte = await confirmDialog(
      `Greffe de ${g.varieteGreffon} du ${jourAffiche(g.date)}.${g.materiel ? ` Ses greffons reviennent dans « ${g.materiel.nom} ».` : ""}`,
      { title: "Supprimer cette fiche ?", confirmLabel: "Supprimer", cancelLabel: "La garder" },
    )
    if (!accepte) return
    try {
      const res = await fetch(`/api/arbres/greffes/${g.id}`, { method: "DELETE" })
      const lu = await res.json().catch(() => null)
      if (!res.ok) toast({ variant: "destructive", title: "Suppression refusée", description: lu?.error || "Réessayez dans un instant." })
      else toast({ title: "Fiche de greffe supprimée" })
    } catch {
      toast({ variant: "destructive", title: "Suppression impossible", description: "Vérifiez votre connexion, puis réessayez." })
    }
    setLecture((n) => n + 1)
  }

  return (
    <div className="space-y-4">
      {peutEcrire && !arbre.retire && <Button type="button" className="h-11" onClick={() => setOuverture({ genre: "greffer", precedente: null })}>Greffer cet arbre</Button>}
      {echec
        ? <EchecChargement message="Les greffes de cet arbre n’ont pas pu être lues." onReessayer={() => setLecture((n) => n + 1)} />
        : greffes === null
          ? <p className="text-sm text-muted-foreground">Chargement…</p>
          : greffes.length === 0
            ? <p className="text-sm text-muted-foreground">Aucune greffe notée sur cet arbre.</p>
            : (
              <ul className="space-y-4">
                {chronologieGreffes(greffes).map((suite) => (
                  <li key={suite[0].id} className="rounded-md border">
                    <h3 className="border-b bg-papier px-3 py-2 text-sm font-medium break-words">
                      {suite[0].emplacement || "Point de greffe non précisé"}{suite.length > 1 ? `, ${suite.length} tentatives` : ""}
                    </h3>
                    <ol className="divide-y">
                      {suite.map((g, i) => (
                        <li key={g.id} className="space-y-2 px-3 py-3 text-sm">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium break-words">{g.varieteGreffon}</span>
                            <span>{jourAffiche(g.date)}</span>
                            <Badge variant="outline" className={TONS[g.resultat]}>{libelleResultatGreffe(g.resultat)}</Badge>
                          </div>
                          <p className="break-words text-muted-foreground">
                            {[g.methode, `${g.nombreGreffons} greffon${g.nombreGreffons > 1 ? "s" : ""}`, g.materiel ? `lot « ${g.materiel.nom} »` : g.provenance,
                              g.dateResultat && `contrôlée le ${jourAffiche(g.dateResultat)}`, g.prochainControle && `à contrôler le ${jourAffiche(g.prochainControle)}`].filter(Boolean).join(", ")}
                          </p>
                          {g.notes && <p className="whitespace-pre-wrap break-words">{g.notes}</p>}
                          {peutEcrire && (
                            <div className="flex flex-wrap gap-2">
                              <Button type="button" size="sm" variant="outline" className="h-11" onClick={() => setOuverture({ genre: "controler", greffe: g })}>
                                {g.resultat === "a_controler" ? "Noter la reprise" : "Corriger"}
                              </Button>
                              {i === 0 && peutRegreffer(g) && !arbre.retire && (
                                <Button type="button" size="sm" className="h-11" onClick={() => setOuverture({ genre: "greffer", precedente: g })}>Regreffer</Button>
                              )}
                              {i === 0 && <Button type="button" size="sm" variant="ghost" className="h-11" onClick={() => void supprimer(g)}>Supprimer</Button>}
                            </div>
                          )}
                        </li>
                      ))}
                    </ol>
                  </li>
                ))}
              </ul>
            )}
      <Dialog open={ouverture !== null} onOpenChange={(o) => !o && fermer(false)}>
        <DialogContent className="max-w-lg">
          {ouverture?.genre === "greffer" && <Greffer arbre={arbre} precedente={ouverture.precedente} onClose={fermer} />}
          {ouverture?.genre === "controler" && <Controler greffe={ouverture.greffe} onClose={fermer} />}
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** Envoi commun aux deux formulaires : le refus du serveur reste sous les yeux. */
function useEnvoi(onClose: (relire: boolean) => void) {
  const { toast } = useToast()
  const [envoi, setEnvoi] = React.useState(false)
  const [erreur, setErreur] = React.useState<string | null>(null)
  const envoyer = async (url: string, method: "POST" | "PATCH", corps: unknown, titre: string) => {
    if (envoi) return
    setEnvoi(true)
    setErreur(null)
    try {
      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) })
      const lu = await res.json().catch(() => null)
      if (!res.ok) {
        setErreur(lu?.error || "Enregistrement refusé. Réessayez.")
        return
      }
      toast({ title: titre })
      onClose(true)
    } catch {
      setErreur("Enregistrement impossible. Vérifiez votre connexion, puis réessayez.")
    } finally {
      setEnvoi(false)
    }
  }
  return { envoi, erreur, setErreur, envoyer }
}

function Greffer({ arbre, precedente, onClose }: { arbre: ArbreAGreffer; precedente: GreffeAffichee | null; onClose: (relire: boolean) => void }) {
  const { envoi, erreur, setErreur, envoyer } = useEnvoi(onClose)
  const [saisie, setSaisie] = React.useState(() => {
    const date = todayLocalISO()
    return {
      materielId: "", varieteGreffon: precedente?.varieteGreffon ?? "", provenance: "", nombreGreffons: "1", methode: precedente?.methode ?? "",
      emplacement: precedente?.emplacement ?? "", date, prochainControle: controleConseille(date), notes: "", operationArbreId: "",
    }
  })
  // Le contrôle conseillé suit la date de la greffe tant que la personne ne l'a pas fixé.
  const controleChoisi = React.useRef(false)
  // Travail choisi ou écarté à la main : une relecture n'y revient pas.
  const gesteChoisi = React.useRef(false)
  const [lots, setLots] = React.useState<LotGreffons[]>([])
  const [prevus, setPrevus] = React.useState<GestePrevu[]>([])
  const id = React.useId()
  const noter = (champs: Partial<typeof saisie>) => setSaisie((s) => ({ ...s, ...champs }))
  const lot = lots.find((l) => String(l.id) === saisie.materielId)

  // Un geste prévu non lu serait noté une seconde fois : l'écran le dit.
  const listes = useListesDeChoix(React.useCallback((encoreUtile) => lireListesDeChoix({
    "greffons en réserve": {
      url: "/api/arbres/materiel",
      recevoir: (json) => setLots(lignesDe<LotGreffons>(json).filter((l) => l.nature === "greffon" && !l.closLe && l.bilan.disponible > 0)),
    },
    "greffes prévues au calendrier": {
      url: `/api/arbres/operations?arbreId=${arbre.id}&type=greffe&fait=false`,
      recevoir: (json) => {
        const ouverts = lignesDe<GestePrevu>(json).filter((g) => !g.abandonneeLe)
        setPrevus(ouverts)
        // Déjà décidé dans le calendrier : c'est ce travail que l'on réalise.
        const decide = ouverts.find((g) => !g.aConfirmer)
        if (decide && !gesteChoisi.current) setSaisie((s) => (s.operationArbreId ? s : { ...s, operationArbreId: String(decide.id) }))
      },
    },
  }, encoreUtile), [arbre.id]))

  return (
    <>
      <DialogHeader>
        <DialogTitle className="pr-6">{precedente ? "Regreffer" : "Greffer"} « {arbre.nom} »</DialogTitle>
        <DialogDescription>
          {[[arbre.espece, arbre.variete].filter(Boolean).join(" "), `porte-greffe : ${arbre.porteGreffe.toLocaleLowerCase("fr")}`].filter(Boolean).join(", ")}.
          {precedente ? ` La tentative du ${jourAffiche(precedente.date)} reste dans l’historique.` : " Sa variété d’origine ne change pas."}
        </DialogDescription>
      </DialogHeader>
      <form onChange={() => setErreur(null)} className="space-y-4" onSubmit={(e) => { e.preventDefault(); void envoyer("/api/arbres/greffes", "POST", { ...saisie, arbreId: arbre.id, precedenteId: precedente?.id, materielId: saisie.materielId || null, operationArbreId: saisie.operationArbreId || null }, "Greffe notée") }}>
        <ListesNonLues listes={listes} suite="Sans elles, la greffe peut être notée deux fois ou ne rien retirer de la réserve." />
        {lots.length > 0 && (
          <div>
            <Label htmlFor={`${id}-lot`}>Greffons pris en réserve</Label>
            <SelectNatif id={`${id}-lot`} className="h-11" value={saisie.materielId} onChange={(e) => {
              const choisi = lots.find((l) => String(l.id) === e.target.value)
              noter({ materielId: e.target.value, ...(choisi?.variete ? { varieteGreffon: choisi.variete } : {}) })
            }}>
              <option value="">Hors réserve</option>
              {lots.map((l) => <option key={l.id} value={l.id}>{[l.nom, l.variete, phraseSolde(l.nature, l.bilan)].filter(Boolean).join(", ")}</option>)}
            </SelectNatif>
          </div>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor={`${id}-variete`}>Variété du greffon *</Label>
            <Input id={`${id}-variete`} required maxLength={80} className="h-11" value={saisie.varieteGreffon} onChange={(e) => noter({ varieteGreffon: e.target.value })} />
          </div>
          <div>
            <Label htmlFor={`${id}-emplacement`}>Branche ou point de greffe</Label>
            <Input id={`${id}-emplacement`} maxLength={120} className="h-11" value={saisie.emplacement} onChange={(e) => noter({ emplacement: e.target.value })} placeholder="Charpentière sud" />
          </div>
          <div>
            <Label htmlFor={`${id}-methode`}>Méthode</Label>
            <Input id={`${id}-methode`} list={`${id}-methodes`} maxLength={80} className="h-11" value={saisie.methode} onChange={(e) => noter({ methode: e.target.value })} placeholder="En fente" />
            <datalist id={`${id}-methodes`}>{METHODES_GREFFE.map((m) => <option key={m} value={m} />)}</datalist>
          </div>
          <div>
            <Label htmlFor={`${id}-nombre`}>Greffons posés *</Label>
            <ChampNombre id={`${id}-nombre`} entier required min="1" max={lot ? String(lot.bilan.disponible) : "100"} className="h-11" value={saisie.nombreGreffons} onChange={(e) => noter({ nombreGreffons: e.target.value })} />
          </div>
          <div>
            <Label htmlFor={`${id}-date`}>Date *</Label>
            <Input id={`${id}-date`} type="date" required max={todayLocalISO()} className="h-11" value={saisie.date} onChange={(e) => noter({ date: e.target.value, ...(controleChoisi.current || !e.target.value ? {} : { prochainControle: controleConseille(e.target.value) }) })} />
          </div>
          <div>
            <Label htmlFor={`${id}-controle`}>Prochain contrôle</Label>
            <Input id={`${id}-controle`} type="date" min={saisie.date} className="h-11" value={saisie.prochainControle} onChange={(e) => { controleChoisi.current = true; noter({ prochainControle: e.target.value }) }} />
          </div>
        </div>
        {!lot && (
          <div>
            <Label htmlFor={`${id}-provenance`}>Provenance du greffon</Label>
            <Input id={`${id}-provenance`} className="h-11" value={saisie.provenance} onChange={(e) => noter({ provenance: e.target.value })} placeholder="Pied donneur, échange, pépinière" />
          </div>
        )}
        {prevus.length > 0 && (
          <div>
            <Label htmlFor={`${id}-prevu`}>Travail du calendrier</Label>
            <SelectNatif id={`${id}-prevu`} className="h-11" value={saisie.operationArbreId} onChange={(e) => { gesteChoisi.current = true; noter({ operationArbreId: e.target.value }) }}>
              <option value="">Aucun, greffe non prévue</option>
              {prevus.map((g) => <option key={g.id} value={g.id}>{[libelleCourtOperation(g.description), g.datePrevue && jourAffiche(g.datePrevue)].filter(Boolean).join(", ")}</option>)}
            </SelectNatif>
          </div>
        )}
        <div>
          <Label htmlFor={`${id}-notes`}>Notes</Label>
          <Textarea id={`${id}-notes`} rows={2} value={saisie.notes} onChange={(e) => noter({ notes: e.target.value })} />
        </div>
        {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" className="h-11" disabled={envoi} onClick={() => onClose(false)}>Annuler</Button>
          <Button type="submit" className="h-11" disabled={envoi}>{envoi ? "Enregistrement…" : "Noter la greffe"}</Button>
        </DialogFooter>
      </form>
    </>
  )
}

function Controler({ greffe, onClose }: { greffe: GreffeAffichee; onClose: (relire: boolean) => void }) {
  const { envoi, erreur, setErreur, envoyer } = useEnvoi(onClose)
  const premier = greffe.resultat === "a_controler"
  const prevu = jourCivilStocke(greffe.prochainControle) ?? ""
  const [saisie, setSaisie] = React.useState(() => ({
    resultat: greffe.resultat, dateResultat: jourCivilStocke(greffe.dateResultat) ?? todayLocalISO(), prochainControle: prevu,
    varieteGreffon: greffe.varieteGreffon, emplacement: greffe.emplacement ?? "", methode: greffe.methode ?? "", date: jourCivilStocke(greffe.date) ?? "", notes: greffe.notes ?? "",
  }))
  const id = React.useId()
  const noter = (champs: Partial<typeof saisie>) => setSaisie((s) => ({ ...s, ...champs }))
  const controlee = saisie.resultat !== "a_controler"
  // Un contrôle noté honore le rendez-vous d'avant ; celui que la personne donne ici reste.
  const suiteChoisie = React.useRef(false)
  const controler = (champs: { resultat?: ResultatGreffe; dateResultat?: string }) => {
    const apres = { ...saisie, ...champs }
    const honore = apres.resultat !== "a_controler" && (premier || prevu <= apres.dateResultat)
    noter({ ...champs, ...(suiteChoisie.current ? {} : { prochainControle: honore ? "" : prevu }) })
  }
  const texte = (champ: "varieteGreffon" | "emplacement" | "methode", libelle: string, obligatoire = false) => (
    <div>
      <Label htmlFor={`${id}-${champ}`}>{libelle}{obligatoire ? " *" : ""}</Label>
      <Input id={`${id}-${champ}`} required={obligatoire} className="h-11" value={saisie[champ]} onChange={(e) => noter({ [champ]: e.target.value })} />
    </div>
  )
  return (
    <>
      <DialogHeader>
        <DialogTitle className="pr-6">{premier ? "Reprise de la greffe" : "Corriger la greffe"}</DialogTitle>
        <DialogDescription>{[greffe.varieteGreffon, greffe.emplacement, `greffée le ${jourAffiche(greffe.date)}`].filter(Boolean).join(", ")}</DialogDescription>
      </DialogHeader>
      <form onChange={() => setErreur(null)} className="space-y-4" onSubmit={(e) => {
        e.preventDefault()
        const { dateResultat, ...reste } = saisie
        void envoyer(`/api/arbres/greffes/${greffe.id}`, "PATCH", { ...reste, prochainControle: saisie.prochainControle || null, ...(controlee ? { dateResultat } : {}) }, premier && controlee ? `Reprise notée : ${libelleResultatGreffe(saisie.resultat).toLocaleLowerCase("fr")}` : "Greffe corrigée")
      }}>
        <div>
          <Label htmlFor={`${id}-resultat`}>Résultat *</Label>
          <SelectNatif id={`${id}-resultat`} className="h-11" value={saisie.resultat} onChange={(e) => controler({ resultat: e.target.value as ResultatGreffe })}>
            {RESULTATS_GREFFE.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </SelectNatif>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {controlee && (
            <div>
              <Label htmlFor={`${id}-jour`}>Contrôlée le *</Label>
              <Input id={`${id}-jour`} type="date" required min={saisie.date} max={todayLocalISO()} className="h-11" value={saisie.dateResultat} onChange={(e) => controler({ dateResultat: e.target.value })} />
            </div>
          )}
          <div>
            <Label htmlFor={`${id}-suite`}>{controlee ? "Revoir le" : "Prochain contrôle"}</Label>
            <Input id={`${id}-suite`} type="date" min={controlee ? saisie.dateResultat : saisie.date} className="h-11" value={saisie.prochainControle} onChange={(e) => { suiteChoisie.current = true; noter({ prochainControle: e.target.value }) }} />
          </div>
        </div>
        <div>
          <Label htmlFor={`${id}-notes`}>Notes</Label>
          <Textarea id={`${id}-notes`} rows={3} value={saisie.notes} onChange={(e) => noter({ notes: e.target.value })} />
        </div>
        <details className="rounded-md border">
          <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-medium">Corriger la saisie de départ</summary>
          <div className="grid grid-cols-1 gap-3 border-t p-3 sm:grid-cols-2">
            {texte("varieteGreffon", "Variété du greffon", true)}
            {texte("emplacement", "Branche ou point de greffe")}
            {texte("methode", "Méthode")}
            <div>
              <Label htmlFor={`${id}-date`}>Date de la greffe *</Label>
              <Input id={`${id}-date`} type="date" required max={todayLocalISO()} className="h-11" value={saisie.date} onChange={(e) => noter({ date: e.target.value })} />
            </div>
          </div>
        </details>
        {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" className="h-11" disabled={envoi} onClick={() => onClose(false)}>Annuler</Button>
          <Button type="submit" className="h-11" disabled={envoi}>{envoi ? "Enregistrement…" : "Enregistrer"}</Button>
        </DialogFooter>
      </form>
    </>
  )
}
