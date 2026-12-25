/**
 * Page Paramètres
 */

'use client'

import * as React from 'react'
import { ChampDecimalNombre, ChampNombre } from '@/components/ui/champ-decimal'
import { AbonnementSection } from '@/components/abonnement/AbonnementSection'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Save, Download, Upload, Loader2, ImageIcon, Trash2, Key, Copy, Check, RefreshCw, Bot, CloudSun, Layers, Building2, PawPrint, Bell, Search, ShieldCheck, ChevronRight, Satellite } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { AppHeader } from '@/components/shell/AppHeader'
import { ConteneurPage, PageEntete } from '@/components/shell/PageEntete'
import { StationMeteoConfig } from '@/components/meteo'
import { useToast } from '@/hooks/use-toast'
import { useModules } from '@/hooks/use-modules'
import { MODULES, MODULE_IDS, type ModuleId } from '@/lib/modules'
import { useElevageModes } from '@/hooks/use-elevage-modes'
import { ELEVAGE_MODES, ELEVAGE_MODE_IDS, type ElevageModeId } from '@/lib/elevage-modes'
import { seDeconnecter } from '@/lib/deconnexion'
import { messageErreurReponse } from '@/lib/api-erreur'
import { confirmDialog } from '@/lib/global-dialog'
import { todayLocalISO } from '@/lib/format-utils'
import { useIsDemoAccount } from '@/hooks/use-is-demo'
import { MESSAGES_REFUS_DEMO } from '@/lib/demo'
import { nettoyerReglagesPlan, refusReglagesPlan } from '@/lib/jardin/reglages-plan'
import { DEFAULT_NOTIF_PREFS, parseNotifPrefs, type NotifPrefs } from '@/lib/notifications/prefs'
import {
  BRIEFING_AUTO_PAR_DEFAUT,
  CLE_PREF_BRIEFING_AUTO,
  briefingAutoActive,
} from '@/lib/briefing-prefs'

const RUBRIQUES_PARAMETRES = [
  { id: 'abonnement', titre: 'Abonnement', description: 'Retrouvez votre accès, votre essai et l’offre Complet.', icone: Layers, mots: 'abonnement essai trois mois gratuit vie complet 12 paiement facture formule' },
  { id: 'carnet', titre: 'Mon carnet', description: 'Choisissez les activités et les modes d’élevage que vous utilisez.', icone: Layers, mots: 'modules actifs navigation maraîchage verger comptabilité élevage animaux compagnie équin nac' },
  { id: 'exploitation', titre: 'Exploitation et équipe', description: 'Retrouvez l’identité de votre exploitation et les accès de votre équipe.', icone: Building2, mots: 'identité légale raison sociale siret fiscal coordonnées bancaires factures associés salariés comptable devise unités' },
  { id: 'jardin', titre: 'Plan du jardin', description: 'Réglez les dimensions et l’apparence de votre plan.', icone: ImageIcon, mots: 'planches largeur longueur hauteur grille couleurs image fond satellite drone calibration' },
  { id: 'meteo', titre: 'Météo et capteurs', description: 'Reliez votre station ou vos capteurs aux parcelles de votre exploitation.', icone: CloudSun, mots: 'station personnelle température pluie vent capteurs météo' },
  { id: 'notifications', titre: 'Assistant et notifications', description: 'Choisissez quand Gleba vous accompagne et ce que vous souhaitez recevoir.', icone: Bell, mots: 'ia briefing automatique alertes email courriel push navigateur météo tâches stocks récoltes irrigations itp géolocalisation' },
  { id: 'donnees', titre: 'Sauvegardes et données', description: 'Sauvegardez, exportez ou restaurez les données de votre exploitation.', icone: Download, mots: 'portabilité migration serveur raspberry nas import export json csv zip tableur archive restauration sauvegarde' },
  { id: 'connexions', titre: 'Connexions', description: 'Connectez un assistant externe avec votre jeton personnel.', icone: Key, mots: 'mcp ia api token jeton claude desktop configuration intégrer révoquer régénérer' },
  { id: 'securite', titre: 'Compte et sécurité', description: 'Gérez votre mot de passe et les actions de suppression.', icone: ShieldCheck, mots: 'mot de passe connexion compte supprimer effacer données zone danger confidentialité' },
] as const

type RubriqueParametres = typeof RUBRIQUES_PARAMETRES[number]['id']

function texteRechercheReglages(texte: string) {
  return texte.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('fr-FR')
}

function rubriqueDepuisCible(cible: string | null): RubriqueParametres | null {
  if (!cible) return null
  const id = cible.replace(/^parametres-/, '')
  if (RUBRIQUES_PARAMETRES.some(rubrique => rubrique.id === id)) return id as RubriqueParametres
  if (id.startsWith('notif-') || id === 'briefing-auto' || id === 'assistant') return 'notifications'
  if (id.startsWith('module-') || id.startsWith('elevage-mode-') || id === 'modules') return 'carnet'
  if (id.startsWith('cp-') || id.startsWith('delete-') || ['compte', 'mot-de-passe'].includes(id)) return 'securite'
  if (['sauvegarde', 'sauvegardes', 'export', 'import'].includes(id)) return 'donnees'
  if (['mcp', 'api'].includes(id)) return 'connexions'
  if (id === 'plan') return 'jardin'
  return null
}

function PanneauParametres({ id, active, children }: { id: RubriqueParametres; active: RubriqueParametres; children: React.ReactNode }) {
  const rubrique = RUBRIQUES_PARAMETRES.find(item => item.id === id)!
  return (
    <section id={`parametres-${id}`} data-rubrique={id} hidden={active !== id} aria-labelledby={`titre-reglages-${id}`} className={active === id ? 'space-y-5' : 'hidden space-y-5'}>
      <div>
        <h2 id={`titre-reglages-${id}`} tabIndex={-1} className="font-display text-2xl font-medium text-foret focus:outline-none">{rubrique.titre}</h2>
        <p className="mt-1 text-sm leading-6 text-ardoise">{rubrique.description}</p>
      </div>
      {children}
    </section>
  )
}

// Clé localStorage pour les parametres
const SETTINGS_KEY = 'gleba_settings'
// BUG #10 (QA Camille 2026-05-15) — la clé serveur où on persiste les
// settings du plan jardin via /api/user/preferences (UserPreference).
const SETTINGS_PREF_KEY = 'gardenSettings'

interface GardenSettings {
  // Dimensions du plan
  planWidth: number
  planHeight: number
  gridSize: number
  // Dimensions par défaut des planches
  defaultPlancheLargeur: number
  defaultPlancheLongueur: number
  // Couleurs
  plancheColor: string
  plancheSelectedColor: string
  gridColor: string
  // Image de fond (satellite)
  backgroundImage: string | null
  backgroundOpacity: number
  backgroundScale: number
  backgroundOffsetX: number
  backgroundOffsetY: number
  backgroundRotation: number
}

const defaultSettings: GardenSettings = {
  planWidth: 50,
  planHeight: 30,
  gridSize: 1,
  defaultPlancheLargeur: 0.8,
  defaultPlancheLongueur: 10,
  plancheColor: '#8B5A2B',
  plancheSelectedColor: '#22c55e',
  gridColor: '#e5e7eb',
  backgroundImage: null,
  backgroundOpacity: 0.5,
  backgroundScale: 0.1,
  backgroundOffsetX: 0,
  backgroundOffsetY: 0,
  backgroundRotation: 0,
}

export default function ParametresPage() {
  return <React.Suspense fallback={<p role="status" className="p-6 text-sm text-ardoise">Chargement des paramètres…</p>}><ParametresContent /></React.Suspense>
}

