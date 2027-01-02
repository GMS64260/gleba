'use client'
import { formatJourPiece } from "@/lib/facture-regles"
import * as React from 'react'
import Link from 'next/link'
import { FAMILLES_VIREMENT as VIREMENTS } from '@/lib/comptabilite/banque/familles-virement'
import { octetsEnBase64 } from '@/lib/comptabilite/banque/decodage-releve'
import { BOUTON_NOM_LONG, Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SelectNatif } from '@/components/ui/select-natif'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { MODES_REGLEMENT } from '@/lib/validations/reglement'
import { ReglementsDialog } from '@/components/comptabilite/ReglementsDialog'
import { useCandidatsBancaires } from '@/components/comptabilite/use-candidats-bancaires'
import type { TypeCibleReglement } from '@/lib/comptabilite/cle-reglement'
import { CODE_ENVOI_ANNULE, DEJA_ENREGISTRE } from '@/lib/creation-cliente'
import { confirmDialog } from "@/lib/global-dialog"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
interface Compte {
  id: string
  nom: string
  devise: string
  source: string
  solde: number | null
  soldeAu: string | null
}
interface Connexion {
  id: string
  actif: boolean
  modeTest: boolean
  derniereSynchro: string | null
  resteHistorique: boolean
  /** Jeton devenu illisible côté serveur : la connexion doit être refaite. */
  erreur: string | null
}
interface Operation {
  virementId: string | null
  virementRapproche: boolean
  especes: boolean
  reglements: Array<{ id: string; libelle: string; montant: number }>
  id: string
  compteId: string
  date: string
  libelle: string
  reference: string
  montant: number
  brut: number
  frais: number
  famille: string
  statut: string
  aVerifier: boolean
  restePrincipal: number
  resteFrais: number
  motifExclusion: string | null
}
interface Reglement {
  reference?: string | null
  piece?: string | null
  id: string
  montant: number
  date: string
  libelle: string
  sens: string
  devise: string
}
interface Cible {
  type: TypeCibleReglement
  id: number
  libelle: string
  sens: string
  devise: string
  montantTotal: number
  resteAPayer: number
  montantRegle: number
  detaille: boolean
}
interface CandidatVirement {
  id: string
  compteId: string
  compteNom: string
  devise: string
  date: string
  libelle: string
  montant: number
}
interface Donnees {
  compteDemo: boolean
  comptes: Compte[]
  connexions: Connexion[]
  operations: Operation[]
  curseurSuivant: string | null
  peutConnecter: boolean
  configuration: { oauthDisponible: boolean; chiffrementDisponible: boolean }
}
const argent = (n: number, devise = 'EUR') =>
  new Intl.NumberFormat('fr-FR', { style: 'currency', currency: devise }).format(n)
