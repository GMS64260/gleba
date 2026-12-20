import type { Culture3D } from "./types"

type Stade = "jeune" | "adulte"

// Les clés sont les identifiants du catalogue, y compris pour les variantes
// personnelles. Déclarer uniquement des GLB déjà livrés avec le client.
const modelesBlender: Record<string, Partial<Record<Stade, string>>> = {}

export function modelPourCulture(c: Culture3D) {
  const id = c.espece.id
  return id ? modelesBlender[id]?.[c.croissance >= 0.78 ? "adulte" : "jeune"] : undefined
}

const especes: Record<string, string> = {
  Tomate: "tomate", Courgette: "courgette", Poivron: "poivron", Piment: "poivron",
  Aubergine: "aubergine", "Courge butternut": "courge", Courge: "courge", Potimarron: "courge",
  Laitue: "laitue", Salade: "laitue", Betterave: "betterave", Carotte: "carotte",
  Poireau: "poireau", Oignon: "oignon", Ail: "oignon", Échalote: "oignon",
  Basilic: "basilic", Fraisier: "fraise", Fraise: "fraise", Maïs: "mais", Blé: "ble",
  "Chicorée frisée": "laitue", "Chou frisé": "chou", "Chou de Chine": "chou",
  "Chou kale": "chou", Panais: "carotte", Blette: "blette",
  "Pomme de terre": "pomme-de-terre", Épinard: "epinard",
  "Radis noir": "feuilles", Radis: "feuilles", Navet: "feuilles", Roquette: "feuilles",
  Melon: "melon", Pastèque: "pasteque", Concombre: "concombre", Cornichon: "concombre",
  Chou: "chou", "Chou pommé": "chou", "Chou brocoli": "chou", "Chou-fleur": "chou",
  "Haricot vert": "haricot", "Haricot sec": "haricot",
}

// En l'absence de modèle spécifique, conserver le port de la famille sans
// inventer de fruits sur les espèces inconnues.
const familles: Record<string, string> = {
  Solanaceae: "poivron", Cucurbitaceae: "courgette", Apiaceae: "carotte",
  Alliaceae: "poireau", Amaryllidaceae: "poireau", Fabaceae: "haricot",
  Poaceae: "ble", Lamiaceae: "basilic", Brassicaceae: "chou", Asteraceae: "laitue",
}

export function portCulture(c: Culture3D) {
  const id = c.espece.id ?? ""
  const famille = c.espece.famille?.id ?? ""
  const modele = Object.hasOwn(especes, id) ? especes[id] : undefined
  return {
    modele: modele ?? (Object.hasOwn(familles, famille) ? familles[famille] : "feuilles"),
    fructification: !!modele,
  }
}
