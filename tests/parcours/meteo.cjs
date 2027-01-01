// Chargé uniquement dans le processus Next du banc. Simuler les deux services
// de météo externes, garder les requêtes locales à Gleba et refuser les autres
// appels HTTP sortants de l'application qui passent par fetch.
const utiliserReseau = globalThis.fetch
globalThis.fetch = async (entree, init) => {
  const url = new URL(entree.url ?? entree)
  if (['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) return utiliserReseau(entree, init)
  if (!['api.open-meteo.com', 'archive-api.open-meteo.com'].includes(url.hostname)) {
    return new Response('Service externe indisponible sur le banc.', { status: 503 })
  }
  const aujourdhui = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' })
  const passes = Number(url.searchParams.get('past_days') ?? 0)
  const previsions = Number(url.searchParams.get('forecast_days') ?? 7)
  const debut = url.searchParams.get('start_date') ?? new Date(Date.parse(aujourdhui) - passes * 86_400_000).toISOString().slice(0, 10)
  const fin = url.searchParams.get('end_date')
  const jours = fin ? 1 + (Date.parse(fin) - Date.parse(debut)) / 86_400_000 : passes + previsions
  const serie = valeur => Array(jours).fill(valeur)
  const time = Array.from({ length: jours }, (_, index) =>
    new Date(Date.parse(debut) + index * 86_400_000).toISOString().slice(0, 10))
  return Response.json({
    timezone: 'Europe/Paris',
    utc_offset_seconds: -new Date().getTimezoneOffset() * 60,
    daily: {
      time, temperature_2m_max: serie(18), temperature_2m_min: serie(10),
      precipitation_sum: serie(7), precipitation_probability_max: serie(100),
      et0_fao_evapotranspiration: serie(0.5), shortwave_radiation_sum: serie(6),
      sunshine_duration: serie(7200), relative_humidity_2m_max: serie(90),
      relative_humidity_2m_min: serie(65), wind_speed_10m_max: serie(12),
    },
  })
}
