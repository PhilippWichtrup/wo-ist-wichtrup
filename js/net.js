/* Verbindung zwischen TFT-Computer (Host) und iPads.
   Online: PeerJS (WebRTC, direkt zwischen den Geräten).
   Lokal (?local=1): BroadcastChannel, alle Ansichten als Tabs in einem Browser – zum Testen. */
(function () {
  'use strict';
  const PREFIX = 'wichtrup-';

  function randomId(n = 6) { const c = 'abcdefghjkmnpqrstuvwxyz23456789'; let s = ''; const a = crypto.getRandomValues(new Uint8Array(n)); a.forEach(x => { s += c[x % c.length]; }); return s; }

  // Nach einem Abbruch wieder beim Vermittlungsserver anmelden. Scheitert schon die erste Anmeldung,
  // zerstört PeerJS das Objekt; dann hilft nur ein neues.
  function again(peer, create) { if (peer.destroyed) create(); else if (peer.disconnected) try { peer.reconnect(); } catch (e) {} }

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
      peer.on('disconnected', () => { setStatus('reconnecting'); setTimeout(() => again(peer, open), 1500); });
      peer.on('error', err => { setStatus('error:' + (err && err.type)); if (err && err.type === 'unavailable-id') handlers.idTaken && handlers.idTaken(); });
      peer.on('connection', conn => {
        let cid = null;
        const sendTo = msg => conn.open && conn.send(msg);
        conn.on('data', d => {
          if (!d || typeof d !== 'object') return;
          if (d.t === 'hello' && typeof d.cid === 'string') { cid = d.cid.slice(0, 40); clients.set(cid, sendTo); }
          if (cid) handlers.message(cid, d);
        });
        conn.on('close', () => { if (cid && clients.get(cid) === sendTo) { clients.delete(cid); handlers.leave && handlers.leave(cid); } });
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

    // Status, solange keine Verbindung steht: 'nosignal' (Vermittlungsserver nicht erreichbar),
    // 'nohost' (kein Spiel mit diesem Code), 'blocked' (Spiel gefunden, Verbindung kommt nicht zustande)
    const TIMEOUT = 12000;
    let peer = null, conn = null, timer = null, watchdog = null;
    const drop = status => { clearTimeout(watchdog); const c = conn; conn = null; if (c) try { c.close(); } catch (e) {} setStatus(status); retry(); };
    const connect = () => {
      if (!peer || peer.destroyed || (conn && conn.open)) return;
      if (peer.disconnected) { again(peer, start); return; }
      clearTimeout(watchdog);
      const old = conn; conn = null; if (old) try { old.close(); } catch (e) {}
      const c = conn = peer.connect(PREFIX + code, {reliable: true});
      watchdog = setTimeout(() => { if (c === conn && !c.open) drop('blocked'); }, TIMEOUT);
      c.on('open', () => { if (c !== conn) return; clearTimeout(watchdog); setStatus('online'); handlers.open && handlers.open(); });
      c.on('data', d => { if (c === conn) handlers.message(d); });
      c.on('close', () => { if (c === conn) drop('reconnecting'); });
      c.on('error', () => { if (c === conn) drop(c.open ? 'reconnecting' : 'blocked'); });
    };
    const retry = () => { clearTimeout(timer); timer = setTimeout(connect, 2000); };
    const start = () => {
      const p = peer = new Peer({debug: 0});
      const slow = setTimeout(() => { if (p === peer && !p.open) setStatus('nosignal'); }, TIMEOUT);
      p.on('open', () => { clearTimeout(slow); connect(); });
      p.on('disconnected', () => { clearTimeout(slow); if (!conn || !conn.open) setStatus('nosignal'); setTimeout(() => { if (p === peer) again(p, start); }, 1500); });
      p.on('error', err => { if (err && err.type === 'peer-unavailable') { if (!conn || !conn.open) drop('nohost'); } });
    };
    start();
    api.send = m => { if (conn && conn.open) conn.send(m); };
    document.addEventListener('visibilitychange', () => { if (!document.hidden && (!conn || !conn.open)) retry(); });
    return api;
  }

  window.WNet = {host, client, randomId};
})();
