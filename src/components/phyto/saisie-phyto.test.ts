import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { isValidElement, type ReactElement, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"

const hooks = vi.hoisted(() => ({ index: 0, states: [] as unknown[], toast: vi.fn(), interventions: [] as unknown[], registre: null as unknown }))
// Même banc de hooks que CalendrierLunaire.test.ts : vrais composants et
// gestionnaires, aucun serveur ni navigateur. Les effets réseau sont neutralisés.
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: <T,>(initial: T | (() => T)) => {
    const index = hooks.index++
    if (!(index in hooks.states)) hooks.states[index] = typeof initial === "function" ? (initial as () => T)() : initial
    return [hooks.states[index], (next: T | ((old: T) => T)) => {
      hooks.states[index] = typeof next === "function" ? (next as (old: T) => T)(hooks.states[index] as T) : next
    }]
  },
  useEffect: () => {},
  useMemo: <T,>(fn: () => T) => fn(),
  useCallback: <T,>(fn: T) => fn,
  useRef: <T,>(value: T) => ({ current: value }),
  useId: () => "phyto-test",
}))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "ferme-fictive" } } }) }))
// La liste du registre, sans passer par le réseau ni par un état de plus.
vi.mock("@/hooks/use-chargement", async (original) => ({
  ...(await original<object>()),
  useChargement: (cle: string | null) => ({
    donnees: cle?.startsWith("/api/verger/registre-phyto") ? hooks.registre : { data: hooks.interventions, stats: null },
    enChargement: false, erreur: null, recharger: vi.fn(),
  }),
}))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: hooks.toast }) }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock("@/components/shell/AppHeader", () => ({ AppHeader: () => null }))
// useDevise() appelle useState : sans ce mock, il décale les index du banc de hooks ci-dessus (B1, PR #85).
vi.mock("@/hooks/use-devise", () => ({ useDevise: () => "EUR" }))
vi.mock("@/components/exploitation/ZoneSaisie", async (importOriginal) => ({ ...(await importOriginal<object>()), usePeutEcrire: () => true }))

import InterventionsPage from "@/app/interventions/page"
import { SanteTab } from "@/components/verger/SanteTab"
import { ChampCible } from "@/components/verger/ChoixCible"
import { DarField } from "./DarField"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { MotifRectificationField } from "./MotifRectificationField"

