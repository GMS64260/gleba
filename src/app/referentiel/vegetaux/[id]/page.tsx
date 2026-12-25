import type { Metadata } from "next";
import { libellePeriodeSemaines, libelleSemaine } from "@/lib/semaines-lisibles";
import Link from "next/link";
import Image from "next/image";
import { notFound, permanentRedirect } from "next/navigation";

import { PlancheStades } from "@/components/referentiel/PlancheStades";
import { ReferentielShell } from "@/components/referentiel/ReferentielShell";
import { Appel, LIEN, TITRE_PAGE } from "@/components/seo/blocs";
import { Legende, Piste, Pistes, TableauDouzeMois } from "@/components/vitrine/DouzeMois";
import { AjouterPhoto } from "@/components/encyclopedie/AjouterPhoto";
import { ModifierItem, CorrectionsItem } from "@/components/encyclopedie/CorrectionItem";
import { ancreCorrection } from "@/components/encyclopedie/correction-liens";
import { FicheCommunaute } from "@/components/encyclopedie/FicheCommunaute";
import { ReferenceSource } from "@/components/encyclopedie/ReferenceSource";
import { ErreurEncyclopedie, lireCommunauteVegetal } from "@/lib/encyclopedie/service";
import type { CommunauteVegetalVue } from "@/lib/encyclopedie/types";
import prisma from "@/lib/prisma";
import { ZONE_CLIMAT_LABEL, type ZoneClimat } from "@/lib/terroir";
import { nomPublic, originePublique, visibiliteEnfantPublic, visibiliteReferentielPublic } from "@/lib/referentiel-public";
import { nomAffichableItp } from "@/lib/itp-label";
import { dureeCycleItpJours } from "@/lib/cultures/dates-itp";
import { ogBase } from "@/lib/seo/og";
import { valeurRenseignee } from "@/lib/referentiel-valeur";
import { srcImageReferentielPublique } from "@/lib/referentiel-medias-public";
import { cheminFicheVegetal, decoderSegmentFiche, resoudreFicheVegetal } from "@/lib/referentiel/url-fiche";
import { jsonLdSur } from "@/lib/seo/json-ld";
import { calendrierFiche, descriptionFiche, titreCalendrier, titreFiche, type CalendrierFiche } from "@/lib/referentiel/calendrier-fiche";
import { SOURCE_CALENDRIER } from "@/lib/vitrine/calendrier-cultures";
import { plancheDe } from "@/lib/vitrine/herbier";
import { estTypeVerger } from "@/lib/validations/espece";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ id: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

/**
 * Espèce visée par le segment d'adresse : son slug, ou son identifiant pour une
 * ancienne adresse (`/referentiel/vegetaux/C%C3%A9leri%20branche`), que la page
 * redirige alors vers le slug.
 */
async function resoudreFiche(segmentBrut: string) {
  const segment = decoderSegmentFiche(segmentBrut);
  const publiques = await prisma.espece.findMany({ where: visibiliteReferentielPublic, select: { id: true, userId: true } });
  return resoudreFicheVegetal(segment, publiques.some((espece) => espece.id === segment), publiques);
}

async function getEspece(id: string) {
  return prisma.espece.findFirst({
    where: { AND: [{ id }, visibiliteReferentielPublic] },
    select: {
      id: true, nom: true, nomLatin: true, type: true, description: true, userId: true,
      vivace: true, besoinEau: true, besoinFroid: true, zonesAdaptees: true,
      densite: true, temperatureGerm: true, joursLevee: true, irrigation: true,
      rendement: true, uniteRendement: true, besoinN: true, besoinP: true, besoinK: true, niveau: true,
      modeSemis: true, tauxGermination: true, etalement: true, semaineTaille: true, conservation: true,
      usages: true, effet: true,
      famille: { select: { id: true, nomFr: true, intervalle: true, description: true } },
      // Associations du catalogue (écrites par l'administration seule), hors
      // associations désactivées ; les espèces partenaires sont filtrées à
      // l'affichage pour ne lier que des fiches publiques.
      associationDetails: {
        where: { association: { desactiveeLe: null, type: { in: ["favorable", "incompatible"] } } },
        select: { association: { select: { id: true, nom: true, description: true, type: true, details: { select: { espece: { select: { id: true, nom: true, userId: true, partageCommunaute: true } } } } } } },
        orderBy: { id: "asc" },
        take: 12,
      },
      bioagresseurs: {
        select: { bioagresseur: { select: { id: true, nomCommun: true, nomLatin: true, type: true, organeCible: true, periodePression: true, methodesPbi: true } } },
        orderBy: { bioagresseurId: "asc" },
        take: 12,
      },
      portesGreffe: {
        where: { porteGreffe: visibiliteEnfantPublic() },
        select: { porteGreffe: { select: { id: true, nom: true, vigueur: true, precocite: true, sensibilites: true, drageonnement: true } } },
        orderBy: { porteGreffeId: "asc" },
        take: 12,
      },
      varietes: {
        where: visibiliteEnfantPublic(),
        select: { id: true, nom: true, userId: true, bio: true, semaineRecolte: true, dureeRecolte: true, semaineFloraison: true, dureeFloraison: true, groupePollinisation: true, ploidie: true },
        orderBy: [{ nom: "asc" }, { id: "asc" }],
        take: 24,
      },
      // Compte réel des itinéraires publiables, pour pouvoir annoncer ce que la
      // liste ne montre pas : elle est bornée à 24, sans un mot, sous une carte
      // de /referentiel qui en annonce 115 pour le mesclun. Un visiteur voyait
      // 24 encadrés tous « Mesclun asiatique-moutarde » et aucun des 91 autres.
      _count: {
        select: {
          itps: { where: { AND: [{ actif: true }, visibiliteEnfantPublic()] } },
        },
      },
      itps: {
        // `actif: false` = scénario dont les semaines publiées sortent de
        // l'intervalle ISO 1–52, conservé pour audit. Il n'était filtré que dans
        // `GET /api/itps` : la page publique le référençait, libellé « source »
        // compris, avec des semaines que la base a ramenées dans 1–52 — donc un
        // titre qui contredit ses propres valeurs.
        where: { AND: [{ actif: true }, visibiliteEnfantPublic()] },
        select: { id: true, nom: true, userId: true, zoneClimat: true, typePlanche: true, modeDemarrage: true, semaineSemis: true, semainePlantation: true, semaineRecolte: true, semaineImplantationDebut: true, dureeCulture: true, delaiPremiereRecolteAnnees: true, statutValidation: true, espacement: true, sourceReference: true, sourceUrl: true, sourceLicence: true, sourceVersion: true },
        orderBy: [{ zoneClimat: "asc" }, { nom: "asc" }],
        take: 24,
      },
      medias: {
        where: { statut: "VALIDE" },
        select: { id: true, url: true, miniatureUrl: true, urlOrigine: true, auteur: true, licence: true, urlLicence: true, citation: true, organe: true, description: true, principale: true },
        orderBy: [{ principale: "desc" }, { createdAt: "asc" }],
        take: 12,
      },
    },
  });
}