function ParametresContent() {
  const { toast } = useToast()
  const queryParametres = useSearchParams().toString()
  const [rubrique, setRubrique] = React.useState<RubriqueParametres>('carnet')
  const [rechercheReglages, setRechercheReglages] = React.useState('')
  const termesReglages = texteRechercheReglages(rechercheReglages).trim().split(/\s+/).filter(Boolean)
  const rubriquesFiltrees = RUBRIQUES_PARAMETRES.filter(item => {
    const texte = texteRechercheReglages(`${item.titre} ${item.description} ${item.mots}`)
    return termesReglages.every(terme => texte.includes(terme))
  })

  React.useEffect(() => {
    const lireUrl = () => {
      const url = new URL(window.location.href)
      let fragment = ''
      try { fragment = decodeURIComponent(url.hash.slice(1)) } catch { /* fragment invalide ignoré */ }
      const element = fragment ? document.getElementById(fragment) : null
      const depuisElement = element?.closest('[data-rubrique]')?.getAttribute('data-rubrique') ?? null
      const selection = rubriqueDepuisCible(depuisElement) ?? rubriqueDepuisCible(fragment) ?? rubriqueDepuisCible(url.searchParams.get('rubrique') ?? url.searchParams.get('section') ?? url.searchParams.get('tab')) ?? 'carnet'
      setRubrique(selection)
      if (fragment) requestAnimationFrame(() => document.getElementById(fragment)?.scrollIntoView({ block: 'center' }))
    }
    lireUrl()
    window.addEventListener('popstate', lireUrl)
    window.addEventListener('hashchange', lireUrl)
    return () => {
      window.removeEventListener('popstate', lireUrl)
      window.removeEventListener('hashchange', lireUrl)
    }
  }, [queryParametres])

  const choisirRubrique = (id: RubriqueParametres) => {
    setRubrique(id)
    setRechercheReglages('')
    const url = new URL(window.location.href)
    url.searchParams.set('rubrique', id)
    url.hash = ''
    window.history.pushState(null, '', url)
    requestAnimationFrame(() => {
      document.getElementById('contenu-reglages')?.scrollIntoView({ block: 'start' })
      document.getElementById(`titre-reglages-${id}`)?.focus({ preventScroll: true })
    })
  }

  // Compte de démonstration partagé : vider, supprimer et importer y sont
  // refusés par les routes (`src/lib/demo-garde.ts`) ; l'écran le dit d'avance.
  const isDemo = useIsDemoAccount()
  const [settings, setSettings] = React.useState<GardenSettings>(defaultSettings)
  const [saving, setSaving] = React.useState(false)
  // BUG #10 : indicateur de synchronisation serveur. `null` = pas encore
  // tenté, `true` = dernière save serveur OK, `false` = échec serveur
  // (localStorage seul). `lastSyncedAt` = horodatage dernier OK.
  const [serverSynced, setServerSynced] = React.useState<boolean | null>(null)
  const [lastSyncedAt, setLastSyncedAt] = React.useState<Date | null>(null)
  const [exporting, setExporting] = React.useState(false)
  const [importing, setImporting] = React.useState(false)
  const [deleting, setDeleting] = React.useState(false)
  const [deleteDialogOpen, setDeleteDialogOpen] = React.useState(false)
  const deleteTriggerRef = React.useRef<HTMLButtonElement>(null)
  const [deleteConfirmation, setDeleteConfirmation] = React.useState('')
  // Suppression du COMPTE (distincte de la suppression des seules données).
  const [deletingAccount, setDeletingAccount] = React.useState(false)
  const [deleteAccountDialogOpen, setDeleteAccountDialogOpen] = React.useState(false)
  const deleteAccountTriggerRef = React.useRef<HTMLButtonElement>(null)
  const [deleteAccountConfirmation, setDeleteAccountConfirmation] = React.useState('')
  const [deleteAccountPassword, setDeleteAccountPassword] = React.useState('')
  // null = inconnu → on exige le mot de passe par défaut. false = compte créé
  // via Google, sans mot de passe local : la confirmation « SUPPRIMER » suffit.
  const [accountHasPassword, setAccountHasPassword] = React.useState<boolean | null>(null)
  // MCP / API Token
  const [mcpLoading, setMcpLoading] = React.useState(false)
  const [mcpToken, setMcpToken] = React.useState<string | null>(null)
  const [mcpMaskedToken, setMcpMaskedToken] = React.useState<string | null>(null)
  const [mcpHasToken, setMcpHasToken] = React.useState(false)
  const [mcpCopied, setMcpCopied] = React.useState<string | null>(null)
  const fileInputRef = React.useRef<HTMLInputElement>(null)
  const fullFileInputRef = React.useRef<HTMLInputElement>(null)
  const [exportingFull, setExportingFull] = React.useState(false)
  const [importingFull, setImportingFull] = React.useState(false)
  const [avertissementsRestauration, setAvertissementsRestauration] = React.useState<string[]>([])

  // Charger les paramètres au montage.
  // BUG #10 : on essaie d'abord le serveur (`/api/user/preferences`) ; si
  // une préférence `gardenSettings` y est présente, on l'utilise et on
  // synchronise localStorage. Sinon fallback sur localStorage (offline /
  // user qui n'a jamais sauvegardé).
  React.useEffect(() => {
    let cancelled = false
    const hydrate = async () => {
      // 1. fallback immédiat localStorage pour ne pas afficher les defaults
      const stored = localStorage.getItem(SETTINGS_KEY)
      if (stored) {
        try {
          const parsed = JSON.parse(stored)
          setSettings(nettoyerReglagesPlan({ ...defaultSettings, ...parsed }, defaultSettings))
        } catch {
          // ignore
        }
      }
      // 2. tentative serveur
      try {
        const res = await fetch('/api/user/preferences')
        if (!res.ok) return
        const prefs = await res.json()
        const remote = prefs?.[SETTINGS_PREF_KEY]
        if (remote && typeof remote === 'object' && !cancelled) {
          const merged = nettoyerReglagesPlan({ ...defaultSettings, ...remote }, defaultSettings)
          setSettings(merged)
          localStorage.setItem(SETTINGS_KEY, JSON.stringify(merged))
          setServerSynced(true)
          setLastSyncedAt(new Date())
        }
      } catch {
        // offline : on garde localStorage
        if (!cancelled) setServerSynced(false)
      }
    }
    hydrate()
    return () => { cancelled = true }
  }, [])

  // Charger le statut du token MCP
  React.useEffect(() => {
    fetch('/api/user/api-token')
      .then(r => r.json())
      .then(data => {
        setMcpHasToken(data.hasToken)
        setMcpMaskedToken(data.maskedToken || null)
      })
      .catch(() => {})
  }, [])

  const handleGenerateToken = async () => {
    if (mcpHasToken && !(await confirmDialog('Un token existe déjà. Le régénérer va invalider le précédent. Continuer ?'))) return
    setMcpLoading(true)
    try {
      const res = await fetch('/api/user/api-token', { method: 'POST' })
      const data = await res.json().catch(() => null)
      if (res.ok && data?.token) {
        setMcpToken(data.token)
        setMcpHasToken(true)
        setMcpMaskedToken(null)
        toast({ title: 'Token généré', description: 'Copiez-le maintenant, il ne sera plus affiché en clair.' })
      } else {
        // Audit #88 : sans ce cas, un échec serveur (sans token) ne montrait rien.
        toast({ variant: 'destructive', title: 'Erreur', description: data?.error || 'Le token n\'a pas pu être généré' })
      }
    } catch {
      toast({ variant: 'destructive', title: 'Erreur', description: 'Impossible de générer le token' })
    } finally {
      setMcpLoading(false)
    }
  }

  const handleRevokeToken = async () => {
    if (!(await confirmDialog('Révoquer le token ? Les connexions MCP existantes seront coupées.'))) return
    setMcpLoading(true)
    try {
      const res = await fetch('/api/user/api-token', { method: 'DELETE' })
      if (!res.ok) throw new Error(await messageErreurReponse(res))
      setMcpToken(null)
      setMcpMaskedToken(null)
      setMcpHasToken(false)
      toast({ title: 'Token révoqué' })
    } catch {
      toast({ variant: 'destructive', title: 'Erreur', description: 'Impossible de révoquer le token' })
    } finally {
      setMcpLoading(false)
    }
  }

  const handleCopyMcp = (text: string, label: string) => {
    navigator.clipboard.writeText(text).then(() => {
      setMcpCopied(label)
      setTimeout(() => setMcpCopied(null), 2000)
      toast({ title: 'Copié !' })
    })
  }

  /**
   * Config Claude Desktop.
   *
   * Deux défauts corrigés le 2026-08-20, après un utilisateur bloqué une heure.
   *
   * 1. Le nom du paquet était `@gleba/mcp-server`, qui n'existe pas sur npm
   *    (404) : `npx` échouait, aucun outil Gleba n'apparaissait, et le seul
   *    symptôme visible était « ma configuration JSON n'est pas prise en
   *    compte ». Le paquet publié est `gleba-mcp-server` — même nom que le
   *    README, `mcp-server/package.json` et la documentation. Cet écran était
   *    le SEUL endroit faux, donc le seul que suit un utilisateur.
   * 2. Le bloc n'était rendu que tant que le jeton fraîchement généré vivait
   *    en mémoire : revoir la configuration imposait de RÉGÉNÉRER le jeton,
   *    donc d'invalider celui déjà collé dans Claude. La configuration est
   *    désormais toujours lisible ; quand le jeton n'est plus affichable, le
   *    JSON porte un marqueur explicite à remplacer.
   */
  const MCP_TOKEN_PLACEHOLDER = 'glb_collez_ici_votre_token'
  const claudeDesktopConfig = React.useMemo(
    () =>
      JSON.stringify({
        mcpServers: {
          gleba: {
            command: 'npx',
            args: ['-y', 'gleba-mcp-server'],
            env: {
              GLEBA_URL: typeof window !== 'undefined' ? window.location.origin : 'https://gleba.fr',
              GLEBA_TOKEN: mcpToken ?? MCP_TOKEN_PLACEHOLDER,
            },
          },
        },
      }, null, 2),
    [mcpToken]
  )

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value, type } = e.target
    setSettings((prev) => ({
      ...prev,
      [name]: type === 'number' ? parseFloat(value) || 0 : value,
    }))
  }

  const handleSave = async () => {
    // Les attributs min / max des champs ne bloquent rien (le bouton n'est pas
    // dans un formulaire) : refus ici, avant toute écriture (D344).
    const refus = refusReglagesPlan(settings)
    if (refus) {
      toast({ variant: 'destructive', title: 'Réglages non enregistrés', description: refus })
      return
    }
    setSaving(true)
    // BUG #10 : on écrit localStorage SYNCHRONIQUEMENT (UX immédiate) puis
    // on POST au serveur. Si le POST échoue, on prévient l'utilisateur que
    // la valeur n'est que locale (perdue au changement de navigateur).
    let localOk = false
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
      localOk = true
    } catch {
      toast({
        variant: 'destructive',
        title: 'Erreur localStorage',
        description: "Impossible d'écrire dans le stockage local (mode privé ?)",
      })
    }
    try {
      const res = await fetch('/api/user/preferences', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [SETTINGS_PREF_KEY]: settings }),
      })
      if (res.ok) {
        setServerSynced(true)
        setLastSyncedAt(new Date())
        toast({
          title: 'Paramètres enregistrés',
          description: 'Vos préférences ont été sauvegardées sur le serveur.',
        })
      } else {
        setServerSynced(false)
        toast({
          variant: 'destructive',
          title: localOk ? 'Sauvegarde locale seule' : 'Erreur',
          description: `Le serveur a refusé (HTTP ${res.status}). ${localOk ? 'Les préférences restent dans ce navigateur uniquement.' : ''}`,
        })
      }
    } catch (err) {
      setServerSynced(false)
      toast({
        variant: 'destructive',
        title: localOk ? 'Sauvegarde locale seule' : 'Erreur',
        description: localOk
          ? 'Sauvegarde serveur indisponible (offline ?). Préférences locales uniquement.'
          : err instanceof Error ? err.message : 'Erreur réseau',
      })
    } finally {
      setSaving(false)
    }
  }

  const handleReset = async () => {
    if (!(await confirmDialog('Réinitialiser les réglages du plan aux valeurs par défaut ?'))) return
    setSaving(true)
    try {
      // Sur le serveur aussi : effacés ici seulement, les anciens réglages
      // revenaient à la visite suivante.
      const res = await fetch('/api/user/preferences', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [SETTINGS_PREF_KEY]: defaultSettings }),
      })
      if (!res.ok) throw new Error(await messageErreurReponse(res))
      setSettings(defaultSettings)
      localStorage.removeItem(SETTINGS_KEY)
      setServerSynced(true)
      setLastSyncedAt(new Date())
      toast({
        title: 'Paramètres réinitialisés',
        description: 'Les valeurs par défaut ont été restaurées',
      })
    } catch {
      toast({
        variant: 'destructive',
        title: 'Réglages non réinitialisés',
        description: 'L’enregistrement a échoué. Vos réglages n’ont pas changé.',
      })
    } finally {
      setSaving(false)
    }
  }

  // Export des données
  const handleExport = async (format: 'json' | 'csv') => {
    setExporting(true)
    try {
      const response = await fetch(`/api/export?format=${format}`)
      if (!response.ok) {
        const payload = await response.json().catch(() => null)
        throw new Error(payload?.error || 'Erreur export')
      }

      const blob = await response.blob()
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      // Le CSV est une archive ZIP (un fichier par table) depuis le 2026-09-25 :
      // avant, du JSON partait sous un nom en .zip que macOS refusait d'ouvrir.
      a.download = format === 'json'
        ? `gleba_export_${todayLocalISO()}.json`
        : `gleba_export_tableur_${todayLocalISO()}.zip`
      document.body.appendChild(a)
      a.click()
      window.URL.revokeObjectURL(url)
      document.body.removeChild(a)

      toast({
        title: 'Export réussi',
        description: format === 'json'
          ? 'Données du potager exportées en JSON'
          : 'Archive ZIP téléchargée : un fichier CSV par table',
      })
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Erreur',
        description: err instanceof Error && err.message !== 'Erreur export'
          ? err.message
          : "Impossible d'exporter les données",
      })
    } finally {
      setExporting(false)
    }
  }

  // Import des données
  const handleImportClick = () => {
    fileInputRef.current?.click()
  }

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    setImporting(true)
    try {
      const formData = new FormData()
      formData.append('file', file)

      const response = await fetch('/api/import', {
        method: 'POST',
        body: formData,
      })

      if (!response.ok) {
        const error = await response.json()
        throw new Error(error.error || 'Erreur import')
      }

      const result = await response.json()
      toast({
        title: 'Import réussi',
        description: result.message || 'Données importées avec succès',
      })
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Erreur',
        description: err instanceof Error ? err.message : "Impossible d'importer les données",
      })
    } finally {
      setImporting(false)
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
    }
  }

  // Sauvegarde COMPLÈTE du compte (toutes données + référentiels) — migration
  const handleExportFull = async () => {
    setExportingFull(true)
    try {
      const response = await fetch('/api/account/export')
      if (!response.ok) throw new Error((await response.json().catch(() => null))?.error)
      const blob = await response.blob()
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `gleba_sauvegarde_complete_${todayLocalISO()}.json`
      document.body.appendChild(a)
      a.click()
      window.URL.revokeObjectURL(url)
      document.body.removeChild(a)
      // Contenu volontairement omis (brut des capteurs au-delà du seuil) :
      // le fichier ne contient alors pas « toutes » les données, on le dit.
      let avertissement = ''
      try {
        avertissement = decodeURIComponent(response.headers.get('X-Gleba-Avertissements') ?? '')
      } catch {
        avertissement = ''
      }
      toast({
        title: 'Sauvegarde complète téléchargée',
        description: avertissement
          ? `${avertissement} Conservez ce fichier précieusement.`
          : 'Conservez ce fichier précieusement. Il contient vos données de ferme.',
      })
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Sauvegarde non téléchargée',
        description: (err instanceof Error && err.message) || 'Impossible de générer la sauvegarde complète',
      })
    } finally {
      setExportingFull(false)
    }
  }

  const handleFullImportClick = () => {
    fullFileInputRef.current?.click()
  }

  const handleFullFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    const ok = await confirmDialog(
      'Restaurer une sauvegarde complète ?\n\n' +
        'Recommandé sur un compte VIERGE (instance fraîchement installée). ' +
        "Sur un compte déjà rempli, l'import est annulé pour éviter tout conflit — " +
        'aucune donnée existante ne sera modifiée.\n\n' +
        'Après « Supprimer mes données de culture », ce qui a été gardé (parcelles, stocks, réglages…) ' +
        'reprend les valeurs de la sauvegarde.\n\nContinuer ?'
    )
    if (!ok) {
      if (fullFileInputRef.current) fullFileInputRef.current.value = ''
      return
    }

    setImportingFull(true)
    setAvertissementsRestauration([])
    try {
      const formData = new FormData()
      formData.append('file', file)
      const response = await fetch('/api/account/import', {
        method: 'POST',
        body: formData,
      })
      // Page d'erreur du serveur au lieu d'une réponse : la restauration, longue,
      // a pu aboutir quand même.
      const result = await response.json().catch(() => null)
      if (!result) throw new Error('Le serveur n’a pas confirmé la restauration. Rechargez la page et vérifiez vos données avant de recommencer.')
      if (!response.ok) throw new Error(result.error || 'Erreur import')

      const avertissements: string[] = Array.isArray(result.warnings) ? result.warnings : []
      setAvertissementsRestauration(avertissements)
      const aVerifier = avertissements.filter((texte) => texte.startsWith('À vérifier'))
      toast({
        title: 'Restauration réussie',
        description: [
          String(result.message || 'Données restaurées').replace(/\.$/, ''),
          ...aVerifier.map((texte) => texte.replace(/\.$/, '')),
          ...(avertissements.length ? ['Lisez les points à savoir sous le bouton de restauration'] : []),
        ].join('. ') + '.',
      })
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Échec de la restauration',
        description: err instanceof Error ? err.message : 'Impossible de restaurer la sauvegarde',
      })
    } finally {
      setImportingFull(false)
      if (fullFileInputRef.current) fullFileInputRef.current.value = ''
    }
  }

  // Suppression de toutes les données utilisateur
  const handleDeleteAllData = async () => {
    if (deleteConfirmation !== 'SUPPRIMER') {
      toast({
        title: 'Confirmation requise',
        description: 'Tapez SUPPRIMER en majuscules pour confirmer.',
        variant: 'destructive',
      })
      return
    }

    setDeleting(true)
    try {
      const response = await fetch('/api/user/delete-data', {
        method: 'DELETE',
      })

      if (!response.ok) {
        const error = await response.json()
        throw new Error(error.error || 'Erreur suppression')
      }

      const result = await response.json()

      toast({
        title: 'Données supprimées',
        description: result.message,
      })
      setDeleteDialogOpen(false)

      // Recharger la page après 2 secondes
      setTimeout(() => {
        window.location.href = '/'
      }, 2000)
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Erreur',
        description: err instanceof Error ? err.message : 'Impossible de supprimer les données',
      })
    } finally {
      setDeleting(false)
    }
  }

  // Suppression définitive du compte lui-même (exigence Google Play / RGPD).
  // Le mot de passe est revérifié côté serveur quand le compte en a un ; un
  // compte Google sans mot de passe local confirme par la saisie « SUPPRIMER ».
  const handleDeleteAccount = async () => {
    const passwordRequis = accountHasPassword !== false
    if (deleteAccountConfirmation !== 'SUPPRIMER' || (passwordRequis && !deleteAccountPassword)) return

    setDeletingAccount(true)
    try {
      const response = await fetch('/api/account', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(passwordRequis ? { password: deleteAccountPassword } : {}),
      })

      // 404 : une demande partie en même temps, d'un autre onglet ou de l'administration, a abouti.
      if (!response.ok && response.status !== 404) throw new Error(await messageErreurReponse(response))

      setDeleteAccountDialogOpen(false)
      toast({
        title: 'Compte supprimé',
        description: `Vos données ont été effacées.${response.ok ? ' Un email de confirmation vous a été envoyé.' : ''}`,
        duration: 20000,
      })

      // Le compte n'existe plus : on ferme la session côté client pour éviter
      // de naviguer avec un JWT qui ne référence plus aucun utilisateur. Si le
      // réseau tombe ici, l'annonce reste : le compte, lui, est bien supprimé.
      await seDeconnecter({ callbackUrl: '/' }).catch(() => setDeletingAccount(false))
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Erreur',
        // `fetch` n'échoue ainsi que sans réponse : la suppression a pu aboutir.
        description: err instanceof TypeError
          ? 'La réponse n’est pas arrivée. Si vous recevez l’email de confirmation, votre compte est supprimé ; sinon, recommencez.'
          : err instanceof Error ? err.message : 'Impossible de supprimer le compte',
        duration: 20000,
      })
      setDeletingAccount(false)
    } finally {
      setDeleteAccountPassword('')
    }
  }

  return (
    <div className="min-h-screen bg-papier font-ui text-encre">
      <AppHeader />
      <PageEntete id="parametres" />

      <ConteneurPage className="relative py-6">
        <p className="max-w-2xl text-sm leading-6 text-ardoise">Retrouvez vos réglages par rubrique. Vous pouvez passer de l’une à l’autre sans perdre vos saisies en cours.</p>
        <div className="mt-6 grid items-start gap-6 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-8">
          <aside className="min-w-0 rounded-xl border border-lin bg-craie p-4 lg:sticky lg:top-[calc(var(--app-header-h,0px)+1rem)]" aria-label="Navigation des paramètres">
            <Label htmlFor="recherche-reglages" className="text-xs font-medium text-ardoise">Rechercher un réglage</Label>
            <div className="relative mt-2">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-ardoise" aria-hidden />
              <Input id="recherche-reglages" type="search" placeholder="Mot de passe, météo…" value={rechercheReglages} onChange={event => setRechercheReglages(event.target.value)} onKeyDown={event => {
                if (event.key === 'Enter' && rubriquesFiltrees[0]) { event.preventDefault(); choisirRubrique(rubriquesFiltrees[0].id) }
                if (event.key === 'Escape') setRechercheReglages('')
              }} className="min-h-11 bg-papier pl-9" />
            </div>
            <div className="mt-4 lg:hidden">
              <Label htmlFor="rubrique-reglages" className="text-xs font-medium text-ardoise">Rubrique des paramètres</Label>
              <select id="rubrique-reglages" value={rubrique} onChange={event => choisirRubrique(event.target.value as RubriqueParametres)} className="mt-2 min-h-11 w-full rounded-md border border-lin bg-papier px-3 py-2 text-sm text-encre">
                {RUBRIQUES_PARAMETRES.map(item => <option key={item.id} value={item.id}>{item.titre}</option>)}
              </select>
            </div>
            <nav aria-label="Rubriques des paramètres" className={rechercheReglages.trim() ? 'mt-4 space-y-1' : 'mt-4 hidden space-y-1 lg:block'}>
              {rubriquesFiltrees.map(item => {
                const Icone = item.icone
                return <button key={item.id} type="button" aria-current={rubrique === item.id ? 'page' : undefined} aria-controls={`parametres-${item.id}`} onClick={() => choisirRubrique(item.id)} className={`flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sauge ${rubrique === item.id ? 'bg-sauge-doux font-medium text-foret' : 'text-encre hover:bg-papier'}`}><Icone className="h-4 w-4 shrink-0" aria-hidden /><span className="min-w-0 flex-1">{item.titre}</span><ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden /></button>
              })}
              {rubriquesFiltrees.length === 0 && <p role="status" className="py-2 text-sm leading-6 text-ardoise">Aucun réglage trouvé. Essayez « sauvegarde », « équipe » ou « mot de passe ».</p>}
            </nav>
          </aside>
          <div id="contenu-reglages" className="min-w-0 scroll-mt-[calc(var(--app-header-h,0px)+1rem)]">
            <PanneauParametres id="abonnement" active={rubrique}><AbonnementSection /></PanneauParametres>
            <PanneauParametres id="carnet" active={rubrique}>
        {/* Modules actifs */}
        <ModulesSection />

        {/* Modes d'élevage (compagnie / équin / NAC) — affiché si le module Élevage est actif */}
        <ElevageModesSection />
            </PanneauParametres>
            <PanneauParametres id="exploitation" active={rubrique}>
        {/* Identité légale de l'exploitation (PROMPT 14) */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="h-5 w-5 text-slate-600" />
              Identité de l&apos;exploitation
            </CardTitle>
            <CardDescription>
              Raison sociale, SIRET, régime fiscal, coordonnées bancaires. Apparaissent sur factures, devis et exports comptables.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link href="/parametres/exploitation">
              <Button variant="outline">
                <Building2 className="h-4 w-4 mr-2" />
                Configurer l&apos;exploitation
              </Button>
            </Link>
          </CardContent>
        </Card>

        {/* Bug cmp8snsxp (Marc 2026-05-16) — feature request multi-user/
            devise/unités. En attendant l'implémentation complète, on
            communique clairement que la roadmap est prévue, pour ne pas
            laisser le chef d'exploitation deviner. */}
        <Card>
          <CardHeader>
            <CardTitle>Équipe, devise et unités</CardTitle>
            <CardDescription>
              Comptes rattachés à l&apos;exploitation, devise et système d&apos;unités
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
              <div>
                <p className="text-sm font-medium">Comptes de l&apos;exploitation</p>
                <p className="text-xs text-muted-foreground">
                  Invitez un associé, un salarié, un comptable ou un technicien. Deux rôles :
                  saisie ou consultation en lecture seule.
                </p>
              </div>
              <Button variant="outline" asChild>
                <Link href="/parametres/equipe">Gérer l&apos;équipe</Link>
              </Button>
            </div>
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
              <p className="text-sm text-amber-900 font-medium mb-2">
                À venir — feature sur la roadmap
              </p>
              <ul className="text-xs text-amber-800 space-y-1 list-disc pl-4">
                <li>
                  <strong>Devise</strong> : EUR par défaut ; CHF, USD à la
                  demande. Contactez-nous si besoin urgent.
                </li>
                <li>
                  <strong>Unités</strong> : système métrique (kg, m) ; système
                  impérial (lb, ft) à venir pour les utilisateurs hors-Europe.
                </li>
              </ul>
              <p className="text-xs text-amber-700 mt-3">
                Vous pouvez nous signaler vos besoins via le bouton « Feedback »
                en bas à droite ; chaque demande remonte directement à l&apos;équipe.
              </p>
            </div>
          </CardContent>
        </Card>
            </PanneauParametres>
            <PanneauParametres id="jardin" active={rubrique}>
        {/* Paramètres du jardin */}
        <Card>
          <CardHeader>
            <CardTitle>Plan du jardin</CardTitle>
            <CardDescription>
              Configurez les dimensions et l&apos;apparence du plan 2D
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {/* Dimensions du plan */}
            <div>
              <h4 className="text-sm font-medium text-slate-900 mb-3">Dimensions du plan</h4>
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label htmlFor="jardin-planWidth" className="block text-sm text-slate-600 mb-1">Largeur (m)</label>
                  <ChampNombre brut id="jardin-planWidth"
                    name="planWidth"
                    value={settings.planWidth}
                    onChange={handleChange}
                    min="10"
                    max="200"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="jardin-planHeight" className="block text-sm text-slate-600 mb-1">Hauteur (m)</label>
                  <ChampNombre brut id="jardin-planHeight"
                    name="planHeight"
                    value={settings.planHeight}
                    onChange={handleChange}
                    min="10"
                    max="200"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="jardin-gridSize" className="block text-sm text-slate-600 mb-1">Grille (m)</label>
                  <ChampNombre brut id="jardin-gridSize"
                    name="gridSize"
                    value={settings.gridSize}
                    onChange={handleChange}
                    min="0.5"
                    max="5"
                    step="0.5"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
            </div>

            {/* Dimensions par défaut des planches */}
            <div>
              <h4 className="text-sm font-medium text-slate-900 mb-3">
                Dimensions par défaut des planches
              </h4>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor="jardin-defaultPlancheLargeur" className="block text-sm text-slate-600 mb-1">Largeur (m)</label>
                  <ChampDecimalNombre id="jardin-defaultPlancheLargeur"
                    name="defaultPlancheLargeur"
                    value={settings.defaultPlancheLargeur}
                    onNombre={(n) => setSettings((prev) => ({ ...prev, defaultPlancheLargeur: n ?? 0 }))}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="jardin-defaultPlancheLongueur" className="block text-sm text-slate-600 mb-1">Longueur (m)</label>
                  <ChampDecimalNombre id="jardin-defaultPlancheLongueur"
                    name="defaultPlancheLongueur"
                    value={settings.defaultPlancheLongueur}
                    onNombre={(n) => setSettings((prev) => ({ ...prev, defaultPlancheLongueur: n ?? 0 }))}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
            </div>

            {/* Couleurs — 1 colonne sur mobile : le duo pastille + champ hex ne
                tient pas à trois de front sous 640px (l'input texte ne peut pas
                rétrécir sous sa largeur intrinsèque, le bloc débordait). */}
            <div>
              <h4 className="text-sm font-medium text-slate-900 mb-3">Couleurs</h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-sm text-slate-600 mb-1">Planches</label>
                  <div className="flex gap-2">
                    <input
                      type="color"
                      name="plancheColor"
                      value={settings.plancheColor}
                      onChange={handleChange}
                      className="h-10 w-14 rounded border border-slate-300 cursor-pointer"
                    />
                    <input
                      type="text"
                      value={settings.plancheColor}
                      onChange={(e) =>
                        setSettings((prev) => ({ ...prev, plancheColor: e.target.value }))
                      }
                      className="flex-1 min-w-0 rounded-md border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-sm text-slate-600 mb-1">Sélection</label>
                  <div className="flex gap-2">
                    <input
                      type="color"
                      name="plancheSelectedColor"
                      value={settings.plancheSelectedColor}
                      onChange={handleChange}
                      className="h-10 w-14 rounded border border-slate-300 cursor-pointer"
                    />
                    <input
                      type="text"
                      value={settings.plancheSelectedColor}
                      onChange={(e) =>
                        setSettings((prev) => ({ ...prev, plancheSelectedColor: e.target.value }))
                      }
                      className="flex-1 min-w-0 rounded-md border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-sm text-slate-600 mb-1">Grille</label>
                  <div className="flex gap-2">
                    <input
                      type="color"
                      name="gridColor"
                      value={settings.gridColor}
                      onChange={handleChange}
                      className="h-10 w-14 rounded border border-slate-300 cursor-pointer"
                    />
                    <input
                      type="text"
                      value={settings.gridColor}
                      onChange={(e) =>
                        setSettings((prev) => ({ ...prev, gridColor: e.target.value }))
                      }
                      className="flex-1 min-w-0 rounded-md border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Boutons */}
            <div className="flex flex-col gap-2 pt-4 border-t">
              <div className="flex justify-between">
                <Button variant="outline" onClick={handleReset}>
                  Réinitialiser
                </Button>
                <Button onClick={handleSave} disabled={saving}>
                  <Save className="h-4 w-4 mr-2" />
                  {saving ? 'Enregistrement...' : 'Enregistrer'}
                </Button>
              </div>
              {/* BUG #10 : indicateur de synchronisation serveur */}
              {serverSynced === true && lastSyncedAt && (
                <p className="text-xs text-emerald-600 text-right">
                  ✓ Synchronisé sur le serveur ({lastSyncedAt.toLocaleTimeString('fr-FR')})
                </p>
              )}
              {serverSynced === false && (
                <p className="text-xs text-amber-600 text-right">
                  ⚠️ Préférences locales uniquement (perdues si vous changez de navigateur)
                </p>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Image de fond — gérée depuis l'éditeur 2D (persistance serveur) */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ImageIcon className="h-5 w-5" />
              Image de fond (satellite)
            </CardTitle>
            <CardDescription>
              L&apos;image satellite ou photo de drone se gère désormais directement sur le plan du
              jardin (bouton « Fond ») : import, opacité, rotation et calibration de l&apos;échelle en
              2 clics. Elle est enregistrée sur votre compte et synchronisée entre vos appareils.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link href="/jardin">
              <Button variant="outline">
                <ImageIcon className="h-4 w-4 mr-2" />
                Ouvrir le plan du jardin
              </Button>
            </Link>
          </CardContent>
        </Card>
            </PanneauParametres>
            <PanneauParametres id="meteo" active={rubrique}>
                <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CloudSun className="h-5 w-5" />
              Stations météo
            </CardTitle>
            <CardDescription>
              Connectez votre station météo personnelle pour des données ultra-locales sur vos parcelles
            </CardDescription>
          </CardHeader>
          <CardContent>
            <StationMeteoConfig />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Satellite className="h-5 w-5" />
              Capteurs connectés
            </CardTitle>
            <CardDescription>
              Recevez les mesures de vos capteurs LoRaWAN (The Things Network, ChirpStack) ou d&apos;un outil de la ferme,
              puis rattachez-les à vos planches, parcelles, arbres ou lots.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link href="/parametres/capteurs">
              <Button variant="outline"><Satellite className="h-4 w-4 mr-2" />Gérer les capteurs</Button>
            </Link>
          </CardContent>
        </Card>
            </PanneauParametres>
            <PanneauParametres id="notifications" active={rubrique}>
        {/* Assistant IA : ouverture automatique du briefing */}
        <AssistantSection />

        {/* Préférences des emails métier */}
        <NotificationsSection />
            </PanneauParametres>
            <PanneauParametres id="donnees" active={rubrique}>
        {/* Sauvegarde complète & migration */}
        <Card>
          <CardHeader>
            <CardTitle>Sauvegarde & portabilité</CardTitle>
            <CardDescription>
              Emportez toutes vos données où vous voulez. Idéal pour migrer vers votre
              propre serveur (Raspberry Pi, NAS…).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="grid md:grid-cols-2 gap-6">
              {/* Sauvegarde complète */}
              <div className="space-y-3">
                <h4 className="text-sm font-medium text-slate-900">Sauvegarde complète</h4>
                <p className="text-sm text-slate-500">
                  Un seul fichier avec vos données de ferme : potager, verger, élevage,
                  comptabilité, stocks, préférences. La boutique en ligne (produits, commandes)
                  n’en fait pas partie ; le fichier le rappelle s’il y a lieu. Vos données vous
                  appartiennent.
                </p>
                <Button onClick={handleExportFull} disabled={exportingFull}>
                  {exportingFull ? (
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4 mr-2" />
                  )}
                  {exportingFull ? 'Préparation…' : 'Télécharger ma sauvegarde'}
                </Button>
              </div>

              {/* Restauration / migration */}
              <div className="space-y-3">
                <h4 className="text-sm font-medium text-slate-900">Restaurer / migrer</h4>
                <p className="text-sm text-slate-500">
                  Importez une sauvegarde complète sur cette instance. À faire sur un
                  compte <strong>vierge</strong> (ex. votre nouvelle installation), ou
                  après avoir supprimé vos données de culture. Un animal, un client, une
                  facture, une vente ou une dépense, même créée par la vente d&apos;une
                  récolte, empêche la restauration.
                </p>
                <input
                  ref={fullFileInputRef}
                  type="file"
                  accept=".json"
                  onChange={handleFullFileChange}
                  className="hidden"
                />
                {isDemo && (
                  <p className="text-xs text-amber-800" role="note">{MESSAGES_REFUS_DEMO.importer}</p>
                )}
                <Button variant="outline" onClick={handleFullImportClick} disabled={importingFull || isDemo}>
                  {importingFull ? (
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <Upload className="h-4 w-4 mr-2" />
                  )}
                  {importingFull ? 'Restauration…' : 'Restaurer une sauvegarde'}
                </Button>
              </div>
            </div>

            {avertissementsRestauration.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                <p className="font-medium">À savoir sur cette restauration</p>
                <ul className="mt-2 list-disc space-y-1 pl-5 [overflow-wrap:anywhere]">
                  {avertissementsRestauration.map((texte) => <li key={texte}>{texte}</li>)}
                </ul>
              </div>
            )}

            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg">
              <p className="text-sm text-emerald-800">
                <strong>Migrer vers mon propre serveur :</strong> téléchargez votre sauvegarde
                ici, installez Gleba chez vous (voir la documentation d&apos;auto-hébergement),
                créez votre compte sur la nouvelle instance, puis restaurez le fichier. Vous
                récupérez vos données de ferme, sans repartir de zéro. Vos contributions à
                la communauté (avis, signalements, propositions, votes) et vos échanges avec
                l’assistant ne font pas partie de la sauvegarde.
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Export tabulaire (avancé) */}
        <Card>
          <CardHeader>
            <CardTitle>Export tabulaire (avancé)</CardTitle>
            <CardDescription>
              Pour tableur ou analyse. Le CSV est une archive ZIP avec un fichier par table
              (potager, verger, élevage, gestion…). Le JSON et l&apos;import partiel ne couvrent que
              le potager : pour une vraie sauvegarde, utilisez « Sauvegarde complète » ci-dessus.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
              <div className="space-y-3">
                <h4 className="text-sm font-medium text-slate-900">Exporter (partiel)</h4>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" onClick={() => handleExport('json')} disabled={exporting}>
                    {exporting ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Download className="h-4 w-4 mr-2" />}
                    JSON
                  </Button>
                  <Button variant="outline" onClick={() => handleExport('csv')} disabled={exporting}>
                    {exporting ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Download className="h-4 w-4 mr-2" />}
                    CSV (ZIP)
                  </Button>
                </div>
              </div>
              <div className="space-y-3">
                <h4 className="text-sm font-medium text-slate-900">Importer (partiel)</h4>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json"
                  onChange={handleFileChange}
                  className="hidden"
                />
                {isDemo && (
                  <p className="text-xs text-amber-800" role="note">{MESSAGES_REFUS_DEMO.importer}</p>
                )}
                <Button variant="outline" onClick={handleImportClick} disabled={importing || isDemo}>
                  {importing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Upload className="h-4 w-4 mr-2" />}
                  {importing ? 'Import en cours...' : 'Importer JSON'}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
            </PanneauParametres>
            <PanneauParametres id="connexions" active={rubrique}>
        {/* Connexion MCP / IA */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Bot className="h-5 w-5" />
              Connexion MCP / IA
            </CardTitle>
            <CardDescription>
              Pilotez votre ferme en langage naturel depuis Claude Desktop, par un serveur MCP local
              authentifié avec votre jeton personnel. Les connecteurs distants ajoutés par URL
              (Claude sur le web, ChatGPT) ne sont pas pris en charge : ils exigent OAuth, que Gleba
              ne propose pas encore.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {/* Statut du token */}
            <div className="space-y-3">
              <h4 className="text-sm font-medium text-slate-900 flex items-center gap-2">
                <Key className="h-4 w-4" />
                Token API
              </h4>

              {mcpHasToken && !mcpToken && (
                <div className="flex items-center gap-3 p-3 bg-green-50 border border-green-200 rounded-lg">
                  <div className="h-2 w-2 bg-green-500 rounded-full" />
                  <span className="text-sm text-green-700">
                    Token actif : <code className="bg-green-100 px-1 rounded">{mcpMaskedToken}</code>
                  </span>
                </div>
              )}

              {mcpToken && (
                <div className="space-y-2">
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg">
                    <p className="text-xs text-amber-700 font-medium mb-2">
                      Copiez ce token maintenant. Il ne sera plus affiché en clair.
                    </p>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 text-xs bg-white border rounded px-2 py-1.5 font-mono break-all select-all">
                        {mcpToken}
                      </code>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleCopyMcp(mcpToken, 'token')}
                        aria-label={mcpCopied === 'token' ? 'Jeton copié' : 'Copier le jeton'}
                        title="Copier le jeton"
                      >
                        {mcpCopied === 'token' ? <Check aria-hidden="true" className="h-4 w-4 text-green-600" /> : <Copy aria-hidden="true" className="h-4 w-4" />}
                      </Button>
                    </div>
                  </div>
                </div>
              )}

              <div className="flex gap-2">
                <Button
                  variant={mcpHasToken ? 'outline' : 'default'}
                  onClick={handleGenerateToken}
                  disabled={mcpLoading}
                >
                  {mcpLoading ? (
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  ) : mcpHasToken ? (
                    <RefreshCw className="h-4 w-4 mr-2" />
                  ) : (
                    <Key className="h-4 w-4 mr-2" />
                  )}
                  {mcpHasToken ? 'Régénérer' : 'Générer un token'}
                </Button>
                {mcpHasToken && (
                  <Button
                    variant="outline"
                    onClick={handleRevokeToken}
                    disabled={mcpLoading}
                    className="text-red-600 hover:text-red-700"
                  >
                    <Trash2 className="h-4 w-4 mr-2" />
                    Révoquer
                  </Button>
                )}
              </div>
            </div>

            {/* Configuration Claude Desktop */}
            {(mcpToken || mcpHasToken) && (
              <div className="space-y-3 pt-4 border-t">
                <h4 className="text-sm font-medium text-slate-900">
                  Configuration Claude Desktop
                </h4>
                <p className="text-sm text-slate-500">
                  Ajoutez cette configuration dans le fichier <code className="bg-slate-100 px-1 rounded text-xs">claude_desktop_config.json</code> de Claude Desktop :
                </p>
                {!mcpToken && (
                  <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2">
                    Votre jeton n’est plus affichable : remplacez{' '}
                    <code className="bg-amber-100 px-1 rounded">{MCP_TOKEN_PLACEHOLDER}</code> par celui
                    que vous avez copié. Si vous l’avez perdu, régénérez-le ci-dessus — la connexion
                    déjà en place devra alors être mise à jour avec le nouveau jeton.
                  </p>
                )}
                <div className="relative">
                  <pre className="text-xs bg-slate-900 text-green-400 p-4 rounded-lg overflow-x-auto font-mono">
                    {claudeDesktopConfig}
                  </pre>
                  <Button
                    variant="outline"
                    size="sm"
                    className="absolute top-2 right-2 bg-slate-800 text-white hover:bg-slate-700 border-slate-600"
                    onClick={() => handleCopyMcp(claudeDesktopConfig!, 'config')}
                    aria-label={mcpCopied === 'config' ? 'Configuration copiée' : 'Copier la configuration Claude Desktop'}
                    title="Copier la configuration"
                  >
                    {mcpCopied === 'config' ? <Check aria-hidden="true" className="h-4 w-4" /> : <Copy aria-hidden="true" className="h-4 w-4" />}
                  </Button>
                </div>

                <div className="space-y-2 text-sm text-slate-600">
                  <p className="font-medium text-slate-900">Installation :</p>
                  <ol className="list-decimal list-inside space-y-1 text-xs">
                    <li>Ouvrez Claude Desktop &rarr; Settings &rarr; Developer &rarr; Edit Config</li>
                    <li>Collez la configuration ci-dessus</li>
                    <li>Redémarrez Claude Desktop</li>
                    <li>Les outils Gleba apparaissent dans la liste des serveurs MCP</li>
                  </ol>
                  <p className="text-xs text-slate-500">
                    C’est le seul mode de connexion supporté : Gleba s’authentifie par ce jeton, pas
                    par OAuth. Ajouter <code className="bg-slate-100 px-1 rounded">gleba.fr</code> comme
                    connecteur distant par son URL échoue donc à l’inscription, quel que soit le client.
                  </p>
                </div>
              </div>
            )}

            {/* Guide */}
            {!mcpToken && (
              <div className="p-4 bg-blue-50 border border-blue-200 rounded-lg">
                <p className="text-sm text-blue-800">
                  <strong>MCP (Model Context Protocol)</strong> permet à votre assistant IA d&apos;interagir directement
                  avec vos données Gleba. Vous pourrez par exemple dire :
                </p>
                <ul className="mt-2 text-sm text-blue-700 space-y-1">
                  <li>&laquo; Qu&apos;est-ce que je dois faire en maraîchage cette semaine ? &raquo;</li>
                  <li>&laquo; Enregistre 3kg de tomates récoltées sur la planche S4 &raquo;</li>
                  <li>&laquo; Combien d&apos;oeufs mes poules ont pondu ce mois-ci ? &raquo;</li>
                </ul>
              </div>
            )}
          </CardContent>
        </Card>
            </PanneauParametres>
            <PanneauParametres id="securite" active={rubrique}>
        {/* Sécurité du compte */}
        <ChangePasswordSection />

        {/* Zone de danger */}
        <Card className="border-red-200 bg-red-50">
          <CardHeader>
            <CardTitle className="text-red-700">Zone de danger</CardTitle>
            <CardDescription className="text-red-600">
              Actions irréversibles - utilisez avec précaution
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {isDemo && (
                <div className="p-3 bg-white border border-amber-300 rounded-lg" role="note">
                  <p className="text-sm text-amber-900">{MESSAGES_REFUS_DEMO.zoneDanger}</p>
                </div>
              )}
              <div className="flex flex-col items-start justify-between gap-4 sm:flex-row">
                <div className="flex-1">
                  <h4 className="text-sm font-medium text-slate-900 mb-1">
                    Supprimer mes données de culture
                  </h4>
                  {/* D411 — la portée exacte : la boutique restait publiée sans que rien ne le dise. */}
                  <p className="text-sm text-slate-600">
                    Supprime vos cultures, planches, récoltes, arbres, objets du plan et capteurs connectés.
                    Sont conservés : les référentiels (espèces, ITP, etc.), la boutique en ligne
                    et ses produits, l&apos;élevage, la comptabilité et la caisse.
                  </p>
                </div>
                <Button
                  ref={deleteTriggerRef}
                  variant="destructive"
                  onClick={() => {
                    setDeleteConfirmation('')
                    setDeleteDialogOpen(true)
                  }}
                  disabled={deleting || isDemo}
                >
                  {deleting ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Suppression...
                    </>
                  ) : (
                    <>
                      <Trash2 className="h-4 w-4 mr-2" />
                      Supprimer ces données
                    </>
                  )}
                </Button>
              </div>
              <div className="p-3 bg-white border border-red-300 rounded-lg">
                <p className="text-xs text-red-700">
                  ⚠️ Cette action est <strong>irréversible</strong>. Exportez vos données avant si vous souhaitez les conserver.
                </p>
              </div>

              <div className="flex flex-col items-start justify-between gap-4 border-t border-red-200 pt-3 sm:flex-row">
                <div className="flex-1">
                  <h4 className="text-sm font-medium text-slate-900 mb-1">
                    Supprimer mon compte
                  </h4>
                  <p className="text-sm text-slate-600">
                    Supprime définitivement votre compte, vos données et vos fichiers.
                    Les fiches de référentiel que vous avez partagées avec la communauté
                    sont conservées sous le nom « Communauté Gleba ». Une fiche privée qui sert
                    encore à d&apos;autres reste aussi, sans votre nom.{' '}
                    <Link href="/suppression-compte" className="underline underline-offset-2">
                      En savoir plus
                    </Link>
                  </p>
                </div>
                <Button
                  ref={deleteAccountTriggerRef}
                  variant="destructive"
                  onClick={() => {
                    setDeleteAccountConfirmation('')
                    setDeleteAccountPassword('')
                    setDeleteAccountDialogOpen(true)
                    // Compte Google sans mot de passe local ? Le dialogue
                    // s'adapte ; en cas d'échec on garde l'exigence par défaut.
                    fetch('/api/account')
                      .then((res) => (res.ok ? res.json() : null))
                      .then((data) => {
                        if (data && typeof data.hasPassword === 'boolean') {
                          setAccountHasPassword(data.hasPassword)
                        }
                      })
                      .catch(() => {})
                  }}
                  disabled={deletingAccount || isDemo}
                >
                  {deletingAccount ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Suppression...
                    </>
                  ) : (
                    <>
                      <Trash2 className="h-4 w-4 mr-2" />
                      Supprimer mon compte
                    </>
                  )}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
            </PanneauParametres>
          </div>
        </div>
      </ConteneurPage>

      <Dialog open={deleteDialogOpen} onOpenChange={(nextOpen) => {
        if (!deleting) setDeleteDialogOpen(nextOpen)
      }}>
        <DialogContent
          className="max-h-[calc(100dvh-1rem)] overflow-y-auto sm:max-w-[460px]"
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            deleteTriggerRef.current?.focus()
          }}
        >
          <DialogHeader>
            <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-red-100">
              <Trash2 className="h-5 w-5 text-red-700" />
            </div>
            <DialogTitle>Supprimer vos données de culture ?</DialogTitle>
            <DialogDescription>
              Cette action est irréversible. Elle ne touche ni les référentiels, ni la boutique en ligne
              (qui reste publiée avec ses produits), ni l&apos;élevage, ni la comptabilité, ni la caisse.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
            <p className="font-medium">Seront définitivement supprimés :</p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-red-800">
              <li>Cultures, récoltes et irrigations</li>
              <li>Sorties de stock et comptages des récoltes</li>
              <li>Planches et fertilisations</li>
              <li>Analyses de sol, y compris celles sans planche</li>
              <li>Arbres, lots transformés et sorties du verger</li>
              <li>Objets du jardin et notes</li>
              <li>Capteurs connectés et leurs mesures</li>
            </ul>
          </div>
          <div className="space-y-2">
            <Label htmlFor="delete-all-confirmation">Tapez <strong>SUPPRIMER</strong> pour confirmer</Label>
            <Input
              id="delete-all-confirmation"
              autoFocus
              autoComplete="off"
              value={deleteConfirmation}
              onChange={(e) => setDeleteConfirmation(e.target.value)}
              className="h-11"
            />
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => setDeleteDialogOpen(false)} disabled={deleting}>Conserver mes données</Button>
            <Button variant="destructive" onClick={handleDeleteAllData} disabled={deleting || deleteConfirmation !== 'SUPPRIMER'}>
              {deleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Supprimer définitivement
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteAccountDialogOpen} onOpenChange={(nextOpen) => {
        if (!deletingAccount) setDeleteAccountDialogOpen(nextOpen)
      }}>
        <DialogContent
          className="max-h-[calc(100dvh-1rem)] overflow-y-auto sm:max-w-[460px]"
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            deleteAccountTriggerRef.current?.focus()
          }}
        >
          <DialogHeader>
            <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-red-100">
              <Trash2 className="h-5 w-5 text-red-700" />
            </div>
            <DialogTitle>Supprimer définitivement votre compte ?</DialogTitle>
            <DialogDescription>
              Cette action est irréversible et prend effet immédiatement. Vous serez déconnecté.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
            <p className="font-medium">Seront définitivement supprimés :</p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-red-800">
              <li>Votre compte et vos identifiants</li>
              <li>Parcelles, cultures, récoltes et interventions</li>
              <li>Élevage, verger, comptabilité et boutique</li>
              <li>Photos, justificatifs et registres archivés</li>
            </ul>
            <p className="mt-3 text-xs">
              Vos fiches de référentiel partagées avec la communauté sont conservées,
              réattribuées à « Communauté Gleba » et détachées de votre identité. Une fiche
              privée qui sert encore à d&apos;autres reste aussi, sans votre nom. Vos photos
              publiées dans l&apos;encyclopédie restent sur les fiches visibles de tous, avec
              le nom indiqué pour le crédit.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="delete-account-confirmation">Tapez <strong>SUPPRIMER</strong> pour confirmer</Label>
            <Input
              id="delete-account-confirmation"
              autoFocus
              autoComplete="off"
              value={deleteAccountConfirmation}
              onChange={(e) => setDeleteAccountConfirmation(e.target.value)}
              className="h-11"
            />
          </div>
          {accountHasPassword !== false && (
            <div className="space-y-2">
              <Label htmlFor="delete-account-password">Votre mot de passe</Label>
              <Input
                id="delete-account-password"
                type="password"
                autoComplete="current-password"
                value={deleteAccountPassword}
                onChange={(e) => setDeleteAccountPassword(e.target.value)}
                className="h-11"
              />
            </div>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => setDeleteAccountDialogOpen(false)} disabled={deletingAccount}>
              Conserver mon compte
            </Button>
            <Button
              variant="destructive"
              onClick={handleDeleteAccount}
              disabled={
                deletingAccount ||
                deleteAccountConfirmation !== 'SUPPRIMER' ||
                (accountHasPassword !== false && !deleteAccountPassword)
              }
            >
              {deletingAccount && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Supprimer mon compte
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ============================================================
// Section : Modules actifs (personnalisation de la nav)
// ============================================================

function ModulesSection() {
  const { toast } = useToast()
  // BUG #10 — on lit `loading` pour ne PAS afficher les toggles tant que la
  // valeur serveur (`modulesActifs`) n'est pas arrivée : sinon ils restent
  // bloqués sur la valeur par défaut (tous ON) après un reload, désynchro de
  // la préférence réelle renvoyée par GET /api/user/preferences.
  const { modules, save, loading } = useModules()
  const [saving, setSaving] = React.useState(false)

  const toggle = async (id: ModuleId, active: boolean) => {
    // BUG #1 (QA Camille 2026-05-15) : on lit `modules` au moment du clic et
    // on garde la liste passée à `save()` cohérente — le hook fait
    // l'optimistic update immédiatement (le Switch se reflète à l'écran)
    // puis appelle l'API.
    const next = active ? [...modules, id] : modules.filter((m) => m !== id)
    // Empêcher de tout désactiver : au moins un module doit rester
    if (next.length === 0) {
      toast({ title: "Au moins un module doit rester actif", variant: "destructive" })
      return
    }
    setSaving(true)
    try {
      const result = await save(next)
      if (!result.ok) {
        toast({
          variant: "destructive",
          title: "Échec de la sauvegarde des préférences",
          description: result.error || "Le changement a été annulé. Vérifiez votre connexion.",
        })
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Layers className="h-5 w-5 text-emerald-600" />
          Modules actifs
        </CardTitle>
        <CardDescription>
          Choisissez les modules à afficher dans votre navigation. Les modules désactivés restent accessibles par URL directe mais ne s&apos;affichent plus dans la barre de navigation.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? (
          // Tant que la préférence serveur n'est pas chargée, on n'affiche pas
          // l'état des toggles (évite le faux "tout ON" du défaut).
          MODULE_IDS.map((id) => (
            <div
              key={id}
              className="flex items-center justify-between gap-4 p-3 border rounded-lg animate-pulse"
            >
              <div className="flex-1 min-w-0 space-y-2">
                <div className="h-4 w-32 bg-slate-200 rounded" />
                <div className="h-3 w-48 bg-slate-100 rounded" />
              </div>
              <div className="h-5 w-9 bg-slate-200 rounded-full" />
            </div>
          ))
        ) : MODULE_IDS.map((id) => {
          const def = MODULES[id]
          const active = modules.includes(id)
          return (
            <div
              key={id}
              className="flex items-center justify-between gap-4 p-3 border rounded-lg hover:bg-slate-50/50 transition-colors"
            >
              <div className="flex-1 min-w-0">
                <Label htmlFor={`module-${id}`} className="font-medium text-sm cursor-pointer">
                  {def.label}
                </Label>
                <p className="text-xs text-muted-foreground mt-0.5">{def.description}</p>
              </div>
              <Switch
                id={`module-${id}`}
                checked={active}
                disabled={saving}
                onCheckedChange={(checked) => toggle(id, checked)}
                data-testid={`module-toggle-${id}`}
              />
            </div>
          )
        })}
        <p className="text-xs text-muted-foreground italic pt-2">
          💡 Astuce : un changement est visible immédiatement après rechargement de la page.
        </p>
      </CardContent>
    </Card>
  )
}

// ============================================================
// Section : Assistant IA — ouverture automatique
// ============================================================

/**
 * Le briefing quotidien s'ouvrait de lui-même au premier passage de chaque
 * journée et posait sa question sans qu'on la lui demande. Il devient un
 * réglage, éteint par défaut ; l'assistant reste disponible sur sa bulle.
 */
function AssistantSection() {
  const { toast } = useToast()
  const [actif, setActif] = React.useState<boolean | null>(null)
  const [saving, setSaving] = React.useState(false)

  React.useEffect(() => {
    let annule = false
    fetch('/api/user/preferences', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((prefs) => {
        if (!annule) setActif(briefingAutoActive(prefs))
      })
      .catch(() => {
        if (!annule) setActif(BRIEFING_AUTO_PAR_DEFAUT)
      })
    return () => {
      annule = true
    }
  }, [])

  const basculer = async (valeur: boolean) => {
    const precedent = actif
    setActif(valeur)
    setSaving(true)
    try {
      const res = await fetch('/api/user/preferences', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [CLE_PREF_BRIEFING_AUTO]: valeur }),
      })
      if (!res.ok) throw new Error('PUT échoué')
    } catch {
      setActif(precedent)
      toast({
        variant: 'destructive',
        title: 'Réglage non enregistré',
        description: 'Vérifiez votre connexion puis réessayez.',
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Bot className="h-5 w-5 text-emerald-600" />
          Assistant IA
        </CardTitle>
        <CardDescription>
          L&apos;assistant reste accessible à tout moment par sa bulle, en bas de l&apos;écran.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex items-center justify-between gap-4 p-3 border rounded-lg">
          <div className="flex-1 min-w-0">
            <Label htmlFor="briefing-auto" className="font-medium text-sm cursor-pointer">
              Briefing automatique à la première visite du jour
            </Label>
            <p className="text-xs text-muted-foreground mt-0.5">
              Ouvre l&apos;assistant et liste les tâches du jour et les retards de l&apos;exploitation.
            </p>
          </div>
          {actif === null ? (
            <div className="h-5 w-9 bg-slate-200 rounded-full animate-pulse" />
          ) : (
            <Switch
              id="briefing-auto"
              checked={actif}
              disabled={saving}
              onCheckedChange={basculer}
              data-testid="briefing-auto-toggle"
            />
          )}
        </div>
      </CardContent>
    </Card>
  )
}

// ============================================================
// Section : Notifications par email
// ============================================================

const notifPreferenceRows: Array<{
  key: keyof NotifPrefs
  label: string
  description: string
}> = [
  { key: 'meteo', label: 'Alertes météo', description: 'Conditions météo dangereuses à venir.' },
  { key: 'resume', label: 'Résumé quotidien', description: 'Synthèse du jour et des actions à réaliser.' },
  { key: 'stocks', label: 'Stocks bas', description: 'Stocks passés sous leur seuil minimum.' },
  { key: 'itpSemaine', label: 'Tâches ITP de la semaine', description: 'Opérations prévues cette semaine selon vos ITP.' },
  { key: 'recoltes', label: 'Récoltes mûres', description: 'Cultures arrivées à maturité.' },
  { key: 'irrigations', label: 'Irrigations', description: 'Planches en urgence critique d’arrosage (bilan hydrique), au plus une fois par jour.' },
  { key: 'autresUrgentes', label: 'Autres actions urgentes', description: 'Retards et associations incompatibles.' },
]

type PushEtat = 'chargement' | 'actif' | 'inactif' | 'non-supporte' | 'refuse'

function convertirCleVapid(cle: string): ArrayBuffer {
  const padding = '='.repeat((4 - (cle.length % 4)) % 4)
  const base64 = (cle + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const bytes = Uint8Array.from(rawData, (character) => character.charCodeAt(0))
  return bytes.buffer as ArrayBuffer
}

async function obtenirRegistrationPush(): Promise<ServiceWorkerRegistration> {
  const scope = '/notifications-push/'
  const existing = await navigator.serviceWorker.getRegistration(scope)
  return existing || navigator.serviceWorker.register('/sw-notifications.js', { scope })
}

function NotificationsSection() {
  const { toast } = useToast()
  const [prefs, setPrefs] = React.useState<NotifPrefs>({ ...DEFAULT_NOTIF_PREFS })
  const [loading, setLoading] = React.useState(true)
  const [illisibles, setIllisibles] = React.useState(false)
  const [saving, setSaving] = React.useState(false)
  const [pushEtat, setPushEtat] = React.useState<PushEtat>('chargement')
  const [pushLoading, setPushLoading] = React.useState(false)
  // Deux types d'alertes exigent une parcelle géolocalisée ; sans elle la case
  // se coche et rien n'arrive jamais (constaté le 2026-08-26). On le dit ici.
  const [meteoDisponible, setMeteoDisponible] = React.useState<boolean | null>(null)

  React.useEffect(() => {
    const supporte =
      'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
    if (!supporte) {
      setPushEtat('non-supporte')
      return
    }
    if (Notification.permission === 'denied') {
      setPushEtat('refuse')
      return
    }

    let cancelled = false
    obtenirRegistrationPush()
      .then((registration) => registration.pushManager.getSubscription())
      .then((subscription) => {
        if (!cancelled) setPushEtat(subscription ? 'actif' : 'inactif')
      })
      .catch(() => {
        if (!cancelled) setPushEtat('inactif')
      })
    return () => { cancelled = true }
  }, [])

  React.useEffect(() => {
    let cancelled = false
    const hydrate = async () => {
      try {
        const response = await fetch('/api/user/preferences', { cache: 'no-store' })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const data = await response.json()
        if (!cancelled) setPrefs(parseNotifPrefs(data?.notifPrefs))
      } catch {
        // Pas de cases sans les vrais réglages : elles enregistrent la liste
        // entière, et la première cochée aurait éteint toutes les autres.
        if (!cancelled) setIllisibles(true)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    hydrate()
    return () => { cancelled = true }
  }, [])

  React.useEffect(() => {
    let cancelled = false
    fetch('/api/notifications/geolocalisation', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!cancelled && data) setMeteoDisponible(Boolean(data.meteoDisponible))
      })
      .catch(() => {
        // Pré-requis indéterminé : on n'affiche rien plutôt qu'un faux avertissement.
        if (!cancelled) setMeteoDisponible(null)
      })
    return () => { cancelled = true }
  }, [])

  const activerPush = async () => {
    setPushLoading(true)
    try {
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        setPushEtat(permission === 'denied' ? 'refuse' : 'inactif')
        toast({
          variant: 'destructive',
          title: 'Notifications push non autorisées',
          description: 'Autorisez les notifications dans les réglages du navigateur.',
        })
        return
      }

      const keyResponse = await fetch('/api/notifications/push/vapid-public-key', { cache: 'no-store' })
      const keyData = await keyResponse.json().catch(() => null)
      if (!keyResponse.ok || typeof keyData?.publicKey !== 'string') {
        throw new Error(keyData?.error || 'Clé push indisponible')
      }

      const registration = await obtenirRegistrationPush()
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: convertirCleVapid(keyData.publicKey),
      })
      const subscribeResponse = await fetch('/api/notifications/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(subscription),
      })
      if (!subscribeResponse.ok) throw new Error('Enregistrement push refusé par le serveur')

      setPushEtat('actif')
      toast({ title: 'Notifications push activées', description: 'Ce navigateur recevra vos alertes Gleba.' })
    } catch (error) {
      toast({
        variant: 'destructive',
        title: 'Activation impossible',
        description: error instanceof Error ? error.message : 'Impossible d’activer les notifications push.',
      })
    } finally {
      setPushLoading(false)
    }
  }

  const desactiverPush = async () => {
    setPushLoading(true)
    try {
      const registration = await obtenirRegistrationPush()
      const subscription = await registration.pushManager.getSubscription()
      const response = await fetch('/api/notifications/push/subscribe', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: subscription ? JSON.stringify({ endpoint: subscription.endpoint }) : undefined,
      })
      if (!response.ok) throw new Error('Désactivation refusée par le serveur')
      await subscription?.unsubscribe()
      setPushEtat('inactif')
      toast({ title: 'Notifications push désactivées' })
    } catch (error) {
      toast({
        variant: 'destructive',
        title: 'Désactivation impossible',
        description: error instanceof Error ? error.message : 'Impossible de désactiver les notifications push.',
      })
    } finally {
      setPushLoading(false)
    }
  }

  const toggle = async (key: keyof NotifPrefs, active: boolean) => {
    const previous = prefs
    const next = { ...prefs, [key]: active }
    setPrefs(next)
    setSaving(true)
    try {
      const response = await fetch('/api/user/preferences', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notifPrefs: next }),
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      toast({ title: 'Préférences de notifications enregistrées' })
    } catch {
      setPrefs(previous)
      toast({
        variant: 'destructive',
        title: 'Échec de la sauvegarde',
        description: 'Le changement a été annulé. Vérifiez votre connexion.',
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Bell className="h-5 w-5 text-emerald-600" />
          Notifications
        </CardTitle>
        <CardDescription>
          Gleba peut vous prévenir des alertes météo, des tâches à faire et des stocks bas, par email
          et par notification push. <strong>Tout est désactivé au départ</strong> : cochez seulement
          ce que vous voulez recevoir. Vous pouvez revenir ici à tout moment, et chaque email contient
          un lien de désabonnement.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? (
          notifPreferenceRows.map((row) => (
            <div
              key={row.key}
              className="flex items-center justify-between gap-4 p-3 border rounded-lg animate-pulse"
            >
              <div className="flex-1 min-w-0 space-y-2">
                <div className="h-4 w-40 bg-slate-200 rounded" />
                <div className="h-3 w-64 bg-slate-100 rounded" />
              </div>
              <div className="h-5 w-9 bg-slate-200 rounded-full" />
            </div>
          ))
        ) : illisibles ? (
          <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
            Vos réglages n’ont pas pu être lus. Ils n’ont pas changé. Rechargez la page pour les modifier.
          </p>
        ) : notifPreferenceRows.map((row) => (
          <div
            key={row.key}
            className="flex items-center justify-between gap-4 p-3 border rounded-lg hover:bg-slate-50/50 transition-colors"
          >
            <div className="flex-1 min-w-0">
              <Label htmlFor={`notif-${row.key}`} className="font-medium text-sm cursor-pointer">
                {row.label}
              </Label>
              <p className="text-xs text-muted-foreground mt-0.5">{row.description}</p>
            </div>
            <Switch
              id={`notif-${row.key}`}
              checked={prefs[row.key]}
              disabled={saving}
              onCheckedChange={(checked) => toggle(row.key, checked)}
              data-testid={`notif-toggle-${row.key}`}
            />
          </div>
        ))}
        {meteoDisponible === false && (prefs.meteo || prefs.irrigations) && (
          <p
            role="status"
            data-testid="notif-avertissement-geoloc"
            className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-3"
          >
            Les alertes météo et les rappels d&apos;irrigation ont besoin d&apos;une parcelle
            située sur la carte : sans elle, Gleba ne connaît ni la météo de votre lieu, ni
            l&apos;évapotranspiration, ni la pluie qui annule un arrosage. Ces deux cases resteront
            sans effet tant qu&apos;aucune parcelle ne sera placée.{' '}
            <Link href="/jardin/carte" className="underline font-medium">
              Placer ma parcelle
            </Link>
          </p>
        )}
        <div className="border-t pt-4 mt-4 space-y-3">
          <div>
            <h4 className="text-sm font-medium text-slate-900">Notifications push (navigateur)</h4>
            <p className="text-xs text-muted-foreground mt-0.5">
              Recevez les alertes urgentes directement dans ce navigateur.
            </p>
          </div>
          {pushEtat === 'chargement' && <p className="text-sm text-muted-foreground">Vérification du support…</p>}
          {pushEtat === 'non-supporte' && (
            <p className="text-sm text-muted-foreground">Les notifications push ne sont pas supportées par ce navigateur.</p>
          )}
          {pushEtat === 'refuse' && (
            <p className="text-sm text-amber-700">Les notifications sont refusées. Autorisez-les dans les réglages du navigateur.</p>
          )}
          {pushEtat === 'actif' && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-emerald-700">Push activées sur ce navigateur</p>
              <Button variant="outline" onClick={desactiverPush} disabled={pushLoading}>
                {pushLoading ? 'Désactivation…' : 'Désactiver'}
              </Button>
            </div>
          )}
          {pushEtat === 'inactif' && (
            <Button onClick={activerPush} disabled={pushLoading}>
              {pushLoading ? 'Activation…' : 'Activer les notifications push'}
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground italic pt-2">
          Ces réglages s&apos;appliquent aux emails envoyés par Gleba. Les emails transactionnels (mot de passe, vérification) ne sont pas concernés.
        </p>
      </CardContent>
    </Card>
  )
}

// ============================================================
// Section : Modes d'élevage (compagnie / équin / NAC)
// ============================================================

function ElevageModesSection() {
  const { toast } = useToast()
  // On ne propose les modes d'élevage que si le module Élevage est actif.
  const { isActif: moduleActif, loading: modulesLoading } = useModules()
  const { modes, save, loading } = useElevageModes()
  const [saving, setSaving] = React.useState(false)

  // Masqué tant que le module Élevage n'est pas activé (hors sujet sinon).
  if (!modulesLoading && !moduleActif("elevage")) return null

  const toggle = async (id: ElevageModeId, active: boolean) => {
    // Liste vide autorisée : contrairement aux modules, désactiver tous les
    // modes optionnels est un état valide (seule la filière `rente` reste).
    const next = active ? [...modes, id] : modes.filter((m) => m !== id)
    setSaving(true)
    try {
      const result = await save(next)
      if (!result.ok) {
        toast({
          variant: "destructive",
          title: "Échec de la sauvegarde des modes",
          description: result.error || "Le changement a été annulé. Vérifiez votre connexion.",
        })
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <PawPrint className="h-5 w-5 text-amber-600" />
          Modes d&apos;élevage
        </CardTitle>
        <CardDescription>
          Activez des familles d&apos;animaux supplémentaires. Les écrans Élevage s&apos;adaptent :
          les données propres à l&apos;élevage de rente (lait, ponte, abattage, délais d&apos;attente)
          sont masquées pour ces animaux. L&apos;élevage de rente reste toujours actif.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? (
          ELEVAGE_MODE_IDS.map((id) => (
            <div
              key={id}
              className="flex items-center justify-between gap-4 p-3 border rounded-lg animate-pulse"
            >
              <div className="flex-1 min-w-0 space-y-2">
                <div className="h-4 w-32 bg-slate-200 rounded" />
                <div className="h-3 w-48 bg-slate-100 rounded" />
              </div>
              <div className="h-5 w-9 bg-slate-200 rounded-full" />
            </div>
          ))
        ) : ELEVAGE_MODE_IDS.map((id) => {
          const def = ELEVAGE_MODES[id]
          const active = modes.includes(id)
          return (
            <div
              key={id}
              className="flex items-center justify-between gap-4 p-3 border rounded-lg hover:bg-slate-50/50 transition-colors"
            >
              <div className="flex-1 min-w-0">
                <Label htmlFor={`elevage-mode-${id}`} className="font-medium text-sm cursor-pointer">
                  {def.label}
                </Label>
                <p className="text-xs text-muted-foreground mt-0.5">{def.description}</p>
              </div>
              <Switch
                id={`elevage-mode-${id}`}
                checked={active}
                disabled={saving}
                onCheckedChange={(checked) => toggle(id, checked)}
                data-testid={`elevage-mode-toggle-${id}`}
              />
            </div>
          )
        })}
        <p className="text-xs text-muted-foreground italic pt-2">
          💡 Un changement est visible après rechargement de la page Élevage.
        </p>
      </CardContent>
    </Card>
  )
}

// ============================================================
// Section : Changement de mot de passe (self-service)
// ============================================================

function ChangePasswordSection() {
  const { toast } = useToast()
  const isDemo = useIsDemoAccount()
  const [currentPassword, setCurrentPassword] = React.useState("")
  const [newPassword, setNewPassword] = React.useState("")
  const [confirmPassword, setConfirmPassword] = React.useState("")
  const [showCurrent, setShowCurrent] = React.useState(false)
  const [showNew, setShowNew] = React.useState(false)
  const [submitting, setSubmitting] = React.useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (newPassword !== confirmPassword) {
      toast({ variant: "destructive", title: "Confirmation différente du nouveau mot de passe" })
      return
    }
    if (newPassword.length < 12) {
      toast({ variant: "destructive", title: "Au moins 12 caractères requis" })
      return
    }
    setSubmitting(true)
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast({
          variant: "destructive",
          title: data.error || "Erreur lors du changement",
        })
        return
      }
      toast({ title: data.message || "Mot de passe modifié ✓" })
      // MC3 : session non réémise par le serveur, elle est déjà caduque.
      if (data.reconnexion) {
        window.location.href = "/api/session-terminee"
        return
      }
      setCurrentPassword("")
      setNewPassword("")
      setConfirmPassword("")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Key className="h-5 w-5" />
          Sécurité — Mot de passe
        </CardTitle>
        <CardDescription>
          Changez votre mot de passe. Minimum 12 caractères, différent de l&apos;actuel.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {isDemo && (
          <p className="mb-3 max-w-md text-sm text-amber-800" role="note">{MESSAGES_REFUS_DEMO.motDePasse}</p>
        )}
        <form onSubmit={handleSubmit} className="space-y-3 max-w-md">
          <div>
            <Label htmlFor="cp-current">Mot de passe actuel</Label>
            <div className="flex gap-2">
              <Input
                id="cp-current"
                type={showCurrent ? "text" : "password"}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowCurrent((v) => !v)}
              >
                {showCurrent ? "Cacher" : "Voir"}
              </Button>
            </div>
          </div>
          <div>
            <Label htmlFor="cp-new">Nouveau mot de passe</Label>
            <div className="flex gap-2">
              <Input
                id="cp-new"
                type={showNew ? "text" : "password"}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
                minLength={12}
                required
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowNew((v) => !v)}
              >
                {showNew ? "Cacher" : "Voir"}
              </Button>
            </div>
            <p className="text-[11px] text-slate-500 mt-1">
              {newPassword.length}/12 caractères minimum
            </p>
          </div>
          <div>
            <Label htmlFor="cp-confirm">Confirmer le nouveau mot de passe</Label>
            <Input
              id="cp-confirm"
              type={showNew ? "text" : "password"}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
              required
            />
            {confirmPassword && newPassword !== confirmPassword && (
              <p className="text-[11px] text-red-600 mt-1">
                Les mots de passe ne correspondent pas
              </p>
            )}
          </div>
          <Button
            type="submit"
            disabled={
              isDemo ||
              submitting ||
              !currentPassword ||
              !newPassword ||
              newPassword !== confirmPassword ||
              newPassword.length < 12
            }
          >
            {submitting ? "Mise à jour..." : "Changer le mot de passe"}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
