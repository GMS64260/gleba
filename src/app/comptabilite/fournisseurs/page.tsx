"use client"

/**
 * Fournisseurs de la ferme, et catalogue partagé par toutes les fermes.
 *
 * Chaque ferme crée, modifie et retire ses propres fiches. Celles du catalogue
 * se lisent ; l'équipe Gleba seule les modifie. Une ferme qui veut y noter son
 * contact ou ses conditions en fait une fiche à elle.
 */

import { FOURNISSEUR_TYPES } from "@/lib/iban"
import { LIBELLES_TYPE_FOURNISSEUR, typeFournisseurCanonique } from "@/lib/comptabilite/type-fournisseur"
import * as React from "react"
import { useDerniereDemande } from "@/hooks/use-derniere-demande"
import Link from "next/link"
import { ArrowLeft, Truck, RefreshCw, Plus, Search, Edit, Trash2, ExternalLink, RotateCcw } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Badge } from "@/components/ui/badge"
import { Textarea } from "@/components/ui/textarea"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter, DialogClose } from "@/components/ui/dialog"
import { useToast } from "@/hooks/use-toast"
import { CODE_FICHE_MODIFIEE, TITRE_FICHE_MODIFIEE, avecVersionLigne, conflitDansDialogue } from "@/hooks/use-version-fiche"
import { useSession } from "next-auth/react"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { normalizeReferentielKey } from "@/lib/normalize"
import { confirmDialog } from "@/lib/global-dialog"
import { EchecChargement } from "@/components/verger/EchecChargement"
import { exigerReponse } from "@/lib/elevage/liste-non-chargee"

interface Fournisseur {
  /** Version de fiche, renvoyée à la modification. */
  version?: number
  /** Clé technique, jamais affichée. */
  id: string
  nom: string
  /** Fiche de la ferme ; sinon, du catalogue partagé. */
  personnel: boolean
  contact: string | null
  adresse: string | null
  ville: string | null
  codePostal: string | null
  email: string | null
  telephone: string | null
  siteWeb: string | null
  siret: string | null
  type: string | null
  conditionsPaiement: number | null
  notes: string | null
  actif: boolean
  _count?: { varietes: number; aliments: number; depenses: number }
}


/** Compteurs renvoyés par GET /api/comptabilite/fournisseurs. */
interface FournisseursStats {
  total: number
  actifs: number
  personnels: number
  parType: Record<string, number>
}

const FORMULAIRE_VIDE = {
  nom: "",
  contact: "",
  email: "",
  telephone: "",
  adresse: "",
  ville: "",
  codePostal: "",
  siteWeb: "",
  siret: "",
  type: "Mixte",
  conditionsPaiement: "30",
  notes: "",
}

const DELAIS_PAIEMENT = [0, 7, 15, 30, 45, 60]
const libelleDelai = (jours: number | null | undefined) => (jours === 0 ? "Comptant" : `${jours ?? 30} jours`)

