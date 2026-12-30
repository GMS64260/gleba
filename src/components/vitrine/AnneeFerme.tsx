"use client";

/**
 * Bannière de l'accueil : une année à la Ferme du Bois Joli.
 *
 * L'image sort du papier sous le titre et occupe toute la largeur. On la
 * touche, et la visite en 3D s'ouvre sur place, au jour affiché : c'est la même
 * ferme, dessinée par la même scène. Sans JavaScript ou sans WebGL 2, le lien
 * mène à la page `/plan-3d`.
 *
 * Le film est tiré du plan 3D de l'application, une vue tous les deux jours
 * fondue dans la suivante : sa durée représente exactement l'année de
 * `ferme-demo.json`. La règle des mois sert donc à la fois de légende et de
 * curseur, et la ligne de travaux dit ce qui se fait ce jour-là d'après le plan
 * de culture de la ferme.
 *
 * Le film ne part qu'une fois la page affichée, hors économie de données et
 * hors réglage « réduire les animations » ; l'image fixe suffit sinon.
 */

import dynamic from "next/dynamic";
import { getImageProps } from "next/image";
import Link from "next/link";
import * as React from "react";

import { webglDisponible } from "@/components/garden/garden3d/webgl";
import { ArrowsOut, Pause, Play } from "@/lib/phosphor-icons";
import { JOURS, libelleJour, travauxDeLaSemaine } from "@/lib/vitrine/ferme-demo";
import { FILM_ANNEE } from "@/lib/vitrine/films";

/** La visite et ses commandes ne se chargent qu'à l'ouverture ; three.js, un temps après elles. */
const FermeEn3D = dynamic(() => import("./FermeEn3D").then((m) => m.FermeEn3D), { ssr: false });

const FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paille";
const MOIS = ["Janv.", "Févr.", "Mars", "Avril", "Mai", "Juin", "Juil.", "Août", "Sept.", "Oct.", "Nov.", "Déc."];

const minuscule = (nom: string) => nom.charAt(0).toLocaleLowerCase("fr") + nom.slice(1);

function enumerer(noms: string[], max = 4) {
  const vus = noms.slice(0, max).map(minuscule);
  const reste = noms.length - vus.length;
  if (reste > 0) return `${vus.join(", ")} et ${reste} ${reste > 1 ? "autres" : "autre"}`;
  return vus.length > 1 ? `${vus.slice(0, -1).join(", ")} et ${vus.at(-1)}` : vus[0];
}

/** Une phrase, la plus utile d'abord : récolter, planter, semer. */
function phraseDuJour(jour: number): string {
  const { semis, plantations, recoltes } = travauxDeLaSemaine(jour);
  const morceaux = [
    recoltes.length ? `à récolter : ${enumerer(recoltes)}` : null,
    plantations.length ? `à planter : ${enumerer(plantations, 3)}` : null,
    semis.length ? `à semer : ${enumerer(semis, 3)}` : null,
  ].filter((m): m is string => m !== null).slice(0, 2);
  if (!morceaux.length) return "La terre se repose cette semaine.";
  const phrase = morceaux.join(" ; ");
  return `${phrase.charAt(0).toLocaleUpperCase("fr")}${phrase.slice(1)}.`;
}

/** L'image que le visiteur a sous les yeux, pour que la visite s'ouvre dessus sans saut. */
function imageDuFilm(film: HTMLVideoElement | null): string | null {
  if (!film || film.readyState < 2 || !film.videoWidth) return null;
  const toile = document.createElement("canvas");
  toile.width = film.videoWidth;
  toile.height = film.videoHeight;
  try {
    toile.getContext("2d")?.drawImage(film, 0, 0);
    return toile.toDataURL("image/jpeg", 0.85);
  } catch {
    return null;
  }
}

