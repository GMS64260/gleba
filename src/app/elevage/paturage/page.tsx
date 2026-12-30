"use client"

import { jourAffiche } from "@/lib/jour-civil"
import * as React from "react"
import Link from "next/link"
import { ArrowLeft, Droplets, Fence, Leaf, MoveRight } from "lucide-react"
import { AppHeader } from "@/components/shell/AppHeader"
import { ZoneSaisie } from "@/components/exploitation/ZoneSaisie"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { useToast } from "@/hooks/use-toast"
import { lienCarteElevage } from "@/lib/carte/vue-elevage"
import { formatSurface } from "@/components/parcelles/parcelle-constants"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { formatNombre } from "@/lib/format-utils"

type Lot = { id: number; nom: string | null; rucher?: boolean; quantiteActuelle: number; parcelleGeoId: string | null; especeAnimale: { nom: string } }
type Paddock = { id: string; nom: string; surface: number | null; disponibiliteFourragereKgMsHa: number | null; eauDisponible: boolean | null; etatCloture: string | null; lots: Array<Lot & { tetesPresentes?: number }>; totalTetes: number; animauxIndividuels?: number; ugb: number; chargementUgbHa: number | null; joursOccupation: number | null; occupeeDepuis?: string | null; joursRepos: number | null; fourrageDisponibleKgMs: number | null }

/** « 12 j », ou la date d'entrée au-delà d'un an : « 2 430 j » ne dit rien à personne. */
function dureeOccupation(p: Paddock): string {
  if (p.joursOccupation == null) return p.totalTetes > 0 ? 'Durée inconnue' : 'Libre'
  return p.joursOccupation > 365 && p.occupeeDepuis ? `Depuis le ${jourAffiche(p.occupeeDepuis)}` : `${p.joursOccupation} j`
}

/** Réglages d'un paddock, tels que le formulaire les écrit. */
type Reglages = { fourrage: string; eau: string; cloture: string }
const reglagesDe = (p: Paddock): Reglages => ({
  fourrage: p.disponibiliteFourragereKgMsHa?.toString() ?? '',
  eau: p.eauDisponible == null ? 'inconnu' : p.eauDisponible ? 'oui' : 'non',
  cloture: p.etatCloture || 'a_surveiller',
})

/**
 * Une carte garde elle-même la saisie en cours (FB-TECGIB) : enregistrer un
 * paddock relisait la liste et remettait toutes les cartes à leur valeur
 * enregistrée, la saisie commencée sur le voisin disparaissait sans un mot.
 */
