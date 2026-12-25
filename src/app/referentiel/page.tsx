import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Search } from "lucide-react";

import { ReferentielShell } from "@/components/referentiel/ReferentielShell";
import { Appel, LIEN, TITRE_BLOC, TITRE_PAGE } from "@/components/seo/blocs";
import { Breadcrumb } from "@/components/seo/Breadcrumb";
import { CLASSES_CTA, FOCUS } from "@/components/seo/MarketingShell";
import prisma from "@/lib/prisma";
import { nomPublic, originePublique, visibiliteEnfantPublic, visibiliteReferentielPublic } from "@/lib/referentiel-public";
import { ESPECE_TYPES, libelleTypeEspece } from "@/lib/validations/espece";
import { ogBase } from "@/lib/seo/og";
import { cheminFicheVegetal } from "@/lib/referentiel/url-fiche"
import { vignetteDe } from "@/lib/vitrine/herbier";

export const dynamic = "force-dynamic";

const TITRE = "Fiches de culture : quand semer, planter et récolter";
const DESCRIPTION = "Plus de 200 fiches libres sur les légumes, les fruits et les fleurs : besoins, variétés, associations, itinéraires, et le calendrier des principales cultures.";

export const metadata: Metadata = {
  title: TITRE,
  description: DESCRIPTION,
  alternates: { canonical: "https://gleba.fr/referentiel" },
  openGraph: { ...ogBase, title: TITRE, description: DESCRIPTION, url: "https://gleba.fr/referentiel", type: "website" },
};

type PageProps = {
  searchParams: Promise<{ q?: string; type?: string }>;
};

const TYPES = [
  { value: "", label: "Tous" },
  { value: "legume", label: "Légumes" },
  { value: "aromatique", label: "Aromatiques" },
  { value: "fleur", label: "Fleurs" },
  { value: "engrais_vert", label: "Engrais verts" },
  { value: "arbre_fruitier", label: "Arbres fruitiers" },
  { value: "petit_fruit", label: "Petits fruits" },
  { value: "liane", label: "Lianes" },
] as const;

/**
 * Libellés des fiches. `TYPES` ne porte que les types FILTRABLES du catalogue
 * public, au pluriel ; la SSOT du référentiel sert de socle pour que les autres
 * gardent un libellé lisible.
 *
 * Ticket FB-E33FAA (2026-08-18) : sans ce socle, une espèce de type `ornement`
 * — absent des filtres publics — retombait sur `espece.type` et affichait le
 * slug brut « ornement » en sous-titre de sa fiche.
 */
const TYPE_LABELS: Record<string, string> = {
  // Socle : TOUS les types du référentiel, au singulier.
  ...Object.fromEntries(ESPECE_TYPES.map((type) => [type, libelleTypeEspece(type)])),
  // Puis les types filtrables du catalogue public, au pluriel, qui l'emportent.
  ...Object.fromEntries(
    TYPES.filter((type) => type.value).map((type) => [type.value, type.label]),
  ),
};

