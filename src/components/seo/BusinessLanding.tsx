import { Breadcrumb } from "./Breadcrumb";
import { Actions, Appel, Etapes, Faits, Figure, Prose, Section, TITRE_PAGE, type Fait, type Illustration } from "./blocs";
import { FAQSection, type FAQItem } from "./FAQSection";
import { InternalLinks } from "./InternalLinks";
import { insecables } from "./typographie";

export type SectionLibre = {
  /** Ancre, pour un lien qui mène droit à cette section. */
  id?: string;
  titre: string;
  chapeau?: React.ReactNode;
  contenu: React.ReactNode;
  /** « prose » pour du texte courant, « large » pour un tableau ou une image. */
  mise?: "prose" | "large";
};

type Props = {
  breadcrumb: string;
  currentPath: string;
  /** H1 : porte la requête à laquelle la page répond. */
  title: string;
  /** Deux ou trois phrases qui répondent à la requête, avant tout le reste. */
  introduction: React.ReactNode;
  screenshot?: Illustration;
  /** Matière propre à la page (tableau, exemple, mode d'emploi), juste après l'image. */
  sections?: SectionLibre[];
  capabilitiesTitle: string;
  capabilities: Fait[];
  workflowTitle: string;
  workflow: Fait[];
  /** Ce que Gleba ne fait pas : dit franchement, avec le même poids que le reste. */
  limits?: string;
  demo?: { href: string; libelle: string };
  appel?: { titre: string; texte: string };
  faqs: FAQItem[];
};

/**
 * Page métier publique. Chaque bloc décrit une fonction observable dans
 * l'application : pas de promesse de résultat, de conformité ou de fonction à
 * venir. L'ordre suit la question du visiteur : est-ce pour moi, à quoi ça
 * ressemble, que fait l'outil, comment on s'y prend, où il s'arrête.
 */
export function BusinessLanding({
  breadcrumb,
  currentPath,
  title,
  introduction,
  screenshot,
  sections = [],
  capabilitiesTitle,
  capabilities,
  workflowTitle,
  workflow,
  limits,
  demo,
  appel = {
    titre: "Commencez par une planche, un arbre ou un animal",
    texte: "Le carnet s'ouvre vide et se remplit à votre rythme. Pour voir une ferme déjà en route, entrez dans la démonstration : elle est fictive, complète, et ouverte sans inscription.",
  },
  faqs,
}: Props) {
  return (
    <>
      <Breadcrumb items={[{ label: breadcrumb, href: currentPath }]} />
      <section className="px-4 pb-14 pt-5 sm:px-6 sm:pb-20 sm:pt-9">
        <div className="mx-auto max-w-6xl">
          <h1 className={`max-w-[21ch] ${TITRE_PAGE}`}>{insecables(title)}</h1>
          <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:gap-14">
            <div className="max-w-[62ch] space-y-4 text-lg leading-relaxed text-encre sm:text-[20px] sm:leading-[1.6]">
              {typeof introduction === "string" ? <p>{insecables(introduction)}</p> : introduction}
            </div>
            <Actions demo={demo?.href} libelleDemo={demo?.libelle} />
          </div>
          {screenshot && (
            <div className="mt-11 sm:mt-14">
              <Figure image={screenshot} prioritaire />
            </div>
          )}
        </div>
      </section>

      {sections.map((s, i) => (
        <Section key={s.titre} id={s.id} titre={s.titre} chapeau={s.chapeau} fond={i % 2 === 0 ? "craie" : "papier"}>
          {s.mise === "large" ? s.contenu : <Prose>{s.contenu}</Prose>}
        </Section>
      ))}

      <Section titre={capabilitiesTitle} fond={sections.length % 2 === 0 ? "craie" : "papier"}>
        <Faits items={capabilities} />
      </Section>

      <Section titre={workflowTitle} fond={sections.length % 2 === 0 ? "papier" : "craie"}>
        <div className={limits ? "grid gap-12 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:gap-16" : ""}>
          <Etapes items={workflow} />
          {limits && (
            <div className="self-start rounded-2xl bg-paille-doux p-6 text-encre sm:p-7">
              <h3 className="font-display text-[22px] font-medium leading-snug">Ce que Gleba ne fait pas</h3>
              <p className="mt-2.5 text-[16px] leading-relaxed">{insecables(limits)}</p>
            </div>
          )}
        </div>
      </Section>

      <FAQSection faqs={faqs} />
      <Appel {...appel} />
      <InternalLinks currentPath={currentPath} />
    </>
  );
}