function CartePaddock({ p, onEnregistre }: { p: Paddock; onEnregistre: () => Promise<void> }) {
  const { toast } = useToast()
  const id = React.useId()
  const [brouillon, setBrouillon] = React.useState<Partial<Reglages>>({})
  const [enCours, setEnCours] = React.useState(false)
  const enregistres = reglagesDe(p)
  const s = { ...enregistres, ...brouillon }
  const modifie = (Object.keys(brouillon) as Array<keyof Reglages>).some((k) => brouillon[k] !== enregistres[k])
  const changer = (champ: keyof Reglages) => (valeur: string) => setBrouillon((b) => ({ ...b, [champ]: valeur }))

  async function enregistrer(e: React.FormEvent) {
    e.preventDefault()
    if (enCours) return
    // Seuls les champs modifiés ici partent : renvoyer les trois réécrivait,
    // depuis un onglet ancien, un état de l'eau changé ailleurs (équipe debug, D281).
    const corps: Record<string, unknown> = { parcelleId: p.id }
    if (s.fourrage !== enregistres.fourrage) corps.disponibiliteFourragereKgMsHa = s.fourrage ? Number(s.fourrage) : null
    if (s.eau !== enregistres.eau) corps.eauDisponible = s.eau === 'inconnu' ? null : s.eau === 'oui'
    if (s.cloture !== enregistres.cloture) corps.etatCloture = s.cloture
    if (Object.keys(corps).length === 1) { toast({ title: 'Aucune modification à enregistrer' }); return }
    setEnCours(true)
    try {
      const res = await fetch('/api/elevage/paturage', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) })
      // Un refus se dit : il était muet (équipe debug, D134).
      if (!res.ok) {
        const refus = await res.json().catch(() => null)
        toast({
          variant: 'destructive',
          title: 'Paddock non mis à jour',
          description: refus?.details?.fieldErrors?.disponibiliteFourragereKgMsHa
            ? 'Fourrage : saisissez une valeur entre 0 et 100 000 kg MS/ha.'
            : (refus?.error || "L'état du paddock n'a pas été enregistré."),
        })
        return
      }
      await onEnregistre()
      // Ce qui a été retouché pendant l'envoi reste à enregistrer.
      setBrouillon((b) => Object.fromEntries(Object.entries(b).filter(([k, v]) => v !== s[k as keyof Reglages])))
      toast({ title: 'État du paddock mis à jour' })
    } catch {
      toast({ variant: 'destructive', title: 'Paddock non mis à jour', description: 'Vérifiez votre connexion puis réessayez. Votre saisie est conservée.' })
    } finally { setEnCours(false) }
  }

  return <Card>
    <CardHeader>
      <div className="flex justify-between gap-2">
        <CardTitle className="min-w-0 break-words">{p.nom}</CardTitle>
        <Badge variant={p.totalTetes ? 'default' : 'secondary'} className="shrink-0">{p.totalTetes} têtes</Badge>
      </div>
      <CardDescription>{p.surface != null ? formatSurface(p.surface) : '—'} · {formatNombre(p.ugb, 2)} UGB · {p.chargementUgbHa != null ? formatNombre(p.chargementUgbHa, 2) : '—'} UGB/ha</CardDescription>
    </CardHeader>
    {/* Un vrai formulaire : une quantité illisible arrête l'envoi au lieu d'effacer la mesure. */}
    <CardContent><form onSubmit={enregistrer} className="space-y-3">
      <div className="grid grid-cols-2 gap-2 text-sm">
        <div className="rounded bg-emerald-50 p-2"><div className="text-muted-foreground">Occupation</div><strong>{dureeOccupation(p)}</strong></div>
        <div className="rounded bg-amber-50 p-2"><div className="text-muted-foreground">Repos</div><strong>{p.joursRepos == null ? '—' : `${p.joursRepos} j`}</strong></div>
      </div>
      {p.lots.map(l => <div className="break-words text-sm" key={l.id}>{l.nom || `Lot #${l.id}`} · {l.especeAnimale.nom} · {l.rucher ? `${l.quantiteActuelle} ruche${l.quantiteActuelle > 1 ? 's' : ''}` : l.tetesPresentes ?? l.quantiteActuelle}</div>)}
      {p.animauxIndividuels ? <div className="text-sm">{p.animauxIndividuels > 1 ? `${p.animauxIndividuels} animaux suivis individuellement` : '1 animal suivi individuellement'}</div> : null}
      <div>
        <Label htmlFor={`${id}-fourrage`} className="flex gap-1"><Leaf aria-hidden="true" className="h-4 w-4" />Fourrage kg MS/ha</Label>
        <ChampNombre id={`${id}-fourrage`} min="0" value={s.fourrage} onChange={e => changer('fourrage')(e.target.value)} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <Label id={`${id}-eau-label`} htmlFor={`${id}-eau`} className="flex gap-1"><Droplets aria-hidden="true" className="h-4 w-4" />Eau</Label>
          <Select value={s.eau} onValueChange={changer('eau')}><SelectTrigger id={`${id}-eau`} aria-labelledby={`${id}-eau-label`}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="oui">Disponible</SelectItem><SelectItem value="non">Absente</SelectItem><SelectItem value="inconnu">À vérifier</SelectItem></SelectContent></Select>
        </div>
        <div>
          <Label id={`${id}-cloture-label`} htmlFor={`${id}-cloture`} className="flex gap-1"><Fence aria-hidden="true" className="h-4 w-4" />Clôture</Label>
          <Select value={s.cloture} onValueChange={changer('cloture')}><SelectTrigger id={`${id}-cloture`} aria-labelledby={`${id}-cloture-label`}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="bon">Bonne</SelectItem><SelectItem value="a_surveiller">À surveiller</SelectItem><SelectItem value="a_reparer">À réparer</SelectItem></SelectContent></Select>
        </div>
      </div>
      {modifie && <p className="text-sm text-amber-800">Modifications non enregistrées.</p>}
      <Button type="submit" variant="outline" className="w-full" aria-label={`Mettre à jour ${p.nom}`} disabled={enCours}>{enCours ? 'Enregistrement…' : 'Mettre à jour'}</Button>
    </form></CardContent>
  </Card>
}

