import Link from "next/link";

import { DEROULE, filmMatin as film } from "@/lib/seo/video-matin";

import { LIEN, Section } from "./blocs";
import { FOCUS } from "./MarketingShell";

/** Le film de démonstration, servi par gleba.fr : aucun lecteur extérieur, rien ne se charge avant la lecture. */
export function LecteurFilm() {
  return (
    <video
      aria-label={film.titre}
      controls
      playsInline
      preload="none"
      width={1920}
      height={1080}
      poster={film.affiche}
      className={`block aspect-video h-auto w-full rounded-2xl bg-encre ${FOCUS}`}
    >
      <source src={film.fichier} type="video/mp4" />
      <track kind="captions" src={film.sousTitres} srcLang="fr" label="Français" />
      <a href={film.fichier}>Télécharger le film</a>
    </video>
  );
}

export function FilmFerme() {
  return (
    <Section titre={film.accroche} chapeau={film.description}>
      <figure>
        <LecteurFilm />
        <figcaption className="mt-3 max-w-3xl text-[15px] leading-relaxed text-ardoise">
          Durée {film.dureeEnMots}, en musique et sans voix&nbsp;: tout se lit à l&apos;écran.{" "}
          <Link href={film.page} className={`${LIEN} ${FOCUS}`}>{DEROULE.length > 0 ? "Lire le déroulé du film" : "Voir la page du film"}</Link>
        </figcaption>
      </figure>
    </Section>
  );
}
