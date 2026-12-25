import type { Metadata } from "next";
import Link from "next/link";

import { Breadcrumb } from "@/components/seo/Breadcrumb";
import { Appel, LIEN, Prose, TITRE_BLOC, TITRE_PAGE, TITRE_SECTION } from "@/components/seo/blocs";
import { LecteurFilm } from "@/components/seo/FilmFerme";
import { FOCUS } from "@/components/seo/MarketingShell";
import { ogBase } from "@/lib/seo/og";
import { DEROULE, filmMatin as film, jsonLdFilmMatin } from "@/lib/seo/video-matin";

const TITRE = "Démonstration vidéo : logiciel de gestion de ferme";
/** Celle du film, affichée en tête de page, est trop longue pour un résultat de recherche. */
const DESCRIPTION = "Un logiciel de gestion de ferme en une minute de vidéo : la liste du matin, la récolte notée depuis le rang, la boutique, puis la ferme vue en 3D.";

export const metadata: Metadata = {
  title: TITRE,
  description: DESCRIPTION,
  alternates: { canonical: film.canonical },
  openGraph: {
    ...ogBase,
    type: "video.other",
    url: film.canonical,
    title: film.titre,
    description: film.description,
    images: [{ url: film.imageUrl, width: 1200, height: 630, alt: film.titre }],
    videos: [{ url: film.contentUrl, type: "video/mp4", width: 1920, height: 1080 }],
  },
  twitter: { card: "summary_large_image", title: film.titre, description: film.description, images: [film.imageUrl] },
};

export default function VideoMatinPage() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLdFilmMatin) }} />
      <Breadcrumb items={[{ label: film.titre, href: film.page }]} />
      <article className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6 sm:pt-8">
        <h1 className={`max-w-4xl ${TITRE_PAGE}`}>{film.titre}</h1>
        <p className="mt-5 max-w-3xl text-[19px] leading-relaxed text-ardoise">Voici à quoi sert un logiciel de gestion de ferme, du matin au soir. {film.description}</p>
        <div className="mt-9"><LecteurFilm /></div>
        <p className="mt-3 text-[15px] text-ardoise">Durée {film.dureeEnMots}, en musique et sans voix&nbsp;: tout se lit à l&apos;écran.</p>

        {DEROULE.length > 0 && (
          <>
            <h2 id="deroule" className={`mt-14 scroll-mt-6 ${TITRE_SECTION}`}>Le déroulé du film</h2>
            <ol className="mt-7 max-w-3xl">
              {DEROULE.map((d) => (
                <li key={d.titre} className="grid gap-x-8 gap-y-1 border-t border-lin py-5 last:border-b sm:grid-cols-[9rem_1fr]">
                  <p className="text-[16px] font-semibold tabular-nums text-sauge">{d.moment}</p>
                  <div>
                    <h3 className={TITRE_BLOC}>{d.titre}</h3>
                    <p className="mt-1 text-[17px] leading-relaxed text-ardoise">{d.texte}</p>
                  </div>
                </li>
              ))}
            </ol>
          </>
        )}

        <h2 className={`mt-14 ${TITRE_SECTION}`}>Ce qui est vrai, ce qui est inventé</h2>
        <Prose className="mt-5">
          <p>
            La ferme est fictive&nbsp;: ses planches, ses arbres, ses chèvres et ses clients n&apos;existent que dans Gleba.
            Les écrans, eux, sont ceux de l&apos;application. Le montage ajoute un rond à l&apos;endroit touché et une loupe sur la
            ligne utile&nbsp;; il masque deux boutons flottants. La météo est celle de juillet 2026 en Vendée, rejouée pour le tournage.
          </p>
          <p>
            Les plantes et les bâtiments en 3D sont ceux du plan de l&apos;application. Le ciel, les coteaux et le bocage
            autour de la ferme ont été ajoutés pour le film. Vous pouvez{" "}
            <Link href="/plan-3d">parcourir la même ferme en 3D</Link> ou{" "}
            <Link href="/login?demo=1">ouvrir le compte de démonstration</Link>, sans inscription.
          </p>
        </Prose>
        <p className="mt-6 text-[17px]"><Link href="/tarifs" className={`${LIEN} ${FOCUS}`}>Voir les formules et les tarifs</Link></p>
      </article>
      <Appel titre="À votre tour" texte="Dessinez une planche, choisissez une culture : la liste de demain matin s'écrit toute seule." />
    </>
  );
}
