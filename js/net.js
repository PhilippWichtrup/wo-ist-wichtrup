/* Verbindung zwischen TFT-Computer (Host) und iPads.
   Online: PeerJS (WebRTC, direkt zwischen den Geräten).
   Lokal (?local=1): BroadcastChannel, alle Ansichten als Tabs in einem Browser – zum Testen. */
(function () {
  'use strict';
  const PREFIX = 'wichtrup-';

  function randomId(n = 6) { const c = 'abcdefghjkmnpqrstuvwxyz23456789'; let s = ''; const a = crypto.getRandomValues(new Uint8Array(n)); a.forEach(x => { s += c[x % c.length]; }); return s; }

  // ---------- Host ----------
  function host(code, local, handlers) {
    const clients = new Map(); // cid -> send(msg)
    const api = {
      code,
      send(cid, msg) { const s = clients.get(cid); if (s) try { s(msg); } catch (e) {} },
      clients() { return [...clients.keys()]; },
      status: 'connecting'
    };
    const setStatus = s => { api.status = s; handlers.status && handlers.status(s); };

    if (local) {
      const ch = new BroadcastChannel(PREFIX + code);
      ch.onmessage = ev => {
        const {from, to, m} = ev.data || {};
        if (to !== 'host' || !from) return;
        if (!clients.has(from)) clients.set(from, msg => ch.postMessage({to: from, from: 'host', m: msg}));
        handlers.message(from, m);
      };
      setTimeout(() => setStatus('online'), 0);
      return api;
    }

    let peer;
    const open = () => {
      peer = new Peer(PREFIX + code, {debug: 0});
      peer.on('open', () => setStatus('online'));
      peer.on('disconnected', () => { setStatus('reconnecting'); setTimeout(() => { try { peer.reconnect(); } catch (e) {} }, 1500); });
      peer.on('error', err => { setStatus('error:' + (err && err.type)); if (err && err.type === 'unavailable-id') handlers.idTaken && handlers.idTaken(); });
      peer.on('connection', conn => {
        let cid = null;
        conn.on('data', d => {
          if (!d || typeof d !== 'object') return;
          if (d.t === 'hello' && typeof d.cid === 'string') { cid = d.cid.slice(0, 40); clients.set(cid, msg => conn.open && conn.send(msg)); }
          if (cid) handlers.message(cid, d);
        });
        conn.on('close', () => { if (cid && clients.get(cid)) { clients.delete(cid); handlers.leave && handlers.leave(cid); } });
        conn.on('error', () => {});
      });
    };
    open();
    return api;
  }

  // ---------- Client (iPad) ----------
  function client(code, local, cid, handlers) {
    const api = {send() {}, status: 'connecting'};
    const setStatus = s => { api.status = s; handlers.status && handlers.status(s); };

    if (local) {
      const ch = new BroadcastChannel(PREFIX + code);
      ch.onmessage = ev => { const {to, m} = ev.data || {}; if (to === cid) { setStatus('online'); handlers.message(m); } };
      api.send = m => ch.postMessage({to: 'host', from: cid, m});
      setTimeout(() => { setStatus('online'); handlers.open && handlers.open(); }, 0);
      return api;
    }

    let peer = null, conn = null, timer = null;
    const connect = () => {
      if (!peer || peer.destroyed) return;
      if (peer.disconnected) { try { peer.reconnect(); } catch (e) {} return; }
      conn = peer.connect(PREFIX + code, {reliable: true});
      conn.on('open', () => { setStatus('online'); handlers.open && handlers.open(); });
      conn.on('data', d => handlers.message(d));
      conn.on('close', () => { setStatus('reconnecting'); retry(); });
      conn.on('error', () => { setStatus('reconnecting'); retry(); });
    };
    const retry = () => { clearTimeout(timer); timer = setTimeout(connect, 2000); };
    peer = new Peer({debug: 0});
    peer.on('open', connect);
    peer.on('disconnected', () => { setStatus('reconnecting'); setTimeout(() => { try { peer.reconnect(); } catch (e) {} }, 1500); });
    peer.on('error', err => { setStatus('reconnecting'); if (err && err.type === 'peer-unavailable') retry(); });
    api.send = m => { if (conn && conn.open) conn.send(m); };
    document.addEventListener('visibilitychange', () => { if (!document.hidden && (!conn || !conn.open)) retry(); });
    return api;
  }

  window.WNet = {host, client, randomId};
})();
