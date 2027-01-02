/**
 * Rattachement d'une facture à une fiche client et identité de l'acheteur
 * figée à l'émission : règles partagées par la route de création, la
 * transition brouillon → émise et le formulaire Factures (module sans accès à
 * la base, utilisable côté écran).
 *
 * Ticket cmvfljaru (QA 2026-10-19) : le formulaire « Nouvelle facture » ne
 * proposait aucune fiche client et n'envoyait jamais `clientId`. Une facture
 * adressée à un client professionnel dont la fiche porte un SIRET partait
 * donc sans fiche : nom et adresse recopiés à la main, mais ni SIRET, ni SIREN,
 * ni TVA intracommunautaire sur le PDF et le Factur-X.
 */

import { sirenFromSiret } from '@/lib/siret'

/** Nom de client comparable : sans casse, sans accents, espaces réduits. */
export function normaliserNomClient(nom: string): string {
  return nom
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
}

/**
 * Fiche désignée par un nom saisi librement : la seule fiche de même nom
 * normalisé. Deux homonymes : aucune (on ne choisit pas à la place de
 * l'utilisateur, il passe par le sélecteur de fiche).
 */
export function clientDesigneParNom<T extends { id: number; nom: string }>(clients: readonly T[], nom: string | null | undefined): T | null {
  const cible = nom ? normaliserNomClient(nom) : ''
  if (!cible) return null
  const memes = clients.filter((c) => normaliserNomClient(c.nom) === cible)
  return memes.length === 1 ? memes[0] : null
}

/** Ce qu'une liste de clients lit d'une fiche pour la nommer. */
export interface FicheAChoisir {
  id: number
  nom: string
  ville?: string | null
  email?: string | null
  telephone?: string | null
}

export interface OptionClient<T extends FicheAChoisir = FicheAChoisir> {
  /** Texte montré ET renvoyé par la liste : unique pour chaque fiche. */
  value: string
  label: string
  client: T
}

/**
 * Fiches proposées par une liste de clients (vente de récolte, de fruits, de
 * bois, devis, bon de livraison, facture, crédit en vente directe).
 *
 * Deux fiches peuvent porter le même nom : l'homonymie est admise à la création.
 * Une liste qui montrait et renvoyait le nom seul prenait toujours la première
 * fiche, et la facture partait au mauvais client. Un nom porté par plusieurs
 * fiches est donc complété (ville, puis courriel ou téléphone, puis numéro de
 * fiche) ; un nom unique reste tel quel.
 */
export function optionsClients<T extends FicheAChoisir>(clients: readonly T[]): OptionClient<T>[] {
  // Comparés comme les noms : la liste ne distingue ni la casse ni les espaces.
  const compter = (textes: string[]) => {
    const n = new Map<string, number>()
    for (const t of textes) n.set(normaliserNomClient(t), (n.get(normaliserNomClient(t)) ?? 0) + 1)
    return (t: string) => n.get(normaliserNomClient(t)) ?? 0
  }
  const fichesDuNom = compter(clients.map((c) => c.nom))
  const reperes = clients.map((c) => fichesDuNom(c.nom) > 1
    ? [c.nom, c.ville, c.email?.trim() || c.telephone].map((v) => v?.trim()).filter(Boolean).join(' · ')
    : c.nom)
  const fichesDuRepere = compter(reperes)
  return clients.map((client, i) => {
    // Un homonyme sans ville ni contact garderait le nom nu, qu'une saisie libre désignerait par erreur.
    const ambigu = fichesDuRepere(reperes[i]) > 1 || (fichesDuNom(client.nom) > 1 && normaliserNomClient(reperes[i]) === normaliserNomClient(client.nom))
    const label = ambigu ? `${reperes[i]} · fiche n° ${client.id}` : reperes[i]
    return { value: label, label, client }
  })
}

/** Fiche choisie dans la liste, ou `null` pour un nom saisi librement. */
export function clientChoisi<T extends FicheAChoisir>(options: readonly OptionClient<T>[], texte: string): T | null {
  return options.find((o) => o.value === texte)?.client ?? null
}

