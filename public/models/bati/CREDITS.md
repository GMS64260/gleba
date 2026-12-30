# Matières du bâti

Photographies et cartes de la vue 3D du jardin (`/jardin/3d`) : bâtiments, serres,
tunnels, murs, clôtures, bordures, composteurs. Chargées seulement si l'ouvrage est
présent dans le jardin, et celles des intérieurs quand on y entre. Aucune dépendance
réseau à l'exécution.

| Fichiers | Source | Auteur |
| --- | --- | --- |
| `bois-*.webp` | [Brown Planks 03](https://polyhaven.com/a/brown_planks_03), [Planks Brown 10](https://polyhaven.com/a/planks_brown_10), [Old Planks 02](https://polyhaven.com/a/old_planks_02) | Rob Tuytel, Poly Haven |
| `pierre-*.webp` | [Castle Wall Slates](https://polyhaven.com/a/castle_wall_slates) | Rob Tuytel, Poly Haven |
| `seche-*.webp` | [Rustic Stone Wall 02](https://polyhaven.com/a/rustic_stone_wall_02) | Amal Kumar, Poly Haven |
| `enduit-*.webp` | [White Plaster 02](https://polyhaven.com/a/white_plaster_02) | Rob Tuytel, Poly Haven |
| `tuile-*.webp` | [Roof 09](https://polyhaven.com/a/roof_09) | Rob Tuytel, Poly Haven |
| `compost-*.webp` | [Dry Decay Leaves](https://polyhaven.com/a/dry_decay_leaves) | Amal Kumar, Poly Haven |
| `tole-*.webp`, `film-nor.webp`, `grillage.webp` | créées pour Gleba, calculées par le script | Gleba |
| `paille-*.webp` | créées pour Gleba, 12 500 brins jetés au hasard et calculés avec Blender | Gleba |

- **Licence** : **CC0 1.0 (domaine public)** pour toutes — https://creativecommons.org/publicdomain/zero/1.0/deed.fr
  et https://polyhaven.com/license. Attribution volontaire.
- **Transformation** : sources en 2048 px réduites à 1024 px (512 px pour les cartes
  d'occlusion, de rugosité et de métal), WebP, moins de 250 Ko l'image. Le bois assemble
  huit planches redressées ; les grandes taches de la pierre et de l'enduit sont
  atténuées pour que la répétition ne se voie pas.
- **Suffixes** : `diff` couleur, `nor` relief (convention OpenGL), `arm` occlusion (rouge),
  rugosité (vert) et métal (bleu).