export default function PaturagePage() {
  const { toast } = useToast()
  const [parcelles, setParcelles] = React.useState<Paddock[]>([])
  const [sansParcelle, setSansParcelle] = React.useState<Lot[]>([])
  const [nonCharge, setNonCharge] = React.useState(false)
  const [moveOpen, setMoveOpen] = React.useState(false)
  const [lotId, setLotId] = React.useState('')
  const [destination, setDestination] = React.useState('none')
  const [isSubmitting, setIsSubmitting] = React.useState(false)

  const reload = React.useCallback(async () => {
    try {
      const res = await fetch('/api/elevage/paturage')
      if (!res.ok) throw new Error()
      const json = await res.json(); setParcelles(json.data); setSansParcelle(json.lotsSansParcelle); setNonCharge(false)
    } catch { setNonCharge(true) }
  }, [])
  React.useEffect(() => { void reload() }, [reload])
  const allLots = [...sansParcelle, ...parcelles.flatMap(p => p.lots)]

  async function deplacer(e: React.FormEvent) {
    e.preventDefault()
    if (isSubmitting) return
    const lot = allLots.find(l => String(l.id) === lotId)
    if (!lot) return
    setIsSubmitting(true)
    try {
      const res = await fetch('/api/elevage/mouvements-cheptel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lotId: lot.id, parcelleAvantId: lot.parcelleGeoId, parcelleApresId: destination === 'none' ? null : destination, date: new Date(), motif: 'Rotation pâturage' }) })
      if (!res.ok) {
        toast({ variant: 'destructive', title: 'Déplacement impossible', description: (await res.json().catch(() => null))?.error })
        // Position changée ailleurs : l'écran reprend l'état réel.
        if (res.status === 409) await reload()
        return
      }
      setMoveOpen(false); await reload(); toast({ title: 'Rotation enregistrée' })
    } catch {
      toast({ variant: 'destructive', title: 'Déplacement non enregistré', description: 'Vérifiez votre connexion puis réessayez.' })
    } finally {
      setIsSubmitting(false)
    }
  }

  return <div className="min-h-screen bg-slate-50"><AppHeader current="elevage" /><main className="mx-auto max-w-6xl p-3 sm:p-6 space-y-4">
    <div className="flex flex-wrap justify-between gap-3"><div><Button asChild variant="ghost" size="sm"><Link href={lienCarteElevage()}><ArrowLeft className="h-4 w-4 mr-1" />Carte</Link></Button><h1 className="text-2xl font-bold">Pâturage & rotations</h1><p className="text-sm text-muted-foreground">Chargement, occupation, repos, fourrage, eau et clôtures.</p></div><Dialog open={moveOpen} onOpenChange={setMoveOpen}><DialogTrigger asChild><Button><MoveRight className="h-4 w-4 mr-2" />Déplacer un lot</Button></DialogTrigger><DialogContent><DialogHeader><DialogTitle>Rotation de pâturage</DialogTitle></DialogHeader><form onSubmit={deplacer} className="space-y-3"><div><Label>Lot</Label><Select value={lotId} onValueChange={setLotId}><SelectTrigger><SelectValue placeholder="Choisir" /></SelectTrigger><SelectContent>{allLots.map(l => <SelectItem key={l.id} value={String(l.id)}>{l.nom || `Lot #${l.id}`} · {l.quantiteActuelle} têtes</SelectItem>)}</SelectContent></Select></div><div><Label>Destination</Label><Select value={destination} onValueChange={setDestination}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">Sortie de parcelle</SelectItem>{parcelles.map(p => <SelectItem key={p.id} value={p.id}>{p.nom}</SelectItem>)}</SelectContent></Select></div><Button type="submit" disabled={!lotId || isSubmitting}>{isSubmitting ? "Enregistrement..." : "Enregistrer le mouvement"}</Button></form></DialogContent></Dialog></div>
    {nonCharge && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Les pâtures n&apos;ont pas pu être relues.<Button variant="outline" size="sm" onClick={() => void reload()}>Réessayer</Button></div>}
    <ZoneSaisie espace="space-y-4"><div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">{parcelles.map(p => <CartePaddock key={p.id} p={p} onEnregistre={reload} />)}</div></ZoneSaisie>
  </main></div>
}
