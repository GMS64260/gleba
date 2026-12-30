/**
 * Briques communes des pages publiques : titres, sections, listes de faits,
 * étapes, tableaux, appels. Une page métier et un guide s'écrivent avec les
 * mêmes pièces ; ce qui change d'une page à l'autre, c'est la matière.
 */

import Image, { getImageProps } from "next/image";
import Link from "next/link";
import * as React from "react";

import { FORMULES, MOIS_ESSAI } from "@/lib/abonnement/catalogue";

import { CLASSES_CTA, CLASSES_CTA_SECONDAIRE } from "./MarketingShell";
import { insecables } from "./typographie";

export const TITRE_PAGE =
  "text-balance font-display text-[38px] font-medium leading-[1.06] tracking-[-0.02em] text-encre sm:text-[50px] lg:text-[60px]";
export const TITRE_SECTION =
  "text-balance font-display text-[28px] font-medium leading-[1.14] tracking-[-0.015em] text-encre sm:text-[36px]";
/** Lien dans une phrase, hors de `Prose` qui stylise déjà les siens. */
export const LIEN = "font-semibold text-sauge underline decoration-1 underline-offset-4 hover:decoration-2";
export const TITRE_BLOC = "font-display text-[20px] font-medium leading-snug text-encre sm:text-[22px]";

const FONDS = {
  papier: "bg-papier",
  craie: "border-y border-lin bg-craie",
} as const;

export function Section({
  titre,
  chapeau,
  fond = "papier",
  id,
  children,
}: {
  titre: string;
  chapeau?: React.ReactNode;
  fond?: keyof typeof FONDS;
  id?: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className={`scroll-mt-6 px-4 py-14 sm:px-6 sm:py-20 ${FONDS[fond]}`}>
      <div className="mx-auto max-w-6xl">
        <h2 className={`max-w-3xl ${TITRE_SECTION}`}>{insecables(titre)}</h2>
        {chapeau && <p className="mt-4 max-w-2xl text-[17px] leading-relaxed text-ardoise sm:text-lg">{insecables(chapeau)}</p>}
        <div className="mt-9 sm:mt-11">{children}</div>
      </div>
    </section>
  );
}

/** Texte courant d'une page : une seule colonne lisible, liens visibles. */
export function Prose({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      className={`max-w-[68ch] space-y-4 text-[17px] leading-relaxed text-encre [&_a]:font-semibold [&_a]:text-sauge [&_a]:underline [&_a]:decoration-1 [&_a]:underline-offset-4 [&_a:hover]:decoration-2 [&_h3]:pt-3 [&_h3]:font-display [&_h3]:text-[21px] [&_h3]:font-medium [&_h3]:leading-snug [&_ol]:list-decimal [&_ol]:space-y-1.5 [&_ol]:pl-6 [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-6 [&_ul]:marker:text-argile ${className}`}
    >
      {children}
    </div>
  );
}

export type Fait = { title: string; description: React.ReactNode };

