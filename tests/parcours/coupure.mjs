import { once } from 'node:events'
import { createServer, request } from 'node:http'
import { connect } from 'node:net'

/**
 * Pour un vrai téléphone, le réseau peut disparaître trop tôt ou trop tard.
 * Ce relais local coupe une confirmation de pesée ou de vente acceptée.
 * Les autres échanges, y compris les refus et les reprises, passent tels quels.
 */
export async function relayerAvecCoupure(url, portNext, signaler, mode = 'pesee') {
  if (!['pesee', 'vente'].includes(mode)) throw new Error('Choisissez une pesée ou une vente.')
  const local = '127.0.0.1'
  if (url.hostname !== local || url.protocol !== 'http:' || !url.port ||
      !Number.isInteger(portNext) || portNext < 1 || portNext > 65535 || portNext === Number(url.port)) {
    throw new Error('Deux ports locaux distincts sont requis pour simuler la coupure.')
  }
  let coupee = false
  const accepte = requete => requete.headers.host === url.host && /^\/(?!\/)/.test(requete.url)
  const serveur = createServer((entree, sortie) => {
    if (!accepte(entree)) return sortie.writeHead(400).end()
    const chemin = entree.url.split('?')[0]
    // Reconnaître la vente sans retenir les autres formulaires (connexion,
    // notamment). Une annulation et une autre sortie ne sont pas des ventes.
    let vente = false
    if (!coupee && mode === 'vente' && entree.method === 'PATCH' && /^\/api\/recoltes\/\d+$/.test(chemin)) {
      let contenu = ''
      entree.on('data', bloc => { if (contenu.length < 32768) contenu += bloc })
      entree.on('end', () => {
        try {
          const demande = JSON.parse(contenu)
          vente = demande.statut === 'vendu' && demande.quantiteVendue != null
        } catch { /* La requête reste intacte, le serveur décidera du refus. */ }
      })
    }
    const appel = request({
      host: local, port: portNext, method: entree.method, path: entree.url, headers: entree.headers,
    }, reponse => {
      reponse.on('error', () => sortie.destroy())
      if (!coupee && vente && reponse.statusCode === 200) {
        coupee = true
        // Une passerelle peut perdre le succès après la transaction. Un 504
        // parvient au navigateur, qui ne réessaie pas lui-même le PATCH.
        reponse.on('end', () => {
          sortie.writeHead(504, { 'Cache-Control': 'no-store' }).end()
          signaler()
        })
        reponse.resume()
        return
      }
      if (!coupee && mode === 'pesee' && entree.method === 'POST' && chemin === '/api/recoltes' &&
          reponse.statusCode === 201 && !reponse.headers['x-creation-deja-faite']) {
        coupee = true
        // Si aucune donnée n'arrive sur une connexion réutilisée, Chromium
        // peut retenter le POST de lui-même. Couper le corps après un octet.
        let debut
        let longueur = 0
        reponse.on('data', bloc => {
          debut ??= bloc.subarray(0, 1)
          longueur += bloc.length
        })
        reponse.on('end', () => {
          sortie.writeHead(201, {
            'Content-Type': 'application/json',
            'Content-Length': Math.max(2, longueur),
            Connection: 'close',
          })
          sortie.end(debut)
          signaler()
        })
        return
      }
      sortie.writeHead(reponse.statusCode, reponse.headers)
      reponse.pipe(sortie)
    })
    appel.on('error', () => {
      if (!sortie.headersSent) sortie.writeHead(502).end()
      else sortie.destroy()
    })
    entree.on('error', () => appel.destroy())
    entree.pipe(appel)
  })
  // Le serveur de développement Next maintient une connexion WebSocket.
  serveur.on('upgrade', (entree, client, debut) => {
    if (!accepte(entree) || !entree.url.startsWith('/_next/')) return client.destroy()
    const next = connect(portNext, local, () => {
      next.write(`${entree.method} ${entree.url} HTTP/${entree.httpVersion}\r\n`)
      for (let i = 0; i < entree.rawHeaders.length; i += 2) {
        next.write(`${entree.rawHeaders[i]}: ${entree.rawHeaders[i + 1]}\r\n`)
      }
      next.write('\r\n')
      next.write(debut)
      client.pipe(next).pipe(client)
    })
    next.on('error', () => client.destroy())
    client.on('error', () => next.destroy())
    client.on('close', () => next.destroy())
  })
  const connexions = new Set()
  serveur.on('connection', socket => {
    connexions.add(socket)
    socket.on('close', () => connexions.delete(socket))
  })
  serveur.listen(Number(url.port), local)
  await once(serveur, 'listening')
  return () => {
    serveur.close()
    for (const socket of connexions) socket.destroy()
  }
}
