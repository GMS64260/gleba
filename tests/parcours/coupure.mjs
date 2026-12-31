import { once } from 'node:events'
import { createServer, request } from 'node:http'
import { connect } from 'node:net'

/**
 * Pour un vrai téléphone, le réseau peut disparaître trop tôt ou trop tard.
 * Ce relais coupe une seule réponse après une écriture acceptée.
 * Les autres échanges, y compris les refus et les reprises, passent tels quels.
 */
export async function relayerAvecCoupure(url, portNext, signaler, mode = 'pesee') {
  if (!['pesee', 'vente', 'reglement', 'solde'].includes(mode)) throw new Error('Coupure inconnue.')
  const local = '127.0.0.1'
  if (url.hostname !== local || url.protocol !== 'http:' || !url.port ||
      !Number.isInteger(portNext) || portNext < 1 || portNext > 65535 || portNext === Number(url.port)) {
    throw new Error('Deux ports locaux distincts sont requis pour simuler la coupure.')
  }
  let coupee = false
  let pieceReglee
  const accepte = requete => requete.headers.host === url.host && /^\/(?!\/)/.test(requete.url)
  const serveur = createServer((entree, sortie) => {
    if (!accepte(entree)) return sortie.writeHead(400).end()
    const chemin = entree.url.split('?')[0]
    // Seuls les deux formulaires ciblés sont lus. Une annulation ou une
    // sortie de stock sans vente doit passer telle quelle.
    const venteCandidate = mode === 'vente' && entree.method === 'PATCH' && /^\/api\/recoltes\/\d+$/.test(chemin)
    const reglement = chemin === '/api/comptabilite/reglements'
    const versement = reglement && entree.method === 'POST'
    let vente = false
    let piece
    if (!coupee && (venteCandidate || (mode === 'solde' && versement))) {
      let contenu = ''
      entree.on('data', bloc => { if (contenu.length < 32768) contenu += bloc })
      entree.on('end', () => {
        try {
          const demande = JSON.parse(contenu)
          vente = venteCandidate && demande.statut === 'vendu' && demande.quantiteVendue != null
          if (versement && demande.type && demande.id) piece = [demande.type, String(demande.id)]
        } catch { /* La requête reste intacte, le serveur décidera du refus. */ }
      })
    }
    const appel = request({
      host: local, port: portNext, method: entree.method, path: entree.url, headers: entree.headers,
    }, reponse => {
      reponse.on('error', () => sortie.destroy())
      // La confirmation arrive bien en mode solde. Couper la première
      // lecture de cette même pièce, jamais celle d'une autre facture.
      if (!coupee && piece && reponse.statusCode === 201) pieceReglee ??= piece
      const filtre = pieceReglee && reglement && entree.method === 'GET'
        ? new URL(entree.url, url).searchParams : null
      const solde = filtre && filtre.get('type') === pieceReglee[0] && filtre.get('id') === pieceReglee[1]
      if (!coupee && (vente || solde) && reponse.statusCode === 200) {
        coupee = true
        // La transaction a réussi mais la passerelle renvoie un 504.
        reponse.on('end', () => {
          sortie.writeHead(504, { 'Cache-Control': 'no-store' }).end()
          signaler()
        })
        reponse.resume()
        return
      }
      const pesee = mode === 'pesee' && entree.method === 'POST' && chemin === '/api/recoltes'
      if (!coupee && (pesee || (mode === 'reglement' && versement)) &&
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
