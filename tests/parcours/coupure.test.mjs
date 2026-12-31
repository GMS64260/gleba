import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test from 'node:test'
import { couperPremierePesee } from './coupure.mjs'

async function local(serveur) {
  serveur.listen(0, '127.0.0.1')
  await once(serveur, 'listening')
  return serveur.address().port
}

test('le relais ferme uniquement la première réponse de pesée créée', async t => {
  const essais = []
  const application = createServer(async (req, res) => {
    let corps = ''
    for await (const partie of req) corps += partie
    essais.push([req.method, req.url, corps])
    if (corps === 'invalide') res.writeHead(400).end('refus')
    else if (corps === 'reprise') res.writeHead(201, { 'x-creation-deja-faite': '1' }).end('reprise')
    else res.writeHead(req.method === 'POST' ? 201 : 200).end('réponse')
  })
  t.after(() => application.close())
  const interne = await local(application)
  const libre = createServer()
  const url = new URL('http://127.0.0.1:' + await local(libre))
  await new Promise(resolve => libre.close(resolve))
  let coupures = 0
  t.after(await couperPremierePesee(url, interne, () => { coupures++ }))
  const post = (body, route = '/api/recoltes') => fetch(new URL(route, url), { method: 'POST', body })
  assert.equal((await fetch(new URL('/api/recoltes', url))).status, 200)
  assert.equal((await post('autre', '/api/cultures')).status, 201)
  assert.equal((await post('invalide')).status, 400)
  assert.equal(await (await post('reprise')).text(), 'reprise')
  assert.equal(coupures, 0)
  const coupee = await post('première', '/api/recoltes?source=saisie')
  assert.equal(coupee.status, 201)
  await assert.rejects(coupee.text(), TypeError)
  assert.equal(coupures, 1)
  assert.equal(await (await post('seconde')).text(), 'réponse')
  assert.deepEqual(essais.slice(-2), [
    ['POST', '/api/recoltes?source=saisie', 'première'],
    ['POST', '/api/recoltes', 'seconde'],
  ])
})

test('le relais refuse de publier un port réseau et les boucles', async () => {
  for (const url of ['http://0.0.0.0:32100', 'https://example.invalid:32100', 'http://127.0.0.1:32101']) {
    await assert.rejects(couperPremierePesee(new URL(url), 32101, () => {}), /ports locaux/)
  }
})
