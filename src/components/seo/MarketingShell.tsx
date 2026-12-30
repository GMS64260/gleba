import Link from "next/link";
import Image from "next/image";
import { GithubLogo } from "@/lib/phosphor-icons";
import { FORMULES } from "@/lib/abonnement/catalogue";
import { NOMS_THEMES, pagesDuTheme, type Theme } from "@/lib/seo/pages";

import { insecables } from "./typographie";

/**
 * Navigation et pied de page partagés par l'accueil public et les pages
 * métier, dans la charte « carnet de ferme » (papier, craie, encre, sauge,
 * Fraunces pour la marque). Le pied de page porte le maillage complet des
 * pages publiques : chaque page indexable reste à un clic de toutes les autres.
 */
export function MarketingShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-papier text-encre">
      <a
        href="#contenu"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] focus:rounded-lg focus:bg-craie focus:px-4 focus:py-3 focus:text-sm focus:font-semibold focus:text-encre focus:outline focus:outline-2 focus:outline-sauge"
      >
        Aller au contenu
      </a>
      <MarketingNav />
      <main id="contenu">{children}</main>
      <MarketingFooter />
    </div>
  );
}

/** Les métiers d'abord : c'est par eux qu'un visiteur se reconnaît. */
const MENU = [
  ["/logiciel-maraichage", "Maraîchage"],
  ["/logiciel-verger", "Verger"],
  ["/logiciel-elevage", "Élevage"],
  ["/logiciel-comptabilite-agricole", "Comptabilité"],
  ["/plan-3d", "Plan 3D"],
  ["/referentiel", "Référentiel"],
  ["/tarifs", "Tarifs"],
] as const;

export const FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sauge";

export const CLASSES_CTA = `inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-sauge bg-sauge px-5 text-sm font-semibold text-craie transition-colors duration-fast hover:border-foret hover:bg-foret ${FOCUS}`;
export const CLASSES_CTA_SECONDAIRE = `inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-lin bg-craie px-5 text-sm font-semibold text-encre transition-colors duration-fast hover:border-sauge hover:bg-sauge-doux ${FOCUS}`;

