"use client"

/**
 * Recherche globale Cmd+K (PROMPT 20c).
 *
 * - Touche Cmd/Ctrl + K ouvre la palette
 * - Tape au moins 2 caractères pour interroger /api/search
 * - Touches ↑↓ et Enter pour naviguer (gérées par cmdk)
 * - Esc ferme
 *
 * Raccourcis globaux additionnels (gérés ici pour ne pas dupliquer
 * le hook keydown sur chaque page) :
 *  - g puis m  → /
 *  - g puis v  → /arbres
 *  - g puis e  → /elevage
 *  - g puis c  → /comptabilite
 *  - n        → palette sur les actions existantes, recherche vidée
 *  - ?        → /raccourcis
 */

import * as React from "react"
import { useAccesService } from "@/hooks/use-acces-service"
import { operationPermise } from "@/lib/abonnement/requetes"
import { LIEN_CALENDRIER_LUNAIRE } from "@/components/lunaire/lecture"
import { EVENEMENT_OUVRIR_RECHERCHE, ouvrirAssistant, ouvrirNouvelleIntervention } from "@/lib/accueil/evenements"
import { useRouter, usePathname } from "next/navigation"
import { Command } from "cmdk"
import { Search, Loader2, ArrowRight } from "lucide-react"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"

interface SearchItem {
  id: string
  label: string
  sub?: string | null
  type: string
  href: string
}

type Group = { type: string; items: SearchItem[] }

