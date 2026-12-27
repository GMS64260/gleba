"use client"

/**
 * Paramètres > Connexions : relier Claude, ChatGPT ou une autre application à la
 * ferme, voir ce qu'elles ont noté, les déconnecter. Une installation chez soi
 * n'a pas ces routes : elles répondent 404, et l'écran le dit.
 */
import * as React from "react"
import Link from "next/link"
import { Check, ChevronDown, Copy } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { confirmDialog } from "@/lib/global-dialog"
import { ChoixDroit } from "./ChoixDroit"

interface Application {
  id: string
  genre: "accord" | "jeton"
  nom: string
  /** Site vérifié, sinon `null`. */
  hote: string | null
  /** Site où l'accord est parti ; `null` pour un programme de l'appareil ou un jeton. */
  hoteRetour: string | null
  ecriture: boolean
  jetonApercu: string | null
  /** `null` : jeton d'avant le 25 décembre 2026, dont la date n'a pas été gardée. */
  connecteeLe: string | null
  derniereUtilisation: string | null
}

interface Saisie {
  id: string
  application: string
  resume: string
  reussie: boolean
  le: string
  annulee: boolean
  annulable: boolean
  /** À lire avant de l'annuler : fiche corrigée depuis, dépense retirée avec elle, paiement rapproché de la banque. */
  avertissement: string | null
  /** Pourquoi elle ne s'annule pas en ce moment. */
  obstacle: string | null
}

interface Connexions {
  adresse: string
  comprise: boolean
  /** Faux : la personne ne fait que consulter cette ferme, ses applications aussi. */
  peutSaisir: boolean
  applications: Application[]
  actions: Saisie[]
}

const CARTE = "space-y-4 rounded-xl border border-lin bg-craie p-4 sm:p-6"
const TITRE = "font-display text-xl text-foret"
const TEXTE = "max-w-prose text-sm leading-6 text-ardoise"
const SAISIES_VISIBLES = 5

const jour = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long" })
const instant = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" })

/** Rend la réponse du serveur, ou lève son refus, montré tel quel. */
async function envoyer(chemin: string, method: "POST" | "PATCH" | "DELETE", corps?: object) {
  const reponse = await fetch(`/api/user/applications${chemin}`, {
    method,
    ...(corps && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) }),
  }).catch(() => {
    throw new Error("Gleba ne répond pas. Vérifiez le réseau puis réessayez.")
  })
  const lu = await reponse.json().catch(() => null)
  if (!reponse.ok) throw new Error(lu?.error || "La demande n’a pas abouti. Réessayez dans un instant.")
  return lu
}

/** Renoncer rend le focus au bouton : la fenêtre de confirmation, commune à tout Gleba, ne le fait pas. */
async function confirmer(bouton: HTMLElement, message: string, options: { title: string; confirmLabel: string; cancelLabel: string }): Promise<boolean> {
  const accord = await confirmDialog(message, options)
  if (!accord) setTimeout(() => bouton.focus())
  return accord
}

/** Ce qui s'est passé, à l'endroit du geste. Le focus y va : c'est lu à voix haute, et le clavier reprend ici. */
function Reponse({ texte, refus = false }: { texte: string; refus?: boolean }) {
  const ligne = React.useRef<HTMLParagraphElement>(null)
  React.useEffect(() => ligne.current?.focus(), [texte])
  return (
    <p ref={ligne} tabIndex={-1} role={refus ? "alert" : "status"} className={`rounded-lg px-3 py-2 text-sm leading-6 [overflow-wrap:anywhere] focus:outline-none ${refus ? "bg-garance-doux text-garance" : "bg-sauge-doux text-foret"}`}>
      {texte}
    </p>
  )
}