/** Autres fiches publiques de la même famille botanique, pour le maillage. */
async function especesMemeFamille(familleId: string, especeId: string) {
  return prisma.espece.findMany({
    where: { AND: [{ familleId }, { id: { not: especeId } }, visibiliteReferentielPublic] },
    select: { id: true, nom: true },
    orderBy: [{ nom: "asc" }, { id: "asc" }],
    take: 18,
  });
}

type Espece = NonNullable<Awaited<ReturnType<typeof getEspece>>>;

/** Bulbes, tubercules et boutures se plantent, même quand un ancien itinéraire leur prête une semaine de semis (pomme de terre, échalote). */
const SE_PLANTE = ["bulbe_caieu", "tubercule", "bouture", "rejet", "greffe"];

/** Même titre dans l'onglet et sous le nom : il ne cite le semis que si le calendrier ou un itinéraire le date. */
const titreDe = (espece: Espece, name: string, calendrier: CalendrierFiche | null) =>
  titreFiche(name, calendrier, espece.varietes.length, !SE_PLANTE.includes(espece.modeSemis ?? "") && espece.itps.some((itp) => itp.semaineSemis !== null));

/** Arbre, arbuste, liane ou ligneux d'agrément : planté pour des années, sans planche à choisir ni rotation à tenir. */
const auVerger = (espece: Espece, calendrier: CalendrierFiche | null) =>
  (estTypeVerger(espece.type) || espece.type === "ornement") && calendrier?.type !== "culture";

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const fiche = await resoudreFiche(id);
  const espece = fiche ? await getEspece(fiche.id) : null;
  if (!espece) return { title: "Végétal introuvable", robots: { index: false, follow: false } };
  const name = nomPublic(espece);
  const calendrier = calendrierFiche(espece.id, name);
  const title = titreDe(espece, name, calendrier);
  const description = descriptionFiche(name, calendrier, [
    espece.varietes.length > 1 ? `${espece.varietes.length} variétés.` : "",
    espece._count.itps > 1 ? `${espece._count.itps} itinéraires techniques.` : "",
    auVerger(espece, calendrier) ? "Besoins et associations." : "Besoins, associations et rotation.",
    "En accès libre, sans compte.",
  ].filter(Boolean), { latin: espece.nomLatin?.trim(), famille: espece.famille?.nomFr?.trim() });
  const url = `https://gleba.fr${cheminFicheVegetal(espece.id)}`;
  return { title, description, alternates: { canonical: url }, openGraph: { ...ogBase, title, description, url, type: "article" } };
}

/**
 * Qualité de la référence, dite au visiteur.
 *
 * La page publiait côte à côte les scénarios sourcés (INRAE, DOI) et les 122
 * entrées historiques dont 80 sont une grille arithmétique (+4 / +8 semaines,
 * durée de culture uniformément à 84 jours) : neuf cartes de poireau dont
 * quatre annoncent une récolte mi-mai. Le statut existait déjà en base
 * (« a_revoir » sur les 122) mais n'était ni sélectionné ni affiché : rien ne
 * distinguait une référence documentée d'un repère à confirmer.
 */
