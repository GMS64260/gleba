import Image from "next/image";
import Link from "next/link";

import { LIEN } from "@/components/seo/blocs";
import type { PlancheHerbier } from "@/lib/vitrine/herbier";

/** La même plante, du semis à la récolte ou d'un hiver à l'autre, avec sa hauteur à chaque stade. */
export function PlancheStades({ nom, planche }: { nom: string; planche: PlancheHerbier }) {
  const { cycle, stades } = planche;
  const premier = stades[0].nom.toLocaleLowerCase("fr"), dernier = stades[stades.length - 1].nom.toLocaleLowerCase("fr");
  return (
    <figure className="mt-9">
      <div
        tabIndex={0}
        role="region"
        aria-label={`${nom} : ${stades.length} stades illustrés`}
        className="overflow-x-auto rounded-xl border border-lin bg-craie focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sauge"
      >
        <div style={{ minWidth: `${stades.length * 6.25}rem` }}>
          <Image
            src={planche.planche}
            alt={cycle === "annee" ? `${nom} au fil de l'année, de « ${premier} » à « ${dernier} »` : `${nom} du stade « ${premier} » au stade « ${dernier} »`}
            width={planche.largeur}
            height={planche.hauteur}
            sizes="(max-width: 1200px) 100vw, 1150px"
            priority
            className="block h-auto w-full pt-4"
          />
          <ol className="grid border-t border-lin-doux pb-3 pt-2.5 text-center text-[15px] leading-snug text-encre" style={{ gridTemplateColumns: `repeat(${stades.length}, minmax(0, 1fr))` }}>
            {stades.map((s) => (
              <li key={s.nom} className="px-1">
                {s.nom}
                <span className="block text-[14px] text-ardoise">{s.hauteur}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
      <figcaption className="mt-3 max-w-3xl text-[15px] leading-relaxed text-ardoise">
        {cycle === "annee" ? "Le même arbre au fil de l'année" : "Hauteurs indicatives, les jeunes plants sont agrandis"}. Dessins du{" "}
        <Link href="/plan-3d" className={LIEN}>plan 3D de Gleba</Link>, où la plante prend l&apos;allure de la saison.
      </figcaption>
    </figure>
  );
}
