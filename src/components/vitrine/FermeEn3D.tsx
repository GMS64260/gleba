"use client";

/**
 * Visite publique de la ferme de démonstration en 3D : on fait tourner la
 * ferme, on parcourt l'année, on touche une planche pour lire sa fiche.
 *
 * three.js et les modèles ne se chargent qu'au lancement de la visite. Tant
 * qu'elle n'a pas démarré, la page ne montre qu'une image : c'est elle que
 * mesurent les moteurs, et elle suffit sans WebGL.
 *
 * Avec `surSortie`, la visite s'ouvre depuis une autre page (la bannière de
 * l'accueil) : aussitôt en plein écran, du point de vue de cette page, et elle
 * rend la main en sortant.
 */

import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import * as React from "react";

import { ArrowsOut, Pause, Play, Sun, X } from "@/lib/phosphor-icons";
import { VUE_ENTIERE, zoneLibre } from "@/components/garden/garden3d/visite";
import { webglDisponible } from "@/components/garden/garden3d/webgl";
import { abriDePlanche, fichePlanche, JOURS, libelleJour, OUVRAGES, saisonDuJour, travauxDeLaSemaine } from "@/lib/vitrine/ferme-demo";
import ferme from "@/lib/vitrine/ferme-demo.json";
import { LIEN_DEMO_3D } from "@/lib/vitrine/films";

import { CADRAGE_BANNIERE, cadragePlanche, VUES, type Arret, type NomVue } from "./cadrages";

const Scene = dynamic(() => import("./SceneFerme"), { ssr: false });

const FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paille";
const MOIS = ["Janv.", "Févr.", "Mars", "Avril", "Mai", "Juin", "Juil.", "Août", "Sept.", "Oct.", "Nov.", "Déc."];
/** Jours écoulés par seconde pendant la lecture : une année en une demi-minute. */
const VITESSE = 12;

/** Point de vue qui porte le nom d'un ouvrage : la serre, le tunnel. */
const vueDe = (ouvrage: number) => {
  const type = OUVRAGES.find((o) => o.id === ouvrage)?.type;
  return (Object.keys(VUES) as NomVue[]).find((nom) => { const v = VUES[nom]; return "ouvrage" in v && v.ouvrage === type; }) ?? null;
};
/** Valeur d'un ouvrage dans la liste des planches. */
const CHOIX_OUVRAGE = "ouvrage:";

type Etat = "image" | "chargement" | "visite" | "indisponible" | "panne";

/**
 * Module non reçu ou carte graphique qui lâche : la visite rend la main à
 * l'image. Sans cette barrière, l'erreur remplacerait toute la page.
 */
class Garde extends React.Component<{ surPanne: () => void; children: React.ReactNode }, { panne: boolean }> {
  state = { panne: false };
  static getDerivedStateFromError() { return { panne: true }; }
  componentDidCatch() { this.props.surPanne(); }
  render() { return this.state.panne ? null : this.props.children; }
}

/** « ail, aubergine, basilic et 8 autres » : la liste ne doit pas cacher la ferme. */
function enumerer(noms: string[], max = 6) {
  const vus = noms.slice(0, max).map((n) => n.charAt(0).toLocaleLowerCase("fr") + n.slice(1));
  const reste = noms.length - vus.length;
  return vus.join(", ") + (reste > 0 ? ` et ${reste} ${reste > 1 ? "autres" : "autre"}` : "");
}

/** « Tomate-Marmande » → « Tomate Marmande » : l'identifiant du catalogue reste la clé du modèle 3D, la fiche se lit. */
const nomVariete = (nom: string) =>
  nom.replace(/^([^-]+)-(?=\p{Lu})/u, "$1 ").replace(/([Cc])oeur/g, "$1œur").replace(/([Bb])oeuf/g, "$1œuf");

function usePreference(requete: string) {
  const [actif, setActif] = React.useState(false);
  React.useEffect(() => {
    const media = window.matchMedia(requete);
    const lire = () => setActif(media.matches);
    lire();
    media.addEventListener("change", lire);
    return () => media.removeEventListener("change", lire);
  }, [requete]);
  return actif;
}

/** Ce qui se parcourt au clavier dans la visite. */
const COMMANDES = "a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled)";

