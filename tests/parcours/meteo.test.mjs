import assert from 'node:assert/strict'
import test from 'node:test'

test('la ferme reçoit une pluie connue, y compris les jours passés et le changement d’année', async t => {
  const origine = globalThis.fetch
  t.after(() => { globalThis.fetch = origine })
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-31T12:00:00Z') })
  const reseau = t.mock.fn(async () => new Response('local'))
  globalThis.fetch = reseau
  await import('./meteo.cjs')
  const prevision = await (await fetch('https://api.open-meteo.com/v1/forecast?past_days=1&forecast_days=2')).json()
  assert.deepEqual(prevision.daily.time, ['2026-12-30', '2026-12-31', '2027-01-01'])
  assert.deepEqual(prevision.daily.precipitation_sum, [7, 7, 7])
  const archive = await (await fetch(new Request('https://archive-api.open-meteo.com/v1/archive?start_date=2026-03-28&end_date=2026-03-30'))).json()
  assert.deepEqual(archive.daily.time, ['2026-03-28', '2026-03-29', '2026-03-30'])
  assert.equal((await fetch('https://service.example.invalid')).status, 503)
  assert.equal(reseau.mock.calls.length, 0)
  assert.equal(await (await fetch('http://127.0.0.1:39101/api/cultures')).text(), 'local')
  assert.equal(reseau.mock.calls.length, 1)
})
