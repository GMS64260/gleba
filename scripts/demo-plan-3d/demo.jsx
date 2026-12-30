import React from "react"
import { createRoot } from "react-dom/client"
import * as THREE from "three"
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js"
import {
  Sprout,
  Sun,
  Play,
  Pause,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  CalendarDays,
  Trees,
  Scan,
  Tags,
  RotateCw,
  ArrowLeftRight,
  Layers,
  X,
  Leaf,
  CloudSun,
  Plus,
  Minus,
} from "lucide-react"
import App from "../../src/components/garden/garden3d/Garden3DScene"
import { contacts, implantation } from "../../src/components/garden/garden3d/implantation"
import { periodeVariete3D, useCatalogue3D, varietes3D } from "../../src/components/garden/garden3d/modeles"
import { saisonArbre } from "../../src/components/garden/garden3d/saisons"
import { visiteDePlanche } from "../../src/components/garden/garden3d/visite"
import { decalerJoursCivils, ecartJoursCivils, rangJourAnnee } from "../../src/lib/dates/jours-civils"
import { semaineVersDate } from "../../src/lib/cultures/dates-itp"
import { jourLocalISO } from "../../src/lib/jour-civil"
import { arbre } from "../../src/components/garden/garden3d/verger"
import { partOmbre } from "./ombre"
import { Bordures } from "./Bordures"
import { scenario, jardinAu, premiereRencontre, jalons } from "./jardin"

THREE.DefaultLoadingManager.setURLModifier((url) => {
  if (Object.hasOwn(window.mats, url)) return window.mats[url]
  if (/^(blob:|data:)/.test(url)) return url
  if (/^\/dl\/plan-3d\/modeles\/[a-f0-9]{24}\.glb$/.test(url)) return url
  throw Error("Fichier externe")
})

const mois = ["Jan", "Fév", "Mar", "Avr", "Mai", "Juin", "Juil", "Août", "Sep", "Oct", "Nov", "Déc"]
const saisons = ["Hiver", "Printemps", "Été", "Automne", "Hiver"]
const format = (date, large = false) =>
  date.toLocaleDateString(
    "fr-FR",
    large ? { day: "numeric", month: "long", year: "numeric" } : { day: "numeric", month: "short" },
  )
