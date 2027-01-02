'use client'
import { formatJourPiece } from "@/lib/facture-regles"
import * as React from 'react'
import { useDerniereDemande } from "@/hooks/use-derniere-demande"
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SelectNatif } from '@/components/ui/select-natif'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from '@/components/ui/dialog'
import { MODES_REGLEMENT } from '@/lib/validations/reglement'
import { todayLocalISO } from '@/lib/format-utils'
import type { TypeCibleReglement } from '@/lib/comptabilite/cle-reglement'
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { CODE_FICHE_CHANGEE } from '@/lib/api/etat-vu'
import { CODE_ENVOI_ANNULE, DEJA_ENREGISTRE } from '@/lib/creation-cliente'
import { CODE_REGLEMENT_DEJA_ANNULE } from '@/lib/comptabilite/annulation-reglement'
interface LigneReglement {
  id: string
  montant: number
  date: string
  modeReglement: string
  reference: string | null
  notes: string | null
  annuleLe: string | null
  motifAnnulation: string | null
  operationBancaireId: string | null
}
interface Suivi {
  cible: { type: TypeCibleReglement; id: number }
  detaille: boolean
  montantTotal: number
  montantRegle: number
  montantPieceAvantAvoirs: number
  resteAPayer: number
  tropPercu: number
  devise: string
  libelle: string
  piece?: string | null
  tiers?: string | null
  etatPiece?: string
  historiquePaye: boolean
  historiqueDeclarePaye: boolean
  reglements: LigneReglement[]
}
export function ReglementsDialog({
  type,
  id,
  onChange,
  label = 'Règlements',
  ouvert: ouvertParent,
  onOuvertChange,
  declencheur = true,
  onCloseAutoFocus,
}: {
  type: TypeCibleReglement
  id: number
  onChange?: () => void
  label?: string
  /**
   * Fenêtre ouverte par le parent, pour une ligne qu'un règlement peut faire
   * disparaître (onglet Impayées, D374) : la fenêtre ne vit pas dans la ligne.
   */
  ouvert?: boolean
  onOuvertChange?: (ouvert: boolean) => void
  /** Bouton d'ouverture ; sans lui, le parent ouvre la fenêtre par `ouvert`. */
  declencheur?: boolean
  /**
   * Sans déclencheur, Radix ne sait pas où rendre le focus à la fermeture et
   * le laisse tomber sur la page : le parent le rend lui-même ici, après
   * `event.preventDefault()`.
   */
  onCloseAutoFocus?: (event: Event) => void
}) {
  const [ouvertInterne, setOuvertInterne] = React.useState(false),
    [suivi, setSuivi] = React.useState<Suivi | null>(null)
  const ouvert = ouvertParent ?? ouvertInterne
  const setOuvert = (valeur: boolean) => {
    setOuvertInterne(valeur)
    onOuvertChange?.(valeur)
  }
  const [montant, setMontant] = React.useState(''),
    [date, setDate] = React.useState(todayLocalISO()),
    [mode, setMode] = React.useState(''),
    [reference, setReference] = React.useState(''),
    [notes, setNotes] = React.useState('')
  const [remboursement, setRemboursement] = React.useState(false),
    [historique, setHistorique] = React.useState(false),
    [cle, setCle] = React.useState('')
  const [erreur, setErreur] = React.useState<{ confirmation: string; detail: string } | null>(null),
    [charge, setCharge] = React.useState(false),
    [enCours, setEnCours] = React.useState(false)
  const [annuler, setAnnuler] = React.useState<string | null>(null),
    [motif, setMotif] = React.useState(''),
    [natureAnnulation, setNatureAnnulation] = React.useState<'erreur' | 'rejet'>('erreur')
  // Correction en place de la référence et de la note : aucune écriture.
  const [aCorriger, setACorriger] = React.useState<LigneReglement | null>(null),
    [referenceCorrigee, setReferenceCorrigee] = React.useState(''),
    [noteCorrigee, setNoteCorrigee] = React.useState('')
  // Refus d'un envoi, à part d'une lecture en échec : il s'efface à la correction.
  const [refus, setRefus] = React.useState<string | null>(null)
  const message = React.useRef<HTMLParagraphElement>(null)
  // Les boutons sont sous le formulaire et l'historique : le refus vient à l'écran.
  React.useEffect(() => { if (refus || erreur) message.current?.focus() }, [refus, erreur])
  // La session du navigateur ne porte pas le droit d'écrire : la garde ne servait à rien.
  const lectureSeule = !usePeutEcrire()
  const argent = (v: number) =>
    new Intl.NumberFormat('fr-FR', { style: 'currency', currency: suivi?.devise || 'EUR' }).format(
      v,
    )
  const derniereDemande = useDerniereDemande()
  // Pièce que la fenêtre montre. Une écriture partie plus tôt la relit à son
  // retour : le numéro de demande change aussi quand la MÊME pièce est fermée
  // puis rouverte, et un 201 arrivé ensuite laissait l'ancien solde et un
  // formulaire prêt à compter le virement une seconde fois (contre-revue du
  // 2026-12-31).
  const pieceVue = React.useRef('')
  React.useEffect(() => { pieceVue.current = ouvert ? `${type}:${id}` : '' }, [ouvert, type, id])
  // Nombre d'ouvertures : une réouverture remet le formulaire à neuf.
  const ouvertures = React.useRef(0)
  // Envoi dont l'issue n'est pas connue (parti, ou confirmation perdue) : sa
  // clé reste celle de la pièce tant que le serveur n'a pas répondu, même si la
  // fenêtre est rouverte, pour qu'une ressaisie identique ne compte qu'une fois.
  const envoiIncertain = React.useRef<{ piece: string; cle: string } | null>(null)
  /** Vrai quand la pièce vient d'être relue. */
  const charger = React.useCallback(async (confirmation = ''): Promise<boolean> => {
    const actuelle = derniereDemande()
    // Une lecture en échec ne doit jamais rouvrir le formulaire avec le
    // montant précédent et une nouvelle clé après un versement confirmé.
    setCharge(true)
    setSuivi(null)
    setErreur(null)
    setRefus(null)
    try {
      const r = await fetch(
        '/api/comptabilite/reglements?' + new URLSearchParams({ type, id: String(id) }),
        { cache: 'no-store' },
      )
      const d = await r.json()
      if (!actuelle()) return false
      if (!r.ok || !d?.cible || !Array.isArray(d.reglements) || !Number.isFinite(d.resteAPayer)) {
        const detail = r.status < 500 && typeof d?.error === 'string' ? d.error : 'Le solde est indisponible.'
        setErreur({ confirmation, detail })
        return false
      }
      setSuivi(d)
      setMontant(
        String(d.resteAPayer || (d.historiquePaye && !d.detaille ? d.montantPieceAvantAvoirs : '')),
      )
      setHistorique(!d.detaille && d.historiquePaye)
      return true
    } catch {
      if (actuelle()) setErreur({ confirmation, detail: 'Le solde est indisponible. Vérifiez la connexion.' })
      return false
    } finally {
      if (actuelle()) setCharge(false)
    }
  }, [id, type, derniereDemande])
  React.useEffect(() => {
    if (ouvert) {
      ouvertures.current += 1
      void charger()
      setCle(envoiIncertain.current?.piece === `${type}:${id}` ? envoiIncertain.current.cle : crypto.randomUUID())
      setRemboursement(false)
      setAnnuler(null)
      setACorriger(null)
      setMotif('')
      setMode('')
      setReference('')
      setNotes('')
      setDate(todayLocalISO())
    }
  }, [ouvert, charger, type, id])
  /** La fenêtre montre-t-elle encore la pièce de cette écriture, même rouverte entre-temps ? */
  const surLaPiece = () => { const piece = `${type}:${id}`; return () => pieceVue.current === piece }
  const enregistrer = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!suivi || charge || enCours || !cle || lectureSeule) return
    const memePiece = surLaPiece()
    const ouverture = ouvertures.current
    const dejaIncertain = envoiIncertain.current?.cle === cle
    envoiIncertain.current = { piece: `${type}:${id}`, cle }
    setEnCours(true)
    setRefus(null)
    try {
      const r = await fetch('/api/comptabilite/reglements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...suivi.cible,
          montant,
          devise: suivi.devise,
          date,
          modeReglement: mode,
          reference,
          notes,
          remboursement,
          regularisationHistorique: historique,
          // Corrigée sur un autre poste depuis l'ouverture, la pièce se relit avant d'être réglée.
          etatVu: suivi.etatPiece,
          cleIdempotence: cle,
        }),
      })
      // Le serveur renvoie 201 après la transaction. Aucune valeur du corps
      // n'est nécessaire pour relire la pièce, même si ce corps est tronqué.
      if (r.status !== 201) {
        if (r.status >= 400 && r.status < 500 && r.status !== 408) {
          const d = await r.json().catch(() => null)
          // Seul le serveur sait si le premier envoi, resté sans réponse, avait abouti : il le dit par un code.
          // Un autre refus n'en dit rien, et la clé du premier reste celle de la pièce (QA-186).
          const connu = d?.code === DEJA_ENREGISTRE || d?.code === CODE_ENVOI_ANNULE
          if (!dejaIncertain || connu) envoiIncertain.current = null
          if (d?.code === CODE_FICHE_CHANGEE) {
            // Le reste relu remplace le montant préparé pour l'ancienne pièce, et le mode se choisit de
            // nouveau : un second appui machinal ne règle pas ce que personne n'a vérifié.
            if (memePiece()) {
              setMode('')
              await charger()
              if (memePiece()) {
                // Le montant d'un remboursement ne vient pas du reste à payer : il reste celui qui a été saisi.
                if (remboursement) setMontant(montant)
                setRefus(d.error)
              }
            }
            onChange?.()
            return
          }
          if (connu) {
            // La même clé reviendrait au même refus. Le versement du premier envoi est dans l'historique relu, ou
            // annulé : le suivant se saisit de nouveau.
            try {
              if (memePiece()) {
                setCle(crypto.randomUUID())
                setMode('')
                if (d.code === DEJA_ENREGISTRE) { setReference(''); setNotes(''); setRemboursement(false) }
                await charger()
                if (memePiece()) setRefus(d.error)
              }
            } finally {
              onChange?.()
            }
            return
          }
          if (!memePiece()) return
          const motif = d?.error || 'Enregistrement refusé.'
          if (!dejaIncertain) return setRefus(motif)
          // Après une coupure, l'historique relu dit ce qui est enregistré ; la saisie refusée reste à corriger.
          const relue = await charger()
          if (!memePiece()) return
          if (relue && ouvertures.current === ouverture) { setMontant(montant); setHistorique(historique) }
          setRefus(relue ? `${motif} L’historique vient d’être relu.` : motif)
          return
        }
        throw new Error('Confirmation manquante')
      }
      envoiIncertain.current = null
      // Le règlement existe, quoi que la fenêtre soit devenue : elle le relit
      // si elle montre encore cette pièce, et la liste du parent se relit toujours.
      try {
        if (memePiece()) {
          setCle(crypto.randomUUID())
          setReference('')
          setNotes('')
          setRemboursement(false)
          // Le mode se choisit à chaque règlement : le solde prérempli ne part pas d'un second appui.
          setMode('')
          await charger('Règlement enregistré.')
        }
      } finally {
        onChange?.()
      }
    } catch {
      if (!memePiece()) return
      if (ouvertures.current !== ouverture) {
        // Fenêtre rouverte pendant l'envoi : le formulaire est neuf, on relit avant toute ressaisie.
        await charger()
        if (memePiece()) setRefus('Confirmation du règlement non reçue. L’historique vient d’être relu : vérifiez-le avant de saisir à nouveau ce règlement.')
        return
      }
      // La reprise dans cette fenêtre conserve la clé du premier envoi.
      setRefus(
        'Confirmation du règlement non reçue. Réessayez ici avec les mêmes valeurs. ' +
        'Si vous fermez cette fenêtre, vérifiez l’historique avant de saisir à nouveau le règlement.',
      )
    } finally {
      setEnCours(false)
    }
  }
  const confirmerCorrection = async () => {
    if (!aCorriger || charge || enCours || lectureSeule) return
    const memePiece = surLaPiece()
    setEnCours(true)
    setRefus(null)
    try {
      const r = await fetch('/api/comptabilite/reglements', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: aCorriger.id,
          reference: referenceCorrigee,
          notes: noteCorrigee,
          referenceLue: aCorriger.reference,
          notesLue: aCorriger.notes,
        }),
      })
      const d = await r.json().catch(() => null)
      if (!r.ok) throw new Error(d?.error || 'Correction impossible.')
      try {
        if (memePiece()) {
          setACorriger(null)
          await charger('Correction enregistrée.')
        }
      } finally {
        onChange?.()
      }
    } catch (e) {
      if (memePiece()) setRefus(e instanceof Error ? e.message : 'Correction impossible.')
    } finally {
      setEnCours(false)
    }
  }
  const confirmerAnnulation = async () => {
    if (!annuler || charge || enCours || lectureSeule) return
    const memePiece = surLaPiece()
    const ligneAnnulee = suivi?.reglements.find((x) => x.id === annuler)
    setEnCours(true)
    setRefus(null)
    try {
      const r = await fetch('/api/comptabilite/reglements', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        // La demande dit la référence et la note que cette fenêtre montre : corrigées sur un autre poste
        // entre-temps (reçu vérifié), le versement n'est pas annulé sans les avoir vues.
        body: JSON.stringify({ id: annuler, motif, nature: natureAnnulation, ...(ligneAnnulee ? { referenceLue: ligneAnnulee.reference ?? null, notesLue: ligneAnnulee.notes ?? null } : {}) }),
      })
      const d = await r.json()
      if (!r.ok && (d.code === CODE_FICHE_CHANGEE || d.code === CODE_REGLEMENT_DEJA_ANNULE)) {
        // Corrigé depuis l'ouverture : la liste relue montre la référence et la note du moment, la fenêtre
        // d'annulation reste ouverte pour confirmer de nouveau. Déjà annulé autrement : elle se ferme, le
        // traitement enregistré est dit, et la pièce se relit partout, même si cette fenêtre en montre une autre.
        if (memePiece()) {
          if (d.code === CODE_REGLEMENT_DEJA_ANNULE) { setAnnuler(null); setMotif('') }
          await charger()
          if (memePiece()) setRefus(d.error || 'Annulation impossible.')
        }
        if (d.code === CODE_REGLEMENT_DEJA_ANNULE) onChange?.()
        return
      }
      if (!r.ok) throw new Error(d.error || 'Annulation impossible.')
      try {
        if (memePiece()) {
          setAnnuler(null)
          setMotif('')
          await charger('Annulation enregistrée.')
        }
      } finally {
        onChange?.()
      }
    } catch (e) {
      if (memePiece()) setRefus(e instanceof Error ? e.message : 'Annulation impossible.')
    } finally {
      setEnCours(false)
    }
  }
  return (
    <Dialog open={ouvert} onOpenChange={setOuvert}>
      {declencheur && (
        <DialogTrigger asChild>
          <Button type="button" variant="outline" size="sm">
            {label}
          </Button>
        </DialogTrigger>
      )}
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl" onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle>Règlements et reste à payer</DialogTitle>
          <DialogDescription>
            {suivi
              ? [suivi.libelle, suivi.piece && !suivi.libelle.includes(suivi.piece) ? `pièce ${suivi.piece}` : null, suivi.tiers].filter(Boolean).join(' · ')
              : 'Historique des versements, références et rapprochement.'}
          </DialogDescription>
        </DialogHeader>
        {(refus || erreur) && (
          <p ref={message} tabIndex={-1} role="alert" className="rounded bg-red-50 p-3 text-sm text-red-800">
            {refus || (erreur && [erreur.confirmation, erreur.detail].filter(Boolean).join(' '))}
          </p>
        )}
        {erreur && (
          <Button type="button" variant="outline" disabled={charge || enCours} onClick={() => void charger(erreur.confirmation)}>
            Actualiser le solde
          </Button>
        )}
        {charge && <p className="text-sm">Chargement…</p>}
        {suivi && (
          <>
            <dl className="grid grid-cols-3 gap-3 rounded-lg bg-muted p-3 text-sm">
              <div>
                <dt>Montant net</dt>
                <dd className="font-semibold">{argent(suivi.montantTotal)}</dd>
              </div>
              <div>
                <dt>Réglé</dt>
                <dd className="font-semibold">{argent(suivi.montantRegle)}</dd>
              </div>
              <div>
                <dt>Reste à payer</dt>
                <dd className="font-semibold">{argent(suivi.resteAPayer)}</dd>
              </div>
            </dl>
            {!suivi.detaille && suivi.historiquePaye && (
              <p className="rounded bg-amber-50 p-3 text-sm text-amber-900">
                Statut payé historique sans détail. Saisissez les versements réellement reçus pour
                initialiser ce journal.
              </p>
            )}
            {suivi.tropPercu > 0 && (
              <p className="text-sm text-amber-800">
                Trop-perçu ou somme à rembourser : {argent(suivi.tropPercu)}.
              </p>
            )}
            {!lectureSeule && (
              <form onSubmit={enregistrer} onChange={() => setRefus(null)} className="space-y-3 border-t pt-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <Label htmlFor={'reg-montant-' + id}>
                      Montant {remboursement ? 'remboursé' : 'reçu ou versé'}
                    </Label>
                    <Input
                      id={'reg-montant-' + id}
                      inputMode="decimal"
                      value={montant}
                      onChange={(e) => setMontant(e.target.value)}
                      placeholder="30,00"
                      required
                    />
                  </div>
                  <div>
                    <Label htmlFor={'reg-date-' + id}>Date du règlement</Label>
                    <Input
                      id={'reg-date-' + id}
                      type="date"
                      value={date}
                      max={todayLocalISO()}
                      onChange={(e) => setDate(e.target.value)}
                      required
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <Label htmlFor={'reg-mode-' + id}>Mode de règlement</Label>
                    <SelectNatif
                      id={'reg-mode-' + id}
                      value={mode}
                      onChange={(e) => setMode(e.target.value)}
                      required
                    >
                      <option value="">Choisir…</option>
                      {MODES_REGLEMENT.filter((m) => m !== 'À crédit').map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </SelectNatif>
                  </div>
                  <div>
                    <Label htmlFor={'reg-reference-' + id}>Référence du règlement</Label>
                    <Input
                      id={'reg-reference-' + id}
                      value={reference}
                      onChange={(e) => setReference(e.target.value)}
                      maxLength={200}
                      placeholder="Virement, chèque…"
                    />
                  </div>
                </div>
                <div>
                  <Label htmlFor={'reg-notes-' + id}>Note</Label>
                  <Input
                    id={'reg-notes-' + id}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    maxLength={2000}
                  />
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={remboursement}
                    onChange={(e) => {
                      setRemboursement(e.target.checked)
                      setCle(crypto.randomUUID())
                    }}
                  />
                  Il s’agit d’un remboursement réellement effectué.
                </label>
                {suivi.historiqueDeclarePaye && (
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={historique}
                      onChange={(e) => setHistorique(e.target.checked)}
                    />
                    Je détaille un règlement historique déjà déclaré payé.
                  </label>
                )}
                <Button type="submit" disabled={enCours || charge || !mode}>
                  {enCours
                    ? 'Enregistrement…'
                    : remboursement
                      ? 'Enregistrer le remboursement'
                      : 'Enregistrer ce règlement'}
                </Button>
              </form>
            )}
            <div className="space-y-2 border-t pt-3">
              <h3 className="text-sm font-semibold">Historique</h3>
              {!suivi.reglements.length && (
                <p className="text-sm text-muted-foreground">
                  Aucun versement détaillé enregistré.
                </p>
              )}
              {suivi.reglements.map((r) => (
                <div
                  key={r.id}
                  className={
                    'rounded border p-3 text-sm ' + (r.annuleLe ? 'text-muted-foreground' : '')
                  }
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {formatJourPiece(r.date)} · {r.modeReglement} ·{' '}
                      {argent(r.montant)}
                    </span>
                    {r.annuleLe ? (
                      <span>Annulé</span>
                    ) : (
                      !lectureSeule && (
                        <span className="flex flex-wrap gap-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={enCours}
                            onClick={() => {
                              setRefus(null)
                              setAnnuler(null)
                              setACorriger(r)
                              setReferenceCorrigee(r.reference ?? '')
                              setNoteCorrigee(r.notes ?? '')
                            }}
                          >
                            Corriger la référence
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={enCours}
                            onClick={() => {
                              setRefus(null)
                              setACorriger(null)
                              setAnnuler(r.id)
                              setMotif('')
                              setNatureAnnulation('erreur')
                            }}
                          >
                            Annuler la saisie
                          </Button>
                        </span>
                      )
                    )}
                  </div>
                  {r.reference && <p>Référence : {r.reference}</p>}
                  {r.notes && <p>{r.notes}</p>}
                  {r.operationBancaireId && <p>Rapproché avec une opération bancaire.</p>}
                  {r.motifAnnulation && <p>Motif : {r.motifAnnulation}</p>}
                </div>
              ))}
            </div>
            {aCorriger && (
              <div className="space-y-2 rounded border border-slate-300 p-3">
                <Label htmlFor="correction-reference-reglement">Référence du règlement</Label>
                <Input
                  id="correction-reference-reglement"
                  value={referenceCorrigee}
                  onChange={(e) => setReferenceCorrigee(e.target.value)}
                  maxLength={200}
                />
                <Label htmlFor="correction-note-reglement">Note</Label>
                <Input
                  id="correction-note-reglement"
                  value={noteCorrigee}
                  onChange={(e) => setNoteCorrigee(e.target.value)}
                  maxLength={2000}
                />
                <p className="text-xs text-muted-foreground">
                  La référence et la note se corrigent sans annuler la saisie : le montant, la date
                  et le mode du règlement ne changent pas.
                </p>
                <div className="flex gap-2">
                  <Button type="button" variant="outline" onClick={() => setACorriger(null)}>
                    Conserver
                  </Button>
                  <Button type="button" disabled={enCours} onClick={confirmerCorrection}>
                    Enregistrer la correction
                  </Button>
                </div>
              </div>
            )}
            {annuler && (
              <div className="space-y-2 rounded border border-amber-300 p-3">
                <Label htmlFor="annulation-nature">Que s’est-il passé ?</Label>
                <SelectNatif id="annulation-nature" value={natureAnnulation} onChange={(e) => setNatureAnnulation(e.target.value === 'rejet' ? 'rejet' : 'erreur')}>
                  <option value="erreur">La saisie était fausse (montant, date ou pièce)</option>
                  <option value="rejet">Le paiement a été rejeté (chèque sans provision, virement refusé)</option>
                </SelectNatif>
                <Label htmlFor="annulation-reglement">Motif</Label>
                <Input
                  id="annulation-reglement"
                  value={motif}
                  onChange={(e) => setMotif(e.target.value)}
                  minLength={3}
                  maxLength={500}
                />
                <p className="text-xs text-muted-foreground">
                  Cette action corrige le journal et conserve la trace. Elle n’effectue aucun
                  remboursement bancaire. Pour ne changer que la référence ou la note, utilisez
                  « Corriger la référence » : aucune écriture n’est créée.
                </p>
                <div className="flex gap-2">
                  <Button type="button" variant="outline" onClick={() => setAnnuler(null)}>
                    Conserver
                  </Button>
                  <Button
                    type="button"
                    disabled={enCours || motif.trim().length < 3}
                    onClick={confirmerAnnulation}
                  >
                    Confirmer l’annulation
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