/**
 * Le nom saisi librement est-il celui de plusieurs fiches ? L'écran demande
 * alors de choisir l'acheteur dans la liste : la vente n'en désignerait aucune.
 * Un repère de la liste retouché (« Camille Martin · Lyon · camille@… ») se lit
 * sur son nom : il partirait sinon tel quel, ville et courriel compris, comme
 * nom de l'acheteur.
 */
export function nomDePlusieursFiches(clients: readonly FicheAChoisir[], texte: string): boolean {
  const cible = normaliserNomClient(texte.split(' · ')[0])
  return !!cible && clients.filter((c) => normaliserNomClient(c.nom) === cible).length > 1
}

/** Consigne affichée quand le nom saisi désigne plusieurs fiches. */
export const CLIENT_HOMONYME_A_CHOISIR = 'Plusieurs fiches clients portent ce nom. Choisissez dans la liste celle de l’acheteur.'

/** Adresse d'une fiche telle qu'imprimée sur la facture (voie, code postal, ville). */
export function adresseDeFiche(client: { adresse?: string | null; codePostal?: string | null; ville?: string | null }): string {
  return [client.adresse, client.codePostal, client.ville].filter((p) => p && p.trim()).join(', ')
}

/** Code postal de France et de ses territoires (aussi d'Allemagne, d'Italie, d'Espagne) : cinq chiffres. */
const CODE_POSTAL_CINQ = /^\d{5}$/
/** Autres formes, admises seulement pour une fiche dont le pays n'est pas la France : en France, « 1200, route de Pau » est un numéro de rue. */
const CODE_POSTAL_AILLEURS = /^(?:\d{4}|[A-Z]{1,3}-\d{4,5}|\d{4} [A-Z]{2}|[A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2})$/
/** Début d'une voie, pas d'une commune : « 12 rue… », « route de Pau ». */
const DEBUT_DE_VOIE = /^(?:\d+\s|(?:rue|avenue|av\.?|boulevard|bd\.?|route|chemin|allées?|allee|impasse|place|quai|cours|lieu-dit|lieudit|lotissement|lot\.?|résidence|residence|bât\.?|bat\.?|bâtiment|batiment|zone|z\.?[ai]\.?|hameau|quartier|square|passage|voie|sentier|montée|montee|traverse|esplanade|faubourg|chaussée|chaussee|ancienne?|r\.?[dn]\.?)\s+\S)/i

/**
 * Code postal et ville à figer avec l'adresse d'un document (bon, devis) : ceux qui vont avec elle.
 *
 * La facture d'un bon garde l'adresse du bon, mais prenait le code postal et la ville de la fiche du jour :
 * client déménagé de Pau à Brest entre la livraison et la facture, le PDF disait Pau et les fichiers UBL et
 * Factur-X mêlaient la rue de Pau à « 29200 Brest » (fiche du 2026-12-31).
 *
 * Rend `null` quand les colonnes de la fiche, figées par `creerFacture`, vont encore avec cette adresse :
 * la fiche la porte toujours, ou elle n'a fait que se compléter depuis (même rue, code postal ou ville
 * ajoutés). Ce cas se juge d'abord : « 125, avenue de la Gare », seule adresse du bon, n'est pas un code
 * postal suivi d'une ville (contre-relecture du 2027-01-01). Sinon, ce que l'adresse du document contient
 * (`…, 64000, Pau`, forme de `adresseDeFiche`), à condition d'y lire un code postal et une commune ;
 * illisible, rien : les éditions structurées signalent alors une adresse incomplète plutôt que d'en donner
 * une fausse. Le pays n'est pas dans le document : celui de la fiche reste.
 */
