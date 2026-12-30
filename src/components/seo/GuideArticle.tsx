import Link from "next/link";
import { OG_IMAGE } from "@/lib/seo/og";
import { cn } from "@/lib/utils";
import { Breadcrumb } from "./Breadcrumb";
import { FAQSection, type FAQItem } from "./FAQSection";
import { InternalLinks } from "./InternalLinks";
import { Prose, TITRE_BLOC, TITRE_PAGE, TITRE_SECTION } from "./blocs";
import { insecables } from "./typographie";

export type SourceArticle = { titre: string; url: string; editeur: string };

type Props = {
  breadcrumb: string;
  currentPath: string;
  title: string;
  chapeau: string;
  /** Date de la dernière vérification des faits, AAAA-MM-JJ. */
  miseAJour: string;
  aRetenir?: string[];
  /** `large` : la section sort de la colonne de lecture (tableaux). */
  sections: { titre: string; contenu: React.ReactNode; large?: boolean }[];
  appel: { titre: string; texte: string; href: string; libelle: string };
  sources: SourceArticle[];
  faqs: FAQItem[];
};

const FORMAT_DATE = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const COLONNE = "mx-auto max-w-3xl";

/** Ancre d'une section, tirée de son titre : « Quel format ? » → « quel-format ». */
function ancre(titre: string) {
  return titre.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/**
 * Page éditoriale (guide, comparatif) dans la charte « carnet de ferme » :
 * date de vérification visible, sommaire, sources citées en fin de page,
 * données structurées Article. Une affirmation sans source n'y entre pas.
 */
export function GuideArticle({ breadcrumb, currentPath, title, chapeau, miseAJour, aRetenir, sections, appel, sources, faqs }: Props) {
  const date = FORMAT_DATE.format(new Date(`${miseAJour}T00:00:00Z`));
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: title,
    description: chapeau,
    inLanguage: "fr-FR",
    dateModified: miseAJour,
    mainEntityOfPage: `https://gleba.fr${currentPath}`,
    image: OG_IMAGE.url,
    author: { "@type": "Organization", name: "Gleba", url: "https://gleba.fr" },
    publisher: { "@type": "Organization", name: "Gleba", logo: { "@type": "ImageObject", url: "https://gleba.fr/icon-512.png" } },
    citation: sources.map((s) => s.url),
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <Breadcrumb items={[{ label: breadcrumb, href: currentPath }]} />
      <article className="px-4 pb-16 pt-6 sm:px-6 sm:pt-10">
        <header className={COLONNE}>
          <h1 className={TITRE_PAGE}>{insecables(title)}</h1>
          <p className="mt-6 text-lg leading-relaxed text-encre sm:text-xl">{insecables(chapeau)}</p>
          <p className="mt-5 text-sm text-ardoise">
            Vérifié le <time dateTime={miseAJour}>{date}</time>, avec{" "}
            <a href="#sources" className="font-semibold text-sauge underline decoration-1 underline-offset-4 hover:decoration-2">{sources.length} sources</a>.
          </p>
        </header>

        {aRetenir && aRetenir.length > 0 && (
          <aside aria-labelledby="a-retenir" className={cn(COLONNE, "mt-10 rounded-2xl bg-paille-doux p-6 sm:p-7")}>
            <h2 id="a-retenir" className={TITRE_BLOC}>À retenir</h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 leading-relaxed text-encre marker:text-argile">
              {aRetenir.map((point) => <li key={point} className="pl-1">{insecables(point)}</li>)}
            </ul>
          </aside>
        )}

        <nav aria-label="Sommaire" className={cn(COLONNE, "mt-10 border-y border-lin py-5")}>
          <ul className="grid gap-x-8 sm:grid-cols-2">
            {sections.map((section) => (
              <li key={section.titre}>
                <a href={`#${ancre(section.titre)}`} className="inline-flex min-h-11 items-center font-semibold text-sauge underline decoration-transparent underline-offset-4 transition-colors duration-fast hover:decoration-sauge focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sauge sm:min-h-9">
                  {insecables(section.titre)}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="mt-12 space-y-14">
          {sections.map((section) => (
            <section key={section.titre} aria-labelledby={ancre(section.titre)}>
              <h2 id={ancre(section.titre)} className={cn(COLONNE, TITRE_SECTION, "scroll-mt-24")}>{insecables(section.titre)}</h2>
              {section.large
                ? <div className="mx-auto mt-6 max-w-5xl">{section.contenu}</div>
                : <div className={cn(COLONNE, "mt-5")}><Prose>{section.contenu}</Prose></div>}
            </section>
          ))}

          <aside className={cn(COLONNE, "rounded-2xl bg-foret px-6 py-8 text-craie sm:px-8")}>
            <h2 className="font-display text-[24px] font-medium leading-tight">{insecables(appel.titre)}</h2>
            <p className="mt-3 leading-relaxed text-sauge-doux">{insecables(appel.texte)}</p>
            <Link
              href={appel.href}
              className="mt-5 inline-flex min-h-11 items-center rounded-lg bg-craie px-5 font-semibold text-foret transition-colors duration-fast hover:bg-sauge-doux focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-craie"
            >
              {appel.libelle}
            </Link>
          </aside>

          <section aria-labelledby="sources" className={COLONNE}>
            <h2 id="sources" className={cn(TITRE_BLOC, "scroll-mt-24")}>Sources</h2>
            <p className="mt-2 text-ardoise">
              Consultées le <time dateTime={miseAJour}>{date}</time>. Une information a changé&nbsp;? Écrivez à{" "}
              <a href="mailto:contact@gleba.fr" className="font-semibold text-sauge underline decoration-1 underline-offset-4 hover:decoration-2">contact@gleba.fr</a>.
            </p>
            <ol className="mt-4 list-decimal space-y-2 pl-5 leading-relaxed text-encre marker:text-ardoise">
              {sources.map((s) => (
                <li key={s.url} className="pl-1">
                  <a href={s.url} rel="noopener" className="font-medium text-sauge underline decoration-1 underline-offset-4 hover:decoration-2">{insecables(s.titre)}</a>
                  <span className="text-ardoise">, {s.editeur}</span>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </article>
      <InternalLinks currentPath={currentPath} />
      <FAQSection faqs={faqs} />
    </>
  );
}
