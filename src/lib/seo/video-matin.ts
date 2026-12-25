/**
 * Le film de démonstration du site : une journée à la Ferme du Bois Joli,
 * tournée dans l'application et dans son plan 3D (`scripts/vitrine/film/`).
 * Servi par gleba.fr, sans voix ni lecteur extérieur ; l'adresse de la page
 * date du premier film et ne change pas.
 */

const page = "/videos/un-matin-a-la-ferme";
const baseUrl = "https://gleba.fr";
const base = "/videos/une-journee-a-la-ferme";

export const filmMatin = {
  titre: "Une journée à la ferme avec Gleba",
  accroche: "Une journée de juillet, en un peu plus d'une minute",
  description: "Un vendredi de juillet, veille de marché, sur une ferme fictive : la liste du matin, la récolte notée depuis le rang, la boutique, le plan qui se lève en 3D, l'année entière en quelques secondes.",
  page,
  canonical: baseUrl + page,
  affiche: base + ".webp",
  // Image de partage (réseaux, moteurs) : JPEG 1200×630 comme le reste du site.
  imageUrl: baseUrl + base + ".jpg",
  fichier: base + ".mp4",
  contentUrl: baseUrl + base + ".mp4",
  sousTitres: base + ".fr.vtt",
  publication: "2026-12-25T12:00:00+01:00",
  secondes: 68,
  dureeEnMots: "1 min 08",
};

/** Déroulé écrit du film, à la fois transcription et sommaire de la page. */
export const DEROULE: { moment: string; titre: string; texte: string }[] = [
  { moment: "0:00", titre: "La veille du marché", texte: "Le jour se lève sur la Ferme du Bois Joli, un vendredi de juillet. Demain matin, il faudra charger pour le marché." },
  { moment: "0:05", titre: "La liste du matin", texte: "À 7 h 10, le téléphone montre ce qu'il y a à faire : récoltes, arrosages, soins aux bêtes, factures. Le plus urgent est en haut." },
  { moment: "0:10", titre: "La récolte, notée depuis le rang", texte: "On touche la ligne des aubergines, on tape 14,5 kg, et c'est noté : le stock et le registre de culture sont à jour." },
  { moment: "0:15", titre: "La mise en vente", texte: "Les 14,5 kg passent en boutique. La quantité vient de la récolte, il reste à donner un nom et un prix." },
  { moment: "0:19", titre: "La commande d'une cliente", texte: "Louise ajoute deux kilos d'aubergines et un crottin de chèvre à son panier. Elle paiera en venant les chercher. La commande arrive aussitôt sur le téléphone de la ferme." },
  { moment: "0:27", titre: "Le plan se lève en relief", texte: "Le plan dessiné au mètre près devient la même ferme en 3D : chaque culture est à sa place, à la taille qu'elle a ce jour-là." },
  { moment: "0:37", titre: "L'année défile", texte: "De janvier à décembre, les planches se remplissent puis se vident, les arbres fleurissent, portent et perdent leurs feuilles." },
  { moment: "0:45", titre: "Le verger, les chèvres, les ruches", texte: "Chaque arbre a son carnet. Les traites, les lots de fromage et le miel se notent de la même façon que les légumes." },
  { moment: "0:54", titre: "Les registres suivent", texte: "La récolte du matin est déjà dans le registre de culture. Le registre phytosanitaire et celui d'élevage se remplissent avec le travail noté." },
  { moment: "1:02", titre: "Le soir", texte: "Le soleil descend sur la ferme. La visite continue dans le compte de démonstration, sans inscription." },
];

export const jsonLdFilmMatin = {
  "@context": "https://schema.org",
  "@type": "VideoObject",
  "@id": filmMatin.canonical + "#video",
  name: filmMatin.titre,
  description: filmMatin.description,
  thumbnailUrl: filmMatin.imageUrl,
  uploadDate: filmMatin.publication,
  duration: `PT${filmMatin.secondes}S`,
  inLanguage: "fr",
  contentUrl: filmMatin.contentUrl,
  transcript: DEROULE.map(({ titre, texte }) => `${titre}. ${texte}`).join(" "),
  mainEntityOfPage: filmMatin.canonical,
};