export function lieuDeLAdresseFigee(
  adresseDocument: string | null | undefined,
  client: { adresse?: string | null; codePostal?: string | null; ville?: string | null; pays?: string | null } | null | undefined,
): { clientCodePostal: string | null; clientVille: string | null } | null {
  const adresse = adresseDocument?.trim()
  if (!adresse || !client) return null
  const rue = client.adresse?.trim() || null, cp = client.codePostal?.trim() || null, ville = client.ville?.trim() || null
  // La fiche du jour, entière ou telle qu'elle était avant d'être complétée.
  const formesDeLaFiche = [[rue, cp, ville], [rue], [rue, ville], [rue, cp]].map((f) => f.filter(Boolean).join(', ')).filter(Boolean)
  if (adresse === adresseDeFiche(client).trim() || formesDeLaFiche.includes(adresse)) return null
  const morceaux = adresse.split(', ').map((m) => m.trim())
  const code = morceaux.length >= 2 ? morceaux.at(-2)! : '', commune = morceaux.at(-1)!
  const horsDeFrance = !!client.pays?.trim() && !/^(?:fr|france)$/i.test(client.pays.trim())
  if (CODE_POSTAL_CINQ.test(code) || (horsDeFrance && CODE_POSTAL_AILLEURS.test(code) && !DEBUT_DE_VOIE.test(commune))) return { clientCodePostal: code, clientVille: commune }
  return { clientCodePostal: null, clientVille: null }
}

/**
 * Adresse à montrer quand une fiche est choisie sur la facture : celle de la
 * fiche. Une fiche sans adresse ne garde l'adresse déjà saisie que si celle-ci
 * l'a été pour ce même client (fiche proposée pour le nom tapé, ou la même
 * choisie à nouveau). FB-T3HXAO : en passant du client A au client B, sans
 * adresse, la facture émise à B portait l'adresse de A.
 */
export function adresseApresChoix(
  fiche: { id: number; adresse?: string | null; codePostal?: string | null; ville?: string | null },
  avant: { ficheId: number | null | undefined; adresse: string },
): string {
  return adresseDeFiche(fiche) || (avant.ficheId === fiche.id ? avant.adresse : '')
}

export interface IdentiteAcheteur {
  clientSiret: string | null
  /** SIREN de l'acheteur (BT-47), dérivé du SIRET à défaut. */
  clientSiren: string | null
  /** TVA intracommunautaire de l'acheteur (BT-48). */
  clientTvaIntra: string | null
}

/** Identité de l'acheteur à figer sur la facture, lue sur sa fiche. */
export function identiteAcheteur(client: { siret?: string | null; siren?: string | null; tvaIntra?: string | null }): IdentiteAcheteur {
  const siret = client.siret?.trim() || null
  return {
    clientSiret: siret,
    clientSiren: client.siren?.trim() || (siret ? sirenFromSiret(siret) : null),
    clientTvaIntra: client.tvaIntra?.trim() || null,
  }
}

/** Fiche client telle que lue pour figer l'acheteur. */
export interface FicheAcheteur {
  nom: string
  type?: string | null
  email?: string | null
  adresse?: string | null
  codePostal?: string | null
  ville?: string | null
  pays?: string | null
  siret?: string | null
  siren?: string | null
  tvaIntra?: string | null
}

/** Colonnes de la facture qui portent l'identité figée de l'acheteur. */
export interface InstantaneAcheteur extends IdentiteAcheteur {
  clientNom: string
  clientAdresse: string | null
  clientEmail: string | null
  clientCodePostal: string | null
  clientVille: string | null
  clientPays: string | null
  clientType: string | null
}

const texte = (v?: string | null) => v?.trim() || null

/**
 * BX03 (2026-11-16) — identité complète de l'acheteur à figer sur une facture
 * ou un avoir émis, lue sur sa fiche. Sans adresse sur la fiche, l'adresse
 * saisie sur la facture est gardée plutôt que remplacée par une chaîne vide.
 */
export function instantaneAcheteur(client: FicheAcheteur, adresseSaisie?: string | null): InstantaneAcheteur {
  return {
    clientNom: client.nom,
    clientAdresse: adresseDeFiche(client) || texte(adresseSaisie),
    clientEmail: texte(client.email),
    clientCodePostal: texte(client.codePostal),
    clientVille: texte(client.ville),
    clientPays: texte(client.pays),
    clientType: texte(client.type),
    ...identiteAcheteur(client),
  }
}