export default async function ReferentielPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const q = params.q?.trim().slice(0, 80) ?? "";
  const type = TYPES.some((item) => item.value === params.type) ? params.type ?? "" : "";

  const where = {
    AND: [
      visibiliteReferentielPublic,
      type ? { type } : {},
      q
        ? {
            OR: [
              { nom: { contains: q, mode: "insensitive" as const } },
              { id: { contains: q, mode: "insensitive" as const } },
              { nomLatin: { contains: q, mode: "insensitive" as const } },
            ],
          }
        : {},
    ],
  };

  const [especes, total, catalogueTotal, varietes, itps] = await globalThis.Promise.all([
    prisma.espece.findMany({
      where,
      select: { id: true, nom: true, nomLatin: true, type: true, userId: true },
      orderBy: [{ nom: "asc" }, { id: "asc" }],
      // Le catalogue public dépasse 200 fiches : bornée à 120, la liste laissait
      // les autres sans aucun lien interne, hors recherche et sitemap.
      take: 400,
    }),
    prisma.espece.count({ where }),
    prisma.espece.count({ where: visibiliteReferentielPublic }),
    prisma.variete.count({ where: visibiliteEnfantPublic() }),
    // `actif: true` comme partout ailleurs : les scénarios retirés du service ne comptent pas.
    prisma.iTP.count({ where: { AND: [{ actif: true }, visibiliteEnfantPublic()] } }),
  ]);

  // Une rubrique par type, dans l'ordre des filtres ; les types rares ferment la marche.
  const ordre = [...TYPES.map((t) => t.value as string).filter(Boolean), ...ESPECE_TYPES];
  const rubriques = [...new Set([...ordre, ...especes.map((e) => e.type)])]
    .map((valeur) => ({
      valeur,
      titre: TYPE_LABELS[valeur] || valeur,
      especes: especes.filter((e) => e.type === valeur).sort((a, b) => nomPublic(a).localeCompare(nomPublic(b), "fr")),
    }))
    .filter((r) => r.especes.length > 0);
  const filtre = Boolean(q || type);

  return (
    <ReferentielShell
      pied={
        <Appel
          titre="De la fiche à la planche"
          texte="Dans Gleba, choisir une culture suffit : les dates viennent de l'itinéraire, la rotation se vérifie et le plan suit la saison."
        />
      }
    >
      <Breadcrumb items={[{ label: "Référentiel", href: "/referentiel" }]} />
      <div className="mx-auto max-w-[75rem] px-4 pb-16 pt-6 sm:px-6 sm:pt-8">
        <h1 className={`max-w-4xl ${TITRE_PAGE}`}>{catalogueTotal} fiches de culture&nbsp;: périodes, besoins, variétés et voisinages</h1>
        <p className="mt-5 max-w-2xl text-[19px] leading-relaxed text-ardoise">
          Quand semer, planter ou récolter&nbsp;: les légumes et les fruitiers courants en métropole ont leur calendrier.
          Pour chaque plante, la fiche réunit ce que le catalogue connaît de ses besoins, de ses variétés, de ses
          voisinages et de ses itinéraires techniques. En tout, {varietes} variétés et {itps} itinéraires, en lecture
          libre et sans compte.
        </p>
        <p className="mt-3 max-w-2xl text-[17px] leading-relaxed text-ardoise">
          Le catalogue compte aussi des cultures tropicales&nbsp;: igname, manioc, dachine, letchi, manguier, vanille.
        </p>

        {/* La clé remonte le formulaire quand les filtres changent : React ne réapplique
            pas un nouveau defaultValue à un champ déjà monté, et « Effacer les filtres »
            laissait le type de végétal affiché, repris à la recherche suivante (D40). */}
        <form key={`${q}|${type}`} role="search" className="mt-9 flex max-w-3xl flex-col gap-3 sm:flex-row" action="/referentiel">
          <label className="relative flex-1">
            <span className="sr-only">Rechercher un végétal</span>
            <Search aria-hidden className="pointer-events-none absolute left-3.5 top-3.5 h-5 w-5 text-ardoise" />
            <input
              type="search"
              name="q"
              defaultValue={q}
              maxLength={80}
              placeholder="Tomate, pommier, Malus domestica…"
              className={`h-12 w-full rounded-lg border border-lin bg-craie pl-11 pr-3 text-[17px] text-encre placeholder:text-ardoise ${FOCUS}`}
            />
          </label>
          <select name="type" aria-label="Type de végétal" defaultValue={type} className={`h-12 rounded-lg border border-lin bg-craie px-3 text-[16px] text-encre ${FOCUS}`}>
            {TYPES.map((item) => <option key={item.value} value={item.value}>{item.value ? item.label : "Tous les végétaux"}</option>)}
          </select>
          <button className={`${CLASSES_CTA} h-12 px-6 text-[15px]`}>Rechercher</button>
        </form>

        {filtre ? (
          <p className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-[16px] text-ardoise">
            {total === 0 ? "Aucune fiche ne correspond à cette recherche." : `${total} fiche${total > 1 ? "s" : ""} trouvée${total > 1 ? "s" : ""}`}
            <Link href="/referentiel" className={`${LIEN} ${FOCUS}`}>Voir toutes les fiches</Link>
          </p>
        ) : (
          <nav aria-label="Types de végétaux" className="mt-6">
            <ul className="flex flex-wrap gap-x-6 gap-y-1 text-[16px]">
              {rubriques.map((r) => (
                <li key={r.valeur}><a href={`#${r.valeur}`} className={`inline-flex min-h-11 items-center ${LIEN} ${FOCUS}`}>{r.titre}</a></li>
              ))}
            </ul>
          </nav>
        )}

        {rubriques.map((rubrique, rang) => (
          <section key={rubrique.valeur} id={rubrique.valeur} aria-labelledby={`titre-${rubrique.valeur}`} className="mt-12 scroll-mt-6">
            <h2 id={`titre-${rubrique.valeur}`} className="font-display text-[28px] font-medium leading-tight text-encre sm:text-[32px]">{rubrique.titre}</h2>
            <ul className="mt-5 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3 lg:grid-cols-4">
              {rubrique.especes.map((espece, i) => {
                const vignette = vignetteDe(espece.id);
                return (
                  <li key={espece.id}>
                    <Link href={cheminFicheVegetal(espece.id)} className={`flex min-h-[4.75rem] items-center gap-3 rounded-lg py-1.5 pr-2 transition-colors duration-fast hover:bg-craie ${FOCUS}`}>
                      {vignette ? (
                        <Image src={vignette} alt="" width={72} height={72} sizes="72px" loading={rang === 0 && i < 12 ? "eager" : "lazy"} className="h-16 w-16 shrink-0 object-contain sm:h-[72px] sm:w-[72px]" />
                      ) : (
                        <span aria-hidden className="flex h-16 w-16 shrink-0 items-center justify-center sm:h-[72px] sm:w-[72px]">
                          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-sauge-doux font-display text-[20px] text-foret">{nomPublic(espece).charAt(0).toLocaleUpperCase("fr")}</span>
                        </span>
                      )}
                      <span className="min-w-0">
                        <span className="block break-words text-[16px] font-semibold leading-snug text-encre">{nomPublic(espece)}</span>
                        {espece.nomLatin && <span className="mt-0.5 block text-[14px] italic leading-snug text-ardoise">{espece.nomLatin}</span>}
                        {originePublique(espece) === "Communauté" && <span className="mt-0.5 block text-[14px] leading-snug text-ardoise">Partagée par un membre</span>}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}

        <section className="mt-16 grid gap-x-14 gap-y-9 border-t border-lin pt-10 md:grid-cols-3">
          <div>
            <h2 className={TITRE_BLOC}>Le calendrier de toute l&apos;année</h2>
            <p className="mt-2 text-[16px] leading-relaxed text-ardoise">
              Une vue par mois de ce qui se sème et se plante, en plein champ et sous abri, dans le{" "}
              <Link href="/calendrier-semis" className={LIEN}>calendrier des semis</Link>.
            </p>
          </div>
          <div>
            <h2 className={TITRE_BLOC}>D&apos;où viennent les données</h2>
            <p className="mt-2 text-[16px] leading-relaxed text-ardoise">
              Une partie des itinéraires vient de l&apos;INRAE, sous licence ouverte. Chacun dit s&apos;il s&apos;appuie sur
              une source documentée, s&apos;il vient d&apos;un membre ou s&apos;il reste à confirmer.{" "}
              <Link href="/itineraire-technique-maraichage" className={LIEN}>Lire un itinéraire technique</Link>
            </p>
          </div>
          <div>
            <h2 className={TITRE_BLOC}>Corriger ou compléter</h2>
            <p className="mt-2 text-[16px] leading-relaxed text-ardoise">
              Une date fausse, une variété absente, une photo à ajouter&nbsp;: proposez-la depuis la fiche, elle est relue avant
              publication. Les échanges se font dans <Link href="/communaute" className={LIEN}>la communauté</Link>.
            </p>
          </div>
        </section>
      </div>
    </ReferentielShell>
  );
}
