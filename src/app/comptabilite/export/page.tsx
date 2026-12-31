/**
 * Page d'export comptable : FEC (Fichier des Écritures Comptables).
 */

'use client'

import { tvaALEncaissement } from '@/lib/comptabilite/tva-encaissement'
import * as React from 'react'
import Link from 'next/link'
import { ArrowLeft, Download, FileText, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { useToast } from '@/hooks/use-toast'
import { formatNombre } from '@/lib/format-utils'
import { lireListesDeChoix, useListesDeChoix } from '@/hooks/use-listes-de-choix'
import { ListesNonLues } from '@/components/ui/listes-non-lues'
import { AVERTISSEMENT_FEC_A_VALIDER, AVERTISSEMENT_FEC_SANS_A_NOUVEAUX, AVERTISSEMENT_FEC_TVA_ENCAISSEMENT, formatMontantFec } from '@/lib/comptabilite/fec-affichage'

interface ValidationFec {
  exercice: number
  /** Faux quand l'exercice d'avant est clos : ses soldes ouvrent le fichier. */
  sansANouveaux?: boolean
  nbEcritures: number
  nbLignes: number
  validation: {
    equilibre: boolean
    ecart: number
    totalDebit: number
    totalCredit: number
    erreursParEcriture: Array<{ ecriture: string; piece: string; debit: number; credit: number; ecart: number }>
  }
  ventilation: {
    ventes: number
    depenses: number
    factures: number
  }
}

export default function ExportPage() {
  const { toast } = useToast()
  const annees = Array.from({ length: 5 }, (_, i) => new Date().getFullYear() - i)
  const [exercice, setExercice] = React.useState<number>(annees[0])
  const [check, setCheck] = React.useState<ValidationFec | null>(null)
  const [loading, setLoading] = React.useState(false)
  const transfert = React.useRef<AbortController | null>(null)
  React.useEffect(() => () => transfert.current?.abort(), [])
  const [telechargement, setTelechargement] = React.useState(false)
  const [erreurExport, setErreurExport] = React.useState<string | null>(null)
  const [exploitationOk, setExploitationOk] = React.useState<boolean | null>(null)
  const [tvaEncaissement, setTvaEncaissement] = React.useState(false)

  const lectures = useListesDeChoix(React.useCallback(() => lireListesDeChoix({
    "les réglages de la ferme": {
      url: '/api/exploitation',
      recevoir: (json) => {
        const { data } = json as { data: { regimeTva?: string | null; optionTvaDebits?: boolean | null } | null }
        setExploitationOk(!!data)
        setTvaEncaissement(tvaALEncaissement(data?.regimeTva, data?.optionTvaDebits))
      },
    },
  }), []))

  const lancerCheck = async () => {
    setLoading(true)
    setCheck(null)
    // Le refus d'un téléchargement précédent ne reste pas sous une nouvelle vérification.
    setErreurExport(null)
    try {
      const res = await fetch(`/api/comptabilite/export/fec?exercice=${exercice}&check=1`)
      const json = await res.json()
      if (!res.ok) {
        toast({ variant: 'destructive', title: 'Erreur', description: json.error || 'Échec' })
      } else {
        setCheck(json)
      }
    } catch (err) {
      toast({ variant: 'destructive', title: 'Erreur réseau', description: String(err) })
    } finally {
      setLoading(false)
    }
  }

  // Dans WebKit, ouvrir une fenêtre peut afficher le texte brut même si
  // le serveur demande un téléchargement. Garder la page pour les refus
  // (SIREN, déséquilibre…) et ne proposer que le fichier de cet exercice.
  const telecharger = async () => {
    if (transfert.current || loading || !exploitationOk) return
    const controle = new AbortController()
    transfert.current = controle
    // Le délai couvre le calcul du serveur et le transfert : trente secondes coupaient une grosse ferme.
    let horsDelai = false
    const delai = window.setTimeout(() => { horsDelai = true; controle.abort() }, 120_000)
    setTelechargement(true)
    setErreurExport(null)
    try {
      const res = await fetch(`/api/comptabilite/export/fec?exercice=${exercice}`, { cache: 'no-store', signal: controle.signal })
      if (res.status === 401) {
        setErreurExport('Votre session a expiré. Reconnectez-vous, puis relancez le téléchargement du FEC.')
        return
      }
      if (!res.ok) {
        const refus = await res.json().catch(() => null)
        const message = [refus?.error, refus?.details].filter(v => typeof v === 'string').join(' — ')
        setErreurExport(message || 'Export FEC impossible. Réessayez dans quelques instants.')
        return
      }
      const nom = res.headers.get('content-disposition')?.match(/filename="(\d{9}FEC\d{8}\.txt)"/i)?.[1]
      if (!nom?.endsWith(`FEC${exercice}1231.txt`) || res.headers.get('content-type')?.split(';')[0] !== 'text/plain') {
        setErreurExport('Le fichier reçu ne correspond pas au FEC demandé. Vérifiez votre connexion à Gleba.')
        return
      }
      const fichier = await res.blob()
      if (controle.signal.aborted) {
        setErreurExport('Téléchargement interrompu. Relancez le téléchargement du FEC.')
        return
      }
      if (!fichier.size) {
        setErreurExport('Le fichier FEC reçu est vide. Relancez le téléchargement.')
        return
      }
      const lien = document.createElement('a')
      lien.download = nom
      lien.href = URL.createObjectURL(fichier)
      document.body.appendChild(lien)
      try {
        lien.click()
      } finally {
        lien.remove()
        // Laisser au navigateur le temps de prendre en charge le téléchargement.
        window.setTimeout(() => URL.revokeObjectURL(lien.href), 30_000)
      }
    } catch {
      setErreurExport(horsDelai
        ? 'Le serveur met trop de temps à préparer le FEC. Réessayez dans quelques minutes ; si cela se répète, signalez-le.'
        : 'Téléchargement du FEC interrompu. Vérifiez le réseau puis réessayez.')
    } finally {
      window.clearTimeout(delai)
      transfert.current = null
      setTelechargement(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-10">
        <div className="container mx-auto px-4 py-4">
          <div className="flex items-center gap-4">
            <Link href="/comptabilite">
              <Button variant="ghost" size="sm">
                <ArrowLeft className="h-4 w-4 mr-2" />
                Comptabilité
              </Button>
            </Link>
            <div className="flex items-center gap-2">
              <FileText className="h-6 w-6 text-slate-600" />
              <h1 className="text-xl font-bold">Export comptable</h1>
            </div>
          </div>
        </div>
      </header>

      <main className="container mx-auto px-4 py-6 max-w-3xl space-y-6">
        <ListesNonLues listes={lectures} intro="Lecture impossible" suite="Le contrôle du SIRET et l’avis sur la TVA à l’encaissement en dépendent." />
        {/* Avertissement exploitation manquante */}
        {exploitationOk === false && (
          <Card className="border-amber-200 bg-amber-50">
            <CardContent className="p-4 text-sm text-amber-900">
              ⚠ Identité légale non configurée. L&apos;export FEC requiert le SIRET et le SIREN
              de l&apos;exploitation pour respecter la nomenclature du fichier (
              <code className="bg-amber-100 px-1 rounded text-xs">&lt;SIREN&gt;FECAAAAMMJJ.txt</code>).{' '}
              <Link href="/parametres/exploitation" className="underline font-medium">
                Configurer maintenant →
              </Link>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Fichier des Écritures Comptables (FEC)</CardTitle>
            <CardDescription>
              Génère le FEC de votre exercice au format normalisé (arrêté du 29/07/2013).
              Ce fichier est l&apos;élément central d&apos;un contrôle fiscal (art. L47 A-I LPF) pour les
              entreprises au réel.
            </CardDescription>
            {check?.sansANouveaux === false ? (
              <p role="note" className="text-sm">Les à-nouveaux de {exercice} sont compris : ils reprennent les soldes de la <Link href="/comptabilite/clotures" className="underline">clôture</Link> de {exercice - 1}.</p>
            ) : (
              <p role="note" className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                {AVERTISSEMENT_FEC_SANS_A_NOUVEAUX} Une fois {exercice - 1} <Link href="/comptabilite/clotures" className="underline">clos</Link>, Gleba les écrit en tête du fichier.
              </p>
            )}
            <p role="note" className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              {AVERTISSEMENT_FEC_A_VALIDER}
            </p>
            {tvaEncaissement && (
              <p role="note" className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                {AVERTISSEMENT_FEC_TVA_ENCAISSEMENT}
              </p>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <Label htmlFor="exercice">Exercice</Label>
                <select
                  id="exercice"
                  className="block h-10 rounded-md border border-slate-300 px-3 bg-white mt-1"
                  value={exercice}
                  disabled={loading || telechargement}
                  onChange={(e) => { setExercice(parseInt(e.target.value)); setCheck(null); setErreurExport(null) }}
                >
                  {annees.map((a) => (
                    <option key={a} value={a}>{a}</option>
                  ))}
                </select>
              </div>
              <Button onClick={lancerCheck} disabled={loading || telechargement} variant="outline">
                {loading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <CheckCircle2 className="h-4 w-4 mr-2" />}
                Vérifier l&apos;équilibre
              </Button>
              <Button onClick={telecharger} disabled={!exploitationOk || telechargement || loading}>
                <Download className="h-4 w-4 mr-2" />
                {telechargement ? 'Téléchargement…' : 'Télécharger le FEC'}
              </Button>
            </div>

            {erreurExport && <p role="alert" className="text-sm text-destructive">{erreurExport}</p>}

            {check && (
              <Card className={check.validation.equilibre ? 'border-green-200 bg-green-50' : 'border-red-200 bg-red-50'}>
                <CardContent className="p-4 text-sm">
                  <div className="flex items-center gap-2 font-semibold mb-3">
                    {check.validation.equilibre ? (
                      <>
                        <CheckCircle2 className="h-5 w-5 text-green-700" />
                        <span className="text-green-800">Équilibre Débit = Crédit vérifié</span>
                      </>
                    ) : (
                      <>
                        <AlertCircle className="h-5 w-5 text-red-700" />
                        <span className="text-red-800">Déséquilibre détecté</span>
                      </>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-4 text-xs text-slate-700">
                    <div>
                      <div>Écritures : <strong>{formatNombre(check.nbEcritures)}</strong></div>
                      <div>Lignes : <strong>{formatNombre(check.nbLignes)}</strong></div>
                    </div>
                    <div className="text-right">
                      <div>Total Débit : <strong>{formatMontantFec(check.validation.totalDebit)}</strong></div>
                      <div>Total Crédit : <strong>{formatMontantFec(check.validation.totalCredit)}</strong></div>
                      <div>Écart : <strong>{formatMontantFec(check.validation.ecart)}</strong></div>
                    </div>
                  </div>
                  <div className="mt-3 text-xs text-slate-600">
                    {formatNombre(check.ventilation.factures)} facture(s), {formatNombre(check.ventilation.ventes)} vente(s) manuelle(s), {formatNombre(check.ventilation.depenses)} dépense(s) manuelle(s).
                  </div>
                  {!check.validation.equilibre && check.validation.erreursParEcriture.length > 0 && (
                    <div className="mt-3 text-xs">
                      <p className="font-semibold text-red-700">Écritures non équilibrées :</p>
                      <ul className="list-disc ml-5 mt-1 text-red-700">
                        {check.validation.erreursParEcriture.slice(0, 10).map((e) => (
                          <li key={e.ecriture} className="break-words">
                            Pièce {e.piece}, écriture {e.ecriture} : débit {formatMontantFec(e.debit)}, crédit {formatMontantFec(e.credit)} (écart {formatMontantFec(e.ecart)})
                          </li>
                        ))}
                        {check.validation.erreursParEcriture.length > 10 && (
                          <li>… et {formatNombre(check.validation.erreursParEcriture.length - 10)} autres</li>
                        )}
                      </ul>
                    </div>
                  )}
                </CardContent>
              </Card>
            )}
          </CardContent>
        </Card>

        <Card className="border-blue-200 bg-blue-50">
          <CardHeader>
            <CardTitle className="text-base text-blue-900">À savoir</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-blue-900 space-y-2">
            <p>
              <strong>Cet export FEC est généré à des fins d&apos;aide.</strong> Le contrôle de
              conformité reste de la responsabilité de l&apos;expert-comptable. Vérifiez l&apos;équilibre
              Débit = Crédit avant transmission, et faites valider le mapping du plan comptable
              avec votre comptable.
            </p>
            <p className="text-xs">
              Format : tabulation, encoding UTF-8, dates AAAAMMJJ, décimales virgule.
              Outil de contrôle officiel : <em>Test Compta Demat</em> (DGFiP).
            </p>
          </CardContent>
        </Card>
      </main>
    </div>
  )
}