/** L'image fixe, au même cadre que le film : en portrait sur téléphone, en largeur ailleurs. */
function Affiche() {
  const commun = {
    alt: "La ferme de démonstration en 3D à la mi-juillet : verger, tunnel et serre à gauche, planches de légumes au premier plan, bocage à l'horizon",
    sizes: "100vw",
  };
  const { props: { srcSet: large, ...img } } = getImageProps({ ...commun, src: FILM_ANNEE.affiche, width: 1920, height: 1080 });
  const { props: { srcSet: haut } } = getImageProps({ ...commun, src: FILM_ANNEE.affichePortrait, width: 768, height: 960 });
  return (
    <picture>
      <source media="(max-width: 639px)" srcSet={haut} sizes="100vw" />
      <source srcSet={large} sizes="100vw" />
      <img {...img} alt={commun.alt} loading="eager" fetchPriority="high" className="absolute inset-0 h-full w-full object-cover lg:object-[50%_24%]" />
    </picture>
  );
}

export function AnneeFerme() {
  const video = React.useRef<HTMLVideoElement>(null);
  const cadre = React.useRef<HTMLDivElement>(null);
  const entree = React.useRef<HTMLAnchorElement>(null);
  const [visite, setVisite] = React.useState<{ jour: number; image: string } | null>(null);
  const [pret, setPret] = React.useState(false);
  const [source, setSource] = React.useState<string | null>(null);
  const [lecture, setLecture] = React.useState(false);
  const [voulu, setVoulu] = React.useState(true);
  const [jour, setJour] = React.useState<number>(FILM_ANNEE.jourAffiche);

  const charger = React.useCallback(() => {
    const portrait = window.matchMedia("(max-width: 639px)").matches;
    setSource((s) => s ?? (portrait ? FILM_ANNEE.portrait : FILM_ANNEE.paysage));
  }, []);

  React.useEffect(() => {
    const connexion = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    const calme = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (calme || connexion?.saveData || /2g/.test(connexion?.effectiveType ?? "")) {
      setVoulu(false);
      return;
    }
    // Après le chargement de la page : le film ne dispute pas la bande
    // passante à l'image, au texte et aux polices.
    const lancer = () => window.setTimeout(charger, 350);
    if (document.readyState === "complete") {
      const id = lancer();
      return () => window.clearTimeout(id);
    }
    window.addEventListener("load", lancer, { once: true });
    return () => window.removeEventListener("load", lancer);
  }, [charger]);

  // Le film s'arrête dès qu'il sort de l'écran, et reprend s'il était en route.
  React.useEffect(() => {
    const film = video.current;
    if (!film || !source || !cadre.current) return;
    if (visite) {
      film.pause();
      return;
    }
    const observateur = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting && voulu) film.play().catch(() => setVoulu(false));
        else film.pause();
      },
      { threshold: 0.1 },
    );
    observateur.observe(cadre.current);
    return () => observateur.disconnect();
  }, [source, voulu, visite]);

  /** Le film part du jour de l'affiche : la vidéo recouvre l'image sans saut. */
  function caler() {
    const film = video.current;
    if (film?.duration) film.currentTime = ((jour + 0.5) / JOURS) * film.duration;
  }

  function suivre() {
    const film = video.current;
    if (!film || !film.duration) return;
    setJour(Math.min(JOURS - 1, Math.floor((film.currentTime / film.duration) * JOURS)));
  }

  function allerAu(j: number) {
    setJour(j);
    setVoulu(false);
    charger();
    const film = video.current;
    if (film?.duration) film.currentTime = Math.min(film.duration - 0.05, ((j + 0.5) / JOURS) * film.duration);
  }

  /** Un clic ordinaire ouvre la visite ici ; un nouvel onglet ou un appareil sans 3D garde le lien. */
  function visiter(e: React.MouseEvent<HTMLAnchorElement>) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !webglDisponible()) return;
    e.preventDefault();
    window.history.pushState(null, "");
    setVisite({ jour, image: imageDuFilm(video.current) ?? FILM_ANNEE.affiche });
  }

  // La croix, Échap et le bouton Retour du téléphone ferment la visite de la même façon.
  const sortir = React.useCallback(() => window.history.back(), []);
  React.useEffect(() => {
    if (!visite) return;
    const fermer = () => {
      setVisite(null);
      window.requestAnimationFrame(() => entree.current?.focus({ preventScroll: true }));
    };
    window.addEventListener("popstate", fermer);
    return () => window.removeEventListener("popstate", fermer);
  }, [visite]);

  return (
    <div ref={cadre} role="group" aria-label="Une année à la ferme de démonstration, film sans son">
      <div className="relative -mt-20 aspect-[4/5] sm:-mt-28 sm:aspect-[16/9] lg:-mt-40 lg:aspect-auto lg:h-[clamp(27rem,calc(100svh-22.5rem),54rem)]">
        {/* Le ciel se fond dans le papier, sous le titre : la ferme sort de la page. */}
        <div className="absolute inset-0 [mask-image:linear-gradient(to_bottom,transparent,rgb(0_0_0/0.25)_5rem,#000_11rem)] lg:[mask-image:linear-gradient(to_bottom,transparent,rgb(0_0_0/0.3)_10rem,#000_18rem)]">
          <Affiche />
          {source && (
            <video
              ref={video}
              src={source}
              muted
              loop
              playsInline
              preload="auto"
              tabIndex={-1}
              aria-hidden
              onLoadedMetadata={caler}
              onCanPlay={() => setPret(true)}
              onPlay={() => setLecture(true)}
              onPause={() => setLecture(false)}
              onTimeUpdate={suivre}
              onSeeked={suivre}
              className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-500 lg:object-[50%_24%] ${pret ? "opacity-100" : "opacity-0"}`}
            />
          )}
        </div>
        <Link
          ref={entree}
          href="/plan-3d"
          prefetch={false}
          onClick={visiter}
          className="group absolute inset-0 flex items-end justify-center px-4 pb-5 outline-none sm:px-6 lg:pb-7"
        >
          {/* À gauche sur ordinateur : à droite, le bandeau des cookies le cacherait à la première visite. */}
          <span className="flex w-full max-w-6xl justify-center lg:justify-start">
            <span className="inline-flex min-h-12 items-center gap-2.5 rounded-lg bg-craie px-6 text-[15px] font-semibold text-foret transition-colors duration-fast group-hover:bg-sauge-doux group-focus-visible:outline group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-foret">
              <ArrowsOut className="h-5 w-5" weight="bold" aria-hidden />
              Explorer la ferme en 3D
            </span>
          </span>
        </Link>
      </div>

      <div className="bg-foret px-4 text-craie sm:px-6">
        <div className="mx-auto grid max-w-6xl items-center gap-x-8 gap-y-3 py-4 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => {
                charger();
                setVoulu(!lecture);
                if (lecture) video.current?.pause();
                else video.current?.play().catch(() => setVoulu(false));
              }}
              aria-label={lecture ? "Arrêter le film" : "Lire le film"}
              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-paille text-encre transition-colors duration-fast hover:bg-paille-doux ${FOCUS}`}
            >
              {lecture ? <Pause className="h-5 w-5" weight="fill" aria-hidden /> : <Play className="h-5 w-5" weight="fill" aria-hidden />}
            </button>
            <div className="min-w-0">
              <p className="font-display text-2xl font-medium leading-tight tabular-nums">{libelleJour(jour)}</p>
              <p className="mt-0.5 min-h-[2.6em] text-[15px] leading-snug text-sauge-doux sm:min-h-[1.3em] lg:min-h-[2.6em]">{phraseDuJour(jour)}</p>
            </div>
          </div>
          <div>
            <label htmlFor="jour-accueil" className="sr-only">Choisir un jour de l&apos;année</label>
            <input
              id="jour-accueil"
              type="range"
              min={0}
              max={JOURS - 1}
              value={jour}
              onChange={(e) => allerAu(Number(e.target.value))}
              aria-valuetext={libelleJour(jour)}
              className="regle-annee block w-full"
            />
            <div aria-hidden className="mt-0.5 grid grid-cols-12 text-[13px] text-sauge-doux">
              {MOIS.map((m) => (
                <span key={m} className="border-l border-[color:color-mix(in_srgb,var(--craie)_40%,transparent)] pl-1 sm:pl-1.5">
                  <span className="hidden sm:inline">{m}</span>
                  <span className="sm:hidden">{m.charAt(0)}</span>
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      {visite && (
        <FermeEn3D
          jourInitial={visite.jour}
          image={{ src: visite.image, alt: `La ferme de démonstration en 3D, le ${libelleJour(visite.jour)}` }}
          surSortie={sortir}
        />
      )}
    </div>
  );
}
