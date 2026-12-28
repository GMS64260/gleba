/**
 * Instrumentation Next.js — démarre le journal global des erreurs serveur
 * et le scheduler de notifications métier.
 *
 * register() patch console.error au boot du process Node (les routes API
 * logguent leurs erreurs attrapées par convention `console.error('... error:', err)`),
 * et onRequestError capte les erreurs NON attrapées (500 sans catch).
 * Voir src/lib/error-journal.ts pour les garde-fous.
 *
 * register() est aussi le point d'attache durable du cron de notifications :
 * il survit aux redémarrages (re-registré à chaque boot) et ne dépend d'aucune
 * requête entrante. Chaque brique est isolée en try/catch — ni le journal ni le
 * scheduler ne doivent empêcher le serveur de démarrer.
 */

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    try {
      // Refus de validation en français pour toutes les routes (D256, D283).
      await import('@/lib/validations/zod-fr')
    } catch (error) {
      console.error("[instrumentation] Messages de validation en français indisponibles:", error)
    }

    try {
      const { installErrorJournal } = await import('@/lib/error-journal')
      installErrorJournal()
    } catch (error) {
      console.error("[instrumentation] Échec d'installation du journal d'erreurs:", error)
    }

    try {
      const { initNotifScheduler } = await import('@/lib/notifications/scheduler')
      await initNotifScheduler()
    } catch (error) {
      console.error("[notifications] Échec d'initialisation du scheduler:", error)
    }

    try {
      const { initBanqueScheduler } = await import('@/lib/comptabilite/banque/scheduler')
      initBanqueScheduler()
    } catch {
      console.warn('[banque] Synchronisation automatique indisponible.')
    }

    try {
      const { initEcheancesEmprunt } = await import('@/lib/comptabilite/scheduler-emprunts')
      initEcheancesEmprunt()
    } catch {
      console.warn('[emprunts] Écriture quotidienne des échéances indisponible.')
    }

    // Indépendante de STRIPE_SYNC_ENABLED : les fichiers de relevés importés ne
    // doivent pas survivre à leurs 30 jours de conservation.
    try {
      const { initPurgeTentativesImport } = await import('@/lib/comptabilite/banque/tentatives')
      initPurgeTentativesImport()
    } catch {
      console.warn('[banque] Purge des tentatives d’import indisponible.')
    }
  }
}

export async function onRequestError(
  err: unknown,
  request: { path?: string; method?: string },
) {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    try {
      const { recordUncaughtRequestError } = await import('@/lib/error-journal')
      await recordUncaughtRequestError(err, request)
    } catch {
      // Le journal est best-effort.
    }
  }
}
