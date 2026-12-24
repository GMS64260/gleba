import type { Metadata } from "next";
import { Suspense } from "react";
import { estTypeVerger } from "@/lib/validations/espece";
import { libellePeriodeSemaines } from "@/lib/semaines-lisibles";
import Link from "next/link";
import Image from "next/image";
import { notFound, permanentRedirect } from "next/navigation";
import { CalendarDays, Droplets, Leaf, MapPin, Ruler, Sprout, TreeDeciduous } from "lucide-react";

import { ReferentielShell } from "@/components/referentiel/ReferentielShell";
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

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const fiche = await resoudreFiche(id);
  const espece = fiche ? await getEspece(fiche.id) : null;
  if (!espece) return { title: "Végétal introuvable", robots: { index: false, follow: false } };
  const name = nomPublic(espece);
  const description = valeurRenseignee(espece.description) || `Fiche agricole de ${name} : variétés, exigences et itinéraires techniques selon le terroir.`;
  const url = `https://gleba.fr${cheminFicheVegetal(espece.id)}`;
  return { title: `${name} — Variétés, culture et terroirs`, description, alternates: { canonical: url }, openGraph: { ...ogBase, title: `${name} — Référentiel Gleba`, description, url, type: "article" } };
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
      <span className="rounded-full bg-emerald-100 px-2 py-1 text-xs font-medium text-emerald-800">
        Source documentée
      </span>
    );
  }
  if (statut === "personnel") {
    return (
      <span className="rounded-full bg-amber-100 px-2 py-1 text-xs font-medium text-amber-800">
        Contribution d&apos;un membre
      </span>
    );
  }
  return (
    <span className="rounded-full bg-slate-200 px-2 py-1 text-xs font-medium text-slate-700">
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
  const isTree = estTypeVerger(espece.type);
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

  return (
    <ReferentielShell>
      <article className="mx-auto max-w-6xl px-4 pb-12 pt-8 sm:px-6 sm:pt-12">
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdSur(filAriane) }} />
        <nav aria-label="Fil d’Ariane" className="text-sm text-ardoise">
          <ol className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <li><Link href="/" className="font-medium text-emerald-700 hover:text-emerald-900">Accueil</Link></li>
            <li aria-hidden>›</li>
            <li><Link href="/referentiel" className="font-medium text-emerald-700 hover:text-emerald-900">Référentiel</Link></li>
            <li aria-hidden>›</li>
            <li aria-current="page" className="text-encre">{name}</li>
          </ol>
        </nav>
        <header id={ancreCorrection("ESPECE", espece.id)} className="mt-6 scroll-mt-8 rounded-xl border border-lin bg-craie p-6 sm:p-9">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-emerald-700 text-white">{isTree ? <TreeDeciduous className="h-8 w-8" /> : <Leaf className="h-8 w-8" />}</div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-white px-2.5 py-1 text-xs font-medium text-emerald-800 shadow-sm">{originePublique(espece)}</span>{espece.vivace && <span className="rounded-full bg-white px-2.5 py-1 text-xs text-slate-600 shadow-sm">Vivace</span>}</div>
              <div className="mt-3 flex flex-wrap items-start justify-between gap-3"><h1 className="font-display text-4xl font-normal tracking-tight text-foret sm:text-5xl">{name}</h1><ModifierItem cibleType="ESPECE" refId={espece.id} titre={name} champs={["nom", "nomLatin", "description"]} ariaLabel={`Modifier la présentation de ${name}`} /></div>
              {espece.nomLatin && <p className="mt-2 text-lg italic text-slate-500">{espece.nomLatin}</p>}
              {descriptionEspece && <p className="mt-5 max-w-3xl text-base leading-7 text-slate-700">{descriptionEspece}</p>}
              <CorrectionsItem cibleType="ESPECE" refId={espece.id} champs={["nom", "nomLatin", "description"]} corrections={communaute.corrections ?? []} />
            </div>
          </div>
        </header>

        <Suspense fallback={<p className="py-6 text-sm text-ardoise">Chargement de la fiche…</p>}>
        <FicheCommunaute especeId={espece.id} nom={name} description={descriptionEspece} initialData={communaute}>
        <section id="images-documentaires" className="mt-8 scroll-mt-8">
          <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-display text-2xl text-foret">Images documentaires</h2><AjouterPhoto especeId={espece.id} nom={name} /></div>
          {espece.medias.length ? (
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {espece.medias.map((media) => <figure key={media.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white"><div className="relative aspect-[4/3] bg-slate-100"><Image src={srcImageReferentielPublique(media.id)} alt={`${name} — ${media.organe}`} fill sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw" className="object-cover" /></div><figcaption className="p-4 text-xs leading-5 text-slate-600"><div className="font-medium text-slate-800">{media.organe}{media.description ? ` — ${media.description}` : ""}</div><div className="mt-1">{media.citation}</div><div className="mt-1 flex flex-wrap gap-3"><a href={media.urlLicence} target="_blank" rel="noopener noreferrer" className="text-emerald-700 hover:underline">{media.licence}</a>{media.urlOrigine && <a href={media.urlOrigine} target="_blank" rel="noopener noreferrer" className="text-emerald-700 hover:underline">Voir l’original</a>}</div></figcaption></figure>)}
            </div>
          ) : <Empty>Aucune image validée pour le moment. Vous pouvez proposer votre propre photo.</Empty>}
        </section>

        <section className="mt-8 scroll-mt-8" id={`${ancreCorrection("ESPECE", espece.id)}-caracteristiques`}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="font-display text-2xl text-foret">Caractéristiques</h2><ModifierItem cibleType="ESPECE" refId={espece.id} titre={name} champs={["besoinEau", "irrigation", "densite", "joursLevee", "temperatureGerm", "vivace"]} ariaLabel={`Modifier les caractéristiques de ${name}`} /></div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Fact icon={Sprout} label="Famille" value={valeurRenseignee(espece.famille?.nomFr) ?? valeurRenseignee(espece.famille?.id) ?? "À documenter"} />
          <Fact icon={Droplets} label="Besoin en eau" value={espece.besoinEau ? `${espece.besoinEau}/5` : valeurRenseignee(espece.irrigation) ?? "À documenter"} />
          <Fact icon={Ruler} label="Densité indicative" value={espece.densite ? `${espece.densite} plants/m²` : "À documenter"} />
          <Fact icon={CalendarDays} label="Levée" value={espece.joursLevee ? `${espece.joursLevee} jours` : valeurRenseignee(espece.temperatureGerm) ?? "À documenter"} />
          </div>
          <CorrectionsItem cibleType="ESPECE" refId={espece.id} champs={["vivace", "besoinEau", "irrigation", "densite", "joursLevee", "temperatureGerm"]} />
        </section>

        {reperes.length > 0 && (
          <section className="mt-10">
            <h2 className="text-2xl font-bold text-slate-900">Repères de culture</h2>
            <p className="mt-1 text-sm text-slate-500">Valeurs indicatives du catalogue, à ajuster à votre sol, à votre climat et à votre conduite.</p>
            <dl className="mt-4 grid gap-x-6 gap-y-4 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-2 lg:grid-cols-3">
              {reperes.map((repere) => <MiniFact key={repere.label} label={repere.label} value={repere.value} />)}
            </dl>
          </section>
        )}

        <section className="mt-10">
          <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-3"><MapPin className="h-6 w-6 text-emerald-700" /><div><h2 className="text-2xl font-bold text-slate-900">Enveloppe climatique</h2><p className="text-sm text-slate-500">Repères généraux à affiner avec le sol et le microclimat de chaque parcelle.</p></div></div><ModifierItem cibleType="ESPECE" refId={espece.id} titre={name} champs={["zonesAdaptees", "besoinFroid"]} ariaLabel={`Modifier le contexte climatique de ${name}`} /></div>
          <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap gap-2">{zones.length ? zones.map((zone) => <span key={zone} className="rounded-full bg-emerald-50 px-3 py-1.5 text-sm text-emerald-800">{zoneLabel(zone)}</span>) : <span className="text-sm text-slate-500">Zones adaptées encore non documentées.</span>}</div>
            {besoinFroid && <p className="mt-4 text-sm text-slate-600">Besoin de froid : <strong>{besoinFroid}</strong></p>}
          </div>
          <CorrectionsItem cibleType="ESPECE" refId={espece.id} champs={["zonesAdaptees", "besoinFroid"]} />
        </section>

        <section className="mt-10">
          <h2 className="text-2xl font-bold text-slate-900">Itinéraires techniques par contexte</h2>
          <p className="mt-1 text-sm text-slate-500">Ces calendriers sont des références contextualisées, pas des garanties de réussite.</p>
          {espece.itps.length ? <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">{espece.itps.map((itp) => <div key={itp.id} id={ancreCorrection("ITP", itp.id)} className="min-w-0 scroll-mt-8 break-words rounded-2xl border border-slate-200 bg-white p-5"><div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><h3 className="break-words font-semibold text-slate-900">{nomAffichableItp(itp)}</h3></div><ModifierItem cibleType="ITP" refId={itp.id} titre={nomAffichableItp(itp)} ariaLabel={`Modifier l’itinéraire ${nomAffichableItp(itp)}`} /><div className="flex flex-wrap items-center gap-2"><QualiteBadge statut={itp.statutValidation} /><span className="rounded-full bg-slate-100 px-2 py-1 text-xs text-slate-600">{itp.zoneClimat ? zoneLabel(itp.zoneClimat) : "Référence générale"}</span></div></div><dl className="mt-4 grid grid-cols-2 gap-3 text-sm"><MiniFact label="Conduite" value={valeurRenseignee(itp.typePlanche) ?? "Non précisée"} /><MiniFact label="Démarrage" value={valeurRenseignee(itp.modeDemarrage) ?? "Non précisé"} /><MiniFact label="Semis" value={week(itp.semaineSemis)} /><MiniFact label="Plantation" value={week(itp.semainePlantation)} /><MiniFact label="Récolte" value={week(itp.semaineRecolte)} /><MiniFact label="Cycle" value={cycleLisible(itp)} /></dl>{(valeurRenseignee(itp.sourceReference) || valeurRenseignee(itp.sourceUrl) || valeurRenseignee(itp.sourceLicence) || valeurRenseignee(itp.sourceVersion)) && <div className="mt-4 space-y-1 border-t border-lin pt-3 text-xs leading-5 text-ardoise">{valeurRenseignee(itp.sourceReference) && <p>Source déclarée : {valeurRenseignee(itp.sourceReference)}</p>}{valeurRenseignee(itp.sourceUrl) && <p><ReferenceSource source={valeurRenseignee(itp.sourceUrl)!} /></p>}{valeurRenseignee(itp.sourceVersion) && <p>Version : {valeurRenseignee(itp.sourceVersion)}</p>}{valeurRenseignee(itp.sourceLicence) && <p>Licence : {valeurRenseignee(itp.sourceLicence)}</p>}</div>}<CorrectionsItem cibleType="ITP" refId={itp.id} /></div>)}</div> : <Empty>Les itinéraires contextualisés de ce végétal restent à documenter.</Empty>}
          {espece._count.itps > espece.itps.length && (
            <p className="mt-4 text-sm text-slate-500">
              {espece.itps.length} itinéraires affichés sur {espece._count.itps} publiés pour ce
              végétal.
            </p>
          )}
        </section>

        <section className="mt-10">
          <h2 className="text-2xl font-bold text-slate-900">Variétés</h2>
          {espece.varietes.length ? <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">{espece.varietes.map((variete) => <div key={variete.id} id={ancreCorrection("VARIETE", variete.id)} className="min-w-0 scroll-mt-8 break-words rounded-xl border border-slate-200 bg-white p-4"><div className="flex flex-wrap items-start justify-between gap-2"><h3 className="min-w-0 font-medium text-slate-900">{nomPublic(variete)}</h3><div className="flex flex-wrap items-center gap-2"><span className="text-xs text-slate-400">{originePublique(variete)}</span><ModifierItem cibleType="VARIETE" refId={variete.id} titre={nomPublic(variete)} ariaLabel={`Modifier la variété ${nomPublic(variete)}`} /></div></div>{faitsVariete(variete).length > 0 && <p className="mt-2 text-xs text-slate-500">{faitsVariete(variete).join(" · ")}</p>}<CorrectionsItem cibleType="VARIETE" refId={variete.id} /></div>)}</div> : <Empty>Aucune variété publique n’est encore rattachée à cette fiche.</Empty>}
        </section>

        {(favorables.length > 0 || incompatibles.length > 0) && (
          <section className="mt-10">
            <h2 className="text-2xl font-bold text-slate-900">Associations de cultures</h2>
            <p className="mt-1 text-sm text-slate-500">Voisinages recensés au catalogue : des tendances observées, pas des règles.</p>
            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
              <ListeAssociations titre="Associations favorables" associations={favorables} />
              <ListeAssociations titre="Associations à éviter" associations={incompatibles} />
            </div>
          </section>
        )}

        {bioagresseurs.length > 0 && (
          <section className="mt-10">
            <h2 className="text-2xl font-bold text-slate-900">Maladies et ravageurs à surveiller</h2>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {bioagresseurs.map((bioagresseur) => (
                <div key={bioagresseur.id} className="min-w-0 break-words rounded-xl border border-slate-200 bg-white p-4">
                  <h3 className="font-medium text-slate-900">{bioagresseur.nomCommun}</h3>
                  {valeurRenseignee(bioagresseur.nomLatin) && <p className="text-sm italic text-slate-500">{valeurRenseignee(bioagresseur.nomLatin)}</p>}
                  <p className="mt-2 text-xs text-slate-500">{[valeurRenseignee(bioagresseur.type), valeurRenseignee(bioagresseur.organeCible) && `Organe touché : ${valeurRenseignee(bioagresseur.organeCible)!.toLowerCase()}`, periodePression(bioagresseur.periodePression)].filter(Boolean).join(" · ")}</p>
                  {bioagresseur.methodesPbi.length > 0 && <p className="mt-2 text-xs text-slate-600">Leviers de protection : {bioagresseur.methodesPbi.map((methode) => methode.replaceAll("_", " ")).join(", ")}</p>}
                </div>
              ))}
            </div>
          </section>
        )}

        {portesGreffe.length > 0 && (
          <section className="mt-10">
            <h2 className="text-2xl font-bold text-slate-900">Porte-greffes</h2>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {portesGreffe.map((porteGreffe) => (
                <div key={porteGreffe.id} className="min-w-0 break-words rounded-xl border border-slate-200 bg-white p-4">
                  <h3 className="font-medium text-slate-900">{porteGreffe.nom}</h3>
                  <p className="mt-2 text-xs text-slate-500">{[`Vigueur ${porteGreffe.vigueur}/5`, `Précocité ${porteGreffe.precocite}/5`, porteGreffe.drageonnement && "Drageonne"].filter(Boolean).join(" · ")}</p>
                  {porteGreffe.sensibilites.length > 0 && <p className="mt-2 text-xs text-slate-600">Sensible à : {porteGreffe.sensibilites.map((sensibilite) => sensibilite.replaceAll("_", " ")).join(", ")}</p>}
                </div>
              ))}
            </div>
          </section>
        )}

        {nomFamille && (
          <section className="mt-10">
            <h2 className="text-2xl font-bold text-slate-900">Famille botanique et rotation</h2>
            <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-5 text-sm leading-6 text-slate-700">
              <p>{name} appartient à la famille des <strong>{nomFamille}</strong>. Repère de rotation du catalogue : attendre {espece.famille!.intervalle} an{espece.famille!.intervalle > 1 ? "s" : ""} avant de remettre une culture de cette famille sur la même planche.</p>
              {descriptionFamille && <p className="mt-3">{descriptionFamille}</p>}
              {memeFamille.length > 0 && (
                <>
                  <h3 className="mt-4 font-semibold text-slate-900">Autres végétaux de la même famille</h3>
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {memeFamille.map((voisine) => <li key={voisine.id}><Link href={cheminFicheVegetal(voisine.id)} className="inline-flex min-h-9 items-center rounded-full bg-emerald-50 px-3 text-sm text-emerald-800 hover:bg-emerald-100">{nomPublic(voisine)}</Link></li>)}
                  </ul>
                </>
              )}
            </div>
          </section>
        )}

        <aside className="mt-8 rounded-xl border border-lin bg-papier p-5 text-sm leading-6 text-ardoise"><strong className="text-encre">Repères à vérifier localement.</strong> Les itinéraires et les caractéristiques du catalogue gardent leur provenance. Les textes communautaires sont relus et conservent leurs sources ; les retours du terrain décrivent une expérience dans son contexte.</aside>
        </FicheCommunaute>
        </Suspense>
      </article>
    </ReferentielShell>
  );
}

function zoneLabel(zone: string) { return ZONE_CLIMAT_LABEL[zone as ZoneClimat] || zone.replaceAll("_", " "); }
function week(value: number | null) { return value ? `Semaine ${value}` : "Non précisé"; }
function Fact({ icon: Icon, label, value }: { icon: typeof Leaf; label: string; value: string }) { return <div className="rounded-2xl border border-slate-200 bg-white p-4"><Icon className="h-5 w-5 text-emerald-700" /><div className="mt-3 text-xs font-medium uppercase tracking-wide text-slate-400">{label}</div><div className="mt-1 font-medium text-slate-800">{value}</div></div>; }
function MiniFact({ label, value }: { label: string; value: string }) { return <div><dt className="text-xs text-slate-400">{label}</dt><dd className="mt-0.5 text-slate-700">{value}</dd></div>; }
function Empty({ children }: { children: React.ReactNode }) { return <div className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-6 text-sm text-slate-600">{children}</div>; }

const UNITES_RENDEMENT: Record<string, string> = { kg_m2: "kg/m²", kg_arbre: "kg par arbre", biomasse_t_ha: "t/ha de biomasse" };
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
    <div className="min-w-0 break-words rounded-2xl border border-slate-200 bg-white p-5">
      <h3 className="font-semibold text-slate-900">{titre}</h3>
      <ul className="mt-3 space-y-3 text-sm text-slate-700">
        {associations.map((association) => (
          <li key={association.id}>
            <span className="font-medium text-slate-900">{association.nom}</span>
            {association.description && <span> : {association.description}</span>}
            {association.partenaires.length > 0 && <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1">{association.partenaires.map((partenaire) => <Link key={partenaire.id} href={cheminFicheVegetal(partenaire.id)} className="text-emerald-700 underline-offset-4 hover:underline">{nomPublic(partenaire)}</Link>)}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