/** Facture lue pour ses documents (PDF, UBL, Factur-X) : colonnes figées et fiche liée. */
export interface FactureAcheteur {
  clientNom: string
  clientAdresse: string | null
  clientSiret: string | null
  clientSiren: string | null
  clientTvaIntra: string | null
  clientEmail: string | null
  clientCodePostal: string | null
  clientVille: string | null
  clientPays: string | null
  clientType: string | null
  acheteurFigeLe: Date | null
  client?: FicheAcheteur | null
}

/** Acheteur imprimé sur la facture et transmis dans le Factur-X. */
export interface AcheteurDeFacture {
  nom: string
  adresse: string | null
  siret: string | null
  siren: string | null
  tvaIntra: string | null
  email: string | null
  codePostal: string | null
  ville: string | null
  pays: string | null
  type: string | null
  /** false : instantané historique absent ou brouillon, sans complément courant. */
  fige: boolean
}

export const AVERTISSEMENT_ACHETEUR_NON_FIGE =
  'Acheteur non figé : identité historique incomplète ; seuls les champs archivés sur la facture sont exportés, sans complément depuis la fiche client actuelle.'

/**
 * Source unique des éditions PDF, UBL et Factur-X. Les colonnes archivées
 * font foi, même vides. L'absence d'instantané est signalée séparément : elle
 * n'autorise jamais à reconstruire l'identité historique depuis la fiche.
 */
export function acheteurDeFacture(facture: FactureAcheteur): AcheteurDeFacture {
  const fige = facture.acheteurFigeLe != null
  const siret = facture.clientSiret ?? null
  return {
    nom: facture.clientNom,
    adresse: facture.clientAdresse ?? null,
    siret,
    siren: facture.clientSiren ?? (!fige && siret && siret.replace(/\D/g, '').length === 14 ? sirenFromSiret(siret) : null),
    tvaIntra: facture.clientTvaIntra ?? null,
    email: facture.clientEmail ?? null,
    codePostal: facture.clientCodePostal ?? null,
    ville: facture.clientVille ?? null,
    pays: facture.clientPays ?? null,
    type: facture.clientType ?? null,
    fige,
  }
}

/**
 * Manques d'une pièce émise, tels qu'il faut les dire. L'export ne lit que ce que la pièce a archivé à son
 * émission, jamais la fiche du jour : conseiller de « renseigner le courriel du client » ou de « compléter
 * la fiche » envoyait corriger une fiche que la pièce ne relit pas, et l'export échouait de nouveau (fiche du
 * 2026-12-31). Les conseils qui visent la fiche sont retirés, pour toute pièce émise, et une phrase dit ce
 * qui reste possible. Refaire la pièce n'est pas conseillé d'office : une facture payée, déjà créditée, ou
 * issue d'un bon de livraison ou d'une vente ne se refait pas sans conséquence.
 */
export function manquesDUnePieceEmise(facture: { type: string }, issues: readonly string[]): string[] {
  const VERS_LA_FICHE = / : (?:renseignez le courriel du client|complétez le SIRET ou le SIREN de la fiche client)$/
  const acheteur = issues.some((i) => VERS_LA_FICHE.test(i) || /client|acheteur/i.test(i))
  const dites = issues.map((i) => i.replace(VERS_LA_FICHE, ""))
  if (!acheteur) return dites
  const avoir = facture.type === "avoir"
  return [
    ...dites,
    `${avoir ? "Cet avoir garde" : "Cette facture garde"} l’identité de l’acheteur enregistrée à son émission : ce qui manquait ce jour-là lui manque encore, et modifier la fiche du client ne la change pas. Transmettez son PDF.${avoir
      ? ""
      : " Un export complet supposerait de la refaire (avoir total, puis nouvelle facture), ce qui ne convient pas à une facture déjà payée, créditée, ou issue d’un bon de livraison ou d’une vente."}`,
  ]
}