function QualiteBadge({ statut }: { statut: string }) {
  if (statut === "source_documentee") {
    return (
      <span className="rounded-md bg-sauge-doux px-2 py-0.5 font-semibold text-foret">
        Source documentée
      </span>
    );
  }
  if (statut === "personnel") {
    return (
      <span className="rounded-md bg-paille-doux px-2 py-0.5 font-semibold text-encre">
        Contribution d&apos;un membre
      </span>
    );
  }
  return (
    <span className="rounded-md bg-lin-doux px-2 py-0.5 font-semibold text-encre">
      Repère à confirmer
    </span>
  );
}

/**
 * Durée du cycle réellement appliquée par la planification, et non la colonne
 * `dureeCulture` brute : 589 itinéraires portent les deux valeurs et elles
 * divergent. Pour un arbre fruitier, on annonce le délai en années plutôt qu'un
 * nombre de jours qui ne parle à personne.
 */
/**
 * Faits lisibles d'une variété : périodes de floraison et de récolte saisies
 * (2026-10-07), puis groupe de floraison et ploïdie du catalogue.
 */
function faitsVariete(variete: {
  semaineFloraison: number | null;
  dureeFloraison: number | null;
  semaineRecolte: number | null;
  dureeRecolte: number | null;
  groupePollinisation: string | null;
  ploidie: string | null;
}): string[] {
  const floraison = libellePeriodeSemaines(variete.semaineFloraison, variete.dureeFloraison);
  const recolte = libellePeriodeSemaines(variete.semaineRecolte, variete.dureeRecolte);
  const groupe = valeurRenseignee(variete.groupePollinisation);
  return [
    floraison && `Floraison ${floraison}`,
    recolte && `Récolte ${recolte}`,
    groupe && `Groupe de floraison ${groupe}`,
    valeurRenseignee(variete.ploidie),
  ].filter((fait): fait is string => Boolean(fait));
}

function cycleLisible(itp: {
  semaineSemis: number | null;
  semainePlantation: number | null;
  semaineRecolte: number | null;
  semaineImplantationDebut: number | null;
  dureeCulture: number | null;
  delaiPremiereRecolteAnnees: number | null;
}): string {
  const annees = itp.delaiPremiereRecolteAnnees;
  if (annees && annees > 0) {
    return `première récolte au bout de ${annees} an${annees > 1 ? "s" : ""}`;
  }
  const jours = dureeCycleItpJours(itp);
  return jours ? `${jours} jours` : "Non précisé";
}