export default function BanquePage() {
  // La session du navigateur ne porte pas le droit d'écrire : la garde ne servait à rien.
  const lectureSeule = !usePeutEcrire()
  const [donnees, setDonnees] = React.useState<Donnees | null>(null),
    [compteId, setCompteId] = React.useState(''),
    [charge, setCharge] = React.useState(false),
    [enCours, setEnCours] = React.useState(false)
  const [erreur, setErreur] = React.useState<string | null>(null),
    [message, setMessage] = React.useState<string | null>(null),
    [avertissement, setAvertissement] = React.useState<string | null>(null)
  const [nomCompte, setNomCompte] = React.useState(''),
    [devise, setDevise] = React.useState('EUR'),
    [cleStripe, setCleStripe] = React.useState(''),
    [dialogStripe, setDialogStripe] = React.useState(false)
  const [operation, setOperation] = React.useState<Operation | null>(null),
    [partie, setPartie] = React.useState<'principal' | 'frais'>('principal')
  const [actualisationCibles, setActualisationCibles] = React.useState(0)
  const [cibles, setCibles] = React.useState<Cible[]>([]),
    [recherche, setRecherche] = React.useState(''),
    [choix, setChoix] = React.useState(''),
    [montant, setMontant] = React.useState(''),
    [mode, setMode] = React.useState(''),
    [remboursement, setRemboursement] = React.useState(false),
    [cleRapprochement, setCleRapprochement] = React.useState(''),
    // Ce que la relecture a changé au mouvement ouvert : dit dans le dialogue, à la place de l'erreur d'envoi.
    [noteRapprochement, setNoteRapprochement] = React.useState<string | null>(null)
  const [virement, setVirement] = React.useState<Operation | null>(null),
    [contrepartie, setContrepartie] = React.useState('')
  const [rechercheVirement, setRechercheVirement] = React.useState('')
  const reglementsCandidats = useCandidatsBancaires<Reglement>(
    operation?.id ?? null,
    'reglements',
    partie,
    recherche,
    actualisationCibles,
  )
  const virementsCandidats = useCandidatsBancaires<CandidatVirement>(
    virement?.id ?? null,
    'virements',
    'principal',
    rechercheVirement,
  )
  const [exclusion, setExclusion] = React.useState<Operation | null>(null),
    [motif, setMotif] = React.useState('')
  // Compte demandé en dernier : une réponse chargée pour un autre compte
  // (rechargement lancé juste avant un changement de sélection) est ignorée.
  const compteVoulu = React.useRef('')
  const choisirCompte = (id: string) => {
    compteVoulu.current = id
    setCompteId(id)
    // Les lignes affichées appartiennent au compte précédent : elles ne restent
    // ni visibles ni actionnables pendant le chargement, et aucun dialogue
    // ouvert sur l'une d'elles ne survit au changement (équipe debug, D111).
    setDonnees((d) => (d ? { ...d, operations: [], curseurSuivant: null } : d))
    setExclusion(null)
    setOperation(null)
    setVirement(null)
  }
  // Le mouvement du dialogue ouvert et le nombre de lignes affichées, pour la relecture qui suit un geste.
  const ouvert = React.useRef<{ id: string | null; affichees: number }>({ id: null, affichees: 0 })
  const charger = React.useCallback(
    async (curseur?: string) => {
      setCharge(true)
      try {
        const lire = (depuis?: string) => fetch(
          '/api/comptabilite/banque?' +
            new URLSearchParams({
              ...(compteId ? { compteId } : {}),
              ...(depuis ? { curseur: depuis } : {}),
            }),
        )
        const r = await lire(curseur)
        let d = await r.json()
        if (compteId !== compteVoulu.current) return
        if (!r.ok) throw new Error(d.error || 'Chargement impossible.')
        // Une relecture ne rend que la première page. Le mouvement du dialogue ouvert venait peut-être
        // de « Afficher la suite » : les pages se relisent jusqu'à lui, sans dépasser ce qui était
        // affiché. Sinon tout refus (montant trop élevé) fermait la fenêtre et perdait la saisie, même
        // quand rien n'avait changé (contre-relecture du 2027-01-01).
        const { id: voulu, affichees } = ouvert.current
        while (!curseur && voulu && d.curseurSuivant && d.operations.length < affichees && !d.operations.some((o: Operation) => o.id === voulu)) {
          const s = await lire(d.curseurSuivant)
          const suite = await s.json()
          if (compteId !== compteVoulu.current) return
          if (!s.ok) break
          d = { ...suite, operations: [...d.operations, ...suite.operations] }
        }
        setDonnees((ancien) =>
          curseur && ancien
            ? { ...d, operations: [...ancien.operations, ...d.operations] }
            : d,
        )
      } catch (e) {
        if (compteId === compteVoulu.current)
          setErreur(e instanceof Error ? e.message : 'Chargement impossible.')
      } finally {
        setCharge(false)
      }
    },
    [compteId],
  )
  React.useEffect(() => {
    void charger()
  }, [charger])
  React.useEffect(() => {
    ouvert.current = { id: operation?.id ?? null, affichees: donnees?.operations.length ?? 0 }
  }, [operation, donnees])
  React.useEffect(() => {
    const url = new URL(window.location.href),
      resultat = url.searchParams.get('connexion')
    if (resultat === 'connecte')
      setMessage('Stripe connecté. La synchronisation peut commencer.')
    if (resultat === 'echec')
      setErreur(
        'La connexion Stripe n’a pas abouti. Relancez-la ou utilisez une clé restreinte.',
      )
    // Même texte que MESSAGE_STRIPE_ACTIF_AILLEURS (module serveur, non importable ici).
    if (resultat === 'deja-active')
      setErreur(
        'Ce compte Stripe est déjà connecté à une autre exploitation Gleba. Déconnectez-le de cette exploitation avant de le relier ici.',
      )
    if (resultat) {
      url.searchParams.delete('connexion')
      window.history.replaceState(null, '', url.pathname + url.search)
    }
  }, [])
  React.useEffect(() => {
    if (!operation) return
    setCibles([])
    setChoix('')
    const controleur = new AbortController()
    const timer = setTimeout(() => {
      fetch('/api/comptabilite/reglements/cibles?' + new URLSearchParams({ q: recherche }), {
        signal: controleur.signal,
      })
        .then(async (r) => {
          const d = await r.json()
          if (!r.ok) throw new Error(d.error || 'Pièces indisponibles.')
          setCibles(d.data)
        })
        .catch((e: unknown) => {
          if (!controleur.signal.aborted)
            setErreur(e instanceof Error ? e.message : 'Pièces indisponibles.')
        })
    }, 200)
    return () => {
      clearTimeout(timer)
      controleur.abort()
    }
  }, [operation, recherche, actualisationCibles])
  const action = async (body: object) => {
    const r = await fetch('/api/comptabilite/banque', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const d = await r.json()
    if (!r.ok) throw Object.assign(new Error(d.error || 'Opération impossible.'), { code: d.code as string | undefined })
    return d
  }
  const executer = async (fn: () => Promise<void>) => {
    setEnCours(true)
    setErreur(null)
    setMessage(null)
    setAvertissement(null)
    try {
      await fn()
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Opération impossible.')
    } finally {
      await charger()
      setEnCours(false)
    }
  }
  const connecterOAuth = () =>
    executer(async () => {
      const r = await fetch('/api/comptabilite/banque/stripe', { method: 'POST' })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'Connexion indisponible.')
      if (new URL(d.url).origin !== 'https://connect.stripe.com')
        throw new Error('Adresse de connexion invalide.')
      window.location.assign(d.url)
    })
  const compte = (id: string) => donnees?.comptes.find((c) => c.id === id)
  // L'import CSV vise un compte de relevés précis : il n'apparaît qu'une fois ce
  // compte choisi dans « Compte », d'où les explications ci-dessous.
  const peutImporter = !lectureSeule && !donnees?.compteDemo
  const comptesReleve = donnees?.comptes.filter((c) => c.source === 'releve') ?? []
  const compteReleveChoisi = compte(compteId)?.source === 'releve'
  const ouvrirRapprochement = (o: Operation, p: 'principal' | 'frais') => {
    setOperation(o)
    setPartie(p)
    setChoix('')
    setMontant(String(p === 'frais' ? o.resteFrais : o.restePrincipal))
    setMode('')
    setRemboursement(false)
    setRecherche('')
    setErreur(null)
    setNoteRapprochement(null)
    setCleRapprochement(crypto.randomUUID())
  }
  // Le dialogue ouvert suit la relecture. La réponse d'un rapprochement perdue, le mouvement relu
  // était soldé mais le dialogue gardait « Solde disponible : 10,25 € », le même montant et le bouton
  // actif sous « Pas de connexion au serveur » (fiche du 2026-12-31). Soldé, il se ferme en disant
  // que le rapprochement est enregistré ; entamé, il montre ce qui reste, et une nouvelle part
  // porte une nouvelle clé (la précédente a servi).
  React.useEffect(() => {
    if (!operation || !donnees) return
    const relue = donnees.operations.find((o) => o.id === operation.id)
    if (relue === operation) return
    if (!relue) {
      // La relecture ne rend que la première page : un mouvement ouvert depuis « Afficher la suite » n'y
      // est plus. Le dialogue gardait alors son ancien solde et son bouton actif (contre-revue du 2026-12-31).
      setOperation(null)
      setAvertissement('La liste vient d’être relue et ce mouvement n’est plus dans les lignes affichées. Retrouvez-le avec « Afficher la suite » pour voir ce qu’il reste à rapprocher avant de recommencer.')
      return
    }
    const reste = (o: Operation) => (partie === 'frais' ? o.resteFrais : o.restePrincipal)
    const avant = reste(operation), apres = reste(relue)
    if (apres === avant && relue.reglements.length === operation.reglements.length) return
    setErreur(null)
    if (apres <= 0) {
      setOperation(null)
      setMessage(partie === 'frais'
        ? 'Rapprochement enregistré : les frais de ce mouvement sont soldés, il ne reste rien à rapprocher sur cette part.'
        : 'Rapprochement enregistré : ce mouvement est soldé, il ne reste rien à rapprocher.')
      return
    }
    setOperation(relue)
    setCleRapprochement(crypto.randomUUID())
    setChoix('')
    setMontant(String(apres))
    setActualisationCibles((n) => n + 1)
    setNoteRapprochement(apres < avant
      ? `Un rapprochement de ${argent(avant - apres, compte(relue.compteId)?.devise)} est déjà enregistré sur ce mouvement. Il reste ${argent(apres, compte(relue.compteId)?.devise)} à rapprocher.`
      : 'Ce mouvement a changé depuis l’ouverture : le solde disponible vient d’être relu.')
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ne suit que la relecture, pas chaque frappe dans le dialogue
  }, [donnees])
  const flux = operation ? (partie === 'frais' ? -operation.frais : operation.brut) : 0
  const selection = cibles.find((c) => choix === c.type + ':' + c.id)
  const candidats = cibles.filter(
    (c) =>
      c.devise === compte(operation?.compteId || '')?.devise &&
      (remboursement
        ? c.sens === 'encaissement'
          ? -1
          : 1
        : c.sens === 'encaissement'
          ? 1
          : -1) === Math.sign(flux),
  )
  const existants =
    reglementsCandidats.lignes.filter(
      (r) =>
        r.devise === compte(operation?.compteId || '')?.devise &&
        Math.sign((r.sens === 'encaissement' ? 1 : -1) * r.montant) === Math.sign(flux) &&
        Math.abs(r.montant) <=
          (partie === 'frais'
            ? (operation?.resteFrais ?? 0)
            : (operation?.restePrincipal ?? 0)),
    ) || []
  const rapprocher = () =>
    executer(async () => {
      if (!operation) return
      const reglementId = choix.startsWith('reg:') ? choix.slice(4) : undefined
      if (reglementId && !existants.some((r) => r.id === reglementId))
        throw new Error('Choisissez un règlement actuellement proposé.')
      if (!reglementId && !selection) throw new Error('Choisissez une pièce ou un règlement.')
      await action({
        action: 'rapprocher',
        rapprochement: {
          operationId: operation.id,
          partie,
          reglementId,
          cible: selection ? { type: selection.type, id: selection.id } : undefined,
          montant: reglementId ? undefined : montant,
          modeReglement: reglementId ? undefined : mode,
          remboursement,
          cleIdempotence: cleRapprochement,
        },
      }).catch((e) => {
        // Un premier envoi sans réponse avait abouti : la fenêtre se ferme sur la liste relue, sa clé est usée.
        if (e.code === DEJA_ENREGISTRE || e.code === CODE_ENVOI_ANNULE) setOperation(null)
        throw e
      })
      setOperation(null)
      setMessage('Rapprochement enregistré, reste à payer actualisé.')
    })
  const defaireReglement = async (o: Operation, r: Operation['reglements'][number]) => {
    if (!(await confirmDialog(
      `« ${r.libelle} » reste réglé, à la même date et du même montant. Seul son lien avec la ligne « ${o.libelle} » du ${formatJourPiece(o.date)} est retiré.`,
      { title: 'Défaire ce rapprochement ?', confirmLabel: 'Défaire le lien' },
    ))) return
    await executer(async () => {
      await action({ action: 'defaire-rapprochement', operationId: o.id, reglementId: r.id })
      setMessage('Lien défait. Le règlement et la ligne bancaire sont de nouveau proposés au rapprochement.')
    })
  }
  const importer = (file?: File) =>
    executer(async () => {
      if (!file || !compteId) throw new Error('Choisissez d’abord le compte du relevé.')
      if (file.size > 1_000_000) throw new Error('Le fichier doit faire moins de 1 Mo.')
      const d = await action({
        action: 'importer',
        compteId,
        fichier: octetsEnBase64(await file.arrayBuffer()),
        nomFichier: file.name,
      })
      setMessage(
        d.importees + ' opérations importées, ' + d.dejaPresentes + ' déjà présentes.'
          + (d.corrigees ? ' ' + d.corrigees + (d.corrigees > 1 ? ' lignes importées' : ' ligne importée') + ' auparavant dans le mauvais sens : ' + (d.corrigees > 1 ? 'elles sont redressées.' : 'elle est redressée.') : ''),
      )
    })
  return (
    <main className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Banque et rapprochement</h1>
          <p className="text-sm text-muted-foreground">
            Reliez les mouvements aux règlements, factures et dépenses.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" asChild>
            <Link href="/comptabilite/transactions">Transactions</Link>
          </Button>
          <Button variant="outline" disabled={charge || enCours} onClick={() => charger()}>
            Actualiser
          </Button>
        </div>
      </header>
      {/* Une fenêtre ouverte montre elle-même son refus. */}
      {erreur && !dialogStripe && !operation && !virement && !exclusion && (
        <p
          role="alert"
          className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800"
        >
          {erreur}
        </p>
      )}
      {message && (
        <p role="status" className="rounded bg-green-50 p-3 text-sm text-green-800">
          {message}
        </p>
      )}
      {avertissement && (
        <p role="status" className="rounded bg-amber-50 p-3 text-sm text-amber-800">
          {avertissement}
        </p>
      )}
      {donnees && (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Comptes suivis</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {!donnees.comptes.length && (
                  <p className="text-sm text-muted-foreground">
                    Ajoutez votre compte de relevés ou connectez Stripe.
                  </p>
                )}
                {donnees.comptes.map((c) => (
                  <div
                    key={c.id}
                    className="flex flex-wrap justify-between gap-2 rounded border p-3"
                  >
                    <div>
                      <p className="font-medium">{c.nom}</p>
                      <p className="text-xs text-muted-foreground">
                        {c.soldeAu
                          ? 'Solde disponible au ' +
                            new Date(c.soldeAu).toLocaleString('fr-FR')
                          : c.source === 'releve'
                            ? 'Relevé CSV : mouvements suivis, solde non importé'
                            : 'Solde bancaire non renseigné'}
                      </p>
                    </div>
                    <p>{c.solde == null ? '—' : argent(c.solde, c.devise)}</p>
                  </div>
                ))}
                {!lectureSeule && (
                  <form
                    className="flex flex-wrap items-end gap-2 border-t pt-3"
                    onSubmit={(e) => {
                      e.preventDefault()
                      void executer(async () => {
                        const d = await action({ action: 'compte', nom: nomCompte, devise })
                        setNomCompte('')
                        // Le nouveau compte est sélectionné pour que son import
                        // CSV soit tout de suite proposé.
                        if (d?.data?.id) choisirCompte(d.data.id)
                        setMessage(
                          'Compte ajouté et sélectionné. Importez son relevé CSV dans « Opérations à rapprocher ».',
                        )
                      })
                    }}
                  >
                    <div className="min-w-40 flex-1">
                      <Label htmlFor="banque-nom">Compte de relevés</Label>
                      <Input
                        id="banque-nom"
                        value={nomCompte}
                        onChange={(e) => setNomCompte(e.target.value)}
                        placeholder="Compte professionnel"
                        maxLength={100}
                        required
                      />
                    </div>
                    <div className="w-24">
                      <Label htmlFor="banque-devise">Devise</Label>
                      <Input
                        id="banque-devise"
                        value={devise}
                        onChange={(e) => setDevise(e.target.value.toUpperCase())}
                        maxLength={3}
                        minLength={3}
                        pattern="[A-Z]{3}"
                        required
                      />
                    </div>
                    <Button disabled={enCours} type="submit">
                      Ajouter
                    </Button>
                  </form>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Stripe</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {donnees.compteDemo && (
                  <p className="text-sm text-muted-foreground">
                    Créez votre compte pour connecter Stripe et importer vos relevés bancaires.
                  </p>
                )}
                <p className="text-sm">
                  Encaissements, frais et virements Stripe actualisés périodiquement. Les
                  autres mouvements de votre banque se suivent par import de relevé.
                </p>
                {donnees.connexions.map((c) => (
                  <div key={c.id} className="space-y-2 rounded border p-3">
                    <p className="font-medium">
                      {c.modeTest ? 'Connexion de test' : 'Connexion réelle'} ·{' '}
                      {c.actif ? 'active' : c.erreur ? 'à reconnecter' : 'désactivée'}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {c.derniereSynchro
                        ? 'Dernière synchronisation : ' +
                          new Date(c.derniereSynchro).toLocaleString('fr-FR')
                        : 'Synchronisation à lancer'}
                    </p>
                    {c.erreur && (
                      <p role="alert" className="text-xs text-red-700">
                        {c.erreur}
                      </p>
                    )}
                    {c.modeTest && (
                      <p className="text-xs text-amber-800">
                        Ces opérations de test ne règlent aucune pièce réelle.
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      {c.actif && !lectureSeule && (
                        <Button
                          disabled={enCours}
                          size="sm"
                          onClick={() =>
                            executer(async () => {
                              const d = await action({
                                action: 'synchroniser',
                                connexionId: c.id,
                              })
                              setMessage(
                                d.importees +
                                  ' opérations ajoutées.' +
                                  (!d.historiqueComplet
                                    ? ' Poursuivez la synchronisation pour charger la suite.'
                                    : ''),
                              )
                            })
                          }
                        >
                          {c.resteHistorique
                            ? 'Poursuivre la synchronisation'
                            : 'Synchroniser'}
                        </Button>
                      )}
                      {c.actif && donnees.peutConnecter && (
                        <Button
                          disabled={enCours}
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            executer(async () => {
                              const d = await action({ action: 'deconnecter', connexionId: c.id })
                              setMessage(d.message || 'Accès Stripe retiré, historique conservé.')
                              // Révocation non confirmée par Stripe : l'accès local est retiré quand même.
                              if (d.avertissement) setAvertissement(d.avertissement)
                            })
                          }
                        >
                          Déconnecter
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
                {donnees.peutConnecter && (
                  <div className="flex flex-wrap gap-2">
                    {donnees.configuration.oauthDisponible && (
                      <Button disabled={enCours} onClick={connecterOAuth}>
                        Connecter mon compte Stripe
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      disabled={!donnees.configuration.chiffrementDisponible || enCours}
                      onClick={() => { setErreur(null); setDialogStripe(true) }}
                    >
                      Connecter avec une clé restreinte
                    </Button>
                  </div>
                )}
                {donnees.peutConnecter && !donnees.configuration.chiffrementDisponible && (
                  <p className="text-sm text-amber-800">
                    Le chiffrement des connexions doit être configuré sur le serveur.
                  </p>
                )}
              </CardContent>
            </Card>
          </div>
          <Card>
            <CardHeader>
              <CardTitle>Opérations à rapprocher</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-52">
                  <Label htmlFor="banque-compte">Compte</Label>
                  <SelectNatif
                    id="banque-compte"
                    value={compteId}
                    onChange={(e) => choisirCompte(e.target.value)}
                  >
                    <option value="">Tous les comptes</option>
                    {donnees.comptes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nom}
                      </option>
                    ))}
                  </SelectNatif>
                </div>
                {peutImporter && compteReleveChoisi && (
                  <div>
                    <Label htmlFor="banque-csv">Importer un relevé CSV</Label>
                    <Input
                      id="banque-csv"
                      type="file"
                      accept=".csv,text/csv"
                      disabled={enCours}
                      onChange={(e) => {
                        const file = e.target.files?.[0]
                        e.target.value = ''
                        if (file) void importer(file)
                      }}
                    />
                    <p className="mt-1 max-w-xs text-xs text-muted-foreground">
                      Le fichier est conservé 30 jours pour vous aider en cas de problème
                      d’import, puis effacé.
                    </p>
                  </div>
                )}
                {peutImporter && !compteReleveChoisi && (
                  <div className="max-w-md space-y-2 text-sm text-muted-foreground">
                    <p>
                      {comptesReleve.length
                        ? 'Pour importer un relevé CSV, choisissez d’abord son compte de relevés dans la liste « Compte ».'
                        : 'Pour importer un relevé CSV, ajoutez d’abord un compte de relevés dans « Comptes suivis ».'}
                    </p>
                    {comptesReleve.length === 1 && (
                      <Button
                        size="sm"
                        variant="outline"
                        className={`${BOUTON_NOM_LONG} min-h-11 md:min-h-9`}
                        disabled={enCours}
                        onClick={() => choisirCompte(comptesReleve[0].id)}
                      >
                        Importer sur « {comptesReleve[0].nom} »
                      </Button>
                    )}
                  </div>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                CSV UTF-8 : Date, Libellé, Montant signé (ou Débit et Crédit, ou Montant et Sens), Référence facultative.
                Sans référence bancaire, vérifiez les lignes identiques entre plusieurs
                relevés.
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left">
                      <th className="p-2">Date et libellé</th>
                      <th className="p-2">Net</th>
                      <th className="p-2">Brut et frais</th>
                      <th className="p-2">Rapprochement</th>
                    </tr>
                  </thead>
                  <tbody>
                    {donnees.operations.map((o) => (
                      <tr key={o.id} className="border-b align-top">
                        <td className="max-w-xs p-2">
                          <p>
                            {formatJourPiece(o.date)} ·{' '}
                            {compte(o.compteId)?.nom}
                          </p>
                          <p className="font-medium">{o.libelle}</p>
                          <p className="break-all text-xs text-muted-foreground">
                            {o.reference}
                          </p>
                        </td>
                        <td className="whitespace-nowrap p-2">
                          {argent(o.montant, compte(o.compteId)?.devise)}
                        </td>
                        <td className="whitespace-nowrap p-2">
                          <p>{argent(o.brut, compte(o.compteId)?.devise)}</p>
                          {o.frais !== 0 && (
                            <p className="text-xs">
                              Frais : {argent(o.frais, compte(o.compteId)?.devise)}
                            </p>
                          )}
                        </td>
                        <td className="p-2">
                          <div className="flex flex-wrap gap-2">
                            {o.virementId && !lectureSeule && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={enCours || charge}
                                onClick={() =>
                                  executer(async () => {
                                    await action({
                                      action: 'annuler-virement',
                                      virementId: o.virementId,
                                    })
                                    setMessage(
                                      'Les deux mouvements sont de nouveau disponibles pour le rapprochement.',
                                    )
                                  })
                                }
                              >
                                Défaire le rapprochement
                              </Button>
                            )}
                            {o.especes && !lectureSeule && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={enCours || charge}
                                onClick={() =>
                                  executer(async () => {
                                    await action({ action: 'especes', operationId: o.id, annuler: true })
                                    setMessage('Ce mouvement est de nouveau disponible pour le rapprochement.')
                                  })
                                }
                              >
                                Ce n’était pas des espèces
                              </Button>
                            )}
                            {o.reglements.length > 0 && (
                              <ul className="w-full space-y-1 text-xs">
                                {o.reglements.map((r) => (
                                  <li key={r.id} className="flex flex-wrap items-center gap-x-2">
                                    <span className="min-w-0 break-words">
                                      {r.libelle} · {argent(r.montant, compte(o.compteId)?.devise)}
                                    </span>
                                    {!lectureSeule && (
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        className="h-auto px-2 py-1 text-xs underline"
                                        disabled={enCours || charge}
                                        aria-label={`Défaire le rapprochement de ${r.libelle}`}
                                        onClick={() => void defaireReglement(o, r)}
                                      >
                                        Défaire le lien
                                      </Button>
                                    )}
                                  </li>
                                ))}
                              </ul>
                            )}
                            {o.aVerifier ? (
                              <>
                                <span className="text-amber-800">
                                  Données modifiées : à vérifier
                                </span>
                                {!lectureSeule && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={enCours || charge}
                                    onClick={() =>
                                      executer(async () => {
                                        await action({
                                          action: 'valider-operation',
                                          operationId: o.id,
                                        })
                                        setMessage('Mouvement vérifié, règlements conservés.')
                                      })
                                    }
                                  >
                                    J’ai vérifié ce mouvement
                                  </Button>
                                )}
                              </>
                            ) : o.statut === 'en_attente' ? (
                              <span>Fonds en attente</span>
                            ) : o.statut === 'ignoree' ? (
                              <>
                                <span>Exclue : {o.motifExclusion}</span>
                                {!lectureSeule && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    disabled={enCours || charge}
                                    onClick={() =>
                                      executer(async () => {
                                        await action({ action: 'retablir', operationId: o.id })
                                      })
                                    }
                                  >
                                    Rétablir
                                  </Button>
                                )}
                              </>
                            ) : (
                              <>
                                {o.restePrincipal === 0 && o.resteFrais === 0 ? (
                                  <span className="text-green-700">
                                    {o.especes ? (o.brut > 0 ? 'Dépôt d’espèces' : 'Retrait d’espèces') : o.virementRapproche ? 'Virement rapproché' : 'Rapprochée'}
                                  </span>
                                ) : (
                                  <>
                                    {o.restePrincipal > 0 &&
                                      !lectureSeule &&
                                      !VIREMENTS.includes(o.famille) && (
                                        <Button
                                          size="sm"
                                          disabled={enCours || charge}
                                          onClick={() => ouvrirRapprochement(o, 'principal')}
                                        >
                                          Rapprocher{' '}
                                          {argent(
                                            o.restePrincipal,
                                            compte(o.compteId)?.devise,
                                          )}
                                        </Button>
                                      )}
                                    {o.resteFrais > 0 && !lectureSeule && (
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        disabled={enCours || charge}
                                        onClick={() => ouvrirRapprochement(o, 'frais')}
                                      >
                                        Rapprocher les frais
                                      </Button>
                                    )}
                                    {o.restePrincipal > 0 &&
                                      !lectureSeule &&
                                      Math.round(o.restePrincipal * 100) ===
                                        Math.abs(Math.round(o.brut * 100)) && (
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          disabled={enCours || charge}
                                          onClick={() => {
                                            setErreur(null)
                                            setVirement(o)
                                            setRechercheVirement('')
                                            setContrepartie('')
                                          }}
                                        >
                                          Virement entre comptes
                                        </Button>
                                      )}
                                    {o.famille === 'releve' &&
                                      compte(o.compteId)?.source === 'releve' &&
                                      !lectureSeule &&
                                      !o.reglements.length &&
                                      o.restePrincipal > 0 && (
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          disabled={enCours || charge}
                                          onClick={() =>
                                            executer(async () => {
                                              await action({ action: 'especes', operationId: o.id })
                                              setMessage('Mouvement noté entre la caisse et la banque, sans recette ni dépense.')
                                            })
                                          }
                                        >
                                          {o.brut > 0 ? 'Dépôt d’espèces' : 'Retrait d’espèces'}
                                        </Button>
                                      )}
                                    {!lectureSeule &&
                                      !o.virementRapproche &&
                                      Math.round(o.restePrincipal * 100) ===
                                        Math.abs(Math.round(o.brut * 100)) &&
                                      Math.round(o.resteFrais * 100) ===
                                        Math.abs(Math.round(o.frais * 100)) && (
                                        <Button
                                          size="sm"
                                          variant="ghost"
                                          disabled={enCours || charge}
                                          onClick={() => {
                                            setErreur(null)
                                            setExclusion(o)
                                            setMotif(
                                              VIREMENTS.includes(o.famille)
                                                ? 'Virement entre comptes'
                                                : '',
                                            )
                                          }}
                                        >
                                          Exclure
                                        </Button>
                                      )}
                                  </>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!donnees.operations.length && !charge && (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  {!peutImporter
                    ? 'Aucune opération.'
                    : compteReleveChoisi
                      ? 'Aucune opération sur ce compte. Importez son relevé CSV avec le champ ci-dessus.'
                      : comptesReleve.length
                        ? 'Aucune opération. Choisissez un compte de relevés pour importer son CSV, ou synchronisez Stripe.'
                        : 'Aucune opération. Ajoutez un compte de relevés pour importer un CSV, ou connectez Stripe.'}
                </p>
              )}
              {donnees.curseurSuivant && (
                <Button
                  variant="outline"
                  disabled={charge}
                  onClick={() => charger(donnees.curseurSuivant!)}
                >
                  Afficher la suite
                </Button>
              )}
            </CardContent>
          </Card>
        </>
      )}
      {charge && <p className="text-sm text-muted-foreground">Chargement…</p>}
      <Dialog
        open={dialogStripe}
        onOpenChange={(ouvert) => {
          setDialogStripe(ouvert)
          if (!ouvert) { setCleStripe(''); setErreur(null) }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Connecter Stripe en lecture</DialogTitle>
            <DialogDescription>
              Créez dans Stripe une clé restreinte autorisant la lecture du compte, du solde et
              des opérations. Cette clé sera chiffrée sur le serveur.
            </DialogDescription>
          </DialogHeader>
          <form onChange={() => setErreur(null)}
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault()
              void executer(async () => {
                await action({ action: 'stripe-cle', cle: cleStripe })
                setCleStripe('')
                setDialogStripe(false)
                setMessage('Stripe connecté. Lancez la synchronisation.')
              })
            }}
          >
            <Label htmlFor="stripe-cle-restreinte">Clé restreinte Stripe</Label>
            <Input
              id="stripe-cle-restreinte"
              type="password"
              autoComplete="off"
              value={cleStripe}
              onChange={(e) => { setErreur(null); setCleStripe(e.target.value) }}
              placeholder="rk_live_…"
              required
            />
            {erreur && <p role="alert" className="text-sm text-red-700">{erreur}</p>}
            <Button disabled={enCours} type="submit">
              Connecter en lecture
            </Button>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(operation)}
        onOpenChange={(v) => {
          if (!v) { setOperation(null); setErreur(null) }
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>
              {partie === 'frais' ? 'Rapprocher les frais' : 'Rapprocher le mouvement'}
            </DialogTitle>
            <DialogDescription>{operation?.libelle}</DialogDescription>
          </DialogHeader>
          {erreur && (
            <p role="alert" className="text-sm text-red-700">
              {erreur}
            </p>
          )}
          {noteRapprochement && (
            <p role="status" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              {noteRapprochement}
            </p>
          )}
          <p className="text-sm">
            Solde disponible :{' '}
            {argent(
              partie === 'frais'
                ? (operation?.resteFrais ?? 0)
                : (operation?.restePrincipal ?? 0),
              compte(operation?.compteId || '')?.devise,
            )}
            .
          </p>
          <Label htmlFor="banque-recherche">Rechercher une pièce</Label>
          <Input
            id="banque-recherche"
            value={recherche}
            onChange={(e) => {
              setRecherche(e.target.value)
              setChoix('')
            }}
            placeholder="N° de pièce, client, fournisseur ou libellé"
          />
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={remboursement}
              onChange={(e) => {
                setRemboursement(e.target.checked)
                setChoix('')
              }}
            />
            Il s’agit d’un remboursement.
          </label>
          {reglementsCandidats.erreur && (
            <p role="alert" className="text-sm text-red-700">
              {reglementsCandidats.erreur}
            </p>
          )}
          <Label htmlFor="banque-piece">Pièce à régler ou règlement existant</Label>
          <SelectNatif
            id="banque-piece"
            value={choix}
            onChange={(e) => setChoix(e.target.value)}
          >
            <option value="">Choisir…</option>
            {existants.length > 0 && (
              <optgroup label="Règlements déjà saisis">
                {existants.map((r) => (
                  <option key={r.id} value={'reg:' + r.id}>
                    {r.piece || r.libelle} · {formatJourPiece(r.date)} ·{' '}
                    {r.reference || r.libelle} · {argent(r.montant, r.devise)}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="Créer un règlement sur une pièce">
              {candidats.map((c) => (
                <option key={c.type + c.id} value={c.type + ':' + c.id}>
                  {/* Payée sans règlement détaillé : son reste nul ne dirait pas quelle pièce c'est. */}
                  {c.libelle} ·{' '}
                  {!c.detaille && c.montantRegle > 0
                    ? `notée payée, ${argent(c.montantTotal, c.devise)}`
                    : `reste ${argent(c.resteAPayer, c.devise)}`}
                </option>
              ))}
            </optgroup>
          </SelectNatif>
          {reglementsCandidats.curseur && (
            <Button
              size="sm"
              variant="outline"
              disabled={reglementsCandidats.charge}
              onClick={reglementsCandidats.suivant}
            >
              Afficher d’autres règlements déjà saisis
            </Button>
          )}

          {!choix.startsWith('reg:') && (
            <>
              <Label htmlFor="banque-montant">Montant à affecter</Label>
              <Input
                id="banque-montant"
                inputMode="decimal"
                value={montant}
                onChange={(e) => { setErreur(null); setMontant(e.target.value) }}
              />
              <Label htmlFor="banque-mode">Mode réellement utilisé</Label>
              <SelectNatif
                id="banque-mode"
                value={mode}
                onChange={(e) => setMode(e.target.value)}
              >
                <option value="">Choisir…</option>
                {/* Les espèces restent en caisse : leur dépôt est un mouvement à part. */}
                {MODES_REGLEMENT.filter((m) => m !== 'À crédit' && m !== 'Espèces').map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </SelectNatif>
              {selection && (
                <ReglementsDialog
                  type={selection.type}
                  id={selection.id}
                  label="Voir les règlements de la pièce"
                  onChange={() => {
                    void charger()
                    setActualisationCibles((n) => n + 1)
                  }}
                />
              )}
            </>
          )}
          <p className="text-xs text-muted-foreground">
            Un mouvement peut solder plusieurs pièces : rapprochez chaque part. Utilisez un
            règlement existant lorsqu’il a déjà été saisi.
          </p>
          <Button
            disabled={
              enCours ||
              !choix ||
              (choix.startsWith('reg:')
                ? !reglementsCandidats.lignes.some((r) => `reg:${r.id}` === choix)
                : !mode || !montant)
            }
            onClick={rapprocher}
          >
            Confirmer le rapprochement
          </Button>
          <Button variant="outline" asChild>
            {/* Le sens vient de l'opération : un débit se saisit en dépense (FB-M9ATGE). */}
            <Link href={`/comptabilite/transactions?tab=saisie&type=${flux < 0 ? 'depense' : 'vente'}`}>
              {flux < 0 ? 'Saisir la dépense' : 'Saisir la recette'}
            </Link>
          </Button>
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(virement)}
        onOpenChange={(v) => {
          if (!v) { setVirement(null); setErreur(null) }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rapprocher un virement entre comptes</DialogTitle>
            <DialogDescription>
              Reliez le débit et le crédit du même virement. Ce transfert de trésorerie ne crée
              aucune vente ni dépense.
            </DialogDescription>
          </DialogHeader>
          {erreur && (
            <p role="alert" className="text-sm text-red-700">
              {erreur}
            </p>
          )}
          <p className="text-sm">
            {virement?.libelle} ·{' '}
            {argent(virement?.brut ?? 0, compte(virement?.compteId || '')?.devise)}
          </p>
          <Label htmlFor="banque-recherche-virement">
            Rechercher un mouvement ou un compte
          </Label>
          <Input
            id="banque-recherche-virement"
            value={rechercheVirement}
            onChange={(e) => {
              setRechercheVirement(e.target.value)
              setContrepartie('')
            }}
          />
          {virementsCandidats.erreur && (
            <p role="alert" className="text-sm text-red-700">
              {virementsCandidats.erreur}
            </p>
          )}
          <Label htmlFor="banque-contrepartie">
            Mouvement correspondant de l’autre compte
          </Label>
          <SelectNatif
            id="banque-contrepartie"
            value={contrepartie}
            onChange={(e) => setContrepartie(e.target.value)}
          >
            <option value="">Choisir…</option>
            {virementsCandidats.lignes
              .filter(
                (c) =>
                  virement &&
                  c.compteId !== virement.compteId &&
                  c.devise === compte(virement.compteId)?.devise &&
                  Math.round(c.montant * 100) === -Math.round(virement.brut * 100),
              )
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.compteNom} · {formatJourPiece(c.date)} · {c.libelle}{' '}
                  · {argent(c.montant, c.devise)}
                </option>
              ))}
          </SelectNatif>
          {virementsCandidats.curseur && (
            <Button
              size="sm"
              variant="outline"
              disabled={virementsCandidats.charge}
              onClick={virementsCandidats.suivant}
            >
              Afficher plus de mouvements
            </Button>
          )}

          <p className="text-xs text-muted-foreground">
            Importez le relevé du compte destinataire si le mouvement n’est pas encore proposé.
          </p>
          <Button
            disabled={
              enCours ||
              !contrepartie ||
              !virementsCandidats.lignes.some((c) => c.id === contrepartie)
            }
            onClick={() =>
              executer(async () => {
                if (!virement) return
                await action({
                  action: 'virement',
                  sortieId: virement.brut < 0 ? virement.id : contrepartie,
                  entreeId: virement.brut > 0 ? virement.id : contrepartie,
                })
                setVirement(null)
                setMessage('Virement rapproché entre les deux comptes.')
              })
            }
          >
            Confirmer le virement
          </Button>
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(exclusion)}
        onOpenChange={(v) => {
          if (!v) { setExclusion(null); setErreur(null) }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Exclure du rapprochement commercial</DialogTitle>
            <DialogDescription>
              Le mouvement reste dans l’historique bancaire. Indiquez pourquoi il ne règle pas
              une facture ou une dépense.
            </DialogDescription>
          </DialogHeader>
          <Label htmlFor="banque-motif">Motif</Label>
          <Input
            id="banque-motif"
            value={motif}
            onChange={(e) => { setErreur(null); setMotif(e.target.value) }}
            maxLength={500}
          />
          {erreur && <p role="alert" className="text-sm text-red-700">{erreur}</p>}
          <Button
            disabled={enCours || charge || motif.trim().length < 3}
            onClick={() =>
              executer(async () => {
                if (exclusion)
                  await action({ action: 'exclure', operationId: exclusion.id, motif })
                setExclusion(null)
              })
            }
          >
            Confirmer l’exclusion
          </Button>
        </DialogContent>
      </Dialog>
    </main>
  )
}