export function FermeEn3D({ image, jourInitial, surSortie }: { image: { src: string; alt: string }; jourInitial: number; surSortie?: () => void }) {
  const [etat, setEtat] = React.useState<Etat>("image");
  const [jour, setJour] = React.useState(jourInitial);
  const [lecture, setLecture] = React.useState(false);
  const [vue, setVue] = React.useState<NomVue | null>("ferme");
  const [arret, setArret] = React.useState<Arret>({ cadrage: surSortie ? CADRAGE_BANNIERE : VUES.ferme.cadrage, visite: null });
  const [heure, setHeure] = React.useState(14);
  const [noms, setNoms] = React.useState(false);
  const [selection, setSelection] = React.useState<string | null>(null);
  const [plein, setPlein] = React.useState(!!surSortie);
  const cadre = React.useRef<HTMLDivElement>(null);
  const boutonLancer = React.useRef<HTMLButtonElement>(null);
  const molette = React.useRef(false);
  const sansMouvement = usePreference("(prefers-reduced-motion: reduce)");

  const lancer = React.useCallback((options: { plein?: boolean } = {}) => {
    if (!webglDisponible()) {
      setEtat("indisponible");
      return;
    }
    setPlein(!!options.plein);
    setEtat((e) => (e === "image" ? "chargement" : e));
  }, []);

  const depuisBanniere = !!surSortie;
  const pret = React.useCallback(() => {
    setEtat((e) => (e === "chargement" ? "visite" : e));
    // La scène a pris la place de l'image : la caméra s'élève pour montrer toute la ferme.
    if (depuisBanniere) setArret((a) => (a.cadrage === CADRAGE_BANNIERE ? { cadrage: { ...VUES.ferme.cadrage }, visite: null } : a));
  }, [depuisBanniere]);

  const tomberEnPanne = React.useCallback(() => {
    // Ouverte depuis la bannière, la visite garde son cadre : le message s'y lit, et la croix en sort.
    setPlein(depuisBanniere);
    setLecture(false);
    setEtat("panne");
  }, [depuisBanniere]);

  /**
   * Au doigt, on revient à l'image : une ferme encore active dans la page
   * tournerait sous le doigt au lieu de laisser défiler. De même si la ferme
   * n'a pas fini de se charger.
   */
  function quitter() {
    if (surSortie) {
      surSortie();
      return;
    }
    const tactile = window.matchMedia("(pointer: coarse)").matches;
    setPlein(false);
    setLecture(false);
    setEtat((e) => (e === "chargement" || (e === "visite" && tactile) ? "image" : e));
    window.requestAnimationFrame(() => boutonLancer.current?.focus());
  }

  // Sur ordinateur, la visite démarre d'elle-même une fois la page affichée ;
  // sur téléphone ou en économie de données, elle attend un appui.
  // Depuis la bannière, le visiteur vient de la demander : elle part aussitôt.
  React.useEffect(() => {
    if (depuisBanniere) {
      lancer({ plein: true });
      return;
    }
    const connexion = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    const leger = connexion?.saveData || /2g|3g/.test(connexion?.effectiveType ?? "");
    if (leger || !window.matchMedia("(min-width: 1024px) and (pointer: fine)").matches) return;
    const attendre = window.requestIdleCallback ?? ((f: () => void) => window.setTimeout(f, 600));
    const annuler = window.cancelIdleCallback ?? window.clearTimeout;
    const id = attendre(() => lancer(), { timeout: 2500 });
    return () => annuler(id as number);
  }, [lancer, depuisBanniere]);

  // Lecture de l'année, suspendue quand la ferme sort de l'écran.
  React.useEffect(() => {
    if (!lecture || etat !== "visite") return;
    let image = 0;
    let avant = performance.now();
    let reste = 0;
    let visible = true;
    const observateur = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
    if (cadre.current) observateur.observe(cadre.current);
    const avancer = (maintenant: number) => {
      const ecoule = Math.min(0.25, (maintenant - avant) / 1000);
      avant = maintenant;
      if (visible) {
        reste += ecoule * VITESSE;
        const pas = Math.floor(reste);
        if (pas) {
          reste -= pas;
          setJour((j) => (j + pas) % JOURS);
        }
      }
      image = requestAnimationFrame(avancer);
    };
    image = requestAnimationFrame(avancer);
    return () => {
      cancelAnimationFrame(image);
      observateur.disconnect();
    };
  }, [lecture, etat]);

  // La molette fait défiler la page tant que la ferme n'a pas été saisie :
  // sans cela, elle bloquerait la lecture au passage du pointeur.
  React.useEffect(() => {
    const zone = cadre.current;
    if (!zone) return;
    const filtrer = (e: WheelEvent) => {
      if (!molette.current && !plein && !e.ctrlKey) e.stopPropagation();
    };
    const saisir = () => { molette.current = true; };
    const lacher = () => { molette.current = false; };
    zone.addEventListener("wheel", filtrer, { capture: true, passive: true });
    zone.addEventListener("pointerdown", saisir);
    zone.addEventListener("pointerleave", lacher);
    return () => {
      zone.removeEventListener("wheel", filtrer, { capture: true });
      zone.removeEventListener("pointerdown", saisir);
      zone.removeEventListener("pointerleave", lacher);
    };
  }, [plein]);

  // Plein écran : la page ne défile plus derrière la ferme. Il passe devant le
  // bandeau des cookies (z-100), qui cacherait ses commandes et revient à la sortie.
  React.useEffect(() => {
    if (!plein) return;
    const avant = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const touche = (e: KeyboardEvent) => {
      if (e.key === "Escape") quitter();
      if (e.key !== "Tab") return;
      // La page est cachée derrière la ferme : la tabulation fait le tour des commandes sans y retourner.
      const commandes = [...(cadre.current?.querySelectorAll<HTMLElement>(COMMANDES) ?? [])].filter((c) => c.getClientRects().length > 0);
      const actif = document.activeElement, bord = e.shiftKey ? commandes[0] : commandes.at(-1);
      if (!commandes.length || (actif !== bord && cadre.current?.contains(actif) && actif !== cadre.current)) return;
      e.preventDefault();
      (e.shiftKey ? commandes.at(-1) : commandes[0])?.focus();
    };
    window.addEventListener("keydown", touche);
    if (!cadre.current?.contains(document.activeElement)) cadre.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = avant;
      window.removeEventListener("keydown", touche);
    };
  }, [plein]);

  const entrer = React.useCallback((ouvrage: number) => {
    setVue(vueDe(ouvrage));
    setSelection(null);
    setArret({ cadrage: null, visite: { objet: ouvrage, trajet: true } });
  }, []);

  function allerA(nom: NomVue) {
    const vue = VUES[nom];
    if ("ouvrage" in vue) {
      const ouvrage = OUVRAGES.find((o) => o.type === vue.ouvrage);
      if (ouvrage) entrer(ouvrage.id);
      return;
    }
    setVue(nom);
    setSelection(null);
    setArret({ cadrage: { ...vue.cadrage }, visite: null });
  }

  const choisirPlanche = React.useCallback((nom: string) => {
    const planche = ferme.planches.find((p) => p.nom === nom);
    if (!planche) return;
    setSelection(nom);
    setVue(null);
    // De si près, la caméra regarde les plants : l'abri s'ouvre sans qu'elle recule pour le montrer.
    const abri = abriDePlanche(nom);
    const tunnel = OUVRAGES.find((o) => o.id === abri?.objet && o.type === "tunnel");
    setArret({ cadrage: cadragePlanche(planche, tunnel?.axe), visite: abri && { ...abri, trajet: false } });
  }, []);

  /** Place que les boutons et le panneau laissent à la ferme. */
  const lireZone = React.useCallback(() => {
    const toile = cadre.current?.querySelector("canvas");
    const panneaux = [...(cadre.current?.querySelectorAll("[data-panneau]") ?? [])];
    return toile ? zoneLibre(toile.getBoundingClientRect(), panneaux.map((p) => p.getBoundingClientRect())) : VUE_ENTIERE;
  }, []);

  const travaux = React.useMemo(() => travauxDeLaSemaine(jour), [jour]);
  const fiche = React.useMemo(() => (selection ? fichePlanche(selection, jour) : null), [selection, jour]);
  // La serre et le tunnel ont leur bouton ; un autre bâtiment dit son nom.
  const batiment = !selection && !vue ? OUVRAGES.find((o) => o.id === arret.visite?.objet) : undefined;
  const date = libelleJour(jour);
  const saison = saisonDuJour(jour);
  const enVisite = etat === "visite";
  const quitterDit = depuisBanniere ? "Fermer la visite" : "Quitter le plein écran";
  const lignes = [
    ["Semer", travaux.semis],
    ["Planter", travaux.plantations],
    ["Récolter", travaux.recoltes],
  ] as const;

  return (
    <div
      ref={cadre}
      role={plein ? "dialog" : "group"}
      aria-modal={plein || undefined}
      tabIndex={-1}
      aria-label="Visite de la ferme de démonstration en 3D"
      className={`isolate flex flex-col overflow-hidden bg-foret text-craie outline-none ${plein ? "fixed inset-0 z-[110]" : "relative"}`}
    >
      <div className={`relative ${plein ? "min-h-0 flex-1" : "aspect-[4/5] sm:aspect-[16/10] lg:aspect-auto lg:h-[min(74svh,760px)]"}`}>
        <Image src={image.src} alt={image.alt} fill priority sizes="100vw" className="object-cover" />
        {(etat === "chargement" || enVisite) && (
          <div className={`absolute inset-0 transition-opacity duration-700 ${enVisite ? "opacity-100" : "opacity-0"}`}>
            <Garde surPanne={tomberEnPanne}>
              <Scene
                jour={jour}
                heure={heure}
                arret={arret}
                noms={noms}
                selection={selection}
                sansMouvement={sansMouvement}
                onSelection={choisirPlanche}
                onVisite={entrer}
                zoneLibre={lireZone}
                onPret={pret}
              />
            </Garde>
          </div>
        )}

        {!enVisite && (
          <div className="absolute inset-0 flex items-end justify-center bg-[linear-gradient(to_top,color-mix(in_srgb,var(--foret)_75%,transparent),transparent_60%)] p-5 sm:p-8 lg:items-center lg:bg-none">
            {etat === "indisponible" || etat === "panne" ? (
              <p role="status" className="max-w-md rounded-lg bg-foret px-5 py-4 text-[15px] leading-relaxed">
                {etat === "indisponible"
                  ? "Cet appareil n'affiche pas la 3D (WebGL 2 absent ou désactivé)."
                  : "La ferme en 3D n'a pas pu se charger. Rechargez la page pour réessayer."}{" "}
                L&apos;image montre la ferme le {libelleJour(jourInitial)}.
              </p>
            ) : (
              <button
                ref={boutonLancer}
                type="button"
                disabled={etat === "chargement"}
                onClick={() => lancer({ plein: window.matchMedia("(max-width: 1023px), (pointer: coarse)").matches })}
                className={`inline-flex min-h-12 items-center justify-center rounded-lg bg-craie px-6 text-[15px] font-semibold text-foret hover:bg-sauge-doux disabled:opacity-90 ${FOCUS}`}
              >
                {etat === "chargement" ? "La ferme se dessine…" : "Explorer la ferme en 3D"}
              </button>
            )}
          </div>
        )}

        {plein && !enVisite && (
          <button
            type="button"
            onClick={quitter}
            aria-label={quitterDit}
            className={`absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-lg bg-craie text-encre hover:bg-sauge-doux sm:right-5 sm:top-5 ${FOCUS}`}
          >
            <X className="h-5 w-5" weight="bold" aria-hidden />
          </button>
        )}

        {enVisite && (
          <>
            <div data-panneau="" className="absolute inset-x-3 top-3 flex items-start justify-between gap-3 sm:inset-x-5 sm:top-5">
              <div role="group" aria-label="Point de vue" className="flex flex-wrap gap-1.5">
                {(Object.keys(VUES) as NomVue[]).map((nom) => (
                  <button
                    key={nom}
                    type="button"
                    aria-pressed={vue === nom}
                    onClick={() => allerA(nom)}
                    className={`min-h-11 rounded-lg px-3.5 text-sm font-semibold transition-colors duration-fast ${FOCUS} ${vue === nom ? "bg-foret text-craie" : "bg-craie text-encre hover:bg-sauge-doux"}`}
                  >
                    {VUES[nom].titre}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => (plein ? quitter() : setPlein(true))}
                aria-label={plein ? quitterDit : "Afficher en plein écran"}
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-craie text-encre hover:bg-sauge-doux ${FOCUS}`}
              >
                {plein ? <X className="h-5 w-5" weight="bold" aria-hidden /> : <ArrowsOut className="h-5 w-5" weight="bold" aria-hidden />}
              </button>
            </div>

            <div data-panneau="" className="absolute bottom-3 left-3 right-3 max-h-[46%] overflow-y-auto rounded-xl bg-craie p-4 text-encre sm:bottom-5 sm:left-5 sm:right-auto sm:w-[22rem] sm:p-5">
              {fiche ? (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-display text-xl font-medium leading-tight">Planche {fiche.nom}</p>
                      <p className="mt-0.5 text-sm text-ardoise">{fiche.zone}, {fiche.dimensions}</p>
                    </div>
                    <button type="button" onClick={() => allerA("ferme")} className={`-mr-2 -mt-1 min-h-11 rounded-lg px-2 text-sm font-semibold text-sauge hover:underline ${FOCUS}`}>
                      Toute la ferme
                    </button>
                  </div>
                  {fiche.cultures.length ? (
                    fiche.cultures.map((c) => (
                      <div key={`${c.espece}-${c.variete}`} className="mt-3 border-t border-lin pt-3">
                        <p className="font-semibold">{nomVariete(c.variete ?? c.espece)}</p>
                        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-lin" role="img" aria-label={`Croissance : ${c.croissance} %`}>
                          <div className="h-full bg-prairie" style={{ width: `${c.croissance}%` }} />
                        </div>
                        <dl className="mt-2.5 grid grid-cols-3 gap-2 text-sm">
                          {c.dates.map(([etape, quand]) => (
                            <div key={etape}>
                              <dt className="text-ardoise">{etape}</dt>
                              <dd className="font-medium">{quand}</dd>
                            </div>
                          ))}
                        </dl>
                        {c.implantation && <p className="mt-2 text-sm text-ardoise">{c.implantation}</p>}
                      </div>
                    ))
                  ) : (
                    <p className="mt-3 text-sm leading-relaxed text-ardoise">Aucune culture en place à cette date.</p>
                  )}
                  {fiche.suivante && (
                    <p className="mt-3 border-t border-lin pt-3 text-sm text-ardoise">
                      Ensuite&nbsp;: <span className="font-medium text-encre">{fiche.suivante.espece.toLocaleLowerCase("fr")}</span>, le {fiche.suivante.date}.
                    </p>
                  )}
                </>
              ) : batiment ? (
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-display text-xl font-medium leading-tight">{batiment.nom}</p>
                    <p className="mt-0.5 text-sm text-ardoise">Vue en coupe, {batiment.dimensions}</p>
                  </div>
                  <button type="button" onClick={() => allerA("ferme")} className={`-mr-2 -mt-1 min-h-11 rounded-lg px-2 text-sm font-semibold text-sauge hover:underline ${FOCUS}`}>
                    Toute la ferme
                  </button>
                </div>
              ) : (
                <>
                  <p className="font-display text-xl font-medium leading-tight">Cette semaine à la ferme</p>
                  <dl className="mt-2 space-y-1.5 text-[15px] leading-snug">
                    {lignes.map(([titre, noms]) => (
                      <div key={titre} className="flex gap-2">
                        <dt className="w-[4.6rem] shrink-0 text-ardoise">{titre}</dt>
                        <dd>{noms.length ? enumerer(noms) : "rien"}</dd>
                      </div>
                    ))}
                  </dl>
                </>
              )}
            </div>
          </>
        )}
      </div>

      <div className={`shrink-0 px-4 pb-4 pt-3 sm:px-6 ${enVisite ? "" : "hidden lg:block lg:opacity-60"}`} aria-hidden={!enVisite || undefined}>
        <div className="mx-auto flex max-w-6xl flex-col gap-x-6 gap-y-2 lg:flex-row lg:items-center">
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={!enVisite}
              onClick={() => setLecture((l) => !l)}
              aria-label={lecture ? "Arrêter la lecture de l'année" : "Lire l'année"}
              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-paille text-encre hover:bg-paille-doux ${FOCUS}`}
            >
              {lecture ? <Pause className="h-5 w-5" weight="fill" aria-hidden /> : <Play className="h-5 w-5" weight="fill" aria-hidden />}
            </button>
            <p className="w-44">
              <span className="block font-display text-2xl font-medium leading-tight tabular-nums">{date}</span>
              <span className="text-sm text-sauge-doux">{saison}</span>
            </p>
          </div>

          <div className="min-w-0 flex-1">
            <label htmlFor="jour-ferme" className="sr-only">Jour de l&apos;année</label>
            <input
              id="jour-ferme"
              type="range"
              min={0}
              max={JOURS - 1}
              value={jour}
              disabled={!enVisite}
              onChange={(e) => { setLecture(false); setJour(Number(e.target.value)); }}
              aria-valuetext={`${date}, ${saison.toLocaleLowerCase("fr")}`}
              className="regle-annee block w-full"
            />
            <div aria-hidden className="mt-0.5 grid grid-cols-12 text-[13px] text-sauge-doux">
              {MOIS.map((m) => (
                <span key={m} className="border-l border-[color:color-mix(in_srgb,var(--craie)_40%,transparent)] pl-1.5">
                  <span className="hidden xl:inline">{m}</span>
                  <span className="xl:hidden">{m.charAt(0)}</span>
                </span>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
            <label className="flex min-h-11 items-center gap-2">
              <Sun className="h-5 w-5 text-paille" weight="fill" aria-hidden />
              <span className="sr-only">Heure du soleil</span>
              <input
                type="range" min={9} max={15} step={0.25} value={heure} disabled={!enVisite}
                onChange={(e) => setHeure(Number(e.target.value))}
                aria-valuetext={`${Math.floor(heure)} h ${String(Math.round((heure % 1) * 60)).padStart(2, "0")}`}
                className="regle-annee w-28"
              />
              <span aria-hidden className="w-12 tabular-nums text-sauge-doux">{Math.floor(heure)} h{heure % 1 ? ` ${Math.round((heure % 1) * 60)}` : ""}</span>
            </label>
            <label className="flex min-h-11 cursor-pointer items-center gap-2">
              <input type="checkbox" checked={noms} disabled={!enVisite} onChange={(e) => setNoms(e.target.checked)} className={`h-5 w-5 accent-[var(--paille)] ${FOCUS}`} />
              Noms
            </label>
            <label className="sr-only focus-within:not-sr-only focus-within:flex focus-within:min-h-11 focus-within:items-center focus-within:gap-2">
              Aller à <span className="sr-only">une planche ou un bâtiment</span>
              <select
                value={selection ?? (arret.visite?.objet ? CHOIX_OUVRAGE + arret.visite.objet : "")}
                disabled={!enVisite}
                onChange={(e) => {
                  const choix = e.target.value;
                  if (choix.startsWith(CHOIX_OUVRAGE)) entrer(Number(choix.slice(CHOIX_OUVRAGE.length)));
                  else if (choix) choisirPlanche(choix);
                  else allerA("ferme");
                }}
                className="min-h-11 rounded-lg bg-craie px-2 text-encre"
              >
                <option value="">Toute la ferme</option>
                {ferme.planches.map((p) => <option key={p.nom} value={p.nom}>{p.nom}, {p.type.toLocaleLowerCase("fr")}</option>)}
                <optgroup label="Serres et bâtiments">
                  {OUVRAGES.map((o) => <option key={o.id} value={CHOIX_OUVRAGE + o.id}>{o.nom}</option>)}
                </optgroup>
              </select>
            </label>
          </div>
        </div>
      </div>

      {plein && enVisite && (
        <p className="shrink-0 px-4 pb-4 text-sm">
          <Link href={LIEN_DEMO_3D} className={`font-semibold underline underline-offset-4 ${FOCUS}`}>Ouvrir ce plan dans l&apos;application de démonstration</Link>
        </p>
      )}
    </div>
  );
}
