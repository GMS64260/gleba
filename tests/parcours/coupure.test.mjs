import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test from 'node:test'
import { relayerAvecCoupure } from './coupure.mjs'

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
  t.after(await relayerAvecCoupure(url, interne, () => { coupures++ }))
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
    await assert.rejects(relayerAvecCoupure(new URL(url), 32101, () => {}), /ports locaux/)
  }
})

test('en mode vente seule la confirmation de la première vente acceptée devient une erreur de passerelle', async t => {
  const essais = []
  const application = createServer(async (req, res) => {
    let corps = ''
    for await (const partie of req) corps += partie
    essais.push([req.method, req.url, corps])
    res.writeHead(req.url.endsWith('/1') ? 409 : 200).end('réponse')
  })
  t.after(() => application.close())
  const interne = await local(application)
  const libre = createServer()
  const url = new URL('http://127.0.0.1:' + await local(libre))
  await new Promise(resolve => libre.close(resolve))
  let coupures = 0
  t.after(await relayerAvecCoupure(url, interne, () => { coupures++ }, 'vente'))
  const modifier = (id, statut) => fetch(new URL('/api/recoltes/' + id, url), {
    method: 'PATCH', body: JSON.stringify({ statut, quantiteVendue: 2 }),
  })
  assert.equal((await modifier(1, 'vendu')).status, 409)
  assert.equal((await modifier(2, 'en_stock')).status, 200)
  assert.equal(coupures, 0)
  assert.equal((await modifier(3, 'vendu')).status, 504)
  assert.equal((await fetch(new URL('/api/recoltes/3', url))).status, 200)
  assert.equal((await modifier(4, 'vendu')).status, 200)
  assert.equal(coupures, 1)
  assert.equal(essais.length, 5)
})
