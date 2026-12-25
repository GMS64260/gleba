// Contenu du registre d'élevage modèle, commun au classeur Excel et au PDF.
// Rubriques : arrêté du 5 juin 2000 (articles 4 à 9 et annexe I) ; pour les
// équidés, guide de l'IFCE. `l` = largeur relative de la colonne.
export const EXPLOITATION = {
  nom: "Exploitation",
  titre: "Fiche de l'exploitation",
  repere: "Article 4. À mettre à jour quand quelque chose change.",
  champs: [
    ["Numéro d'exploitation (EDE)", "Sans numéro EDE : le numéro SIRET.", 1],
    ["Nom et adresse de l'exploitation", "", 2],
    ["Nom du détenteur des animaux", "Son adresse, si ce n'est pas celle de l'exploitation.", 2],
    ["Personnes qui tiennent ce registre", "Nom, fonction, et période (du… au…). Pour une société, ou si vous confiez cette tâche.", 2],
    ["Propriétaire des animaux", "Nom et adresse, si ce n'est pas le détenteur.", 2],
    ["Lieux et bâtiments", "Où vivent les animaux, toute l'année ou de temps en temps. Joignez un plan de masse.", 3],
    ["Espèces détenues", "Et leurs caractéristiques : race, production, effectif habituel.", 3],
    ["Équidés : lieu de détention", "Numéro attribué par l'IFCE à la déclaration du lieu.", 1],
  ],
}

export const ENCADREMENT = {
  nom: "Encadrement",
  titre: "Encadrement des animaux",
  repere: "Article 5. Une colonne par espèce.",
  lignes: [
    "Espèce",
    "Types de production (lait, viande, œufs, reproduction, loisir…)",
    "Durée et lieux habituels de détention",
    "Vétérinaire qui suit les animaux : nom et adresse",
    "Vétérinaire sanitaire, s'il est différent : nom et adresse",
    "Organisation de production reconnue",
    "Programme sanitaire d'élevage : structure agréée",
    "Organisme sanitaire (GDS…)",
  ],
}

export const TABLEAUX = [
  {
    nom: "Mouvements",
    titre: "Mouvements des animaux",
    repere: "Article 6. Dans l'ordre des dates : naissances, entrées, morts, sorties. Un prêt ou une pension compte aussi comme une sortie.",
    colonnes: [
      { t: "Date", l: 11, date: true },
      { t: "Mouvement", l: 14, choix: ["Naissance", "Entrée", "Mort", "Sortie", "Abattage à la ferme"] },
      { t: "Type d'animaux", aide: "espèce, production, race, âge", l: 22 },
      { t: "Identification", aide: "de l'animal ou du lot", l: 20 },
      { t: "Nombre", l: 9, nombre: true },
      { t: "Cause de la sortie", aide: "vente, prêt, pension, abattoir", l: 18 },
      { t: "Fournisseur ou destinataire", aide: "nom et adresse", l: 30 },
      { t: "N° de l'exploitation", aide: "de provenance ou de destination", l: 18 },
      { t: "Document classé", aide: "bon d'équarrissage ; lot produit et dernière remise si abattu sur place", l: 28 },
    ],
    exemple: ["2027-02-14", "Naissance", "Agneaux solognots, viande", "FR 850000 00123 et 00124", 2, null, null, null, "Exemple, à effacer"],
    lignes: 300, pages: 2,
  },
  {
    nom: "Soins",
    titre: "Soins et médicaments",
    repere: "Article 7. Notez aussi les aliments avec anticoccidien. Classez à la suite les ordonnances, analyses, bons de livraison et étiquettes d'aliments. Rucher : quantité par ruche.",
    colonnes: [
      { t: "Début", l: 11, date: true },
      { t: "Fin", l: 11, date: true },
      { t: "Animaux ou lot traités", l: 22 },
      { t: "Motif", l: 18 },
      { t: "Médicament ou aliment médicamenteux", aide: "nom commercial", l: 26 },
      { t: "Dose par animal et par jour", l: 15 },
      { t: "Voie", aide: "orale, injection, cutanée", l: 12 },
      { t: "Ordonnance", aide: "date ou numéro", l: 17 },
      { t: "Administré par", l: 16 },
      { t: "Attente viande", aide: "jours", l: 10, nombre: true },
      { t: "Viande possible dès le", l: 13, calcul: "viande" },
      { t: "Attente lait ou œufs", aide: "jours", l: 10, nombre: true },
      { t: "Lait ou œufs dès le", l: 12, calcul: "lait" },
    ],
    exemple: ["2027-03-02", "2027-03-04", "Brebis 00123", "Boiterie", "Exemple, à effacer", "5 ml", "Injection", "02/03/2027", "Vous", 28, null, 10, null],
    lignes: 300, pages: 2,
  },
  {
    nom: "Visites vétérinaires",
    titre: "Visites du vétérinaire et des agents de contrôle",
    repere: "Article 9. À remplir et signer sur papier par l'intervenant. Les pages sont numérotées à l'impression : imprimez-en quelques-unes d'avance.",
    reperePdf: "Article 9. À remplir et signer par l'intervenant. Gardez les pages dans l'ordre de leurs numéros.",
    colonnes: [
      { t: "Date", l: 11, date: true },
      { t: "Nom de l'intervenant", l: 20 },
      { t: "Animaux concernés", l: 20 },
      { t: "État sanitaire, diagnostic", l: 34 },
      { t: "Analyses demandées", l: 20 },
      { t: "Traitements prescrits et temps d'attente", l: 30 },
      { t: "Ordonnance ou compte rendu", l: 18 },
      { t: "Signature", l: 17 },
    ],
    lignes: 42, pages: 3, haut: 42,
  },
]