/** Lien ouvrable : « www.semences.fr » se tape sans protocole, et rien d'autre que le web ne s'ouvre. */
function lienWeb(adresse: string | null): string | null {
  const texte = adresse?.trim()
  if (!texte) return null
  if (/^https?:\/\//i.test(texte)) return texte
  return /^[a-z][a-z0-9+.-]*:/i.test(texte) ? null : `https://${texte}`
}

/** « 3 dépenses · 1 variété », vide si rien ne cite la fiche. */
function usages(f: Fournisseur): string {
  const { depenses = 0, varietes = 0, aliments = 0 } = f._count ?? {}
  return ([[depenses, "dépense"], [varietes, "variété"], [aliments, "aliment"]] as const)
    .flatMap(([n, mot]) => (n > 0 ? [`${n} ${mot}${n > 1 ? "s" : ""}`] : []))
    .join(" · ")
}

/** Message du serveur, ou premier champ refusé s'il en nomme un. */
function premiereErreur(reponse: { error?: string; details?: { fieldErrors?: Record<string, string[]> } } | null): string | null {
  const champ = Object.values(reponse?.details?.fieldErrors ?? {}).flat()[0]
  return champ ?? reponse?.error ?? null
}

export default function FournisseursPage() {
  const { toast } = useToast()
  const { data: session } = useSession()
  // Le droit de modifier dépend de la fiche : les siennes pour la ferme, celles
  // du catalogue pour l'équipe Gleba (QA cmsqlixl2 : on n'expose pas ce que l'API
  // refusera).
  const isAdmin = session?.user?.role === "ADMIN"
  const peutEcrire = usePeutEcrire()
  const formId = React.useId()
  const [isLoading, setIsLoading] = React.useState(true)
  const [nonCharge, setNonCharge] = React.useState(false)
  const [fournisseurs, setFournisseurs] = React.useState<Fournisseur[]>([])
  const [stats, setStats] = React.useState<FournisseursStats | null>(null)
  const [search, setSearch] = React.useState("")
  const [showInactifs, setShowInactifs] = React.useState(false)
  const [dialogOpen, setDialogOpen] = React.useState(false)
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  const [editingFournisseur, setEditingFournisseur] = React.useState<Fournisseur | null>(null)

  const [formData, setFormData] = React.useState(FORMULAIRE_VIDE)
  const [partage, setPartage] = React.useState(false)
  const [formError, setFormError] = React.useState<string | null>(null)

  const derniereDemande = useDerniereDemande()
  const fetchData = React.useCallback(async () => {
    const actuelle = derniereDemande()
    setIsLoading(true)
    try {
      const params = new URLSearchParams()
      if (search) params.set('search', search)
      if (!showInactifs) params.set('actif', 'true')

      const response = await fetch(`/api/comptabilite/fournisseurs?${params}`)
      exigerReponse(response)
      const result = await response.json()
      if (!actuelle()) return
      setFournisseurs(result.data)
      setStats(result.stats)
      setNonCharge(false)
    } catch {
      if (actuelle()) setNonCharge(true)
    } finally {
      if (actuelle()) setIsLoading(false)
    }
  }, [search, showInactifs, derniereDemande])

  React.useEffect(() => { fetchData() }, [fetchData])

  const resetForm = () => {
    setFormData(FORMULAIRE_VIDE)
    setPartage(false)
    setFormError(null)
    setEditingFournisseur(null)
  }

  const remplir = (fournisseur: Fournisseur) => {
    setFormError(null)
    setPartage(false)
    setFormData({
      nom: fournisseur.nom,
      contact: fournisseur.contact || "",
      email: fournisseur.email || "",
      telephone: fournisseur.telephone || "",
      adresse: fournisseur.adresse || "",
      ville: fournisseur.ville || "",
      codePostal: fournisseur.codePostal || "",
      siteWeb: fournisseur.siteWeb || "",
      siret: fournisseur.siret || "",
      type: typeFournisseurCanonique(fournisseur.type),
      conditionsPaiement: String(fournisseur.conditionsPaiement ?? 30),
      notes: fournisseur.notes || "",
    })
    setDialogOpen(true)
  }

  const openEdit = (fournisseur: Fournisseur) => {
    setEditingFournisseur(fournisseur)
    remplir(fournisseur)
  }

  /** Fiche du catalogue reprise à son compte : le formulaire s'ouvre rempli, rien n'est encore créé. */
  const ajouterAuxMiens = (fournisseur: Fournisseur) => {
    setEditingFournisseur(null)
    remplir(fournisseur)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmitting) return
    setIsSubmitting(true)
    setFormError(null)

    try {
      const body = {
        ...formData,
        conditionsPaiement: parseInt(formData.conditionsPaiement),
        ...(!editingFournisseur && isAdmin && partage ? { partage: true } : {}),
        ...(editingFournisseur ? { id: editingFournisseur.id } : {}),
      }

      const response = await fetch('/api/comptabilite/fournisseurs', {
        method: editingFournisseur ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(avecVersionLigne(body, editingFournisseur)),
      })
      // Fournisseur modifié ailleurs : la saisie reste ouverte, un second envoi l'impose.
      const conflit = await conflitDansDialogue(response, editingFournisseur)
      if (conflit) {
        setEditingFournisseur(conflit.ligne)
        toast({ variant: "destructive", title: TITRE_FICHE_MODIFIEE, description: conflit.message })
        return
      }

      if (response.ok) {
        toast({ title: editingFournisseur ? "Fournisseur modifié" : "Fournisseur créé" })
        setDialogOpen(false)
        resetForm()
        fetchData()
      } else {
        const err = await response.json().catch(() => null)
        setFormError(premiereErreur(err) ?? "La fiche n'a pas pu être enregistrée. Réessayez.")
      }
    } catch {
      setFormError("La fiche n'a pas pu être enregistrée. Vérifiez votre connexion, puis réessayez.")
    } finally {
      setIsSubmitting(false)
    }
  }

  /** Efface la fiche que rien ne cite, désactive les autres : le serveur tranche et le dit. */
  const retirer = async (fournisseur: Fournisseur) => {
    const cite = usages(fournisseur)
    // Une fiche du catalogue peut être citée par des fermes que l'on ne voit pas : le serveur choisit.
    const question = !fournisseur.personnel
      ? `Retirer « ${fournisseur.nom} » du catalogue Gleba, pour toutes les fermes ?`
      : cite
        ? `« ${fournisseur.nom} » ne sera plus proposé. La fiche garde ses liens (${cite}) et peut être réactivée.`
        : `La fiche « ${fournisseur.nom} » n'est citée nulle part : elle sera effacée.`
    const efface = fournisseur.personnel && !cite
    if (!(await confirmDialog(question, {
      title: !fournisseur.personnel ? "Retirer du catalogue ?" : efface ? "Supprimer ce fournisseur ?" : "Désactiver ce fournisseur ?",
      confirmLabel: !fournisseur.personnel ? "Retirer" : efface ? "Supprimer" : "Désactiver",
      variant: efface ? "destructive" : "warning",
    }))) return

    try {
      // La demande porte la version de la fiche nommée par la question.
      const response = await fetch(`/api/comptabilite/fournisseurs?id=${encodeURIComponent(fournisseur.id)}${typeof fournisseur.version === "number" ? `&versionLue=${fournisseur.version}` : ""}`, {
        method: 'DELETE',
      })
      const p = await response.json().catch(() => null)
      if (response.ok) {
        toast({ title: p?.supprime ? "Fournisseur supprimé" : "Fournisseur désactivé" })
        fetchData()
      } else if (response.status === 409 && p?.code === CODE_FICHE_MODIFIEE) {
        // Corrigée sur un autre poste pendant la question : rien n'est retiré, la liste relue montre la fiche du moment.
        toast({ variant: "destructive", title: TITRE_FICHE_MODIFIEE, description: `« ${fournisseur.nom} » a été modifié depuis l’affichage : il n’a pas été retiré. Relisez la fiche, puis recommencez si c’est toujours voulu.` })
        fetchData()
      } else {
        toast({ variant: "destructive", title: "Erreur", description: p?.error || "Ce fournisseur n'a pas pu être retiré. Réessayez." })
      }
    } catch {
      toast({ variant: "destructive", title: "Erreur", description: "Ce fournisseur n'a pas pu être retiré. Vérifiez votre connexion, puis réessayez." })
    }
  }

  const reactiver = async (fournisseur: Fournisseur) => {
    try {
      const response = await fetch('/api/comptabilite/fournisseurs', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: fournisseur.id, actif: true }),
      })
      const p = await response.json().catch(() => null)
      if (!response.ok) throw new Error(p?.error)
      toast({ title: "Fournisseur réactivé" })
      fetchData()
    } catch (error) {
      toast({ variant: "destructive", title: "Erreur", description: (error instanceof Error && error.message) || "Ce fournisseur n'a pas pu être réactivé. Réessayez." })
    }
  }

  const miens = fournisseurs.filter((f) => f.personnel)
  const catalogue = fournisseurs.filter((f) => !f.personnel)
  const nomsMiens = new Set(miens.map((f) => normalizeReferentielKey(f.nom)))
  const delais = [...new Set([...DELAIS_PAIEMENT, Number(formData.conditionsPaiement) || 0])].sort((a, b) => a - b)

  const ligne = (fournisseur: Fournisseur) => {
    const lien = lienWeb(fournisseur.siteWeb)
    const type = LIBELLES_TYPE_FOURNISSEUR[typeFournisseurCanonique(fournisseur.type)]
    const cite = usages(fournisseur)
    const modifiable = peutEcrire && (fournisseur.personnel || isAdmin)
    // Au téléphone, les colonnes masquées se lisent sous le nom.
    const resume = [type, fournisseur.contact, fournisseur.telephone, fournisseur.ville, cite].filter(Boolean).join(" · ")
    return (
      <TableRow key={fournisseur.id} className={!fournisseur.actif ? "text-muted-foreground" : ""}>
        <TableCell className="max-w-0 font-medium md:max-w-none">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="break-words [overflow-wrap:anywhere]">{fournisseur.nom}</span>
            {lien && (
              <a href={lien} target="_blank" rel="noopener noreferrer" aria-label={`Site de ${fournisseur.nom} (nouvel onglet)`} className="text-muted-foreground hover:text-foreground">
                <ExternalLink className="h-4 w-4" />
              </a>
            )}
            {!fournisseur.actif && <Badge variant="outline">Désactivé</Badge>}
          </div>
          <div className="mt-0.5 break-words text-xs font-normal text-muted-foreground [overflow-wrap:anywhere] md:hidden">{resume}</div>
        </TableCell>
        <TableCell className="hidden md:table-cell"><Badge variant="outline">{type}</Badge></TableCell>
        <TableCell className="hidden md:table-cell">
          <div className="text-sm">
            {fournisseur.contact && <div>{fournisseur.contact}</div>}
            {fournisseur.telephone && <div className="whitespace-nowrap text-muted-foreground">{fournisseur.telephone}</div>}
            {fournisseur.email && <div className="text-muted-foreground">{fournisseur.email}</div>}
          </div>
        </TableCell>
        <TableCell className="hidden md:table-cell">{fournisseur.ville || '-'}</TableCell>
        <TableCell className="hidden md:table-cell">{libelleDelai(fournisseur.conditionsPaiement)}</TableCell>
        <TableCell className="hidden text-sm text-muted-foreground md:table-cell lg:whitespace-nowrap">{cite || '-'}</TableCell>
        <TableCell className="w-px whitespace-nowrap text-right">
          <div className="flex justify-end gap-1">
            {!fournisseur.personnel && peutEcrire && !nomsMiens.has(normalizeReferentielKey(fournisseur.nom)) && (
              <Button variant="outline" size="sm" className="min-h-11 sm:min-h-9" aria-label={`Ajouter ${fournisseur.nom} à mes fournisseurs`} onClick={() => ajouterAuxMiens(fournisseur)}>
                <Plus className="h-4 w-4 sm:mr-1" /><span className="hidden sm:inline">Ajouter aux miens</span>
              </Button>
            )}
            {modifiable && (
              <>
                {!fournisseur.actif && (
                  <Button variant="ghost" size="sm" className="min-h-11 min-w-11 sm:min-h-9 sm:min-w-9" aria-label={`Réactiver le fournisseur ${fournisseur.nom}`} title="Réactiver" disabled={!peutEcrire} onClick={() => reactiver(fournisseur)}>
                    <RotateCcw className="h-4 w-4" />
                  </Button>
                )}
                <Button variant="ghost" size="sm" className="min-h-11 min-w-11 sm:min-h-9 sm:min-w-9" aria-label={`Modifier le fournisseur ${fournisseur.nom}`} title="Modifier" onClick={() => openEdit(fournisseur)}>
                  <Edit className="h-4 w-4" />
                </Button>
                {(fournisseur.actif || !cite) && (
                  <Button variant="ghost" size="sm" className="min-h-11 min-w-11 sm:min-h-9 sm:min-w-9" aria-label={`Retirer le fournisseur ${fournisseur.nom}`} title={!fournisseur.personnel ? "Retirer du catalogue" : cite ? "Désactiver" : "Supprimer"} disabled={!peutEcrire} onClick={() => retirer(fournisseur)}>
                    <Trash2 className="h-4 w-4 text-red-500" />
                  </Button>
                )}
              </>
            )}
          </div>
        </TableCell>
      </TableRow>
    )
  }

  const groupe = (titre: string, precision: string, lignes: Fournisseur[], vide: string) => (
    <TableBody>
      <TableRow className="bg-muted/50 hover:bg-muted/50">
        <th scope="rowgroup" colSpan={7} className="px-2 py-2 text-left">
          <span className="text-sm font-semibold text-foreground">{titre}</span>
          <span className="ml-2 text-xs font-normal text-muted-foreground">{precision}</span>
        </th>
      </TableRow>
      {lignes.length > 0 ? lignes.map(ligne) : (
        <TableRow><TableCell colSpan={7} className="py-6 text-center text-muted-foreground">{vide}</TableCell></TableRow>
      )}
    </TableBody>
  )

  return (
    <div className="min-h-screen bg-slate-50 aurora-bg-subtle">
      <div className="fixed inset-0 dot-grid opacity-40 pointer-events-none" aria-hidden="true" />
      <header className="border-b bg-white/80 backdrop-blur-sm sticky top-0 z-50">
        <div className="container mx-auto px-4 py-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-wrap items-center gap-4">
            <Link href="/comptabilite"><Button variant="ghost" size="sm"><ArrowLeft className="h-4 w-4 mr-2" />Comptabilité</Button></Link>
            <div className="flex items-center gap-2">
              <Truck className="h-6 w-6 text-orange-600" />
              <h1 className="text-xl font-bold">Fournisseurs</h1>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Dialog open={dialogOpen} onOpenChange={(open) => { setDialogOpen(open); if (!open) resetForm(); }}>
              <DialogTrigger asChild>
                <Button><Plus className="h-4 w-4 mr-2" />Nouveau fournisseur</Button>
              </DialogTrigger>
              <DialogContent className="max-w-2xl">
                <DialogHeader>
                  <DialogTitle>{editingFournisseur ? "Modifier le fournisseur" : "Nouveau fournisseur"}</DialogTitle>
                </DialogHeader>
                <form onSubmit={handleSubmit} onChange={() => setFormError(null)} className="space-y-4">
                  <div className="grid gap-4 md:grid-cols-2">
                    <div>
                      <Label htmlFor={`${formId}-nom`}>Nom *</Label>
                      <Input
                        id={`${formId}-nom`}
                        value={formData.nom}
                        onChange={(e) => setFormData({ ...formData, nom: e.target.value })}
                        placeholder="Ex : Coopérative du village"
                        maxLength={100}
                        required
                      />
                    </div>
                    <div>
                      <Label htmlFor={`${formId}-type`}>Type</Label>
                      <Select value={formData.type} onValueChange={(v) => setFormData({ ...formData, type: v })}>
                        <SelectTrigger id={`${formId}-type`}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {FOURNISSEUR_TYPES.map((type) => (
                            <SelectItem key={type} value={type}>{LIBELLES_TYPE_FOURNISSEUR[type]}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <div>
                      <Label htmlFor={`${formId}-contact`}>Contact</Label>
                      <Input
                        id={`${formId}-contact`}
                        value={formData.contact}
                        onChange={(e) => setFormData({ ...formData, contact: e.target.value })}
                        placeholder="Nom du contact"
                      />
                    </div>
                    <div>
                      <Label htmlFor={`${formId}-telephone`}>Téléphone</Label>
                      <Input
                        id={`${formId}-telephone`}
                        value={formData.telephone}
                        onChange={(e) => setFormData({ ...formData, telephone: e.target.value })}
                        placeholder="06 12 34 56 78"
                      />
                    </div>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <div>
                      <Label htmlFor={`${formId}-email`}>Email</Label>
                      <Input
                        id={`${formId}-email`}
                        type="email"
                        value={formData.email}
                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                        placeholder="contact@fournisseur.fr"
                      />
                    </div>
                    <div>
                      <Label htmlFor={`${formId}-siteWeb`}>Site web</Label>
                      <Input
                        id={`${formId}-siteWeb`}
                        value={formData.siteWeb}
                        onChange={(e) => setFormData({ ...formData, siteWeb: e.target.value })}
                        placeholder="https://..."
                      />
                    </div>
                  </div>

                  <div>
                    <Label htmlFor={`${formId}-adresse`}>Adresse</Label>
                    <Input
                      id={`${formId}-adresse`}
                      value={formData.adresse}
                      onChange={(e) => setFormData({ ...formData, adresse: e.target.value })}
                      placeholder="Adresse"
                    />
                  </div>

                  <div className="grid gap-4 md:grid-cols-3">
                    <div>
                      <Label htmlFor={`${formId}-codePostal`}>Code postal</Label>
                      <Input
                        id={`${formId}-codePostal`}
                        value={formData.codePostal}
                        onChange={(e) => setFormData({ ...formData, codePostal: e.target.value })}
                        placeholder="31000"
                      />
                    </div>
                    <div>
                      <Label htmlFor={`${formId}-ville`}>Ville</Label>
                      <Input
                        id={`${formId}-ville`}
                        value={formData.ville}
                        onChange={(e) => setFormData({ ...formData, ville: e.target.value })}
                        placeholder="Toulouse"
                      />
                    </div>
                    <div>
                      <Label htmlFor={`${formId}-siret`}>SIRET</Label>
                      <Input
                        id={`${formId}-siret`}
                        value={formData.siret}
                        onChange={(e) => setFormData({ ...formData, siret: e.target.value })}
                        placeholder="123 456 789 00012"
                      />
                    </div>
                  </div>

                  <div>
                    <Label htmlFor={`${formId}-paiement`}>Conditions de paiement</Label>
                    <Select value={formData.conditionsPaiement} onValueChange={(v) => setFormData({ ...formData, conditionsPaiement: v })}>
                      <SelectTrigger id={`${formId}-paiement`} className="w-[200px]"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {delais.map((jours) => <SelectItem key={jours} value={String(jours)}>{libelleDelai(jours)}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <Label htmlFor={`${formId}-notes`}>Notes</Label>
                    <Textarea
                      id={`${formId}-notes`}
                      value={formData.notes}
                      onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                      placeholder="Notes internes..."
                      rows={2}
                    />
                  </div>

                  {isAdmin && !editingFournisseur && (
                    <label className="flex min-h-11 cursor-pointer items-start gap-2 text-sm">
                      <input type="checkbox" checked={partage} onChange={(e) => setPartage(e.target.checked)} className="mt-0.5 rounded" />
                      <span>Fiche du catalogue Gleba, visible de toutes les fermes. Sinon, elle reste à cette ferme.</span>
                    </label>
                  )}

                  {formError && (
                    <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</div>
                  )}

                  <DialogFooter>
                    <DialogClose asChild>
                      <Button type="button" variant="outline">Annuler</Button>
                    </DialogClose>
                    <Button type="submit" disabled={isSubmitting}>{isSubmitting ? "Enregistrement..." : editingFournisseur ? "Modifier" : "Créer"}</Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
            <Button variant="outline" size="sm" aria-label="Actualiser les fournisseurs" onClick={fetchData}><RefreshCw className="h-4 w-4" /></Button>
          </div>
        </div>
      </header>

      <div className="container mx-auto px-4 py-6">
        {/* Stats */}
        {stats && (
          <div className="grid grid-cols-2 gap-3 md:gap-4 max-md:[&>*>*]:px-3 max-md:[&>*>*:first-child]:pt-3 max-md:[&>*>*:last-child]:pb-3 max-md:[&_.text-2xl]:text-xl md:grid-cols-4 mb-6">
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Fournisseurs</CardTitle></CardHeader>
              <CardContent>
                <p className="text-2xl font-bold">{stats.total}</p>
                <p className="text-xs text-muted-foreground">dont {miens.length} à vous</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Semences</CardTitle></CardHeader>
              <CardContent><p className="text-2xl font-bold">{stats.parType?.Semencier || 0}</p></CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Aliments</CardTitle></CardHeader>
              <CardContent><p className="text-2xl font-bold">{stats.parType?.Aliment || 0}</p></CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Matériel</CardTitle></CardHeader>
              <CardContent><p className="text-2xl font-bold">{stats.parType?.Materiel || 0}</p></CardContent>
            </Card>
          </div>
        )}

        {/* Filtres */}
        <Card className="mb-6">
          <CardContent className="pt-4">
            <div className="flex flex-wrap gap-4 items-center">
              <div className="flex-1 min-w-[200px]">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="Rechercher..."
                    aria-label="Rechercher un fournisseur"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="pl-10"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showInactifs}
                  onChange={(e) => setShowInactifs(e.target.checked)}
                  className="rounded"
                />
                <span className="text-sm">Afficher les désactivés</span>
              </label>
            </div>
          </CardContent>
        </Card>

        {/* Liste */}
        <Card>
          <CardContent className="p-0">
            {isLoading ? (
              <div className="p-8 space-y-4">{[...Array(5)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
            ) : nonCharge ? (
              <EchecChargement message="Les fournisseurs n’ont pas pu être chargés." onReessayer={() => void fetchData()} />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Nom</TableHead>
                    <TableHead className="hidden md:table-cell">Type</TableHead>
                    <TableHead className="hidden md:table-cell">Contact</TableHead>
                    <TableHead className="hidden md:table-cell">Ville</TableHead>
                    <TableHead className="hidden md:table-cell">Paiement</TableHead>
                    <TableHead className="hidden md:table-cell">Cité par</TableHead>
                    <TableHead><span className="sr-only">Actions</span></TableHead>
                  </TableRow>
                </TableHeader>
                {groupe("Mes fournisseurs", "visibles de votre ferme seulement", miens, search.trim()
                  ? "Aucun de vos fournisseurs ne correspond à cette recherche"
                  : "Pas encore de fournisseur. Créez une fiche, ou ajoutez-en une depuis le catalogue ci-dessous.")}
                {groupe("Catalogue Gleba", "commun à toutes les fermes", catalogue, search.trim()
                  ? "Rien au catalogue ne correspond à cette recherche"
                  : "Le catalogue est vide")}
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
