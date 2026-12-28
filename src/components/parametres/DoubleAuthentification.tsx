"use client"

/**
 * Réglage de la double authentification (#12) : activer (mot de passe, codes de
 * secours, QR code, premier code), changer les codes de secours, retirer.
 */
import { jourAffiche } from "@/lib/jour-civil"
import * as React from "react"
import { Copy, Download, Loader2, ShieldCheck } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useToast } from "@/hooks/use-toast"
import { useIsDemoAccount } from "@/hooks/use-is-demo"
import { MESSAGES_REFUS_DEMO } from "@/lib/demo"

type Etat = {
  active: boolean
  depuis?: string
  codesRestants?: number
  motDePasse: boolean
  google: boolean
}
type Champ = "motDePasse" | "code"
type Scanner = { nom: "scanner"; cle: string; qr: string; adresse: string }
type Etape =
  | { nom: "repos" }
  | { nom: "motDePasse" }
  | Scanner
  /** Codes à garder, puis la suite : le QR code pendant l'activation, sinon le repos. */
  | { nom: "codes"; codes: string[]; suite: Scanner | { nom: "repos" } }
  | { nom: "confirmer"; action: "codes" | "retirer" }

const URL_API = "/api/auth/double-authentification"

export function DoubleAuthentification() {
  const { toast } = useToast()
  const isDemo = useIsDemoAccount()
  const [etat, setEtat] = React.useState<Etat | null>(null)
  const [illisible, setIllisible] = React.useState(false)
  const [etape, setEtape] = React.useState<Etape>({ nom: "repos" })
  const [motDePasse, setMotDePasse] = React.useState("")
  const [code, setCode] = React.useState("")
  const [erreur, setErreur] = React.useState<{ texte: string; champ?: Champ } | null>(null)
  const [enCours, setEnCours] = React.useState(false)
  const refMotDePasse = React.useRef<HTMLInputElement>(null)
  const refCode = React.useRef<HTMLInputElement>(null)

  const charger = React.useCallback(async () => {
    setIllisible(false)
    try {
      const reponse = await fetch(URL_API, { cache: "no-store" })
      if (!reponse.ok) throw new Error()
      setEtat(await reponse.json())
    } catch {
      setIllisible(true)
    }
  }, [])
  React.useEffect(() => {
    void charger()
  }, [charger])

  // Le premier champ de l'étape reçoit le curseur : au clavier, on enchaîne.
  React.useEffect(() => {
    if (etape.nom === "motDePasse" || etape.nom === "confirmer") refMotDePasse.current?.focus()
    if (etape.nom === "scanner") refCode.current?.focus()
  }, [etape.nom])

  // Un refus ramène sur le champ à corriger.
  React.useEffect(() => {
    if (erreur?.champ === "code") refCode.current?.focus()
    if (erreur?.champ === "motDePasse") refMotDePasse.current?.focus()
  }, [erreur])

  function aller(suivante: Etape) {
    setErreur(null)
    setMotDePasse("")
    setCode("")
    setEtape(suivante)
  }

  async function envoyer(corps: Record<string, string>): Promise<Record<string, unknown> | null> {
    setErreur(null)
    setEnCours(true)
    try {
      const reponse = await fetch(URL_API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corps),
      })
      const donnees = await reponse.json().catch(() => ({}))
      if (reponse.ok) return donnees
      setErreur({ texte: donnees.error || "La demande n'a pas abouti. Réessayez.", champ: donnees.champ })
      return null
    } catch {
      setErreur({ texte: "La connexion a été interrompue. Réessayez." })
      return null
    } finally {
      setEnCours(false)
    }
  }

  async function preparer(e: React.FormEvent) {
    e.preventDefault()
    const donnees = await envoyer({ action: "preparer", motDePasse })
    if (!donnees) return
    aller({
      nom: "codes",
      codes: donnees.codesSecours as string[],
      suite: { nom: "scanner", cle: String(donnees.cle), qr: String(donnees.qr), adresse: String(donnees.adresse) },
    })
  }

  async function activer(e: React.FormEvent) {
    e.preventDefault()
    const donnees = await envoyer({ action: "activer", code })
    if (!donnees) return
    if (donnees.reconnexion) {
      window.location.href = "/api/session-terminee"
      return
    }
    aller({ nom: "repos" })
    toast({ title: "Double authentification active" })
    void charger()
  }

  async function confirmer(e: React.FormEvent) {
    e.preventDefault()
    if (etape.nom !== "confirmer") return
    const donnees = await envoyer({ action: etape.action, motDePasse, code })
    if (!donnees) return
    if (etape.action === "codes") {
      aller({ nom: "codes", codes: donnees.codesSecours as string[], suite: { nom: "repos" } })
    } else {
      aller({ nom: "repos" })
      toast({ title: "Double authentification désactivée" })
    }
    void charger()
  }

  const champMotDePasse = (
    <div>
      <Label htmlFor="da-mot-de-passe">Votre mot de passe</Label>
      <Input
        id="da-mot-de-passe"
        ref={refMotDePasse}
        type="password"
        autoComplete="current-password"
        value={motDePasse}
        onChange={(e) => setMotDePasse(e.target.value)}
        aria-invalid={erreur?.champ === "motDePasse"}
        aria-describedby={erreur ? "da-erreur" : undefined}
        required
      />
    </div>
  )
  const champCode = (secours: boolean) => (
    <div>
      <Label htmlFor="da-code">
        {secours ? "Code de l'application, ou un code de secours" : "Code à 6 chiffres affiché par l'application"}
      </Label>
      <Input
        id="da-code"
        ref={refCode}
        inputMode={secours ? "text" : "numeric"}
        autoComplete="one-time-code"
        autoCapitalize="characters"
        spellCheck={false}
        maxLength={20}
        value={code}
        onChange={(e) => setCode(e.target.value)}
        aria-invalid={erreur?.champ === "code"}
        aria-describedby={erreur ? "da-erreur" : undefined}
        className="font-mono tracking-widest"
        required
      />
    </div>
  )
  const messageErreur = erreur && (
    <p id="da-erreur" role="alert" className="text-sm text-red-700">
      {erreur.texte}
    </p>
  )
  const boutons = (libelle: string, destructif = false) => (
    <div className="flex flex-wrap gap-2">
      <Button type="submit" variant={destructif ? "destructive" : "default"} disabled={enCours}>
        {enCours && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
        {libelle}
      </Button>
      <Button type="button" variant="outline" disabled={enCours} onClick={() => aller({ nom: "repos" })}>
        Annuler
      </Button>
    </div>
  )

  return (
    <Card id="double-authentification">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          <ShieldCheck className="h-5 w-5" aria-hidden />
          Double authentification
          {etat?.active && <Badge variant="secondary">Active</Badge>}
        </CardTitle>
        <CardDescription>
          En plus du mot de passe, Gleba demande un code affiché sur votre téléphone. Un mot de passe volé ne
          suffit plus pour entrer.
        </CardDescription>
      </CardHeader>
      <CardContent className="max-w-md space-y-4">
        {isDemo ? (
          <p className="text-sm text-amber-800" role="note">{MESSAGES_REFUS_DEMO.doubleAuthentification}</p>
        ) : etape.nom === "codes" ? (
          // Avant tout le reste : une relecture en échec ne doit pas les masquer.
          <CodesSecours codes={etape.codes} onFini={() => aller(etape.suite)} />
        ) : illisible ? (
          <div className="space-y-2">
            <p className="text-sm text-red-700" role="alert">Ce réglage n&apos;a pas pu être lu.</p>
            <Button type="button" variant="outline" onClick={() => void charger()}>Réessayer</Button>
          </div>
        ) : !etat ? (
          <p className="text-sm text-muted-foreground">Chargement…</p>
        ) : etape.nom === "motDePasse" ? (
          <form onSubmit={preparer} className="space-y-3">
            {champMotDePasse}
            {messageErreur}
            {boutons("Continuer")}
          </form>
        ) : etape.nom === "scanner" ? (
          <form onSubmit={activer} className="space-y-3">
            <ol className="list-decimal space-y-1 pl-5 text-sm">
              <li>
                Installez une application d&apos;authentification sur votre téléphone&nbsp;: Google Authenticator,
                Microsoft Authenticator, Aegis ou une autre.
              </li>
              <li>Dans cette application, ajoutez un compte et scannez ce QR code.</li>
              <li>Entrez ci-dessous le code qu&apos;elle affiche.</li>
            </ol>
            {/* eslint-disable-next-line @next/next/no-img-element -- image produite à la demande, jamais stockée */}
            <img
              src={etape.qr}
              alt="QR code à scanner avec l'application d'authentification"
              width={220}
              height={220}
              className="rounded border bg-white"
            />
            <details className="text-sm">
              <summary className="cursor-pointer py-1">
                Vous êtes déjà sur ce téléphone, ou le QR code ne passe pas ?
              </summary>
              <p className="mt-1">
                Sur le téléphone,{" "}
                <a href={etape.adresse} className="font-medium underline underline-offset-2">
                  ouvrez l&apos;application d&apos;ici
                </a>
                . Sinon, entrez-y cette clé à la place du QR code :
              </p>
              <p className="mt-1 select-all break-words rounded bg-muted p-2 font-mono text-sm">
                {etape.cle.match(/.{1,4}/g)?.join(" ")}
              </p>
            </details>
            {champCode(false)}
            <p className="text-sm text-muted-foreground">
              Vos autres appareils et vos applications connectées devront se reconnecter.
            </p>
            {messageErreur}
            {boutons("Activer")}
          </form>
        ) : etape.nom === "confirmer" ? (
          <form onSubmit={confirmer} className="space-y-3">
            <p className="text-sm">
              {etape.action === "codes"
                ? "Vous allez recevoir huit nouveaux codes. Les anciens ne marcheront plus."
                : "Après cela, votre mot de passe suffira de nouveau pour entrer."}
            </p>
            {champMotDePasse}
            {champCode(true)}
            {messageErreur}
            {etape.action === "codes"
              ? boutons("Créer de nouveaux codes")
              : boutons("Désactiver", true)}
          </form>
        ) : etat.active ? (
          <>
            <p className="text-sm">
              Active depuis le {jourAffiche(etat.depuis!)}.{" "}
              {texteCodesRestants(etat.codesRestants ?? 0)}
            </p>
            <p className="text-sm text-muted-foreground">
              Vous changez de téléphone ? Désactivez, puis activez de nouveau avec le nouveau.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={() => aller({ nom: "confirmer", action: "codes" })}>
                Nouveaux codes de secours
              </Button>
              <Button type="button" variant="outline" onClick={() => aller({ nom: "confirmer", action: "retirer" })}>
                Désactiver
              </Button>
            </div>
          </>
        ) : !etat.motDePasse ? (
          <p className="text-sm">
            Votre compte s&apos;ouvre avec Google : c&apos;est Google qui protège la connexion. Activez la
            validation en deux étapes dans votre compte Google.
          </p>
        ) : (
          <Button type="button" onClick={() => aller({ nom: "motDePasse" })}>Activer</Button>
        )}
        {etat?.motDePasse && etat.google && etape.nom === "repos" && !isDemo && (
          <p className="text-sm text-muted-foreground">
            Quand vous entrez avec « Continuer avec Google », Gleba ne demande pas de code : activez aussi la
            validation en deux étapes dans votre compte Google.
          </p>
        )}
      </CardContent>
    </Card>
  )
}

