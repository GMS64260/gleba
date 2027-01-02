/**
 * Ce que la consigne d'une tâche de tournée disait quand « Fait » a été coché.
 *
 * Fiche du 2026-12-31 : le contrôle « cuve nord » coché hors connexion au téléphone validait, à la
 * synchronisation, « cuve sud, vérifier la vanne » qui l'avait remplacé au bureau à la même échéance. Seules
 * l'échéance et la récurrence étaient comparées. L'acquittement porte cette empreinte ; le serveur la compare
 * à la consigne du moment et refuse si elle a changé : la nouvelle consigne reste à faire.
 *
 * Titre, description, catégorie et cible (animal ou lot) : ce que la personne a lu avant de cocher. La
 * priorité et la récurrence ne changent pas ce qui a été fait. Calculée des deux côtés sur les mêmes champs,
 * donc aussi pour une tâche gardée dans un cache antérieur.
 */
import { empreinteVue } from '@/lib/api/etat-vu'

export const vueConsigne = (t: { titre: string; description?: string | null; categorie?: string | null; animalId?: number | null; lotId?: number | null }): string =>
  empreinteVue({ titre: t.titre, description: t.description ?? null, categorie: t.categorie ?? null, animal: t.animalId ?? null, lot: t.lotId ?? null })