type Props = Record<string, unknown> & { children?: ReactNode; actions?: ReactNode }
type Element = ReactElement<Props>
function elements(root: ReactNode): Element[] {
  if (Array.isArray(root)) return root.flatMap(elements)
  if (!isValidElement<Props>(root)) return []
  return [root, ...elements(root.props.children), ...elements(root.props.actions)]
}
function find(root: ReactNode, predicate: (e: Element) => boolean): Element {
  const found = elements(root).find(predicate)
  expect(found, "contrôle présent dans le vrai formulaire").toBeDefined()
  return found!
}
function change(element: Element, value: string) {
  const onChange = element.props.onChange as (event: { target: { value: string } }) => void
  onChange({ target: { value } })
}
/** L'arbre 7, dans la liste des arbres et des lots. */
function choisirArbre(root: ReactNode) {
  ;(find(root, (e) => e.type === ChampCible).props.onChange as (valeur: string) => void)("7")
}
function rerender(component: () => ReactNode) {
  hooks.index = 0
  return component()
}
function subTab(name: string): () => ReactNode {
  const element = find(SanteTab(), (e) => typeof e.type === "function" && e.type.name === name)
  return () => (element.type as (props: Props) => ReactNode)(element.props)
}
const observation = {
  id: 41, arbreId: 7, date: "2026-01-02T00:00:00.000Z", type: "maladie",
  methodeTraitement: "biologique_purin", produit: "Purin d’ortie", doseAppliquee: 2,
  uniteDose: "L/ha", dar: 0, gravite: "faible", resolu: false,
  arbre: { id: 7, nom: "Pommier fictif", type: "pommier", espece: "Pommier" },
}
const intervention = {
  ...observation, type: "traitement_phyto", fait: true, source: "intervention",
  produitPhyto: observation.produit, cultureId: null, plancheId: null,
}
const famille = { total: 0, aCompleter: 0 }
const registre = (observations: (typeof observation)[]) => ({
  lignes: observations.map((o) => ({
    source: "observation_sante", sourceId: o.id, date: o.date.slice(0, 10), arbre: o.arbre.nom, cible: null, famille: "biologique", methode: o.methodeTraitement,
    libelleMethode: "Biologique", produit: o.produit, action: null, numAMM: null, dose: o.doseAppliquee, uniteDose: o.uniteDose, dar: o.dar,
    zntDistanceM: null, zntRespectee: null, manques: [], observation: o,
  })),
  page: 1, pages: 1, nombre: observations.length,
  stats: { total: observations.length, aCompleter: 0, futurs: 0, familles: { chimique: famille, biologique: famille, mecanique: famille, autre: famille } },
})
const submit = async (root: ReactNode, index = 0) => {
  const form = elements(root).filter((e) => e.type === "form")[index]
  expect(form).toBeDefined()
  await (form.props.onSubmit as (e: { preventDefault: () => void }) => Promise<void>)({ preventDefault() {} })
}
const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ error: "Réponse fictive" }), { status: 400 }))
function body() {
  expect(fetchMock).toHaveBeenCalledTimes(1)
  return JSON.parse(fetchMock.mock.calls[0][1]!.body as string) as Record<string, unknown>
}
function selectPurin(root: ReactNode) {
  const methode = find(root, (e) => typeof e.props.onValueChange === "function" &&
    elements(e.props.children).some((child) => child.props.value === "biologique_purin"))
  ;(methode.props.onValueChange as (v: string) => void)("biologique_purin")
}
function changeDar(root: ReactNode, value: string) {
  const champ = find(root, (e) => e.type === DarField)
  const props = champ.props as unknown as Parameters<typeof DarField>[0]
  const rendered = DarField(props)
  expect(renderToStaticMarkup(rendered)).toContain("0 = aucun délai")
  change(find(rendered, (e) => e.type === ChampNombre), value)
}
function changeMotif(root: ReactNode, value: string) {
  const champ = find(root, (e) => e.type === MotifRectificationField)
  const rendered = MotifRectificationField(champ.props as unknown as Parameters<typeof MotifRectificationField>[0])
  expect(renderToStaticMarkup(rendered)).toContain("Motif de la rectification")
  const input = find(rendered, (e) => e.props.maxLength === 500)
  expect(input.props.required).toBe(true)
  change(input, value)
}