export function GlobalSearch() {
  const { acces } = useAccesService()
  const router = useRouter()
  const pathname = usePathname()
  const peutEcrire = usePeutEcrire()
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState("")
  /** Dernière réponse, avec le texte cherché : une autre saisie est encore en attente. */
  const [reponse, setReponse] = React.useState<{ q: string; items: SearchItem[]; echec: boolean } | null>(null)
  const [loading, setLoading] = React.useState(false)
  const gPressedAtRef = React.useRef(0)
  const focusAvantOuvertureRef = React.useRef<HTMLElement | null>(null)
  const panneauRef = React.useRef<HTMLDivElement>(null)

  // Tant que la palette couvre la page, Tab et Maj+Tab tournent dans la
  // palette au lieu de passer derrière le voile (équipe debug, D252).
  const garderFocusDansPalette = React.useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Tab") return
    const panneau = panneauRef.current
    if (!panneau) return
    e.preventDefault()
    const focusables = Array.from(panneau.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ))
    if (focusables.length === 0) return
    const position = focusables.indexOf(document.activeElement as HTMLElement)
    const cible = e.shiftKey
      ? focusables[(position <= 0 ? focusables.length : position) - 1]
      : focusables[(position + 1) % focusables.length]
    cible.focus()
  }, [])

  const ouvrirPalette = React.useCallback(() => {
    if (open) return
    focusAvantOuvertureRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setOpen(true)
  }, [open])

  const fermerPalette = React.useCallback(() => {
    setOpen(false)
    focusAvantOuvertureRef.current?.focus()
    focusAvantOuvertureRef.current = null
  }, [])

  // Ouverture via Cmd+K / Ctrl+K + raccourcis g+x, n, ?
  React.useEffect(() => {
    function onKey(e: KeyboardEvent) {
      // Échap doit aussi fonctionner quand le champ de recherche a le focus.
      if (open && e.key === "Escape") {
        e.preventDefault()
        fermerPalette()
        return
      }

      // Ne pas intercepter quand on est dans un input
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase()
      const isEditable =
        tag === "input" || tag === "textarea" || tag === "select" || (e.target as HTMLElement)?.isContentEditable
      if (isEditable && !(e.key === "k" && (e.metaKey || e.ctrlKey))) return

      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault()
        if (open) fermerPalette()
        else ouvrirPalette()
        return
      }

      // Hors palette ouverte : raccourcis g+x
      if (!open) {
        // ? → /raccourcis
        if (e.key === "?") {
          e.preventDefault()
          router.push("/raccourcis")
          return
        }
        // n → actions existantes, sans recherche ni création automatique.
        if (e.key === "n" && !e.metaKey && !e.ctrlKey && !e.altKey && !e.isComposing) {
          e.preventDefault()
          setQuery("")
          ouvrirPalette()
          return
        }
        if (e.key === "g") {
          gPressedAtRef.current = Date.now()
          return
        }
        const since = Date.now() - gPressedAtRef.current
        if (since < 1200) {
          let target: string | null = null
          // POSTREVIEW Sprint 6 — g+m vers /maraichage (avant : "/" legacy)
          if (e.key === "m") target = "/maraichage"
          else if (e.key === "v") target = "/verger"
          else if (e.key === "e") target = "/elevage"
          else if (e.key === "c") target = "/comptabilite"
          if (target) {
            e.preventDefault()
            gPressedAtRef.current = 0
            router.push(target)
          }
        }
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, router, ouvrirPalette, fermerPalette])

  // Ferme la palette à chaque changement de route
  React.useEffect(() => {
    fermerPalette()
  }, [pathname, fermerPalette])

  // Accueil v2 (2026-10-09) : la barre de commande ouvre cette palette.
  React.useEffect(() => {
    window.addEventListener(EVENEMENT_OUVRIR_RECHERCHE, ouvrirPalette)
    return () => window.removeEventListener(EVENEMENT_OUVRIR_RECHERCHE, ouvrirPalette)
  }, [ouvrirPalette])

  // Debounce search
  React.useEffect(() => {
    setLoading(false)
    if (!open) return
    const q = query.trim()
    if (q.length < 2) {
      setReponse(null)
      return
    }
    // Invalider dès la prochaine frappe (avant son debounce), même si le
    // même texte est recherché à nouveau après une autre requête.
    let active = true
    const handle = setTimeout(async () => {
      setLoading(true)
      let items: SearchItem[] = []
      let echec = false
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`)
        if (!res.ok) throw new Error(`Recherche refusée (${res.status})`)
        items = (await res.json()).items || []
      } catch {
        echec = true
      }
      if (!active) return
      setReponse({ q, items, echec })
      setLoading(false)
    }, 200)
    return () => {
      active = false
      clearTimeout(handle)
    }
  }, [query, open])

  // Groupage par type pour cmdk
  const groups: Group[] = React.useMemo(() => {
    const m = new Map<string, SearchItem[]>()
    for (const it of reponse?.items ?? []) {
      if (!m.has(it.type)) m.set(it.type, [])
      m.get(it.type)!.push(it)
    }
    return Array.from(m.entries()).map(([type, items]) => ({ type, items }))
  }, [reponse])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-[100] bg-slate-900/40 backdrop-blur-sm flex items-start justify-center pt-24 px-4"
      onClick={fermerPalette}
    >
      <div
        ref={panneauRef}
        role="dialog"
        aria-modal="true"
        aria-label="Palette de recherche"
        onKeyDown={garderFocusDansPalette}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl"
      >
        {/* L'API recherche et autorise les résultats ; cmdk ne filtre que les actions rapides. */}
        <Command
          label="Recherche globale"
          shouldFilter={query.trim().length < 2}
          className="bg-white rounded-xl shadow-2xl overflow-hidden border border-slate-200"
        >
          <div className="flex items-center gap-2 px-3 border-b border-slate-200">
            <Search className="h-4 w-4 text-slate-400" />
            <Command.Input
              autoFocus
              placeholder="Rechercher une espèce, une variété, une planche, un animal, une facture..."
              value={query}
              onValueChange={setQuery}
              className="flex-1 h-12 outline-none text-sm bg-transparent"
            />
            {loading && <Loader2 className="h-4 w-4 animate-spin text-slate-400" />}
            <kbd className="text-[10px] bg-slate-100 text-slate-500 px-1.5 py-0.5 rounded">Esc</kbd>
          </div>
          <Command.List className="max-h-[60dvh] overflow-y-auto">
            {query.trim().length < 2 ? (
              <>
                {/* Accueil v2 : actions de saisie et assistant, avant toute recherche. */}
                <Command.Group heading="Actions" className="text-xs text-slate-500 px-2 pt-2 pb-1">
                  {[
                    { id: "assistant", label: "Demander à Gleba", sub: "Poser une question, dicter une saisie", action: () => ouvrirAssistant() },
                    { id: "tache", label: "Noter une tâche faite ou un arrosage", sub: "Tâches de la semaine", href: "/taches" },
                    { id: "recolte", label: "Saisir une récolte", sub: "Quantité, planche, date", href: "/maraichage/recoltes" },
                    pathname === "/interventions"
                      ? { id: "intervention", label: "Noter une intervention", sub: "Désherbage, traitement, taille, pincement…", action: () => ouvrirNouvelleIntervention() }
                      : { id: "intervention", label: "Noter une intervention", sub: "Désherbage, traitement, taille, pincement…", href: "/interventions?nouvelle=1" },
                    { id: "plan", label: "Ouvrir le plan de la ferme", sub: "Planches, arbres, objets", href: "/jardin" },
                    // Ticket QA cmv4zb9yy — le calendrier lunaire complet vit sur la page Météo (2026-10-12).
                    { id: "lune", label: "Calendrier lunaire", sub: "Phase du jour, jours feuille, fruit, racine, fleur", href: LIEN_CALENDRIER_LUNAIRE },
                  ].filter(action => peutEcrire || !["tache", "recolte", "intervention"].includes(action.id)).filter(action => action.id === "assistant" ? acces?.ia : Boolean(acces && (!action.href || operationPermise(acces, action.href, "GET")))).map((a) => (
                    <Command.Item
                      key={a.id}
                      value={`action ${a.label} ${a.sub}`}
                      onSelect={() => {
                        fermerPalette()
                        if (a.href) router.push(a.href)
                        else a.action?.()
                      }}
                      className="flex items-center gap-2 px-3 py-2 rounded-md cursor-pointer aria-selected:bg-slate-100 text-sm"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="font-medium text-slate-900 truncate">{a.label}</div>
                        <div className="text-xs text-slate-500 truncate">{a.sub}</div>
                      </div>
                      <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                    </Command.Item>
                  ))}
                </Command.Group>
                <div className="px-6 pb-5 pt-3 text-xs text-slate-500 text-center">
                  Tapez au moins 2 caractères pour chercher une espèce, une variété, une culture, un animal, une facture, un client…
                  Raccourcis : <kbd className="bg-slate-100 px-1 rounded">g</kbd>+
                  <kbd className="bg-slate-100 px-1 rounded">m/v/e/c</kbd> · navigation modules
                </div>
              </>
            ) : (
              <>
                <Command.Empty className="p-6 text-sm text-slate-500 text-center">
                  {reponse?.q !== query.trim() ? "Recherche en cours…"
                    : reponse.echec ? "La recherche n’a pas répondu. Réessayez dans un instant."
                    : `Aucun résultat pour « ${query} ».`}
                </Command.Empty>
                {groups.map((g) => (
                  <Command.Group key={g.type} heading={g.type} className="text-xs text-slate-500 px-2 pt-2 pb-1">
                    {g.items.map((it) => (
                      <Command.Item
                        key={it.id}
                        // L'identifiant : deux résultats au même libellé (l'espèce Gleba et la
                        // sienne) partageaient leur valeur, et les flèches n'allaient pas plus loin.
                        value={it.id}
                        onSelect={() => {
                          router.push(it.href)
                          fermerPalette()
                        }}
                        className="flex items-center gap-2 px-3 py-2 rounded-md cursor-pointer aria-selected:bg-slate-100 text-sm"
                      >
                        <div className="flex-1 min-w-0">
                          <div className="font-medium text-slate-900 truncate">{it.label}</div>
                          {it.sub && <div className="text-xs text-slate-500 truncate">{it.sub}</div>}
                        </div>
                        <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                      </Command.Item>
                    ))}
                  </Command.Group>
                ))}
              </>
            )}
          </Command.List>
        </Command>
      </div>
    </div>
  )
}