function ACopier({ quoi, valeur, grand = false }: { quoi: string; valeur: string; grand?: boolean }) {
  const texte = React.useRef<HTMLElement>(null)
  const [etat, setEtat] = React.useState<"" | "copie" | "echec">("")

  async function copier() {
    try {
      await navigator.clipboard.writeText(valeur)
      setEtat("copie")
      setTimeout(() => setEtat(""), 2000)
    } catch {
      // Le navigateur refuse : le texte est sélectionné, il ne reste qu'à le copier à la main.
      window.getSelection()?.selectAllChildren(texte.current!)
      setEtat("echec")
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-lin bg-papier p-2">
        <code ref={texte} translate="no" className={`min-w-0 flex-1 basis-52 break-all px-1 text-encre ${grand ? "text-lg font-medium" : "text-sm"}`}>{valeur}</code>
        <Button type="button" variant={grand ? "default" : "outline"} onClick={() => void copier()} className="min-h-11 grow sm:grow-0">
          {etat === "copie" ? <Check aria-hidden /> : <Copy aria-hidden />}
          {etat === "copie" ? "Copié" : <span>Copier<span className="sr-only"> {quoi}</span></span>}
        </Button>
      </div>
      <p role="status" className={etat === "echec" ? "mt-2 text-sm leading-6 text-garance" : "sr-only"}>
        {etat === "copie" && "Copié."}
        {etat === "echec" && "Copie impossible ici. Le texte est sélectionné : copiez-le à la main."}
      </p>
    </div>
  )
}

const APPLICATIONS = ["Claude", "Claude Code", "ChatGPT", "Autre application"] as const

function Etapes({ pour, adresse }: { pour: (typeof APPLICATIONS)[number]; adresse: string }) {
  if (pour === "Claude") {
    return (
      <>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Ouvrez <a href="https://claude.ai/customize/connectors" target="_blank" rel="noreferrer" className="text-foret underline underline-offset-4">la page Connecteurs de Claude</a>.</li>
          <li>Choisissez « Ajouter », puis « Ajouter un connecteur personnalisé ».</li>
          <li>Collez l’adresse et validez par « Ajouter ».</li>
          <li>Choisissez « Connecter » et donnez votre accord sur la page de Gleba.</li>
        </ol>
        <p className="text-ardoise">Cette connexion sert ensuite sur le site, le téléphone et l’ordinateur. L’offre gratuite de Claude accepte un seul connecteur personnalisé. Avec une offre Équipe ou Entreprise, le responsable du compte Claude l’ajoute d’abord.</p>
      </>
    )
  }
  if (pour === "Claude Code") {
    return (
      <ol className="list-decimal space-y-2 pl-5">
        <li>
          Dans un terminal, lancez cette commande :
          <div className="mt-2"><ACopier quoi="la commande" valeur={`claude mcp add --transport http gleba ${adresse}`} /></div>
        </li>
        <li>Dans Claude Code, tapez <code translate="no">/mcp</code>, choisissez gleba et donnez votre accord sur la page de Gleba.</li>
      </ol>
    )
  }
  if (pour === "ChatGPT") {
    return (
      <>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Sur le site de ChatGPT, ouvrez les plugins, puis le bouton « + ».</li>
          <li>Ajoutez un serveur MCP personnalisé et collez l’adresse.</li>
          <li>Donnez votre accord sur la page de Gleba.</li>
        </ol>
        <p className="text-ardoise">Les noms de ces menus changent souvent, et l’accès dépend de votre formule ChatGPT.</p>
      </>
    )
  }
  return <p>Si l’application accepte un serveur MCP distant, collez-y l’adresse et donnez votre accord sur la page de Gleba. Sinon, créez un jeton personnel, en bas de cette page.</p>
}

function Connecter({ adresse }: { adresse: string }) {
  const [pour, setPour] = React.useState<(typeof APPLICATIONS)[number]>("Claude")
  return (
    <section aria-labelledby="connecter-application" className={CARTE}>
      <h3 id="connecter-application" className={TITRE}>Connecter une application</h3>
      <p className={TEXTE}>Interrogez votre ferme et dictez vos saisies depuis Claude ou ChatGPT. Donnez cette adresse à l’application :</p>
      <ACopier quoi="l’adresse" valeur={adresse} grand />
      <fieldset>
        <legend className="text-sm font-medium text-encre">Quelle application ?</legend>
        <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-4">
          {APPLICATIONS.map((nom) => (
            <label key={nom} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 py-1 text-sm leading-5 ${pour === nom ? "border-sauge bg-sauge-doux font-medium text-foret" : "border-lin text-encre hover:bg-papier"}`}>
              <input type="radio" name="application-a-connecter" checked={pour === nom} onChange={() => setPour(nom)} className="size-4 shrink-0 accent-sauge" />
              {nom}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="max-w-prose space-y-3 text-sm leading-6 text-encre">
        <Etapes pour={pour} adresse={adresse} />
        <div>
          <p className="font-medium">Puis essayez :</p>
          <ul className="list-disc pl-5">
            <li>« Qu’est-ce que je dois faire aujourd’hui ? »</li>
            <li>« Note 3 kg de tomates récoltées en S4 »</li>
            <li>« Qui me doit de l’argent ? »</li>
          </ul>
        </div>
      </div>
    </section>
  )
}

function provenance(a: Application): string {
  if (a.genre === "jeton") return a.jetonApercu ? `Jeton personnel ${a.jetonApercu}…` : "Jeton personnel"
  if (a.hote) return a.hote
  return a.hoteRetour ? `${a.hoteRetour} (site non vérifié)` : "Programme installé sur un appareil"
}

function historique(a: Application): string {
  const debut = a.connecteeLe ? `${a.genre === "jeton" ? "Créé" : "Connectée"} le ${jour.format(new Date(a.connecteeLe))}` : "Jeton créé avant le 25 décembre 2026"
  return `${debut}. ${a.derniereUtilisation ? `Dernière utilisation : ${instant.format(new Date(a.derniereUtilisation))}` : "N’a pas encore servi"}.`
}

type Modifier = (changer: (applications: Application[]) => Application[]) => void

function LigneApplication({ application: a, peutSaisir, modifier, onDeconnectee }: { application: Application; peutSaisir: boolean; modifier: Modifier; onDeconnectee: (nom: string) => void }) {
  const interrupteur = React.useId()
  const [occupe, setOccupe] = React.useState(false)
  const [refus, setRefus] = React.useState("")

  async function agir(geste: () => Promise<void>) {
    if (occupe) return
    setOccupe(true)
    setRefus("")
    try {
      await geste()
    } catch (erreur) {
      setRefus((erreur as Error).message)
    }
    setOccupe(false)
  }

  const changerDroit = (ecriture: boolean) => agir(async () => {
    await envoyer(`/${a.id}`, "PATCH", { ecriture })
    modifier((liste) => liste.map((autre) => (autre.id === a.id ? { ...autre, ecriture } : autre)))
  })

  const deconnecter = async (bouton: HTMLElement) => {
    const accord = await confirmer(bouton, `« ${a.nom} » n’aura plus accès à votre ferme. Ce qui a déjà été noté reste dans Gleba.`, {
      title: "Déconnecter cette application ?", confirmLabel: "Déconnecter", cancelLabel: "La garder",
    })
    if (accord) await agir(async () => {
      // Deux « Claude » retirés de suite : le second message, identique, doit être dit aussi.
      onDeconnectee("")
      await envoyer(`/${a.id}`, "DELETE")
      onDeconnectee(a.nom)
      modifier((liste) => liste.filter((autre) => autre.id !== a.id))
    })
  }

  return (
    <li aria-busy={occupe} className="space-y-2 py-4 first:pt-0 last:pb-0 aria-busy:opacity-60">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
        <div className="min-w-0 grow basis-64 text-sm leading-6 text-ardoise [overflow-wrap:anywhere]">
          <p className="text-base font-medium text-encre"><bdi>{a.nom}</bdi></p>
          <p>{provenance(a)}</p>
          <p>{historique(a)}</p>
        </div>
        <div className="flex grow items-center justify-between gap-4 md:grow-0">
          {peutSaisir ? (
            <div className="flex items-center gap-2.5">
              <Switch id={interrupteur} checked={a.ecriture} onCheckedChange={(ecriture) => void changerDroit(ecriture)} aria-label={`« ${a.nom} » peut saisir`} />
              <Label htmlFor={interrupteur} className="flex min-h-11 cursor-pointer items-center">Peut saisir</Label>
            </div>
          ) : <p className="text-sm text-ardoise">Lecture seule</p>}
          <Button type="button" variant="outline" onClick={(e) => void deconnecter(e.currentTarget)} aria-label={`Déconnecter « ${a.nom} »`} className="min-h-11 text-garance">Déconnecter</Button>
        </div>
      </div>
      {refus && <Reponse texte={refus} refus />}
    </li>
  )
}

function Connectees({ applications, peutSaisir, modifier }: { applications: Application[]; peutSaisir: boolean; modifier: Modifier }) {
  const [deconnectee, setDeconnectee] = React.useState("")
  return (
    <section aria-labelledby="applications-connectees" className={CARTE}>
      <h3 id="applications-connectees" className={TITRE}>Applications connectées</h3>
      {deconnectee && <Reponse texte={`« ${deconnectee} » n’a plus accès à votre ferme.`} />}
      {applications.length === 0
        ? <p className={TEXTE}>Aucune pour l’instant. Ce qu’une application note s’affichera ici.</p>
        : <ul className="divide-y divide-lin">{applications.map((a) => <LigneApplication key={a.id} application={a} peutSaisir={peutSaisir} modifier={modifier} onDeconnectee={setDeconnectee} />)}</ul>}
    </section>
  )
}

function LigneSaisie({ saisie: s, recharger }: { saisie: Saisie; recharger: () => void }) {
  const [occupe, setOccupe] = React.useState(false)
  const [reponse, setReponse] = React.useState<{ texte: string; refus?: boolean } | null>(null)

  async function annuler(bouton: HTMLElement) {
    if (occupe || !await confirmer(bouton, [s.resume, s.avertissement, "Gleba supprimera ce que cette saisie a créé."].filter(Boolean).join("\n\n"), { title: "Annuler cette saisie ?", confirmLabel: "Annuler la saisie", cancelLabel: "La garder" })) return
    setOccupe(true)
    setReponse(null)
    try {
      setReponse({ texte: (await envoyer(`/saisies/${s.id}`, "DELETE", { avertissement: s.avertissement })).message })
    } catch (erreur) {
      setReponse({ texte: (erreur as Error).message, refus: true })
    }
    // Refusée aussi : la fiche a pu changer depuis l'ouverture de la page.
    recharger()
    setOccupe(false)
  }

  return (
    <li aria-busy={occupe} className="space-y-2 py-3 first:pt-0 last:pb-0 aria-busy:opacity-60">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
        <div className="min-w-0 grow basis-64 text-sm leading-6 text-ardoise [overflow-wrap:anywhere]">
          <p className="text-encre">{s.resume}</p>
          <p>
            <bdi>{s.application}</bdi>, {instant.format(new Date(s.le))} :{" "}
            {s.annulee ? "annulée" : s.reussie ? "enregistrée" : <span className="font-medium text-garance">refusée</span>}
          </p>
          {s.obstacle && !reponse && <p>{s.obstacle}</p>}
        </div>
        {s.annulable && <Button type="button" variant="outline" onClick={(e) => void annuler(e.currentTarget)} aria-label={`Annuler : ${s.resume}`} className="min-h-11">Annuler</Button>}
      </div>
      {reponse && <Reponse {...reponse} />}
    </li>
  )
}

function Saisies({ saisies, recharger }: { saisies: Saisie[]; recharger: () => void }) {
  const [toutes, setToutes] = React.useState(false)
  const autres = saisies.length - SAISIES_VISIBLES
  return (
    <section aria-labelledby="saisies-applications" className={CARTE}>
      <h3 id="saisies-applications" className={TITRE}>Ce qu’elles ont noté</h3>
      <p className={TEXTE}>Une fiche créée par erreur s’annule d’ici pendant sept jours. Une modification se corrige sur la fiche.</p>
      <ul className="divide-y divide-lin">
        {(toutes ? saisies : saisies.slice(0, SAISIES_VISIBLES)).map((s) => <LigneSaisie key={s.id} saisie={s} recharger={recharger} />)}
      </ul>
      {autres > 0 && (
        <Button type="button" variant="ghost" aria-expanded={toutes} onClick={() => setToutes(!toutes)} className="min-h-11">
          {toutes ? "Voir moins" : autres > 1 ? `Voir les ${autres} autres` : "Voir l’autre"}
        </Button>
      )}
    </section>
  )
}

function JetonPersonnel({ adresse, peutSaisir, recharger }: { adresse: string; peutSaisir: boolean; recharger: () => void }) {
  const entete = React.useRef<HTMLElement>(null)
  const [nom, setNom] = React.useState("")
  const [saisie, setSaisie] = React.useState(false)
  const [occupe, setOccupe] = React.useState(false)
  const [refus, setRefus] = React.useState("")
  /** Gardé ici seulement, le temps de le copier : le serveur ne le rend qu'une fois. */
  const [jeton, setJeton] = React.useState("")

  async function creer(e: React.FormEvent) {
    e.preventDefault()
    if (occupe) return
    setOccupe(true)
    setRefus("")
    try {
      setJeton((await envoyer("", "POST", { nom, ecriture: saisie })).jeton)
      setNom("")
      recharger()
    } catch (erreur) {
      setRefus((erreur as Error).message)
    }
    setOccupe(false)
  }

  return (
    <details className="group rounded-xl border border-lin bg-craie">
      <summary ref={entete} className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl p-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sauge sm:px-6 [&::-webkit-details-marker]:hidden">
        <h3 className={TITRE}>Jeton personnel</h3>
        <ChevronDown className="size-5 shrink-0 text-ardoise group-open:rotate-180" aria-hidden />
      </summary>
      <div className="space-y-4 px-4 pb-4 sm:px-6 sm:pb-6">
        <p className={TEXTE}>Pour un programme qui ne sait pas ouvrir la page d’accord de Gleba. Ce jeton ouvre votre ferme à qui le possède : ne le partagez pas.</p>
        {jeton ? (
          <>
            <Reponse texte="Copiez ce jeton maintenant : Gleba ne le montrera plus." />
            <ACopier quoi="le jeton" valeur={jeton} />
            <p className="text-sm leading-6 text-encre">Par exemple, dans Claude Code :</p>
            <ACopier quoi="la commande" valeur={`claude mcp add --transport http gleba ${adresse} --header "Authorization: Bearer ${jeton}"`} />
            <Button type="button" variant="outline" onClick={() => { setJeton(""); entete.current?.focus() }} className="min-h-11">J’ai copié le jeton</Button>
          </>
        ) : (
          <form onSubmit={(e) => void creer(e)} className="max-w-md space-y-4">
            <div>
              <Label htmlFor="nom-jeton">Nom, pour le reconnaître</Label>
              <Input id="nom-jeton" name="nom-jeton" value={nom} onChange={(e) => setNom(e.target.value)} maxLength={60} autoComplete="off" placeholder="Ordinateur du bureau…" className="mt-2 min-h-11" />
            </div>
            {peutSaisir
              ? <ChoixDroit question="Que peut faire ce programme ?" saisie={saisie} onChange={setSaisie} />
              : <p className={TEXTE}>Il pourra consulter la ferme, sans rien modifier : votre accès est en consultation.</p>}
            {refus && <Reponse texte={refus} refus />}
            <Button type="submit" aria-disabled={occupe} className="min-h-11 aria-disabled:opacity-60">{occupe ? "Création…" : "Créer le jeton"}</Button>
          </form>
        )}
      </div>
    </details>
  )
}

export function ConnexionsApplications() {
  const [lu, setLu] = React.useState<Connexions | "lecture" | "absente" | "erreur">("lecture")
  const derniere = React.useRef(0)

  /** Seule la dernière lecture partie compte ; un échec laisse à l'écran ce qui y est déjà. */
  const charger = React.useCallback(async () => {
    const numero = ++derniere.current
    const suite = await fetch("/api/user/applications", { cache: "no-store" })
      .then(async (r): Promise<Connexions | "absente" | "erreur"> => {
        if (r.status === 404) return "absente"
        const corps = r.ok ? await r.json() : null
        return Array.isArray(corps?.applications) ? corps : "erreur"
      })
      .catch(() => "erreur" as const)
    if (numero === derniere.current) setLu((avant) => (suite === "erreur" && typeof avant === "object" ? avant : suite))
  }, [])

  React.useEffect(() => {
    void charger()
    // De retour de Claude ou de ChatGPT, la personne s'attend à voir ce qu'elle vient de connecter.
    const auRetour = () => { if (document.visibilityState === "visible") void charger() }
    document.addEventListener("visibilitychange", auRetour)
    return () => document.removeEventListener("visibilitychange", auRetour)
  }, [charger])

  if (lu === "lecture") return <p role="status" className="text-sm text-ardoise">Chargement de vos connexions…</p>
  if (lu === "absente") return <p className={TEXTE}>La connexion de Claude, de ChatGPT ou d’une autre application existe sur gleba.fr. Une installation de Gleba chez soi ne la propose pas.</p>
  if (lu === "erreur") {
    return (
      <div role="alert" className="space-y-3">
        <p className="text-sm text-garance">Vos connexions n’ont pas pu être lues.</p>
        <Button type="button" variant="outline" onClick={() => { setLu("lecture"); void charger() }} className="min-h-11">Réessayer</Button>
      </div>
    )
  }

  const modifier: Modifier = (changer) => {
    setLu((avant) => (typeof avant === "object" ? { ...avant, applications: changer(avant.applications) } : avant))
    void charger()
  }
  return (
    <>
      {lu.comprise ? <Connecter adresse={lu.adresse} /> : (
        <section aria-labelledby="connecter-application" className={CARTE}>
          <h3 id="connecter-application" className={TITRE}>Connecter une application</h3>
          <p className={TEXTE}>La connexion de Claude, de ChatGPT ou d’une autre application est comprise dans l’accès complet à Gleba.</p>
          <Button asChild className="min-h-11"><Link href="/parametres?rubrique=abonnement">Voir mon abonnement</Link></Button>
        </section>
      )}
      <Connectees applications={lu.applications} peutSaisir={lu.peutSaisir} modifier={modifier} />
      {lu.actions.length > 0 && <Saisies saisies={lu.actions} recharger={() => void charger()} />}
      {lu.comprise && <JetonPersonnel adresse={lu.adresse} peutSaisir={lu.peutSaisir} recharger={() => void charger()} />}
    </>
  )
}