function texteCodesRestants(nombre: number): string {
  if (nombre === 0) return "Vous n'avez plus de code de secours : créez-en de nouveaux."
  if (nombre === 1) return "Il vous reste un seul code de secours : pensez à en créer de nouveaux."
  return `Il vous reste ${nombre} codes de secours.`
}

function CodesSecours({ codes, onFini }: { codes: string[]; onFini: () => void }) {
  const { toast } = useToast()
  const titre = React.useRef<HTMLHeadingElement>(null)
  React.useEffect(() => {
    titre.current?.focus()
  }, [])
  const contenu = `Gleba : codes de secours\nChaque code ne sert qu'une fois.\n\n${codes.join("\n")}\n`

  async function copier() {
    try {
      await navigator.clipboard.writeText(contenu)
      toast({ title: "Codes copiés" })
    } catch {
      toast({ variant: "destructive", title: "Copie impossible : notez les codes ou enregistrez-les." })
    }
  }

  function enregistrer() {
    const adresse = URL.createObjectURL(new Blob([contenu], { type: "text/plain;charset=utf-8" }))
    const lien = document.createElement("a")
    lien.href = adresse
    lien.download = "gleba-codes-de-secours.txt"
    lien.click()
    setTimeout(() => URL.revokeObjectURL(adresse), 1000)
  }

  return (
    <div className="space-y-3">
      <h3 ref={titre} tabIndex={-1} className="font-medium outline-none">
        Gardez ces codes de secours
      </h3>
      <p className="text-sm">
        Si vous perdez votre téléphone, un de ces codes remplacera celui de l&apos;application. Chacun sert une seule fois.
        <strong> Ils ne seront plus affichés :</strong> imprimez-les ou notez-les, ailleurs que sur ce téléphone.
      </p>
      <ul className="grid grid-cols-1 gap-1 rounded bg-muted p-3 font-mono text-base min-[400px]:grid-cols-2">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={() => void copier()}>
          <Copy className="mr-2 h-4 w-4" aria-hidden />
          Copier
        </Button>
        <Button type="button" variant="outline" onClick={enregistrer}>
          <Download className="mr-2 h-4 w-4" aria-hidden />
          Enregistrer
        </Button>
        <Button type="button" onClick={onFini}>J&apos;ai gardé mes codes</Button>
      </div>
    </div>
  )
}