beforeEach(() => {
  hooks.index = 0
  hooks.states = []
  hooks.interventions = []
  hooks.registre = registre([])
  hooks.toast.mockClear()
  fetchMock.mockClear()
  vi.stubGlobal("fetch", fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe("Intervention maraîchère (traitement_phyto, purin sans sélecteur de méthode)", () => {
  function creer() {
    let root = rerender(InterventionsPage)
    const type = find(root, (e) => e.type === "select" && elements(e.props.children).some((c) => c.props.value === "traitement_phyto"))
    change(type, "traitement_phyto")
    root = rerender(InterventionsPage)
    change(find(root, (e) => e.props.placeholder === "Nom commercial"), "Purin d’ortie")
    return rerender(InterventionsPage)
  }
  it.each(["", "0"])("DAR visible avec aide, saisie %j préservée dans la requête", async (dar) => {
    changeDar(creer(), dar)
    await submit(rerender(InterventionsPage))
    expect(body().dar).toBe(dar === "" ? null : 0)
    expect(body().motif).toBeUndefined()
  })
  it("ne demande pas de motif pour corriger un traitement encore planifié", async () => {
    creer()
    hooks.interventions = [{ ...intervention, fait: false }]
    let root = rerender(InterventionsPage)
    ;(find(root, (e) => e.props.title === "Modifier").props.onClick as () => void)()
    root = rerender(InterventionsPage)
    expect(elements(root).some((e) => e.type === MotifRectificationField)).toBe(false)
    await submit(root)
    expect(body()).toMatchObject({ id: 41, fait: false, dar: 0 })
    expect(body().motif).toBeUndefined()
  })
  it("demande le motif d’un traitement réalisé et l’envoie même en décochant réalisé", async () => {
    creer()
    hooks.interventions = [intervention]
    let root = rerender(InterventionsPage)
    ;(find(root, (e) => e.props.title === "Modifier").props.onClick as () => void)()
    root = rerender(InterventionsPage)
    expect(find(root, (e) => e.type === DarField).props.value).toBe("0")
    // La dose est un champ décimal en texte depuis D362 : plus de `step`.
    ;(find(root, (e) => e.props.name === "doseAppliquee" && e.props.value === "2").props.onValeur as (v: string) => void)("3")
    root = rerender(InterventionsPage)
    changeMotif(root, "   ")
    await submit(rerender(InterventionsPage))
    expect(fetchMock).not.toHaveBeenCalled()
    root = rerender(InterventionsPage)
    ;(find(root, (e) => e.props.type === "checkbox").props.onChange as (e: { target: { checked: boolean } }) => void)({ target: { checked: false } })
    root = rerender(InterventionsPage)
    changeMotif(root, "  Correction de dose  ")
    await submit(rerender(InterventionsPage))
    expect(body()).toMatchObject({ id: 41, motif: "Correction de dose", dar: 0, fait: false, doseAppliquee: "3" })
    expect(fetchMock.mock.calls[0][1]?.method).toBe("PATCH")
  })
})

describe("Observation santé", () => {
  const component = subTab("ObservationsSubTab")
  function creer() {
    let root = rerender(component)
    choisirArbre(root)
    root = rerender(component)
    change(find(root, (e) => e.props.name === "type"), "maladie")
    root = rerender(component)
    selectPurin(root)
    return rerender(component)
  }
  it.each(["", "0"])("purin/décoction : DAR visible avec aide et saisie %j envoyée", async (dar) => {
    changeDar(creer(), dar)
    await submit(rerender(component))
    expect(body().dar).toBe(dar === "" ? null : 0)
  })
  it("modification d’un traitement : motif requis et transmis", async () => {
    rerender(component)
    hooks.states[0] = [observation]
    hooks.states[3] = false
    let root = rerender(component)
    // Le bouton Modifier contient le crayon ; son gestionnaire réel ouvre la fiche.
    const button = find(root, (e) => typeof e.props.onClick === "function" && elements(e.props.children).some((c) => c.props.className === "h-4 w-4 text-lime-600"))
    ;(button.props.onClick as () => void)()
    root = rerender(component)
    expect(find(root, (e) => e.type === DarField).props.value).toBe("0")
    change(find(root, (e) => e.props.value === "2" && e.props.step === "0.01"), "3")
    root = rerender(component)
    changeMotif(root, "   ")
    await submit(rerender(component))
    expect(fetchMock).not.toHaveBeenCalled()
    changeMotif(rerender(component), "Correction de dose")
    await submit(rerender(component))
    expect(body()).toMatchObject({ motif: "Correction de dose", dar: 0, doseAppliquee: "3" })
    expect(fetchMock.mock.calls[0][0]).toBe("/api/arbres/observations/41")
    expect(fetchMock.mock.calls[0][1]?.method).toBe("PUT")
  })
  it("une ancienne observation datée de l’avenir reste corrigeable : le champ date accepte sa date", () => {
    rerender(component)
    hooks.states[0] = [{ ...observation, date: "2999-05-04T00:00:00.000Z" }]
    hooks.states[3] = false
    const champDate = () => find(rerender(component), (e) => e.props.id === "sante-date")
    expect(String(champDate().props.max) < "2999-01-01").toBe(true)
    ;(find(rerender(component), (e) => typeof e.props.onClick === "function" && elements(e.props.children).some((c) => c.props.className === "h-4 w-4 text-lime-600")).props.onClick as () => void)()
    expect(champDate().props).toMatchObject({ value: "2999-05-04", max: "2999-05-04" })
  })
})

describe("Registre phyto du verger", () => {
  const component = subTab("RegistrePhytoSubTab")
  it.each(["", "0"])("ajout purin/décoction : DAR visible avec aide et saisie %j envoyée", async (dar) => {
    let root = rerender(component)
    choisirArbre(root)
    root = rerender(component)
    // Le second formulaire est l’ajout ; le premier est l’édition.
    const addForm = elements(root).filter((e) => e.type === "form")[1]
    selectPurin(addForm)
    root = rerender(component)
    changeDar(elements(root).filter((e) => e.type === "form")[1], dar)
    await submit(rerender(component), 1)
    expect(body().dar).toBe(dar === "" ? null : 0)
  })
  it.each(["", "0"])("édition : DAR %j, motif requis et conservé après changement de méthode", async (dar) => {
    hooks.registre = registre([observation])
    let root = rerender(component)
    const button = find(root, (e) => typeof e.props.onClick === "function" && elements(e.props.children).some((c) => c.props.className === "h-4 w-4 text-lime-600"))
    ;(button.props.onClick as () => void)()
    root = rerender(component)
    changeDar(elements(root).filter((e) => e.type === "form")[0], dar)
    root = rerender(component)
    const form = elements(root).filter((e) => e.type === "form")[0]
    changeMotif(form, "   ")
    await submit(rerender(component))
    expect(fetchMock).not.toHaveBeenCalled()
    const methode = find(form, (e) => typeof e.props.onValueChange === "function" &&
      elements(e.props.children).some((c) => c.props.value === "biologique_purin"))
    ;(methode.props.onValueChange as (v: string) => void)("mecanique_manuel")
    changeMotif(rerender(component), "  Correction de dose  ")
    await submit(rerender(component))
    // Une action mécanique n'a ni produit ni délai : ils partent avec l'ancienne méthode.
    expect(body()).toMatchObject({ motif: "Correction de dose", methodeTraitement: "mecanique_manuel", produit: null, dar: null })
    expect(fetchMock.mock.calls[0][1]?.method).toBe("PUT")
  })
  /** Ouvre la ligne dans le dialogue de correction du registre. */
  function corriger(ligne: typeof observation) {
    hooks.registre = registre([ligne])
    const root = rerender(component)
    const bouton = find(root, (e) => typeof e.props.onClick === "function" && elements(e.props.children).some((c) => c.props.className === "h-4 w-4 text-lime-600"))
    ;(bouton.props.onClick as () => void)()
    return rerender(component)
  }
  it.each(["", "0"])("édition sans changer de méthode : DAR %j conservé", async (dar) => {
    changeDar(elements(corriger(observation)).filter((e) => e.type === "form")[0], dar)
    changeMotif(elements(rerender(component)).filter((e) => e.type === "form")[0], "Délai relu")
    await submit(rerender(component))
    expect(body()).toMatchObject({ produit: "Purin d’ortie", dar: dar === "" ? null : 0 })
  })
  it("une ancienne carence qui porte un produit se corrige sans le perdre", async () => {
    const root = corriger({ ...observation, type: "carence", methodeTraitement: "chimique_conventionnel", numAMM: "2210548" } as typeof observation)
    expect(renderToStaticMarkup(root as ReactElement)).not.toContain("Cette correction retire")
    changeMotif(elements(root).filter((e) => e.type === "form")[0], "Dose relue")
    await submit(rerender(component))
    expect(body()).toMatchObject({ methodeTraitement: "chimique_conventionnel", produit: "Purin d’ortie", numAMM: "2210548", doseAppliquee: "2", uniteDose: "L/ha", dar: 0 })
  })
})