/** Ce que fait le logiciel, en deux colonnes de définitions. */
export function Faits({ items }: { items: Fait[] }) {
  return (
    <dl className="grid gap-x-14 gap-y-8 md:grid-cols-2">
      {items.map((item) => (
        <div key={item.title}>
          <dt className={TITRE_BLOC}>{insecables(item.title)}</dt>
          <dd className="mt-1.5 max-w-[58ch] text-[17px] leading-relaxed text-ardoise">{insecables(item.description)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Une vraie suite d'étapes, dans l'ordre où elles se font. */
export function Etapes({ items }: { items: Fait[] }) {
  return (
    <ol className="max-w-3xl">
      {items.map((item, i) => (
        <li key={item.title} className="relative grid grid-cols-[2.75rem_1fr] pb-8 last:pb-0 [&:not(:last-child)]:before:absolute [&:not(:last-child)]:before:bottom-0 [&:not(:last-child)]:before:left-[0.94rem] [&:not(:last-child)]:before:top-9 [&:not(:last-child)]:before:w-px [&:not(:last-child)]:before:bg-lin">
          <span aria-hidden className="flex h-8 w-8 items-center justify-center rounded-full bg-sauge-doux text-[15px] font-semibold tabular-nums text-foret">
            {i + 1}
          </span>
          <div className="pt-0.5">
            <h3 className={TITRE_BLOC}>{insecables(item.title)}</h3>
            <p className="mt-1 text-[17px] leading-relaxed text-ardoise">{insecables(item.description)}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

/**
 * Tableau de référence. Sur téléphone, chaque ligne devient une fiche : son
 * titre, puis chaque valeur en face du nom de sa colonne. `serre` garde le
 * tableau tel quel quand les cellules tiennent en un mot ou deux.
 */
export function Tableau({
  legende,
  colonnes,
  lignes,
  note,
  serre = false,
}: {
  legende: string;
  colonnes: string[];
  lignes: { cle: string; cellules: React.ReactNode[] }[];
  note?: React.ReactNode;
  serre?: boolean;
}) {
  // À deux colonnes, la valeur se lit sous le titre : le nom de colonne n'apprend rien.
  const nommer = colonnes.length > 2;
  const c = serre
    ? { entete: "", cellule: "max-sm:px-3", ligne: "", titre: "max-sm:px-3", valeur: "" }
    : {
        entete: "max-sm:sr-only",
        cellule: "",
        ligne: "max-sm:block max-sm:px-4 max-sm:py-4",
        titre: "max-sm:block max-sm:p-0 max-sm:text-[16px]",
        valeur: nommer
          ? "max-sm:mt-2 max-sm:grid max-sm:grid-cols-[6.75rem_minmax(0,1fr)] max-sm:gap-x-3 max-sm:p-0 max-sm:before:text-[14px] max-sm:before:text-ardoise max-sm:before:content-[attr(data-colonne)]"
          : "max-sm:mt-1.5 max-sm:block max-sm:p-0",
      };
  return (
    <figure>
      <div className="overflow-x-auto rounded-xl border border-lin bg-craie">
        {/* Les rôles sont redits : passées en blocs, les lignes perdent leur sens de tableau dans certains lecteurs d'écran. */}
        <table role="table" className="w-full border-collapse text-left text-[15px] leading-snug text-encre">
          <caption className="sr-only">{legende}</caption>
          <thead role="rowgroup" className={c.entete}>
            <tr role="row" className="border-b border-lin bg-papier">
              {colonnes.map((nom) => (
                <th key={nom} role="columnheader" scope="col" className={`px-4 py-3 align-bottom font-semibold ${c.cellule}`}>{insecables(nom)}</th>
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup" className={serre ? "" : "max-sm:block"}>
            {lignes.map(({ cle, cellules }) => (
              <tr key={cle} role="row" className={`border-b border-lin-doux last:border-0 ${c.ligne}`}>
                {cellules.map((cellule, i) =>
                  i === 0 ? (
                    <th key={i} role="rowheader" scope="row" className={`px-4 py-3 align-top font-semibold ${c.titre}`}>{insecables(cellule)}</th>
                  ) : (
                    <td key={i} role="cell" data-colonne={colonnes[i]} className={`px-4 py-3 align-top ${c.cellule} ${c.valeur}`}>
                      <div>{insecables(cellule)}</div>
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {note && <figcaption className="mt-3 max-w-3xl text-[15px] leading-relaxed text-ardoise">{insecables(note)}</figcaption>}
    </figure>
  );
}

export type Telechargement = { href: string; libelle: string; detail: string };

/** Modèles à télécharger, sans inscription. Se pose dans `Prose` ou seul. */
export function Telechargements({ fichiers }: { fichiers: Telechargement[] }) {
  return (
    <ul className="grid !list-none gap-3 !space-y-0 !pl-0 sm:grid-cols-2">
      {fichiers.map((f) => (
        <li key={f.href} className="rounded-xl border border-lin bg-craie p-5">
          <a href={f.href} download className={LIEN}>{insecables(f.libelle)}</a>
          <span className="mt-1 block text-[16px] leading-relaxed text-ardoise">{insecables(f.detail)}</span>
        </li>
      ))}
    </ul>
  );
}

export type Illustration = { src: string; alt: string; caption: string; width?: number; height?: number };

/** Grande image de page. Les dimensions réelles réservent la place : rien ne bouge au chargement. */
export function Figure({ image, prioritaire = false }: { image: Illustration; prioritaire?: boolean }) {
  return (
    <figure>
      <div className="overflow-hidden rounded-2xl border border-lin bg-craie">
        <Image
          src={image.src}
          alt={image.alt}
          width={image.width ?? 1440}
          height={image.height ?? 1000}
          sizes="(min-width: 1200px) 1152px, 100vw"
          priority={prioritaire}
          className="h-auto w-full"
        />
      </div>
      <figcaption className="mt-3 max-w-3xl text-[15px] leading-relaxed text-ardoise">{insecables(image.caption)}</figcaption>
    </figure>
  );
}

type Capture = { src: string; width: number; height: number };

/**
 * Écran de l'application. Sur petit écran, la capture d'ordinateur devient
 * illisible : celle du téléphone la remplace quand elle existe.
 */
export function Ecran({
  bureau,
  telephone,
  alt,
  legende,
  tailles = "(min-width: 1200px) 1152px, 100vw",
}: {
  bureau: Capture;
  telephone?: Capture;
  alt: string;
  legende?: React.ReactNode;
  tailles?: string;
}) {
  const { srcSet, ...props } = getImageProps({ alt, sizes: tailles, ...bureau }).props;
  const petit = telephone && getImageProps({ alt, sizes: "100vw", ...telephone }).props;
  return (
    <figure className="min-w-0">
      <picture>
        {petit && <source media="(max-width: 639px)" srcSet={petit.srcSet} width={petit.width} height={petit.height} />}
        {/* eslint-disable-next-line jsx-a11y/alt-text -- le texte alternatif vient de getImageProps. */}
        <img {...props} srcSet={srcSet} className="h-auto w-full rounded-2xl border border-lin bg-craie" />
      </picture>
      {legende && <figcaption className="mt-3 max-w-3xl text-[15px] leading-relaxed text-ardoise">{insecables(legende)}</figcaption>}
    </figure>
  );
}

/** Les deux mêmes actions partout, et ce qu'elles coûtent. */
export function Actions({ demo = "/login?demo=1", libelleDemo = "Visiter la ferme de démonstration" }: { demo?: string; libelleDemo?: string }) {
  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <Link href="/register" className={`${CLASSES_CTA} min-h-12 px-6 text-[15px]`}>
          Créer mon compte gratuit
        </Link>
        <Link href={demo} className={`${CLASSES_CTA_SECONDAIRE} min-h-12 px-6 text-[15px]`}>
          {libelleDemo}
        </Link>
      </div>
      <p className="mt-3.5 max-w-xl text-[15px] leading-relaxed text-ardoise">
        Le compte est gratuit, sans carte bancaire. La formule Complet, à {FORMULES.complet.prix}&nbsp;€&nbsp;HT par mois,
        s&apos;essaie {MOIS_ESSAI}&nbsp;mois.
      </p>
    </div>
  );
}

/** Bandeau de fin : une phrase, deux actions. */
export function Appel({
  titre,
  texte,
  href = "/register",
  libelle = "Créer mon compte gratuit",
  second = { href: "/plan-3d", libelle: "Explorer la ferme en 3D" },
}: {
  titre: string;
  texte: string;
  href?: string;
  libelle?: string;
  second?: { href: string; libelle: string } | null;
}) {
  const focus = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-craie";
  return (
    <section className="bg-foret px-4 py-14 text-craie sm:px-6 sm:py-20">
      <div className="mx-auto flex max-w-6xl flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl">
          <h2 className="text-balance font-display text-[30px] font-medium leading-[1.12] tracking-[-0.015em] sm:text-[40px]">{insecables(titre)}</h2>
          <p className="mt-4 text-[17px] leading-relaxed text-sauge-doux sm:text-lg">{insecables(texte)}</p>
        </div>
        <div className="flex shrink-0 flex-col gap-3 sm:flex-row">
          <Link href={href} className={`inline-flex min-h-12 items-center justify-center rounded-lg bg-craie px-6 text-[15px] font-semibold text-foret transition-colors duration-fast hover:bg-sauge-doux ${focus}`}>
            {libelle}
          </Link>
          {second && (
            <Link href={second.href} className={`inline-flex min-h-12 items-center justify-center rounded-lg border border-[color:color-mix(in_srgb,var(--craie)_55%,transparent)] px-6 text-[15px] font-semibold text-craie transition-colors duration-fast hover:border-craie ${focus}`}>
              {second.libelle}
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}