export default async function FicheVegetalPage({ params, searchParams }: PageProps) {
  const { id } = await params;
  const fiche = await resoudreFiche(id);
  if (!fiche) notFound();
  if (!fiche.canonique) {
    // Ancienne adresse par identifiant : redirection permanente vers le slug,
    // requête comprise (`?corriger=…&ref=…` des liens de correction déjà envoyés).
    const requete = new URLSearchParams();
    for (const [cle, valeur] of Object.entries((await searchParams) ?? {})) {
      for (const v of Array.isArray(valeur) ? valeur : [valeur]) if (v !== undefined) requete.append(cle, v);
    }
    const suite = requete.toString();
    permanentRedirect(cheminFicheVegetal(fiche.id, suite ? `?${suite}` : ""));
  }
  const espece = await getEspece(fiche.id);
  if (!espece) notFound();
  const name = nomPublic(espece);
  const zones = espece.zonesAdaptees?.split(",").map((zone) => valeurRenseignee(zone)).filter((zone): zone is string => zone !== null) ?? [];
  // Ticket QA cmvnu7ad8 — une sentinelle d'import (« NON_TROUVE ») se lit absente.
  const descriptionEspece = valeurRenseignee(espece.description);
  const besoinFroid = valeurRenseignee(espece.besoinFroid);
  const reperes = reperesCulture(espece);
  const associations = espece.associationDetails.map(({ association }) => ({
    id: association.id,
    nom: association.nom,
    description: valeurRenseignee(association.description),
    type: association.type,
    partenaires: association.details
      .map((detail) => detail.espece)
      .filter((partenaire): partenaire is NonNullable<typeof partenaire> => partenaire !== null && partenaire.id !== espece.id && (partenaire.userId === null || partenaire.partageCommunaute))
      .filter((partenaire, index, liste) => liste.findIndex((autre) => autre.id === partenaire.id) === index),
  }));
  const favorables = associations.filter((association) => association.type === "favorable");
  const incompatibles = associations.filter((association) => association.type === "incompatible");
  const bioagresseurs = espece.bioagresseurs.map((lien) => lien.bioagresseur);
  const portesGreffe = espece.portesGreffe.map((lien) => lien.porteGreffe);
  const memeFamille = espece.famille ? await especesMemeFamille(espece.famille.id, espece.id) : [];
  const nomFamille = valeurRenseignee(espece.famille?.nomFr) ?? valeurRenseignee(espece.famille?.id);
  const descriptionFamille = valeurRenseignee(espece.famille?.description);
  const filAriane = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Accueil", item: "https://gleba.fr" },
      { "@type": "ListItem", position: 2, name: "Référentiel", item: "https://gleba.fr/referentiel" },
      { "@type": "ListItem", position: 3, name, item: `https://gleba.fr${cheminFicheVegetal(espece.id)}` },
    ],
  };
  let communaute: CommunauteVegetalVue;
  try {
    communaute = await lireCommunauteVegetal(espece.id);
  } catch (error) {
    if (error instanceof ErreurEncyclopedie && error.status === 404) notFound();
    throw error;
  }

  const calendrier = calendrierFiche(espece.id, name);
  const planche = plancheDe(espece.id);
  const [presentation, sourcePresentation] = separerSource(descriptionEspece);
  const sousTitre = titreDe(espece, name, calendrier).slice(name.length + 3);
  const verger = auVerger(espece, calendrier);
  // Sans profil d'entretien rien ne s'inscrit seul, et un arbre d'agrément ne se récolte pas.
  const suiteAuPlan = calendrier
    ? " : Gleba inscrit ses travaux au calendrier, jusqu'à la fin de l'année."
    : espece.type === "ornement"
      ? ", puis notez ses travaux."
      : ", puis notez ses travaux et ses récoltes.";

  return (
    <ReferentielShell
      pied={
        <Appel
          titre="Mettez ces repères sur votre plan"
          texte={
            verger
              ? `Placez votre ${minuscule(name.replace(/\s*\(.*\)$/, ""))} sur le plan${suiteAuPlan}`
              : "Choisissez une planche et une culture : Gleba calcule les dates, vérifie la rotation et vous rappelle quoi faire, semaine après semaine."
          }
        />
      }
    >
      <article className="mx-auto max-w-[75rem] px-4 pb-16 pt-6 sm:px-6 sm:pt-8">
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdSur(filAriane) }} />
        <nav aria-label="Fil d’Ariane" className="text-[15px] text-ardoise">
          <ol className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <li><Link href="/" className={LIEN_DISCRET}>Accueil</Link></li>
            <li aria-hidden>›</li>
            <li><Link href="/referentiel" className={LIEN_DISCRET}>Référentiel</Link></li>
            <li aria-hidden>›</li>
            <li aria-current="page" className="text-encre">{name}</li>
          </ol>
        </nav>

        <header id={ancreCorrection("ESPECE", espece.id)} className="mt-7 scroll-mt-8">
          <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
            <h1 className={TITRE_PAGE}>
              {name}
              <span className="sr-only">&nbsp;: </span>
              <span className="mt-2 block font-sans text-[18px] font-normal leading-snug tracking-normal text-ardoise sm:text-[20px]">{sousTitre}</span>
            </h1>
            <ModifierItem cibleType="ESPECE" refId={espece.id} titre={name} champs={["nom", "nomLatin", "description"]} ariaLabel={`Modifier la présentation de ${name}`} />
          </div>
          <p className="mt-3 text-[17px] text-ardoise">
            {espece.nomLatin && <i>{espece.nomLatin}</i>}
            {espece.nomLatin && nomFamille ? ", " : ""}
            {nomFamille && <>famille des {nomFamille}</>}
            {espece.vivace ? `${espece.nomLatin || nomFamille ? ", " : ""}plante vivace` : ""}
          </p>
          {calendrier && <p className="mt-5 max-w-3xl text-[19px] leading-relaxed text-encre">{sansNom(name, calendrier.resume)}</p>}
          {presentation && <p className="mt-4 max-w-3xl whitespace-pre-line text-[17px] leading-relaxed text-ardoise">{presentation}</p>}
          {sourcePresentation && <p className="mt-1.5 max-w-3xl text-[14px] leading-relaxed text-ardoise">Source&nbsp;: {sourcePresentation}</p>}
          {originePublique(espece) === "Communauté" && <p className="mt-3 text-[15px] text-ardoise">Fiche ajoutée et partagée par un membre de la communauté.</p>}
          <CorrectionsItem cibleType="ESPECE" refId={espece.id} champs={["nom", "nomLatin", "description"]} corrections={communaute.corrections ?? []} />
        </header>

        {planche && <PlancheStades nom={name} planche={planche} />}
        {calendrier && <Calendrier nom={name} calendrier={calendrier} enPepiniere={espece.modeSemis === "plant_repique"} />}

        {/* Pas de Suspense autour : React enverrait la fiche en deux temps, et la page sauterait au chargement. */}
        <FicheCommunaute especeId={espece.id} nom={name} description={descriptionEspece} initialData={communaute}>
        <section className={BLOC} id={`${ancreCorrection("ESPECE", espece.id)}-caracteristiques`}>
          <EnTete titre="Caractéristiques">
            <ModifierItem cibleType="ESPECE" refId={espece.id} titre={name} champs={["besoinEau", "irrigation", "densite", "joursLevee", "temperatureGerm", "vivace"]} ariaLabel={`Modifier les caractéristiques de ${name}`} />
          </EnTete>
          <dl className={GRILLE_FAITS}>
            <Fait label="Famille" value={nomFamille ?? "À documenter"} />
            <Fait label="Besoin en eau" value={espece.besoinEau ? `${espece.besoinEau}/5` : valeurRenseignee(espece.irrigation) ?? "À documenter"} />
            <Fait label="Densité indicative" value={espece.densite ? `${nombre(espece.densite)} plants/m²` : "À documenter"} />
            <Fait label="Levée" value={espece.joursLevee ? `${espece.joursLevee} jours` : valeurRenseignee(espece.temperatureGerm) ?? "À documenter"} />
          </dl>
          <CorrectionsItem cibleType="ESPECE" refId={espece.id} champs={["vivace", "besoinEau", "irrigation", "densite", "joursLevee", "temperatureGerm"]} />
        </section>

        {reperes.length > 0 && (
          <section className={BLOC}>
            <EnTete titre="Repères de culture" chapeau="Valeurs indicatives du catalogue, à ajuster à votre sol, à votre climat et à votre conduite." />
            <dl className={GRILLE_FAITS}>{reperes.map((repere) => <Fait key={repere.label} label={repere.label} value={repere.value} />)}</dl>
          </section>
        )}

        <section className={BLOC}>
          <EnTete titre="Itinéraires techniques par contexte" chapeau="Des calendriers de référence, à recaler sur votre climat. Aucun ne garantit une réussite." />
          {espece.itps.length ? (
            <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
              {espece.itps.map((itp) => {
                const source = valeurRenseignee(itp.sourceReference), url = valeurRenseignee(itp.sourceUrl), licence = valeurRenseignee(itp.sourceLicence), version = valeurRenseignee(itp.sourceVersion);
                return (
                  <div key={itp.id} id={ancreCorrection("ITP", itp.id)} className={CARTE}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h3 className="min-w-0 break-words text-[17px] font-semibold text-encre">{nomAffichableItp(itp)}</h3>
                      <ModifierItem cibleType="ITP" refId={itp.id} titre={nomAffichableItp(itp)} ariaLabel={`Modifier l’itinéraire ${nomAffichableItp(itp)}`} />
                    </div>
                    <p className="mt-1.5 flex flex-wrap items-center gap-2 text-[14px] text-ardoise">
                      <QualiteBadge statut={itp.statutValidation} />
                      {itp.zoneClimat ? zoneLabel(itp.zoneClimat) : "Référence générale"}
                    </p>
                    <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3">
                      <Fait label="Conduite" value={valeurRenseignee(itp.typePlanche) ?? "Non précisée"} />
                      <Fait label="Démarrage" value={valeurRenseignee(itp.modeDemarrage) ?? "Non précisé"} />
                      <Fait label="Semis" value={semaine(itp.semaineSemis)} />
                      <Fait label="Plantation" value={semaine(itp.semainePlantation)} />
                      <Fait label="Récolte" value={semaine(itp.semaineRecolte)} />
                      <Fait label="Cycle" value={cycleLisible(itp)} />
                    </dl>
                    {(source || url || licence || version) && (
                      <div className="mt-4 space-y-1 border-t border-lin-doux pt-3 text-[14px] leading-relaxed text-ardoise">
                        {source && <p>Source déclarée&nbsp;: {source}</p>}
                        {url && <p><ReferenceSource source={url} /></p>}
                        {version && <p>Version&nbsp;: {version}</p>}
                        {licence && <p>Licence&nbsp;: {licence}</p>}
                      </div>
                    )}
                    <CorrectionsItem cibleType="ITP" refId={itp.id} />
                  </div>
                );
              })}
            </div>
          ) : <Vide>Les itinéraires contextualisés de ce végétal restent à documenter.</Vide>}
          {espece._count.itps > espece.itps.length && (
            <p className="mt-4 text-[15px] text-ardoise">{espece.itps.length} itinéraires affichés sur {espece._count.itps} publiés pour ce végétal.</p>
          )}
        </section>

        <section className={BLOC}>
          <EnTete titre="Variétés" />
          {espece.varietes.length ? (
            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {espece.varietes.map((variete) => (
                <div key={variete.id} id={ancreCorrection("VARIETE", variete.id)} className={CARTE}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h3 className="min-w-0 text-[17px] font-semibold text-encre">{nomPublic(variete)}</h3>
                    <ModifierItem cibleType="VARIETE" refId={variete.id} titre={nomPublic(variete)} ariaLabel={`Modifier la variété ${nomPublic(variete)}`} />
                  </div>
                  {faitsVariete(variete).map((fait) => <p key={fait} className="mt-1 text-[15px] text-ardoise">{fait}</p>)}
                  {originePublique(variete) === "Communauté" && <p className="mt-1 text-[14px] text-ardoise">Partagée par un membre</p>}
                  <CorrectionsItem cibleType="VARIETE" refId={variete.id} />
                </div>
              ))}
            </div>
          ) : <Vide>Aucune variété publique n’est encore rattachée à cette fiche.</Vide>}
        </section>

        {(favorables.length > 0 || incompatibles.length > 0) && (
          <section className={BLOC}>
            <EnTete titre="Associations de cultures" chapeau="Voisinages recensés au catalogue : des tendances observées, pas des règles." />
            <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
              <ListeAssociations titre="Associations favorables" associations={favorables} />
              <ListeAssociations titre="Associations à éviter" associations={incompatibles} />
            </div>
          </section>
        )}

        {bioagresseurs.length > 0 && (
          <section className={BLOC}>
            <EnTete titre="Maladies et ravageurs à surveiller" />
            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {bioagresseurs.map((bioagresseur) => {
                const type = valeurRenseignee(bioagresseur.type), organe = valeurRenseignee(bioagresseur.organeCible), pression = periodePression(bioagresseur.periodePression);
                return (
                  <div key={bioagresseur.id} className={CARTE}>
                    <h3 className="text-[17px] font-semibold text-encre">{bioagresseur.nomCommun}</h3>
                    {valeurRenseignee(bioagresseur.nomLatin) && <p className="text-[15px] italic text-ardoise">{valeurRenseignee(bioagresseur.nomLatin)}</p>}
                    {(type || organe) && <p className="mt-2 text-[15px] text-ardoise">{[type, organe && `organe touché : ${organe.toLocaleLowerCase("fr")}`].filter(Boolean).join(", ")}</p>}
                    {pression && <p className="mt-1 text-[15px] text-ardoise">{pression}</p>}
                    {bioagresseur.methodesPbi.length > 0 && <p className="mt-1 text-[15px] text-ardoise">Leviers de protection&nbsp;: {bioagresseur.methodesPbi.map((methode) => methode.replaceAll("_", " ")).join(", ")}</p>}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {portesGreffe.length > 0 && (
          <section className={BLOC}>
            <EnTete titre="Porte-greffes" />
            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {portesGreffe.map((porteGreffe) => (
                <div key={porteGreffe.id} className={CARTE}>
                  <h3 className="text-[17px] font-semibold text-encre">{porteGreffe.nom}</h3>
                  <p className="mt-2 text-[15px] text-ardoise">Vigueur {porteGreffe.vigueur}/5, précocité {porteGreffe.precocite}/5{porteGreffe.drageonnement ? ", drageonne" : ""}</p>
                  {porteGreffe.sensibilites.length > 0 && <p className="mt-1 text-[15px] text-ardoise">Sensible à&nbsp;: {porteGreffe.sensibilites.map((sensibilite) => sensibilite.replaceAll("_", " ")).join(", ")}</p>}
                </div>
              ))}
            </div>
          </section>
        )}

        {nomFamille && (
          <section className={BLOC}>
            <EnTete titre={verger ? "Famille botanique" : "Famille botanique et rotation"} />
            <div className="mt-4 max-w-3xl text-[17px] leading-relaxed text-encre">
              <p>{name} appartient à la famille des <strong>{nomFamille}</strong>.
                {!verger && (
                  <>
                    {" "}Repère de rotation du catalogue&nbsp;: attendre {espece.famille!.intervalle} an{espece.famille!.intervalle > 1 ? "s" : ""} avant de remettre une culture de cette famille sur la même planche.{" "}
                    <Link href="/rotation-cultures-maraichage" className={LIEN}>Construire sa rotation</Link>
                  </>
                )}
              </p>
              {descriptionFamille && <p className="mt-3">{descriptionFamille}</p>}
            </div>
            {memeFamille.length > 0 && (
              <>
                <h3 className="mt-6 text-[17px] font-semibold text-encre">Autres végétaux de la même famille</h3>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {memeFamille.map((voisine) => (
                    <li key={voisine.id}>
                      <Link href={cheminFicheVegetal(voisine.id)} className="inline-flex min-h-11 items-center rounded-lg border border-lin bg-craie px-3.5 text-[15px] text-encre transition-colors duration-fast hover:border-sauge hover:text-foret focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sauge">{nomPublic(voisine)}</Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        )}

        <section className={BLOC}>
          <EnTete titre="Enveloppe climatique" chapeau="Repères généraux, à affiner avec le sol et le microclimat de chaque parcelle.">
            <ModifierItem cibleType="ESPECE" refId={espece.id} titre={name} champs={["zonesAdaptees", "besoinFroid"]} ariaLabel={`Modifier le contexte climatique de ${name}`} />
          </EnTete>
          <p className="mt-4 text-[17px] text-encre">{zones.length ? zones.map(zoneLabel).join(", ") : "Zones adaptées encore non documentées."}</p>
          {besoinFroid && <p className="mt-2 text-[17px] text-encre">Besoin de froid&nbsp;: <strong>{BESOIN_FROID[besoinFroid] ?? besoinFroid}</strong></p>}
          <CorrectionsItem cibleType="ESPECE" refId={espece.id} champs={["zonesAdaptees", "besoinFroid"]} />
        </section>

        <section id="images-documentaires" className={BLOC}>
          <EnTete titre="Images documentaires"><AjouterPhoto especeId={espece.id} nom={name} /></EnTete>
          {espece.medias.length ? (
            <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {espece.medias.map((media) => (
                <figure key={media.id} className="overflow-hidden rounded-xl border border-lin bg-craie">
                  <div className="relative aspect-[4/3] bg-lin-doux">
                    <Image src={srcImageReferentielPublique(media.id)} alt={`${name}, ${media.organe}`} fill sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw" className="object-cover" />
                  </div>
                  <figcaption className="p-4 text-[14px] leading-relaxed text-ardoise">
                    <p className="font-semibold text-encre">{media.organe}{media.description ? ` : ${media.description}` : ""}</p>
                    <p className="mt-1">{media.citation}</p>
                    <p className="mt-1 flex flex-wrap gap-3">
                      <a href={media.urlLicence} target="_blank" rel="noopener noreferrer" className={LIEN}>{media.licence}</a>
                      {media.urlOrigine && <a href={media.urlOrigine} target="_blank" rel="noopener noreferrer" className={LIEN}>Voir l’original</a>}
                    </p>
                  </figcaption>
                </figure>
              ))}
            </div>
          ) : <Vide>Aucune photo validée pour le moment. Vous pouvez proposer la vôtre.</Vide>}
        </section>

        <aside className="mt-12 max-w-3xl text-[15px] leading-relaxed text-ardoise"><strong className="text-encre">À vérifier chez vous.</strong> Les itinéraires sourcés citent leur provenance, les autres sont marqués «&nbsp;Repère à confirmer&nbsp;» ou «&nbsp;Contribution d&apos;un membre&nbsp;». Les besoins, la densité et la levée sont des valeurs indicatives du catalogue. Les textes de la communauté sont relus et citent leurs sources&nbsp;; les retours du terrain décrivent une expérience, dans son contexte.</aside>
        </FicheCommunaute>
      </article>
    </ReferentielShell>
  );
}

const LIEN_DISCRET = "inline-flex min-h-9 items-center hover:text-foret hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sauge";
const BLOC = "mt-12 scroll-mt-8";
const CARTE = "min-w-0 scroll-mt-8 break-words rounded-xl border border-lin bg-craie p-5";
const GRILLE_FAITS = "mt-5 grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-4";

/** Quand semer, planter, tailler, récolter : la barre de l'année et la même chose en mots. */
function Calendrier({ nom, calendrier, enPepiniere }: { nom: string; calendrier: CalendrierFiche; enPepiniere: boolean }) {
  const culture = calendrier.type === "culture";
  // La légende et le titre ne nomment que les gestes datés : pas de taille pour la rhubarbe.
  const avantRecolte = calendrier.gestes.filter((geste) => geste !== "récolte").join(" ou ");
  return (
    <section className="mt-12">
      <h2 className="font-display text-[26px] font-medium leading-tight text-encre sm:text-[30px]">{titreCalendrier(calendrier)}</h2>
      <div className="mt-5 space-y-4">
        <Legende
          entrees={[
            ...(avantRecolte ? [{ couleur: culture ? "bg-paille" : "bg-argile", libelle: majuscule(avantRecolte) }] : []),
            { couleur: "bg-sauge", libelle: "Récolte" },
          ]}
        />
        <TableauDouzeMois legende={`${nom} : calendrier sur douze mois`} entete={culture ? "Conduite" : "Geste"}>
          {calendrier.lignes.map((ligne) => (
            <tr key={ligne.titre} className="border-b border-lin-doux last:border-0">
              <th scope="row" className="px-3 pb-3 pt-3 align-top font-semibold sm:px-4">{ligne.titre}</th>
              <td className="px-3 pb-3 pt-4 align-top sm:px-4">
                <Pistes>{ligne.pistes.map((p, i) => <Piste key={i} segments={p.segments} couleur={p.couleur} />)}</Pistes>
                <span className="mt-1.5 block text-ardoise">{ligne.phrase}</span>
              </td>
            </tr>
          ))}
        </TableauDouzeMois>
      </div>
      <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-ardoise">
        {culture ? (
          <>Dates du Nord-Ouest de la France, tirées des itinéraires <a href={SOURCE_CALENDRIER.url} target="_blank" rel="noopener noreferrer" className={LIEN}>{SOURCE_CALENDRIER.title}, {SOURCE_CALENDRIER.publisher}</a>. {enPepiniere && calendrier.gestes.includes("plantation") ? "Une plantation suppose un semis en pépinière quelques semaines plus tôt : les durées les plus courantes sont dans le" : "Voir aussi le"} <Link href="/calendrier-semis" className={LIEN}>calendrier des semis de toutes les cultures</Link>.</>
        ) : (
          <>Repères pour la France métropolitaine, à avancer au sud et à retarder en altitude. Voir aussi le <Link href="/logiciel-verger" className={LIEN}>calendrier de taille et de récolte des principaux fruitiers</Link>.</>
        )}
      </p>
    </section>
  );
}

const majuscule = (texte: string) => texte.charAt(0).toLocaleUpperCase("fr") + texte.slice(1);
const minuscule = (texte: string) => texte.charAt(0).toLocaleLowerCase("fr") + texte.slice(1);

/** Le nom ne se répète pas sous le titre, sauf quand il précise la culture (« Carotte de conservation »). */
function sansNom(nom: string, resume: string) {
  const debut = `${nom} : `;
  return resume.startsWith(debut) ? majuscule(resume.slice(debut.length)) : resume;
}

function EnTete({ titre, chapeau, children }: { titre: string; chapeau?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="max-w-3xl">
        <h2 className="font-display text-[24px] font-medium leading-tight text-encre sm:text-[27px]">{titre}</h2>
        {chapeau && <p className="mt-1.5 text-[16px] leading-relaxed text-ardoise">{chapeau}</p>}
      </div>
      {children}
    </div>
  );
}

/** Les descriptions du catalogue finissent par une ligne « Source: … » : dite à part. */
function separerSource(description: string | null): [string | null, string | null] {
  if (!description) return [null, null];
  const [texte, ...reste] = description.split(/\s*\n\s*Sources?\s*:\s*/);
  return [texte.trim() || null, reste.join(" ").trim() || null];
}

function zoneLabel(zone: string) { return ZONE_CLIMAT_LABEL[zone as ZoneClimat] || zone.replaceAll("_", " "); }
/** « Début avril (semaine 14) » : la semaine seule ne parle qu'aux planificateurs. */
function semaine(value: number | null) {
  if (!value) return "Non précisé";
  const mots = libelleSemaine(value);
  return `${mots.charAt(0).toLocaleUpperCase("fr")}${mots.slice(1)} (semaine ${value})`;
}
function Fait({ label, value }: { label: string; value: string }) { return <div><dt className="text-[14px] text-ardoise">{label}</dt><dd className="mt-0.5 text-[16px] text-encre">{value}</dd></div>; }
function Vide({ children }: { children: React.ReactNode }) { return <p className="mt-4 max-w-3xl text-[16px] leading-relaxed text-ardoise">{children}</p>; }

const UNITES_RENDEMENT: Record<string, string> = { kg_m2: "kg/m²", kg_arbre: "kg par arbre", biomasse_t_ha: "t/ha de biomasse" };
const BESOIN_FROID: Record<string, string> = { aucun: "aucun", faible: "faible", modere: "modéré", eleve: "élevé" };
const MODES_SEMIS: Record<string, string> = { graine_directe: "Semis direct", plant_repique: "Plant repiqué", bulbe_caieu: "Bulbe ou caïeu", bouture: "Bouture" };

function nombre(valeur: number) { return valeur.toLocaleString("fr-FR", { maximumFractionDigits: 2 }); }

/**
 * Caractéristiques du catalogue que la fiche n'affichait pas : seules les
 * valeurs renseignées donnent une ligne, jamais un « À documenter » de plus.
 */
function reperesCulture(espece: {
  rendement: number | null; uniteRendement: string; besoinN: number | null; besoinP: number | null; besoinK: number | null;
  niveau: string | null; modeSemis: string | null; tauxGermination: number | null; etalement: number | null;
  semaineTaille: number | null; conservation: boolean | null; usages: string | null; effet: string | null;
}): { label: string; value: string }[] {
  const besoins = [espece.besoinN && `azote ${nombre(espece.besoinN)}/5`, espece.besoinP && `phosphore ${nombre(espece.besoinP)}/5`, espece.besoinK && `potasse ${nombre(espece.besoinK)}/5`].filter(Boolean).join(", ");
  const mode = valeurRenseignee(espece.modeSemis);
  return [
    { label: "Niveau de difficulté", value: valeurRenseignee(espece.niveau) },
    { label: "Rendement indicatif", value: espece.rendement ? `${nombre(espece.rendement)} ${UNITES_RENDEMENT[espece.uniteRendement] ?? ""}`.trim() : null },
    { label: "Besoins en éléments", value: besoins || null },
    { label: "Implantation", value: mode ? MODES_SEMIS[mode] ?? null : null },
    { label: "Taux de germination", value: espece.tauxGermination ? `${nombre(espece.tauxGermination)} %` : null },
    { label: "Étalement à maturité", value: espece.etalement ? `${nombre(espece.etalement)} m` : null },
    { label: "Taille", value: espece.semaineTaille ? `Semaine ${espece.semaineTaille}` : null },
    { label: "Conservation", value: espece.conservation ? "Se conserve bien après récolte" : null },
    { label: "Usages", value: valeurRenseignee(espece.usages) },
    { label: "Effet sur le sol et les cultures voisines", value: valeurRenseignee(espece.effet) },
  ].filter((repere): repere is { label: string; value: string } => repere.value !== null);
}

/** « S10-S20 » du catalogue, dit en clair. */
function periodePression(periodes: string[]): string | null {
  const lisibles = periodes.map((periode) => {
    const bornes = /^S(\d{1,2})-S(\d{1,2})$/i.exec(periode.trim());
    return bornes ? `semaines ${Number(bornes[1])} à ${Number(bornes[2])}` : valeurRenseignee(periode);
  }).filter(Boolean);
  return lisibles.length ? `Pression : ${lisibles.join(", ")}` : null;
}

function ListeAssociations({ titre, associations }: { titre: string; associations: { id: string; nom: string; description: string | null; partenaires: { id: string; nom: string | null }[] }[] }) {
  if (associations.length === 0) return null;
  return (
    <div className={CARTE}>
      <h3 className="text-[17px] font-semibold text-encre">{titre}</h3>
      <ul className="mt-3 space-y-3 text-[16px] leading-relaxed text-ardoise">
        {associations.map((association) => (
          <li key={association.id}>
            <span className="font-semibold text-encre">{association.nom}</span>
            {association.description && <span>&nbsp;: {association.description}</span>}
            {association.partenaires.length > 0 && <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1">{association.partenaires.map((partenaire) => <Link key={partenaire.id} href={cheminFicheVegetal(partenaire.id)} className={LIEN}>{nomPublic(partenaire)}</Link>)}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