const midi = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12)
const saison = (d) => saisons[Math.floor((d.getMonth() + 1) / 3)]
const texteDelai = (delta) => {
  if (!delta) return "Aujourd’hui"
  const n = Math.abs(delta)
  const t = n < 60 ? n + " j" : Math.round(n / 30.44) + " mois"
  return delta < 0 ? "il y a " + t : "dans " + t
}
function pret() {
  document.getElementById("attente").hidden = true
}
const parametres = new URLSearchParams(location.search)
const entree = parametres.get("vue")
const vueInitiale = ["mixtes", "ombres", "verger"].includes(entree) ? entree : "ensemble"
function dateInitiale(aujourdhui) {
  const dateDemandee = parametres.get("date")
  if (dateDemandee === "aujourdhui") return aujourdhui
  if (/^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/.test(dateDemandee)) {
    const d = new Date(dateDemandee + "T12:00:00")
    if (jourLocalISO(d) === dateDemandee) return d
  }
  if (aujourdhui.getMonth() >= 5 && aujourdhui.getMonth() <= 8) return aujourdhui
  return new Date(aujourdhui.getFullYear() + (aujourdhui.getMonth() > 8 ? 1 : 0), 7, 18, 12)
}
function jalonsVerger(annee, sujet) {
  const cerisier = sujet.especeId === "Cerisier"
  const jour = (mois, j) => new Date(annee, mois, j, 12)
  const lundi = (semaine) => midi(semaineVersDate(annee, semaine))
  const debut = sujet.periodeRecolteVariete?.semaineRecolte
  let verts = jour(cerisier ? 4 : 6, 15)
  let recolte = jour(cerisier ? 5 : 8, 15)
  let dernier = ["Automne", jour(9, 25)]
  if (debut) {
    recolte = lundi(debut)
    // Se caler sur les stades dessinés, y compris si une pomme tardive
    // reste sur l’arbre jusqu’au repos hivernal.
    const semaines = Array.from({ length: 52 }, (_, i) => i + 1)
    const vertes = semaines.filter((s) => s < debut && saisonArbre(s, sujet).saison === 4)
    verts = vertes.length ? lundi(vertes[Math.floor(vertes.length / 2)]) : null
    const automne = semaines.find((s) => s > debut && saisonArbre(s, sujet).saison === 6)
    if (automne) {
      const premiereDate = lundi(automne)
      if (premiereDate > dernier[1]) dernier = ["Automne", premiereDate]
    } else {
      const fin = semaines.find((s) => s > debut && !saisonArbre(s, sujet).espece)
      dernier = fin ? ["Fin de récolte", lundi(fin)] : null
    }
  }
  return [
    ["Repos", jour(0, 15)],
    ["Fleurs", jour(3, cerisier ? 3 : 21)],
    verts && ["Fruits verts", verts],
    ["Récolte", recolte],
    dernier,
  ].filter(Boolean)
}
function Vue() {
  const catalogue = useCatalogue3D(location.protocol !== "file:")
  const [blender, activerBlender] = React.useState(true)
  const [choix, choisirVarietes] = React.useState({})
  const [reduit, reduire] = React.useState(false)
  const [numero, setNumero] = React.useState(0)
  const [etiquettes, affiche] = React.useState(false)
  const [angle, tourne] = React.useState(false)
  const [aujourdhui, actualiser] = React.useState(() => midi(new Date()))
  const [date, choisir] = React.useState(() => dateInitiale(aujourdhui))
  const [lecture, lire] = React.useState(false)
  const [heure, eclairer] = React.useState(15)
  const [planche, selection] = React.useState(vueInitiale === "mixtes" ? "p7" : null)
  const [vue, naviguer] = React.useState(vueInitiale)
  const [cerisier, choisirArbre] = React.useState(false)
  const [index, cibler] = React.useState(0)
  const [proche, rapprocher] = React.useState(false)
  const [version, rafraichir] = React.useState(0)
  const [info, setInfo] = React.useState("")
  const [message, setMessage] = React.useState("")
  const [modele, charge] = React.useState(null)
  const [analyse, analyser] = React.useState(true)
  const annee = date.getFullYear()
  const dernier = rangJourAnnee(new Date(annee, 11, 31, 12))
  const jour = rangJourAnnee(date)
  const delta = ecartJoursCivils(aujourdhui, date)
  const reference = React.useMemo(() => scenario(numero, annee), [numero, annee])
  const projection = React.useMemo(() => jardinAu(reference, date), [reference, date])
  const parcelle = React.useMemo(() => ({
    ...projection,
    planches: projection.planches.map((p) => ({
      ...p,
      cultures: p.cultures.map((c) => ({ ...c, varieteId: choix[c.espece.id] ?? null })),
    })),
    arbres: projection.arbres.map((a) => {
      const variete = choix[a.especeId] ?? null
      return { ...a, variete, periodeRecolteVariete: periodeVariete3D(catalogue, a.especeId, variete) }
    }),
  }), [projection, choix, catalogue])
  const cible = parcelle.planches.find((p) => p.id === planche)
  const culture = cible?.cultures[index]
  const nom = culture?.espece.nom
  const mixte = cible?.cultures.length > 1
  const jal = React.useMemo(() => (culture ? jalons(culture) : []), [culture])
  const stade = jal.filter((_, i) => i < jal.length - 1).findLastIndex(([, d]) => d <= date)
  const debut = React.useMemo(
    () => premiereRencontre(reference.planches.find((p) => p.id === planche)),
    [reference, planche],
  )
  const depassement = mixte ? Math.max(0, ...contacts(implantation(cible)).map((c) => c.recouvrement)) : 0
  React.useEffect(() => {
    if (proche === "levee" && (culture?.croissance > 0.19 || !culture?.present)) rapprocher(false)
  }, [culture, proche])
  const decaler = (j) => {
    lire(false)
    choisir(decalerJoursCivils(date, j))
  }
  const montrer = (d) => {
    lire(false)
    choisir(d)
  }
  const changerVue = (v, id = null) => {
    tourne(false)
    reduire(false)
    rapprocher(false)
    cibler(0)
    selection(id)
    naviguer(v)
    analyser(true)
    rafraichir((k) => k + 1)
  }
  const pointer = React.useCallback((p) => changerVue(p.cultures.length > 1 ? "mixtes" : "culture", p.id), [])
  const cultureId = proche ? culture?.id : null
  const position = React.useMemo(() => {
    // Le centre d'intérêt reste au même endroit pendant la lecture du calendrier.
    const p = reference.planches.find((p) => p.id === planche)
    const a = reference.arbres[vue === "verger" && cerisier ? 1 : 0]
    if (p) {
      const large = p.cultures.length > 1
      if (proche) {
        const c = p.cultures[index].find((c) => c.id === cultureId) ?? p.cultures[index][0]
        const candidats = implantation({
          ...p,
          cultures: p.cultures.map((l, i) => ({ ...(i === index ? c : l[0]), croissance: 1 })),
        })
          .filter((lot) => lot.culture.id === c.id)
          .flatMap((lot) => lot.instances)
        const pied = candidats.sort((a, b) => Math.abs(a.z) - Math.abs(b.z))[0]
        if (pied) {
          const taille = proche === "levee" ? 0.04 : c.espece.etalement
          const haut = ["Tomate", "Maïs"].includes(c.espece.nom)
          return {
            x: p.posX + p.largeur / 2 + pied.x,
            z: p.posY + p.longueur / 2 + pied.z,
            hauteur: 0.105 + taille * (haut ? 0.76 : 0.33),
            recul: [0.08 + taille * 0.3, 0.26 + taille * (haut ? 0.3 : 0.7), 0.29 + taille * 1.1],
          }
        }
      }
      return {
        x: p.posX + p.largeur / 2,
        z: debut?.z ?? p.posY + p.longueur * 0.57,
        hauteur: large ? 0.22 : 0.34,
        recul: large ? [0.19, 2.52, 1.14] : [0.75, 0.71, 1.6],
      }
    }
    if (vue === "verger") return { x: a.posX, z: a.posY, hauteur: a.envergure * 0.54, recul: [-2.9, 1.16, 4.6] }
    if (vue === "ombres") return { x: a.posX + 1.6, z: a.posY - 1.1, hauteur: 0.35, recul: [0.55, 10.8, 4.25] }
    return numero
      ? { x: 2.9, z: 5.2, hauteur: 0.25, recul: [5.5, 8.5, 10.8] }
      : { x: 4.9, z: 13.6, hauteur: 0.3, recul: [12.3, 17.1, 19.8] }
  }, [numero, planche, vue, reference, proche, index, debut, cerisier, cultureId])
  const {
    x,
    z,
    hauteur,
    recul: [dx, dy, dz],
  } = position
  const cadrage = React.useMemo(
    () => ({ x, z, hauteur, recul: [dx, dy, dz], version }),
    [x, z, hauteur, dx, dy, dz, version],
  )
  // La planche sous tunnel se montre abri ouvert ; la page place elle-même la caméra.
  const visite = React.useMemo(() => {
    const p = reference.planches.find((p) => p.id === planche)
    const abri = p && visiteDePlanche(p, reference.objets)
    return abri ? { ...abri, trajet: false } : null
  }, [reference, planche])
  React.useEffect(() => {
    const timer = setInterval(
      () => actualiser((avant) => (jourLocalISO(avant) !== jourLocalISO(new Date()) ? midi(new Date()) : avant)),
      60000,
    )
    return () => clearInterval(timer)
  }, [])
  React.useEffect(() => {
    if (!lecture) return
    const t = setTimeout(() => choisir(decalerJoursCivils(date, 7)), 640)
    return () => clearTimeout(t)
  }, [lecture, date])
  async function ouvrir(e) {
    const file = e.target.files[0]
    e.target.value = ""
    if (!nom || !file) return
    try {
      if (file.size > 15e6) throw Error("Le fichier dépasse 15 Mo.")
      const buf = await file.arrayBuffer()
      const header = new DataView(buf)
      if (header.getUint32(0, true) !== 0x46546c67 || header.getUint32(4, true) !== 2)
        throw Error("Choisis un GLB 2.0.")
      const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, header.getUint32(12, true))))
      if ([...(json.buffers || []), ...(json.images || [])].some((item) => item.uri))
        throw Error("Le GLB doit contenir toutes ses textures et géométries.")
      const { scene } = await new GLTFLoader().parseAsync(buf, "")
      let tris = 0
      scene.traverse((m) => {
        if (m.isMesh) {
          tris += (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3
          m.geometry.dispose()
          for (const mat of [m.material].flat()) {
            for (const t of Object.values(mat)) if (t?.isTexture) t.dispose()
            mat.dispose()
          }
        }
      })
      if (!tris || tris > 30000) throw Error("Utilise un plant de 1 à 30 000 triangles.")
      if (modele) URL.revokeObjectURL(modele.url)
      const essai = { nom, url: URL.createObjectURL(file) }
      charge(essai)
      activerBlender(true)
      setMessage("")
      setInfo(nom + " · " + Math.round(tris).toLocaleString("fr-FR") + " triangles par pied")
    } catch (error) {
      setMessage("Import impossible. " + error.message)
    }
  }
  function retirer() {
    if (modele) URL.revokeObjectURL(modele.url)
    charge(null)
    setInfo("")
    setMessage("")
  }
  const mixtes = parcelle.planches
    .filter((p) => p.cultures.length > 1)
    .sort(
      (a, b) => Number(b.cultures[0].espece.nom === "Courgette") - Number(a.cultures[0].espece.nom === "Courgette"),
    )
  const prochaine = mixtes[(mixtes.indexOf(cible) + 1) % mixtes.length]
  const pommier = saisonArbre(parcelle.semaine, parcelle.arbres[0])
  const arbreTemoin = reference.arbres[0]
  const temoin = reference.planches[numero ? 4 : 7]
  const ombres = vue === "ombres"
  const couronne = React.useMemo(
    () => (ombres ? arbre(arbreTemoin.type, arbreTemoin.id % 3, true, pommier.saison, pommier.espece) : null),
    [ombres, arbreTemoin, pommier.saison, pommier.espece],
  )
  React.useEffect(() => () => couronne?.dispose(), [couronne])
  const part = couronne
    ? partOmbre(couronne, arbreTemoin, temoin, parcelle.semaine, heure, parcelle.jourAnnee)
    : null
  const sujet = parcelle.arbres[cerisier ? 1 : 0]
  const fruitier = cerisier ? saisonArbre(parcelle.semaine, sujet) : pommier
  const especeId = vue === "verger" ? sujet.especeId : culture?.espece.id
  const varietes = especeId ? varietes3D(catalogue, especeId) : []
  const essaiLocal = modele && modele.nom === especeId
  const selecteur = catalogue && especeId && (
    <label className="ligne varietes">
      Variété
      <select
        aria-label={"Variété de " + especeId}
        value={essaiLocal ? "" : choix[especeId] ?? ""}
        disabled={essaiLocal || !varietes.length}
        onChange={(e) => {
          const id = e.target.value || null
          choisirVarietes((avant) => ({ ...avant, [especeId]: id }))
          activerBlender(true)
        }}
      >
        <option value="">{essaiLocal ? "GLB local" : "Modèle générique"}</option>
        {!essaiLocal && varietes.map((id) => <option key={id} value={id}>{id}{catalogue.get(especeId)?.varietes.get(id)?.partage ? " · modèle partagé" : ""}</option>)}
      </select>
    </label>
  )
  const replier = (
    <button
      className="replier"
      aria-expanded={!reduit}
      aria-label={reduit ? "Déplier le panneau" : "Replier le panneau"}
      onClick={() => reduire(!reduit)}
    >
      {reduit ? <ChevronDown /> : <ChevronUp />}
    </button>
  )
  const fruits = cerisier ? "Cerises" : "Pommes"
  const phases = [
    "Repos hivernal",
    "Bourgeons",
    "Floraison",
    "Jeunes feuilles",
    fruits + " vertes",
    fruitier.espece ? fruits + " mûres" : "Après récolte",
    "Feuillage d’automne",
  ]
  const changerAnnee = (n) => montrer(new Date(annee + n, date.getMonth(), date.getDate(), 12))
  const changerJour = (j) => montrer(new Date(annee, 0, j + 1, 12))
  return (
    <>
      <div className="garden">
        <App
          apercu={blender ? modele : null}
          catalogue={ombres || !blender ? undefined : catalogue}
          chargeCatalogue={false}
          data={parcelle}
          autoRotate={angle}
          showLabels={etiquettes}
          selectedPlancheId={ombres ? temoin.id : planche}
          onSelectPlanche={pointer}
          paysage
          heureSolaire={heure}
          cadrage={cadrage}
          visite={visite}
          voirContacts={mixte && analyse}
          onReady={pret}
        >
          {!numero && <Bordures semaine={parcelle.semaine} />}
        </App>
      </div>
      <header>
        <div className="brand bloc">
          <Sprout />
          <strong>Gleba</strong>
          <select
            aria-label="Jardin de démonstration"
            value={numero}
            onChange={(e) => {
              changerVue("ensemble")
              setNumero(+e.target.value)
              retirer()
            }}
          >
            <option value="0">Grand potager</option>
            <option value="1">Petit potager</option>
          </select>
        </div>
        <nav className="bloc">
          {[
            [Scan, "ensemble", "Ensemble"],
            [Layers, "mixtes", "Mixtes"],
            [Trees, "verger", "Verger"],
            [CloudSun, "ombres", "Ombres"],
          ].map(([Icon, v, t]) => (
            <button
              key={v}
              aria-pressed={vue === v}
              onClick={() => changerVue(v, v === "mixtes" ? prochaine.id : null)}
            >
              <Icon />
              {t}
            </button>
          ))}
        </nav>
        <div className="bloc outils">
          {(catalogue || modele) && !ombres && (
            <button
              className="comparer"
              aria-pressed={blender}
              aria-label="Comparer les rendus Blender et procédural"
              title={blender ? "Voir le rendu procédural" : "Voir les modèles Blender"}
              onClick={() => activerBlender(!blender)}
            >
              <ArrowLeftRight />
              {blender ? "Blender" : "Procédural"}
            </button>
          )}
          <button
            aria-pressed={etiquettes}
            title="Étiquettes"
            aria-label="Étiquettes"
            onClick={() => affiche(!etiquettes)}
          >
            <Tags />
          </button>
          <button aria-pressed={angle} title="Rotation" aria-label="Rotation" onClick={() => tourne(!angle)}>
            <RotateCw />
          </button>
        </div>
      </header>
      {(cible || vue === "verger" || vue === "ombres" || modele || message) && (
        <aside className={reduit ? "bloc reduit" : "bloc"}>
          <button className="fermer" aria-label="Revenir à l’ensemble" onClick={() => changerVue("ensemble")}>
            <X />
          </button>
          {cible && (
            <>
              <div className="titre">
                {replier}
                <Leaf />
                {cible.nom} · {mixte ? "Association" : cible.type}
                <button
                  className="lien"
                  onClick={() => rapprocher(proche ? false : culture.croissance < 0.18 ? "levee" : "adulte")}
                >
                  {proche ? "Voir le rang" : "Gros plan"}
                </button>
              </div>
              <div className="ligne cultures">
                {cible.cultures.map((c, i) => (
                  <button
                    key={c.id}
                    aria-pressed={index === i}
                    onClick={() => {
                      cibler(i)
                      rapprocher(false)
                    }}
                  >
                    {c.espece.nom}
                  </button>
                ))}
                <button
                  className="glb"
                  title="Essayer un modèle Blender sur cette culture"
                  onClick={() => document.getElementById("modele").click()}
                >
                  Essayer un GLB
                </button>
              </div>
              {selecteur}
              <div className="jalons">
                {jal.map(([etape, d], i) => (
                  <button
                    key={etape}
                    aria-pressed={
                      (i === stade && date < jal.at(-1)[1]) || (i === jal.length - 1 && date >= jal.at(-1)[1])
                    }
                    onClick={() => {
                      montrer(d)
                      rapprocher(etape === "Levée" ? "levee" : false)
                      rafraichir((k) => k + 1)
                    }}
                  >
                    {etape}
                    <small>{format(d)}</small>
                  </button>
                ))}
              </div>
              {mixte && (
                <div className="analyse">
                  <div className="ligne">
                    <button className="contact" aria-pressed={analyse} onClick={() => analyser(!analyse)}>
                      <i />
                      Chevauchements
                    </button>
                    {mixtes.length > 1 && (
                      <button onClick={() => changerVue("mixtes", prochaine.id)}>
                        Autre duo
                        <ChevronRight />
                      </button>
                    )}
                  </div>
                  <p>
                    {depassement > 0
                      ? depassement < 0.01
                        ? "Chevauchement estimé inférieur à 1 cm. "
                        : "Chevauchement estimé jusqu’à " + Math.round(depassement * 100) + " cm. "
                      : "Feuillages séparés à cette date. "}
                    {debut ? (
                      <button
                        className="lien"
                        onClick={() => {
                          montrer(debut.date)
                          analyser(true)
                          rapprocher(false)
                          rafraichir((k) => k + 1)
                        }}
                      >
                        Premier contact estimé le {format(debut.date)}
                      </button>
                    ) : (
                      "Aucun contact estimé cette année."
                    )}
                  </p>
                </div>
              )}
            </>
          )}
          {vue === "verger" && (
            <>
              <div className="titre">
                {replier}
                <Trees />
                <select
                  aria-label="Arbre du verger"
                  value={cerisier ? 1 : 0}
                  onChange={(e) => choisirArbre(+e.target.value === 1)}
                >
                  <option value="0">Pommier</option>
                  <option value="1">Cerisier</option>
                </select>{" "}
                · {phases[fruitier.saison]}
              </div>
              {selecteur}
              <div className="jalons">
                {jalonsVerger(annee, sujet).map(([t, d]) => (
                  <button key={t} onClick={() => montrer(d)}>
                    {t}
                    <small>{format(d)}</small>
                  </button>
                ))}
              </div>
            </>
          )}
          {vue === "ombres" && (
            <>
              <div className="titre">
                {replier}
                <Sun />
                Ombre du pommier
              </div>
              <div className="ligne saisons">
                {[0, 3, 6, 9].map((m) => (
                  <button
                    key={m}
                    aria-pressed={saison(date) === saisons[Math.floor(m / 3)]}
                    onClick={() => montrer(new Date(annee, m, 21, 12))}
                  >
                    {saisons[Math.floor(m / 3)]}
                  </button>
                ))}
              </div>
              <label className="ligne soleil">
                Matin
                <input
                  type="range"
                  min="9"
                  max="15"
                  step=".5"
                  value={heure}
                  aria-label="Heure solaire"
                  onChange={(e) => eclairer(+e.target.value)}
                />
                Après-midi
              </label>
              <p className="mesure">
                <strong>{temoin.nom}</strong> ·{" "}
                {part === 0
                  ? "Hors de l’ombre du pommier"
                  : part < 0.01
                    ? "Moins de 1 % du sol à l’ombre"
                    : "Environ " + Math.round(part * 100) + " % du sol à l’ombre"}
              </p>
              <p>Estimation à 46,5° N, en heure solaire. Seule l’ombre de ce pommier est mesurée.</p>
            </>
          )}
          {modele && (
            <div className="ligne">
              <span>{info}</span>
              <button onClick={retirer}>Retirer</button>
            </div>
          )}
          {message && <p role="alert">{message}</p>}
        </aside>
      )}
      <input id="modele" type="file" accept=".glb" hidden onChange={ouvrir} />
      <footer>
        <div className="bloc temps">
          <div className="ligne resume">
            <div className="calendrier">
              <CalendarDays />
              <label>
                {format(date, true)}
                <input
                  type="date"
                  min="2000-01-01"
                  max="2200-12-31"
                  aria-label="Date du jardin"
                  value={jourLocalISO(date)}
                  onChange={(e) => {
                    if (e.target.value && e.target.validity.valid) montrer(new Date(e.target.value + "T12:00:00"))
                  }}
                />
              </label>
            </div>
            <span className={"saison s" + saison(date)}>
              {saison(date)} · {texteDelai(delta)}
            </span>
            <div className="ligne heure" title="Heure solaire">
              <Sun />
              <span>Heure solaire</span>
              <select value={heure} aria-label="Heure solaire locale" onChange={(e) => eclairer(+e.target.value)}>
                {Array.from({ length: 13 }, (_, i) => (
                  <option key={i} value={9 + i / 2}>
                    {9 + Math.floor(i / 2)} h{i % 2 ? " 30" : ""}
                  </option>
                ))}
              </select>
            </div>
            <button className="today" onClick={() => montrer(midi(new Date()))}>
              Aujourd’hui
            </button>
          </div>
          <div className="ligne axe">
            <div className="ligne controle">
              <button title="Reculer d’une semaine" aria-label="Semaine précédente" onClick={() => decaler(-7)}>
                <ChevronLeft />
              </button>
              <button
                className="play"
                aria-label={lecture ? "Pause" : "Lire les semaines"}
                title="Une semaine par étape"
                onClick={() => lire(!lecture)}
              >
                {lecture ? <Pause /> : <Play />}
              </button>
              <button title="Avancer d’une semaine" aria-label="Semaine suivante" onClick={() => decaler(7)}>
                <ChevronRight />
              </button>
            </div>
            <div className="annee">
              <input
                aria-label="Parcourir l’année"
                type="range"
                value={jour}
                min={0}
                max={dernier}
                aria-valuetext={format(date, true)}
                onChange={(e) => changerJour(+e.target.value)}
              />
              <div className="mois">
                {mois.map((m, i) => (
                  <button
                    key={m}
                    aria-current={date.getMonth() === i ? "date" : undefined}
                    onClick={() => montrer(new Date(annee, i, 15, 12))}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
            <div className="ligne annees">
              <button onClick={() => changerAnnee(-1)} aria-label="Année précédente">
                <Minus />
              </button>
              {annee}
              <button onClick={() => changerAnnee(1)} aria-label="Année suivante">
                <Plus />
              </button>
            </div>
          </div>
          <div className="legende">
            Démo · Dates indicatives <span>·</span>{" "}
            {cible
              ? "Choisis une étape de culture."
              : vue === "ombres"
                ? "Fais varier l’heure et la saison."
                : vue === "verger"
                  ? "Choisis un arbre et une étape."
                  : "Sélectionne une planche pour la suivre."}
          </div>
        </div>
      </footer>
    </>
  )
}
if (document.createElement("canvas").getContext("webgl2")) {
  document.addEventListener("webglcontextlost", window.repli, true)
  createRoot(document.getElementById("root")).render(<Vue />)
} else window.repli()
