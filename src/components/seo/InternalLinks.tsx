import Link from "next/link";

import { pagesProches } from "@/lib/seo/pages";

import { FOCUS } from "./MarketingShell";
import { TITRE_BLOC } from "./blocs";
import { insecables } from "./typographie";

/**
 * Liens « à lire ensuite » : quelques pages voisines, choisies dans
 * `src/lib/seo/pages.ts`, avec ce qu'on y trouve. Le pied de page garde la
 * liste complète.
 */
export function InternalLinks({ currentPath }: { currentPath: string }) {
  const pages = pagesProches(currentPath);
  if (!pages.length) return null;

  return (
    <section className="px-4 py-14 sm:px-6 sm:py-20">
      <nav aria-labelledby="titre-parcours" className="mx-auto max-w-6xl">
        <h2 id="titre-parcours" className="font-display text-[26px] font-medium tracking-tight text-encre sm:text-[32px]">
          À lire ensuite
        </h2>
        <ul className="mt-6 grid gap-x-14 md:grid-cols-2">
          {pages.map(({ href, titre, resume }) => (
            <li key={href} className="border-t border-lin">
              <Link href={href} className={`group block py-4 ${FOCUS}`}>
                <span className={`${TITRE_BLOC} transition-colors duration-fast group-hover:text-sauge group-hover:underline group-hover:decoration-1 group-hover:underline-offset-4`}>{insecables(titre)}</span>
                <span className="mt-0.5 block text-[16px] leading-relaxed text-ardoise">{insecables(resume)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </section>
  );
}