export const BANDE = {
  nom: "Bande de volailles",
  titre: "Fiche d'une bande de volailles",
  repere: "Annexe I. Une fiche par bande : copiez l'onglet, ou imprimez la page, à chaque mise en place. Notez les traitements dans « Soins ».",
  champs: ["Bâtiment ou parc", "Espèce et souche", "Type de production", "Date de mise en place", "Nombre mis en place", "Couvoir ou élevage d'origine"],
  colonnes: [
    { t: "Semaine", l: 9 },
    { t: "Morts de la semaine", l: 11, nombre: true },
    { t: "Morts depuis le début", l: 11, calcul: "cumul" },
    { t: "Effectif restant", l: 11, calcul: "effectif" },
    { t: "Poids moyen ou œufs", aide: "une mesure par semaine", l: 14 },
    { t: "Aliment", aide: "démarrage, croissance, finition, ponte", l: 20 },
    { t: "Quantité (kg)", l: 11, nombre: true },
    { t: "Observations", aide: "comportement, visite, analyse, ordonnance", l: 44 },
  ],
  semaines: 30,
  semainesPdf: 16,
  enlevements: [
    { t: "Enlèvement ou abattage : date", l: 20, date: true },
    { t: "Nombre", l: 11, nombre: true },
    { t: "Destinataire : nom et adresse", l: 48 },
    { t: "Inspection après abattage, saisies", l: 52 },
  ],
}

export const EQUIDES = [
  {
    nom: "Équidés présents",
    titre: "Équidés présents",
    repere: "Une ligne par cheval, poney ou âne hébergé, même s'il n'est pas à vous.",
    colonnes: [
      { t: "Nom", l: 18 },
      { t: "N° SIRE", l: 14 },
      { t: "N° de transpondeur", l: 18 },
      { t: "Race et sexe", l: 18 },
      { t: "Propriétaire", aide: "nom et adresse", l: 28 },
      { t: "Arrivée", l: 11, date: true },
      { t: "Motif et adresse de provenance", l: 28 },
      { t: "Départ", l: 11, date: true },
      { t: "Motif et adresse de destination", l: 28 },
    ],
    lignes: 60, pages: 1,
  },
  {
    nom: "Déplacements des équidés",
    titre: "Déplacements temporaires des équidés",
    repere: "Concours, stage, randonnée, clinique : l'animal part puis revient.",
    colonnes: [
      { t: "Nom", l: 20 },
      { t: "N° SIRE ou transpondeur", l: 20 },
      { t: "Départ", l: 11, date: true },
      { t: "Motif", aide: "concours, stage, soins", l: 24 },
      { t: "Lieu et adresse", l: 44 },
      { t: "Retour", l: 11, date: true },
      { t: "Observations", l: 40 },
    ],
    lignes: 120, pages: 1,
  },
]