export function Marque({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 font-display text-[26px] font-semibold leading-none tracking-tight text-foret ${className}`}>
      <Image src="/icon-192.png" alt="" width={32} height={32} className="h-8 w-8 rounded-md" />
      Gleba
    </span>
  );
}

function MarketingNav() {
  return (
    <header data-marketing-navigation className="relative z-40 border-b border-lin bg-craie px-4 sm:px-6">
      <nav aria-label="Navigation principale" className="mx-auto flex max-w-6xl items-center justify-between gap-3 py-3">
        <Link href="/" aria-label="Gleba, accueil" className={`shrink-0 rounded-md ${FOCUS}`}>
          {/* Sous 360 px, le mot seul : avec le dessin, le bouton du menu sortait de l'écran. */}
          <Marque className="max-[359px]:[&_img]:hidden" />
        </Link>
        {/* Sept entrées tiennent sur une ligne à partir de 1 142 px ; en dessous, le bouton Menu. */}
        <ul className="hidden items-center gap-1 min-[1160px]:flex">
          {MENU.map(([href, label]) => (
            <li key={href}>
              <Link href={href} className={`inline-flex min-h-11 items-center rounded-lg px-3 text-[15px] font-medium text-encre transition-colors duration-fast hover:bg-sauge-doux hover:text-foret ${FOCUS}`}>
                {label}
              </Link>
            </li>
          ))}
        </ul>
        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <Link href="/login" className={`inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-encre transition-colors duration-fast hover:text-foret ${FOCUS}`}>
            Se connecter
          </Link>
          <Link href="/register" className={`${CLASSES_CTA} hidden px-4 sm:inline-flex`}>
            Créer mon compte
          </Link>
          {/* Menu sans script : il fonctionne avant l'hydratation, au clavier et sans JavaScript. */}
          <details className="group min-[1160px]:hidden">
            <summary className={`flex min-h-11 cursor-pointer list-none items-center rounded-lg border border-lin px-3.5 text-sm font-semibold text-encre [&::-webkit-details-marker]:hidden ${FOCUS}`}>
              <span className="group-open:hidden">Menu</span>
              <span className="hidden group-open:inline">Fermer</span>
            </summary>
            <div className="absolute inset-x-0 top-full border-b border-lin bg-craie px-4 pb-5 pt-1 sm:px-6">
              <ul className="mx-auto max-w-6xl">
                {MENU.map(([href, label]) => (
                  <li key={href} className="border-b border-lin-doux">
                    <Link href={href} className={`flex min-h-12 items-center text-[17px] font-medium text-encre ${FOCUS}`}>
                      {label}
                    </Link>
                  </li>
                ))}
              </ul>
              <Link href="/register" className={`${CLASSES_CTA} mt-4 min-h-12 w-full sm:hidden`}>
                Créer mon compte
              </Link>
            </div>
          </details>
        </div>
      </nav>
    </header>
  );
}

const RESSOURCES: [string, string][] = [
  ["/videos/un-matin-a-la-ferme", "Le film de démonstration"],
  ["/referentiel", "Référentiel des cultures"],
  ["/glossaire", "Glossaire agricole"],
  ["/communaute?tab=roadmap", "Feuille de route publique"],
  ["/licence", "Licence AGPL-3.0"],
  ["/login?demo=1", "Ferme de démonstration"],
];

/** Colonnes du pied de page : les thèmes, puis les ressources. */
const COLONNES: { titre: string; liens: [string, string][] }[] = [
  { titre: NOMS_THEMES.ferme, liens: liensDe("ferme", "verger") },
  { titre: NOMS_THEMES.maraichage, liens: liensDe("maraichage") },
  { titre: NOMS_THEMES.elevage, liens: liensDe("elevage") },
  { titre: "Registres et ressources", liens: [...liensDe("registres"), ...RESSOURCES] },
];

function liensDe(...themes: Theme[]): [string, string][] {
  return themes.flatMap((t) => pagesDuTheme(t).map((p): [string, string] => [p.href, p.titre]));
}

function MarketingFooter() {
  return (
    <footer className="border-t border-lin bg-craie px-4 sm:px-6">
      <div className="mx-auto max-w-6xl py-14">
        <div className="grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-[1.15fr_repeat(4,1fr)]">
          <div className="max-w-xs sm:col-span-2 lg:col-span-1">
            <Marque />
            <p className="mt-4 text-[15px] leading-relaxed text-ardoise">
              Le logiciel libre des petites fermes&nbsp;: maraîchage, verger, élevage et gestion au même endroit.
            </p>
            <div className="mt-4 flex flex-col items-start text-[15px]">
              <a href="mailto:contact@gleba.fr" className={`inline-flex min-h-11 items-center font-semibold text-sauge hover:underline ${FOCUS}`}>
                contact@gleba.fr
              </a>
              <a
                href="https://github.com/GMS64260/gleba"
                rel="noopener"
                className={`inline-flex min-h-11 items-center gap-2 text-encre hover:text-foret ${FOCUS}`}
              >
                <GithubLogo className="h-4 w-4" weight="regular" aria-hidden />
                Code source sur GitHub
              </a>
            </div>
          </div>
          {COLONNES.map((col) => (
            <div key={col.titre}>
              <h2 className="font-display text-lg font-medium text-encre">{col.titre}</h2>
              <ul className="mt-2">
                {col.liens.map(([href, label]) => (
                  <li key={href}>
                    <Link href={href} className={`inline-flex min-h-9 items-center py-1 text-[15px] leading-snug text-ardoise transition-colors duration-fast hover:text-foret hover:underline ${FOCUS}`}>
                      {insecables(label)}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="mt-12 flex flex-col gap-3 border-t border-lin pt-6 text-sm text-ardoise lg:flex-row lg:items-center lg:justify-between">
          <p>
            Carnet gratuit, formule Complet à {FORMULES.complet.prix}&nbsp;€&nbsp;HT par mois. Logiciel libre conçu par{" "}
            <a href="https://synalto.eu/" className={`underline underline-offset-2 hover:text-encre ${FOCUS}`}>
              Synalto
            </a>
            .
          </p>
          <ul className="flex flex-wrap gap-x-5 gap-y-1">
            <li><Link href="/mentions-legales" className={`inline-flex min-h-9 items-center hover:text-encre ${FOCUS}`}>Mentions légales</Link></li>
            <li><Link href="/confidentialite" className={`inline-flex min-h-9 items-center hover:text-encre ${FOCUS}`}>Confidentialité</Link></li>
            <li><Link href="/conditions-service" className={`inline-flex min-h-9 items-center hover:text-encre ${FOCUS}`}>Conditions du service</Link></li>
            <li><Link href="/cgv" className={`inline-flex min-h-9 items-center hover:text-encre ${FOCUS}`}>CGV</Link></li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
