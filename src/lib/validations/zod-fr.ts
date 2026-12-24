/**
 * Messages de validation Zod en français, pour tout le processus.
 *
 * Sans cela, un schéma sans message explicite répond dans la langue par défaut
 * de Zod (« Too small: expected number to be >=0 »), affichée telle quelle par
 * les formulaires et par les routes (équipe debug, D256 et D283). La
 * configuration de Zod vit sur `globalThis` : ce module, importé une fois côté
 * serveur (`src/instrumentation.ts`), une fois côté navigateur
 * (`SessionProvider`) et par les tests (`vitest.config.ts`), suffit pour tous
 * les schémas. Un message explicite sur un champ garde la priorité.
 */
import { z } from "zod"
import fr from "zod/v4/locales/fr.js"

z.config(fr())
