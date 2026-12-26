/* Wo ist Wichtrup – Oberfläche für TFT (Host), Team-iPads und Wichtrup-iPad. */
(function () {
  'use strict';
  const {Game, TNAME} = window.WG;
  const {esc} = window.WMap;
  const B = window.BOARD;
  const $ = s => document.querySelector(s);
  const app = $('#app');
  const params = new URLSearchParams(location.search);
  const LOCAL = params.get('local') === '1';
  // Im Testmodus teilen sich alle Tabs den localStorage: iPads merken sich ihre Kennung dann nur pro Tab.
  const mk = area => ({
    get(k) { try { return JSON.parse(area().getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { area().setItem(k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { area().removeItem(k); } catch (e) {} }
  });
  const store = mk(() => localStorage);
  const padStore = LOCAL ? mk(() => sessionStorage) : store;
  const ICON = {taxi: 'Taxi', bus: 'Bus', ubahn: 'U-Bahn', boot: 'Boot', geheim: '? geheim'};
  const chip = (t, extra = '') => `<span class="chip ${t} ${extra}">${ICON[t] || esc(t)}</span>`;
  const banner = right => `<div class="banner"><svg class="glass" viewBox="0 0 64 64" aria-hidden="true"><circle cx="26" cy="26" r="18" fill="none" stroke="#000" stroke-width="7"/><line x1="40" y1="40" x2="58" y2="58" stroke="#000" stroke-width="9" stroke-linecap="round"/></svg><h1 class="logo">Wo ist Wichtrup</h1><div class="tag">${right || ''}</div></div>`;
  const baseUrl = () => location.origin + location.pathname;
  const qrSvg = text => { try { const q = qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({cellSize: 6, margin: 2, scalable: true}); } catch (e) { return ''; } };
  let clockOffset = 0;
  const serverNow = () => Date.now() + clockOffset;
  const secsLeft = v => Math.max(0, Math.ceil((v.deadline - serverNow()) / 1000));

  // ---------------- Startseite ----------------
  function home() {
    app.innerHTML = banner('<b>Das Rätsel-Fangspiel</b>durch Telgte') + `<div class="home">
      <div class="card"><h2>Spiel leiten</h2><p class="mut">Auf dem Computer am TFT öffnen. Er zeigt die Karte und hostet das Spiel.</p><button class="main" id="h">Neues Spiel am TFT starten</button></div>
      <div class="card"><h2>Mitspielen</h2><p class="mut">QR-Code am TFT scannen oder den Spielcode eingeben.</p><div class="row"><input type="text" id="c" placeholder="Spielcode" autocapitalize="off" style="max-width:220px"><button class="go" id="j">Beitreten</button></div></div>
      <p class="mut">Zum Ausprobieren auf einem Gerät: <a href="?host=1&local=1">Testmodus (alles in Tabs eines Browsers)</a></p></div>`;
    $('#h').onclick = () => { location.search = '?host=1' + (LOCAL ? '&local=1' : ''); };
    $('#j').onclick = () => { const c = $('#c').value.trim().toLowerCase(); if (c) location.search = '?join=' + encodeURIComponent(c) + (LOCAL ? '&local=1' : ''); };
  }

  // ---------------- Host / TFT ----------------
  function hostView() {
    let saved = store.get('ww-host');
    const code = (saved && saved.code) || WNet.randomId(5);
    const pin = (saved && saved.pin) || String(1000 + Math.floor(Math.random() * 9000));
    const game = new Game(B, window.QUESTIONS);
    if (saved && saved.game) Object.assign(game, saved.game, {used: new Set(saved.game.used || [])});
    game.settings = Object.assign(JSON.parse(JSON.stringify(window.WG.DEFAULTS)), game.settings);
    let showWQr = false, flash = null, lastSeenKey = game.lastSeen ? game.lastSeen.move : -1, lastPhase = game.phase, mapApi = null, mapPhase = null;

    const save = () => {
      const g = {};
      ['settings', 'teams', 'w', 'phase', 'move', 'round', 'deadline', 'lastSeen', 'reveals', 'results', 'log', 'winner', 'winText', 'paused', 'custom', 'useCustom'].forEach(k => { g[k] = game[k]; });
      g.used = [...game.used];
      store.set('ww-host', {code, pin, game: g});
    };
    const net = WNet.host(code, LOCAL, {
      message: onMsg,
      leave: cid => { game.setConnected(cid, false); update(); },
      status: () => render(),
      idTaken: () => { store.del('ww-host'); location.reload(); }
    });
    // alle Geräte nach Neuladen als "getrennt" markieren, bis sie sich melden
    game.teams.forEach(t => { t.connected = false; }); if (game.w) game.w.connected = false;

    function onMsg(cid, m) {
      if (!m || typeof m !== 'object') return;
      if (m.t === 'hello') {
        if (m.role === 'wichtrup') {
          if (String(m.pin) !== pin) { net.send(cid, {t: 'error', msg: 'Falsche PIN für Wichtrup.'}); return; }
          if (game.w && game.w.id && game.w.id !== cid && game.w.connected) { net.send(cid, {t: 'error', msg: 'Wichtrup ist schon verbunden.'}); return; }
          game.setWichtrup(cid); showWQr = false;
        } else {
          const t = game.addTeam(cid, m.name);
          if (!t) { net.send(cid, {t: 'error', msg: game.phase === 'lobby' ? 'Das Spiel ist voll (12 Teams).' : 'Das Spiel läuft schon.'}); return; }
        }
        game.setConnected(cid, true);
      } else if (m.t === 'rename' && game.phase === 'lobby') { const t = game.teams.find(x => x.id === cid); if (t) t.name = String(m.name || '').slice(0, 24) || t.name; }
      else if (m.t === 'answer') game.answer(cid, +m.idx);
      else if (m.t === 'move') game.moveTeam(cid, m.type, +m.to);
      else if (m.t === 'doppel') game.useDoppel(cid);
      else if (m.t === 'skip') game.skipMove(cid);
      else if (m.t === 'wmove' && game.w && game.w.id === cid) game.moveWichtrup(m.type, +m.to, !!m.tarn, !!m.geheim, !!m.doppel);
      update();
    }
    function sendAll() {
      net.clients().forEach(cid => {
        const v = game.w && game.w.id === cid ? game.viewForWichtrup() : game.viewForTeam(cid);
        net.send(cid, {t: 'view', role: game.w && game.w.id === cid ? 'wichtrup' : 'team', v});
      });
    }
    function update() { save(); sendAll(); render(); }
    setInterval(() => { if (game.tick()) update(); else tickRender(); }, 500);
    setInterval(sendAll, 4000);

    function settingsHtml() {
      const s = game.settings;
      const sl = (id, label, val, min, max) => `<label class="sl">${label}<output id="o-${id}">${val}</output><input type="range" id="s-${id}" min="${min}" max="${max}" value="${val}"></label>`;
      return `<div class="card"><h3>Regeln</h3><div style="display:grid;gap:8px;margin-top:8px">
        ${sl('grade', 'Klassenstufe', s.grade, 7, 13)}
        ${sl('maxMoves', 'Wichtrup gewinnt nach Zügen', s.maxMoves, 6, 30)}
        ${sl('revealEvery', 'Wichtrup wird gezeigt alle … Züge', s.revealEvery, 3, 10)}
        ${sl('bus-f', 'Bus je Team', s.bus.f, 0, 10)}${sl('bus-w', 'Bus für Wichtrup', s.bus.w, 0, 10)}
        ${sl('ubahn-f', 'U-Bahn je Team', s.ubahn.f, 0, 10)}${sl('ubahn-w', 'U-Bahn für Wichtrup', s.ubahn.w, 0, 10)}
        ${sl('boot-f', 'Boot je Team', s.boot.f, 0, 10)}${sl('boot-w', 'Boot für Wichtrup', s.boot.w, 0, 10)}
        ${sl('doppel', 'Doppelzug je Team', s.doppel, 0, 5)}${sl('tarnung', 'Tarnung für Wichtrup', s.tarnung, 0, 5)}${sl('geheim', 'Geheimfahrt für Wichtrup', s.geheim, 0, 5)}${sl('wdoppel', 'Doppelzug für Wichtrup', s.wdoppel ?? 1, 0, 5)}
        <p class="mut">Taxi ist immer unbegrenzt. Aufdeckung: zu Beginn und nach jedem <span id="rev-n">${s.revealEvery}</span>. Zug. Zeit für Antwort und Zug: 60 s.</p></div></div>`;
    }
    function bindSettings() {
      document.querySelectorAll('.sl input').forEach(inp => inp.addEventListener('input', () => {
        const id = inp.id.slice(2), v = +inp.value; $('#o-' + id).textContent = v;
        if (id === 'revealEvery' && $('#rev-n')) $('#rev-n').textContent = v;
        const [k, who] = id.split('-'); const patch = {};
        if (who) patch[k] = {[who]: v}; else patch[k] = v;
        game.setSettings(patch); save(); sendAll();
      }));
    }

    // ---------- Eigene Fragen mit Claude ----------
    function promptText(n, subjects, topic) {
      const g = game.settings.grade;
      const multi = /[,;/+&]| und /.test(subjects);
      const subj = !subjects ? 'fächerübergreifend' : (multi ? `in den Fächern ${subjects}` : `im Fach ${subjects}`);
      return `Erstelle ${n} Multiple-Choice-Fragen für ein Quiz in Klasse ${g} an einem Gymnasium in NRW, ${subj}.` +
        ` Die Inhalte orientieren sich am Kernlehrplan NRW für ${!subjects ? 'die Fächer' : (multi ? 'diese Fächer' : 'dieses Fach')} in dieser Klassenstufe.` +
        (topic ? ` Thema: ${topic}.` : (multi ? ' Verteile die Fragen ungefähr gleichmäßig auf die Fächer und mische die Themen.' : ' Mische die Themen, die in dieser Klassenstufe laut Kernlehrplan vorkommen.')) +
        `\n\nRegeln:\n- Jede Frage hat genau eine richtige und drei plausible falsche Antworten.\n- Die Fragen sind kurz (höchstens 2 Sätze), ohne Bilder und in 60 Sekunden lösbar.\n- Die Antworten sind kurz (höchstens 8 Wörter).\n- Keine Frage kommt doppelt vor, die Schwierigkeit ist gemischt.\n- "thema" nennt kurz Fach und Thema (höchstens 40 Zeichen).\n- "erklaerung" ist ein kurzer Satz, warum die richtige Antwort stimmt.\n\nAntworte NUR mit einem JSON-Array, ohne weiteren Text, genau in diesem Format:\n[\n  {"thema": "Biologie: Zellen", "frage": "…", "richtig": "…", "falsch": ["…", "…", "…"], "erklaerung": "…"}\n]`;
    }
    function parseQuestions(txt) {
      let t = String(txt || '').trim().replace(/^```[a-z]*\s*/i, '').replace(/```\s*$/, '');
      const a = t.indexOf('['), b = t.lastIndexOf(']');
      if (a < 0 || b < a) throw new Error('Keine Liste gefunden. Bitte die komplette Antwort von Claude einfügen (beginnt mit [ und endet mit ]).');
      let arr;
      try { arr = JSON.parse(t.slice(a, b + 1)); } catch (e) { throw new Error('Das Format stimmt nicht ganz (' + e.message + '). Bitte Claude bitten, nur das JSON-Array auszugeben.'); }
      if (!Array.isArray(arr)) throw new Error('Keine Liste gefunden.');
      const out = [], bad = [], seen = new Set();
      arr.forEach((x, i) => {
        const str = v => (typeof v === 'string' ? v.trim() : '');
        const q = str(x && (x.frage || x.q || x.question));
        let right = str(x && (x.richtig || x.correct)), wrong = x && (x.falsch || x.wrong);
        if (!right && x && Array.isArray(x.a)) { right = str(x.a[0]); wrong = x.a.slice(1); }
        wrong = Array.isArray(wrong) ? wrong.map(str).filter(Boolean).slice(0, 3) : [];
        if (!q || !right || !wrong.length || seen.has(q)) { bad.push(i + 1); return; }
        seen.add(q);
        out.push({q: q.slice(0, 300), a: [right, ...wrong].map(s => s.slice(0, 120)), topic: str(x.thema || x.topic).slice(0, 40), e: str(x.erklaerung || x.e).slice(0, 300)});
      });
      return {out, bad};
    }
    function openQDialog() {
      const pref = Object.assign({n: 30, subjects: '', topic: ''}, store.get('ww-qgen'));
      let d = document.getElementById('qdlg');
      if (!d) { d = document.createElement('div'); d.id = 'qdlg'; d.className = 'dlg'; document.body.appendChild(d); }
      d.hidden = false;
      d.innerHTML = `<div class="dlgbox"><div class="row"><h2 style="margin:0">Fragen mit Claude erstellen</h2><button id="qx" style="margin-left:auto">Schließen</button></div>
        <p class="mut"><b>1.</b> Anzahl, Fächer und Thema einstellen. <b>2.</b> Prompt kopieren und bei Claude einfügen. <b>3.</b> Claudes Antwort komplett kopieren und unten einfügen.</p>
        <label class="sl">Anzahl Fragen<output id="qn-o">${pref.n}</output><input type="range" id="qn" min="10" max="60" step="1" value="${pref.n}"></label>
        <label style="display:grid;gap:4px;font-weight:700">Fächer (eins oder mehrere, leer = fächerübergreifend)<input type="text" id="qf" placeholder="z. B. Physik oder Biologie, Chemie" value="${esc(pref.subjects)}"></label>
        <label style="display:grid;gap:4px;font-weight:700">Thema (optional, sonst gemischt)<input type="text" id="qt" placeholder="z. B. Ohmsches Gesetz oder Photosynthese" value="${esc(pref.topic)}"></label>
        <p class="mut" style="margin:0">Klassenstufe ${game.settings.grade} (einstellbar bei den Regeln)</p>
        <textarea id="qp" readonly rows="7"></textarea>
        <div class="row"><button class="main" id="qc">Prompt kopieren</button><a class="btnlink" href="https://claude.ai/new" target="_blank" rel="noopener">Claude öffnen</a><span class="mut" id="qcs"></span></div>
        <label style="display:grid;gap:4px;font-weight:700">Antwort von Claude hier einfügen<textarea id="qin" rows="8" placeholder='[ {"thema": "…", "frage": "…", "richtig": "…", "falsch": ["…","…","…"], "erklaerung": "…"} ]'></textarea></label>
        <label style="display:grid;gap:4px;font-weight:700">Auch in der Bibliothek speichern als (optional)<input type="text" id="qsave" maxlength="60" placeholder="z. B. 8b Optik oder 9a Bio/Chemie"></label>
        <div class="row"><button class="go" id="qok">Fragen übernehmen</button><span id="qmsg" style="font-weight:700"></span></div></div>`;
      const upd = () => { const n = +$('#qn').value, subjects = $('#qf').value.trim(), topic = $('#qt').value.trim(); $('#qn-o').textContent = n; $('#qp').value = promptText(n, subjects, topic); store.set('ww-qgen', {n, subjects, topic}); };
      upd();
      $('#qn').oninput = upd; $('#qf').oninput = upd; $('#qt').oninput = upd;
      $('#qx').onclick = () => { d.hidden = true; };
      $('#qc').onclick = async () => { const t = $('#qp').value; try { await navigator.clipboard.writeText(t); $('#qcs').textContent = 'Kopiert!'; } catch (e) { $('#qp').select(); document.execCommand('copy'); $('#qcs').textContent = 'Kopiert (oder mit Strg+C kopieren).'; } };
      $('#qok').onclick = () => {
        const m = $('#qmsg');
        try {
          const {out, bad} = parseQuestions($('#qin').value);
          if (out.length < 3) throw new Error('Es wurden nur ' + out.length + ' brauchbare Fragen gefunden.');
          game.setCustom(out);
          const sname = $('#qsave').value.trim();
          if (sname) libSaveCurrent(sname, true);
          update();
          m.style.color = 'var(--green)';
          m.textContent = out.length + ' Fragen übernommen' + (sname ? ' und als „' + sname + '“ in der Bibliothek gespeichert.' : '.') + (bad.length ? ' Übersprungen (unvollständig oder doppelt): Nr. ' + bad.join(', ') + '.' : '');
          setTimeout(() => { d.hidden = true; }, bad.length ? 4000 : 1500);
        } catch (e) { m.style.color = 'var(--red)'; m.textContent = e.message; }
      };
    }

    // ---------- Rätsel-Bibliothek ----------
    // Gespeicherte Rätsel (Fragen + Regeln) liegen im Browser des TFT-Computers (localStorage)
    // und lassen sich als Datei exportieren, um sie auf einen anderen Computer mitzunehmen.
    const LIB = 'ww-lib';
    const libAll = () => { const l = store.get(LIB); return Array.isArray(l) ? l : []; };
    const libPut = list => store.set(LIB, list);
    // Mitgelieferte Kataloge (js/catalogs.js) bei jeder neuen Katalog-Version in die Bibliothek legen,
    // damit die Bibliothek auch auf einem neuen Computer oder nach einem Update nicht leer ist.
    // Gelöschte Kataloge kommen erst mit der nächsten Katalog-Version wieder.
    (function libSeed() {
      const cats = window.LIB_CATALOGS, ver = window.LIB_CATALOGS_VERSION || 0;
      if (!Array.isArray(cats) || (store.get('ww-lib-seed') || 0) >= ver) return;
      const list = libAll();
      cats.forEach(c => {
        const entry = {id: c.id, name: c.name, saved: new Date().toISOString(), settings: null, builtin: true, questions: c.questions.map(q => ({q: q.q, a: q.a.slice(), topic: q.topic, e: q.e}))};
        const i = list.findIndex(x => x.id === c.id || x.name.toLowerCase() === c.name.toLowerCase());
        if (i >= 0) list[i] = entry; else list.push(entry);
      });
      libPut(list);
      store.set('ww-lib-seed', ver);
    })();
    const fmtDate = iso => { try { return new Date(iso).toLocaleDateString('de-DE', {day: '2-digit', month: '2-digit', year: 'numeric'}); } catch (e) { return ''; } };
    const plainQ = list => list.map(q => ({q: q.q, a: q.a, topic: q.topic, e: q.e}));
    function cleanEntry(x) {
      if (!x || typeof x !== 'object') return null;
      const name = String(x.name || '').trim().slice(0, 60);
      if (!name) return null;
      let qs = null;
      if (Array.isArray(x.questions)) {
        qs = x.questions.filter(q => q && typeof q.q === 'string' && Array.isArray(q.a) && q.a.length >= 2)
          .map(q => ({q: q.q.slice(0, 300), a: q.a.map(s => String(s).slice(0, 120)).slice(0, 4), topic: String(q.topic || '').slice(0, 40), e: String(q.e || '').slice(0, 300)}));
        if (!qs.length) qs = null;
      }
      return {id: String(x.id || WNet.randomId(8)), name, builtin: x.builtin === true || undefined, saved: x.saved || new Date().toISOString(), settings: x.settings && typeof x.settings === 'object' ? x.settings : null, questions: qs};
    }
    function libSaveCurrent(name, withQuestions) {
      const list = libAll();
      const entry = {id: WNet.randomId(8), name: String(name).trim().slice(0, 60), saved: new Date().toISOString(),
        settings: JSON.parse(JSON.stringify(game.settings)),
        questions: withQuestions && game.custom.length ? plainQ(game.custom) : null};
      const i = list.findIndex(x => x.name.toLowerCase() === entry.name.toLowerCase());
      if (i >= 0) list[i] = entry; else list.unshift(entry);
      libPut(list);
      return i >= 0;
    }
    let libActiveId = null;   // zuletzt mit „Spielen“ geladenes Rätsel
    function libLoad(entry) {
      if (game.phase !== 'lobby') return false;
      libActiveId = entry.questions && entry.questions.length ? entry.id : null;
      if (entry.settings) game.setSettings(entry.settings);
      if (entry.questions && entry.questions.length) game.setCustom(entry.questions);
      else game.useCustom = false;
      update();
      return true;
    }
    function libDesc(x) {
      const s = x.settings || {};
      const q = x.questions && x.questions.length ? `${x.questions.length} ${x.builtin ? 'mitgelieferte Fragen' : 'eigene Fragen'}` : 'Mitgelieferte Fragen';
      const tl = x.builtin && x.questions ? [...new Set(x.questions.map(e => e.topic).filter(Boolean))] : [];
      const topics = tl.slice(0, 5).join(', ') + (tl.length > 5 ? ' …' : '');
      if (!x.settings) return `${q}${topics ? ' (' + topics + ')' : ''} · Regeln bleiben wie eingestellt`;
      return `${q} · Klasse ${s.grade ?? '?'} · ${s.maxMoves ?? '?'} Züge · Sichtung alle ${s.revealEvery ?? '?'} · gespeichert ${fmtDate(x.saved)}`;
    }
    const TRASH = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>';
    function libQRows(x) {
      return x.questions.map((q, i) => `<li class="libq"><span class="nr">${i + 1}.</span><div><b>${esc(q.q)}</b><br><span class="mut">Richtig: ${esc(q.a[0])}${q.topic ? ' · ' + esc(q.topic) : ''}</span></div>
        <button class="trash" data-qdel="${i}" title="Frage löschen" aria-label="Frage ${i + 1} löschen">${TRASH}</button></li>`).join('');
    }
    function openLibDialog(note) {
      render();
      let d = document.getElementById('ldlg');
      if (!d) { d = document.createElement('div'); d.id = 'ldlg'; d.className = 'dlg'; document.body.appendChild(d); }
      d.hidden = false;
      const list = libAll();
      const hasQ = game.useCustom && game.custom.length > 0;
      const pref = store.get('ww-qgen') || {};
      const defName = (hasQ && (pref.topic || pref.subjects) ? (pref.topic || pref.subjects) : (hasQ ? 'Eigene Fragen' : 'Standard')) + ' · Kl. ' + game.settings.grade;
      d.innerHTML = `<div class="dlgbox"><div class="row"><h2 style="margin:0">Rätsel-Bibliothek</h2><button id="lx" style="margin-left:auto">Schließen</button></div>
        <div class="card" style="display:grid;gap:8px"><h3>Aktuelles Rätsel speichern</h3>
          <p class="mut" style="margin:0">Gespeichert werden ${hasQ ? `die <b>${game.custom.length} eigenen Fragen</b>` : 'die mitgelieferten Fragen'} und alle Regeln (Klassenstufe, Züge, Tickets, Joker).</p>
          <div class="row"><input type="text" id="lname" maxlength="60" placeholder="Name, z. B. 8b Optik" value="${esc(defName)}" style="flex:1 1 260px"><button class="go" id="lsave">Speichern</button></div>
          <span id="lmsg" style="font-weight:700">${note ? esc(note) : ''}</span></div>
        <h3>Gespeicherte Rätsel (${list.length})</h3>
        <div class="lib">${list.map(x => `<div class="libitem"><div><b>${esc(x.name)}</b><br><span class="mut">${esc(libDesc(x))}</span></div>
          <div class="row" style="margin-left:auto;flex-wrap:nowrap">${x.questions && x.questions.length ? `<button data-lshow="${esc(x.id)}">Fragen ansehen</button>` : ''}<button class="main" data-lplay="${esc(x.id)}" ${game.phase === 'lobby' ? '' : 'disabled'}>Spielen</button><button class="warn" data-ldel="${esc(x.id)}">Löschen</button></div>
          <div class="libqs" data-lqs="${esc(x.id)}" hidden></div></div>`).join('') || '<p class="mut">Noch nichts gespeichert. Erstelle Fragen mit Claude, stell die Regeln ein und speichere oben.</p>'}</div>
        <div class="card" style="display:grid;gap:8px"><h3>Auf einen anderen Computer mitnehmen</h3>
          <p class="mut" style="margin:0">Die Bibliothek liegt nur in diesem Browser auf diesem Computer. Mit „Exportieren“ lädst du alle Rätsel als Datei herunter, mit „Importieren“ holst du sie woanders wieder herein.</p>
          <div class="row"><button id="lexp" ${list.length ? '' : 'disabled'}>Exportieren</button><button id="limp">Importieren</button><input type="file" id="lfile" accept=".json,application/json" hidden></div></div></div>`;
      $('#lx').onclick = () => { d.hidden = true; render(); };
      $('#lsave').onclick = () => {
        const name = $('#lname').value.trim();
        const m = $('#lmsg');
        if (!name) { m.style.color = 'var(--red)'; m.textContent = 'Bitte einen Namen eingeben.'; return; }
        const replaced = libSaveCurrent(name, true);
        openLibDialog(replaced ? `„${name}“ wurde überschrieben.` : `„${name}“ ist gespeichert.`);
      };
      d.querySelectorAll('[data-lplay]').forEach(b => { b.onclick = () => {
        const x = libAll().find(e => e.id === b.dataset.lplay);
        if (x && libLoad(x)) d.hidden = true;
      }; });
      // Fragen eines Rätsels aufklappen und einzeln per Papierkorb löschen
      d.querySelectorAll('[data-lshow]').forEach(b => { b.onclick = () => {
        const id = b.dataset.lshow, box = d.querySelector(`[data-lqs="${CSS.escape(id)}"]`);
        if (!box.hidden) { box.hidden = true; b.textContent = 'Fragen ansehen'; return; }
        let undo = null;
        const draw = msg => {
          const x = libAll().find(e => e.id === id);
          if (!x) { box.hidden = true; return; }
          const item = b.closest('.libitem');
          item.querySelector('.mut').textContent = libDesc(x);
          const qs = x.questions || [];
          box.innerHTML = (msg ? `<div class="row libundo"><span>${esc(msg)}</span>${undo ? '<button id="lqundo">Rückgängig</button>' : ''}</div>` : '')
            + (qs.length ? `<ol class="libql">${libQRows(x)}</ol>` : '<p class="mut">Keine eigenen Fragen mehr. Beim Spielen werden die mitgelieferten Fragen genommen.</p>');
          box.querySelectorAll('[data-qdel]').forEach(t => { t.onclick = () => {
            const list = libAll(), e = list.find(y => y.id === id); if (!e || !e.questions) return;
            const i = +t.dataset.qdel, [gone] = e.questions.splice(i, 1);
            undo = {i, q: gone};
            if (!e.questions.length) e.questions = null;
            libPut(list); syncActive(e);
            draw('Frage gelöscht: „' + (gone.q.length > 60 ? gone.q.slice(0, 57) + '…' : gone.q) + '“');
          }; });
          const u = box.querySelector('#lqundo');
          if (u) u.onclick = () => {
            const list = libAll(), e = list.find(y => y.id === id); if (!e || !undo) return;
            e.questions = e.questions || [];
            e.questions.splice(Math.min(undo.i, e.questions.length), 0, undo.q);
            undo = null; libPut(list); syncActive(e); draw('Frage wiederhergestellt.');
          };
        };
        // Ist dieses Rätsel gerade geladen, gilt die Änderung auch sofort fürs aktuelle Spiel
        const syncActive = e => {
          if (libActiveId !== e.id || game.phase !== 'lobby') return;
          if (e.questions && e.questions.length) game.setCustom(e.questions); else { game.custom = []; game.useCustom = false; }
          update();
        };
        box.hidden = false; b.textContent = 'Fragen zuklappen'; draw();
      }; });
      d.querySelectorAll('[data-ldel]').forEach(b => { let armed = 0; b.onclick = () => {
        if (Date.now() - armed > 3000) { armed = Date.now(); b.textContent = 'Wirklich?'; return; }
        libPut(libAll().filter(e => e.id !== b.dataset.ldel)); openLibDialog();
      }; });
      $('#lexp').onclick = () => {
        const blob = new Blob([JSON.stringify({app: 'wo-ist-wichtrup', typ: 'raetsel-bibliothek', version: 1, raetsel: libAll()}, null, 1)], {type: 'application/json'});
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
        a.download = 'Wo-ist-Wichtrup-Raetsel-' + new Date().toISOString().slice(0, 10) + '.json';
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      };
      $('#limp').onclick = () => $('#lfile').click();
      $('#lfile').onchange = async ev => {
        const f = ev.target.files && ev.target.files[0]; if (!f) return;
        let added = 0, replaced = 0;
        try {
          const data = JSON.parse(await f.text());
          const arr = Array.isArray(data) ? data : Array.isArray(data.raetsel) ? data.raetsel : [];
          const list = libAll();
          arr.map(cleanEntry).filter(Boolean).forEach(x => {
            const i = list.findIndex(e => e.name.toLowerCase() === x.name.toLowerCase());
            if (i >= 0) { list[i] = x; replaced++; } else { list.push(x); added++; }
          });
          if (!added && !replaced) throw new Error('leer');
          libPut(list);
          openLibDialog(`${added} Rätsel importiert` + (replaced ? `, ${replaced} überschrieben.` : '.'));
        } catch (e) { const m = $('#lmsg'); m.style.color = 'var(--red)'; m.textContent = 'Die Datei enthält keine Rätsel aus „Wo ist Wichtrup“.'; }
      };
      const m = $('#lmsg'); if (note) m.style.color = 'var(--green)';
    }

    // ---------- Musik ----------
    let musicOn = store.get('ww-music') !== false;
    const mBtn = document.createElement('button'); mBtn.id = 'mus'; mBtn.className = 'musbtn'; document.body.appendChild(mBtn);
    function musicSync() {
      const want = musicOn && game.phase !== 'end';
      if (want && !WMusic.playing && musicArmed) WMusic.play();
      if (!want && WMusic.playing) WMusic.stop();
      WMusic.setTense(game.phase === 'hunt' && game.deadline - Date.now() < 10000);
      mBtn.textContent = musicOn ? '♪ Musik aus' : '♪ Musik an';
      mBtn.classList.toggle('off', !musicOn);
    }
    // Browser spielen Ton erst nach dem ersten Klick ab
    let musicArmed = false;
    document.addEventListener('pointerdown', () => { if (!musicArmed) { musicArmed = true; setTimeout(musicSync, 0); } }, true);
    mBtn.onclick = () => { musicArmed = true; musicOn = !musicOn; store.set('ww-music', musicOn); musicSync(); };

    function render() {
      const v = game.viewForHost();
      if (lastSeenKey !== (game.lastSeen ? game.lastSeen.move : -1)) {
        lastSeenKey = game.lastSeen ? game.lastSeen.move : -1;
        if (game.phase !== 'lobby' && game.phase !== 'end') { flash = {text: 'Wichtrup gesichtet!', sub: 'Feld ' + game.lastSeen.pos + (game.lastSeen.move ? ' nach Zug ' + game.lastSeen.move : ' zum Start'), until: Date.now() + 6000}; }
      }
      const status = net.status === 'online' ? '' : `<span class="conn">Verbindung: ${esc(net.status)}</span>`;
      const joinUrl = baseUrl() + '?join=' + code + (LOCAL ? '&local=1' : '');
      const wUrl = baseUrl() + '?join=' + code + '&role=wichtrup&pin=' + pin + (LOCAL ? '&local=1' : '');
      let side = '';
      if (game.phase === 'lobby') {
        side = `<div class="card"><h3>Beitreten</h3><div class="row" style="margin-top:8px;align-items:flex-start"><div class="qr">${qrSvg(joinUrl)}</div><div><p class="mut">Spielcode</p><div class="code">${esc(code)}</div>${status}</div></div></div>
          <div class="card"><h3>Teams (${game.teams.length}/12)</h3><div class="teams" style="margin-top:8px">${game.teams.map(t => `<div class="team ${t.connected ? '' : 'off'}"><i style="background:${t.color}"></i>${esc(t.name)}<button class="st" data-kick="${esc(t.id)}" style="min-height:32px;padding:2px 8px">entfernen</button></div>`).join('') || '<p class="mut">Noch niemand da.</p>'}</div></div>
          <div class="card"><h3>Wichtrup</h3><p class="mut" style="margin:4px 0 8px">${game.w && game.w.connected ? 'Wichtrup-iPad ist verbunden.' : '<b style="color:var(--red)">Noch nicht verbunden.</b> Wichtrup-QR mit deinem iPad scannen (nicht den Klassen-QR) oder auf dem iPad „Ich bin Wichtrup“ wählen und die PIN eingeben.'}</p>
          <button id="wqr">${showWQr ? 'QR verbergen' : 'Wichtrup-QR zeigen'}</button>${showWQr ? `<div class="qr" style="margin-top:8px">${qrSvg(wUrl)}</div><p style="font-weight:800;font-size:22px;margin:6px 0 0">PIN ${esc(pin)}</p>` : ''}</div>
          <div class="card"><h3>Fragen</h3><p class="mut" style="margin:4px 0 8px">${game.useCustom && game.custom.length ? `<b>${game.custom.length} eigene Fragen</b> sind aktiv.` : `Mitgelieferte Fragen für Klasse ${game.settings.grade} sind aktiv.`} Jedes Team bekommt die Fragen in einer eigenen zufälligen Reihenfolge, in einer Runde hat nie ein Team dieselbe Frage wie ein anderes.</p><div class="row"><button class="main" id="qopen">Fragen mit Claude erstellen</button><button id="lopen">Bibliothek (${libAll().length})</button>${game.custom.length ? `<button id="qtoggle">${game.useCustom ? 'Mitgelieferte Fragen nehmen' : 'Eigene Fragen nehmen'}</button>` : ''}</div></div>
          ${settingsHtml()}
          <button class="go" id="start" ${game.teams.length && game.w && game.w.connected ? '' : 'disabled'}>Spiel starten</button>${game.w && game.w.connected ? '' : '<p class="mut">Zum Starten muss das Wichtrup-iPad verbunden sein.</p>'}`;
      } else {
        const nextReveal = Math.ceil((game.move + 1) / game.settings.revealEvery) * game.settings.revealEvery;
        const head = game.phase === 'hunt' ? `<div class="phase"><div class="row"><div><h3>Runde ${game.round}: Fänger sind dran</h3><p style="margin:4px 0 0">Frage beantworten und ziehen</p></div><div class="big" id="cd" style="margin-left:auto">${secsLeft(Object.assign({}, v, {now: Date.now()}))}</div></div></div>`
          : game.phase === 'wichtrup' ? `<div class="phase"><h3>Wichtrup ist am Zug${game.w && game.w.doppelNext ? ' (Doppelzug!)' : ''}</h3><p style="margin:4px 0 0">Er wählt geheim sein nächstes Feld ${game.w && game.w.connected ? '' : '(Wichtrup-iPad nicht verbunden!)'}</p></div>`
            : `<div class="win"><h2>${game.winner === 'faenger' ? 'Die Fänger gewinnen!' : 'Wichtrup gewinnt!'}</h2><p style="margin:6px 0 0;font-weight:700">${esc(game.winText)}</p></div>`;
        const teams = `<div class="card"><h3>Teams</h3><div class="teams" style="margin-top:8px">${game.teams.map(t => {
          const st = game.phase === 'hunt' ? (t.answer === null ? 'überlegt …' : t.correct === false ? 'falsch' : t.moved ? 'gezogen' : 'richtig, zieht …') : 'Feld ' + t.pos;
          return `<div class="team ${t.connected ? '' : 'off'}"><i style="background:${t.color}"></i>${esc(t.name)}<span class="st">${esc(st)} · B${t.tickets.bus} U${t.tickets.ubahn} S${t.tickets.boot}</span></div>`;
        }).join('')}</div></div>`;
        const log = `<div class="card"><h3>Wichtrups Züge (${game.move}/${game.settings.maxMoves})</h3><div class="log" style="margin-top:8px">${game.log.map(l => chip(l.type, l.reveal ? 'seen' : '')).join('')}${game.phase !== 'end' ? `<span class="chip next">nächste Sichtung nach Zug ${nextReveal}</span>` : ''}</div>
          <p class="mut" style="margin-top:6px">${game.lastSeen ? 'Zuletzt gesehen: Feld ' + game.lastSeen.pos + (game.lastSeen.move ? ' nach Zug ' + game.lastSeen.move : ' (Start)') : ''}${game.log.some(l => l.tarn) ? ' · Wichtrup hat sich getarnt!' : ''}</p></div>`;
        const res = game.results.length && game.phase !== 'hunt' ? `<div class="card"><h3>Fragen der letzten Runde</h3><div class="res" style="margin-top:8px">${game.results.map(r => `<div style="border-color:${r.color}"><b>${esc(r.team)}:</b> ${esc(r.text)}<br>${r.answer === null ? '<span class="no">keine Antwort</span>' : r.ok ? '<span class="ok">richtig</span>' : `<span class="no">falsch</span> (${esc(r.answers[r.answer])})`} · Lösung: ${esc(r.answers[r.correct])}${r.expl ? `<br><span class="mut">${esc(r.expl)}</span>` : ''}</div>`).join('')}</div></div>` : '';
        const ctl = `<div class="row">${game.phase === 'hunt' ? '<button id="endHunt">Runde jetzt beenden</button>' : ''}<button class="warn" id="reset">Neues Spiel</button>${status}</div>`;
        side = head + teams + log + res + ctl;
      }
      app.innerHTML = banner(game.phase === 'lobby' ? '<b>Spielcode ' + esc(code) + '</b>Scannt den QR-Code' : `<b>Zug ${game.move} von ${game.settings.maxMoves}</b>Runde ${game.round}`) +
        `<div class="tft"><div class="mapbox" id="mapbox"></div><div class="side">${side}</div></div>` +
        (flash && flash.until > Date.now() ? `<div class="flash">${esc(flash.text)}<small>${esc(flash.sub)}</small></div>` : '');
      drawMap();
      bind();
      musicSync();
    }
    function drawMap() {
      const box = $('#mapbox');
      if (!mapApi || !document.body.contains(mapApi.svg)) {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'map');
        mapApi = WMap.create(svg, B); mapApi.svg = svg;
      }
      box.appendChild(mapApi.svg);
      const teams = game.phase === 'lobby' ? [] : game.teams;
      let w = null;
      if (game.phase === 'end' && game.w) { w = {pos: game.w.pos, label: 'Wichtrup'}; mapApi.path(game.w.history); }
      else { mapApi.path(null); if (game.lastSeen && game.phase !== 'lobby') w = {pos: game.lastSeen.pos, ghost: true, label: game.lastSeen.move ? 'Zug ' + game.lastSeen.move : 'Start'}; }
      mapApi.figures(teams, w);
      if (game.phase === 'lobby') mapApi.targets([game.startField()], null, 'var(--green)'); else mapApi.targets([], null);
    }
    function bind() {
      const on = (id, fn) => { const e = $('#' + id); if (e) e.onclick = fn; };
      on('start', () => { if (game.start()) update(); });
      on('wqr', () => { showWQr = !showWQr; render(); });
      on('qopen', () => openQDialog());
      on('lopen', () => openLibDialog());
      on('qtoggle', () => { game.useCustom = !game.useCustom; update(); });
      on('endHunt', () => { game.endHunt(); update(); });
      let armed = 0;
      on('reset', ev => { if (Date.now() - armed > 3000) { armed = Date.now(); ev.target.textContent = 'Wirklich neu starten?'; return; } store.del('ww-host'); location.reload(); });
      document.querySelectorAll('[data-kick]').forEach(b => { b.onclick = () => { game.removeTeam(b.dataset.kick); net.send(b.dataset.kick, {t: 'error', msg: 'Ihr wurdet aus dem Spiel entfernt.'}); update(); }; });
      if (game.phase === 'lobby') bindSettings();
    }
    function tickRender() {
      musicSync();
      const cd = $('#cd');
      if (cd) cd.textContent = Math.max(0, Math.ceil((game.deadline - Date.now()) / 1000));
      if (flash && flash.until < Date.now()) { flash = null; const f = document.querySelector('.flash'); if (f) f.remove(); }
      if (game.phase === 'hunt') {
        // Status der Teams live aktualisieren, ohne die Seite neu aufzubauen, nur wenn sich etwas geändert hat
        const key = game.teams.map(t => [t.answer, t.moved, t.pos, t.connected].join()).join('|');
        if (key !== tickRender.key) { tickRender.key = key; render(); }
      }
    }
    save();
    render();
    sendAll();
  }

  // ---------------- iPads (Team und Wichtrup) ----------------
  function padView(code, role) {
    const pin = params.get('pin') || '';
    const key = 'ww-' + role + '-' + code;
    let me = padStore.get(key) || {};
    if (!me.cid) { me.cid = WNet.randomId(10); padStore.set(key, me); }
    let view = null, error = '', mapApi = null, conn = 'connecting', pending = null, lastKey = '';

    const net = WNet.client(code, LOCAL, me.cid, {
      open: () => { if (role === 'wichtrup') net.send({t: 'hello', cid: me.cid, role, pin}); else if (me.name) net.send({t: 'hello', cid: me.cid, role, name: me.name}); render(); },
      message: m => {
        if (!m) return;
        if (m.t === 'error') { error = m.msg; render(); return; }
        if (m.t === 'view') { view = m.v; clockOffset = m.v.now - Date.now(); error = ''; render(); }
      },
      status: s => { conn = s; const c = $('#conn'); if (c) c.textContent = connText(); }
    });
    setInterval(() => {
      const t = $('#timer'); if (t && view) { const s = secsLeft(view); t.textContent = s + ' s'; const b = $('#tbar'); if (b) b.style.width = (s / 60 * 100) + '%'; }
      if (role === 'team' && !me.name) return;
      if (conn === 'online' && !view) net.send({t: 'hello', cid: me.cid, role, name: me.name, pin});
    }, 1000);

    function connText() {
      return {
        nosignal: 'Der Verbindungsserver ist nicht erreichbar. Prüft, ob das iPad Internet hat. Ein neuer Versuch läuft automatisch.',
        nohost: 'Zu diesem Spielcode läuft gerade kein Spiel. Vergleicht den Code mit dem am TFT und scannt den QR-Code neu.',
        blocked: 'Das Spiel ist da, aber dieses Netz lässt die Verbindung vermutlich nicht zu. Tipp für die Lehrkraft: TFT und iPads mit einem Handy-Hotspot verbinden. Ein neuer Versuch läuft automatisch.',
        reconnecting: 'Verbindung unterbrochen. Ein neuer Versuch läuft automatisch.'
      }[conn] || '';
    }

    function nameScreen() {
      app.innerHTML = banner('<b>Mitspielen</b>Spielcode ' + esc(code)) + `<div class="pad"><div class="card"><h2>Wie heißt euer Team?</h2><p class="mut">Ihr seid Fänger. Die Farbe eurer Figur bekommt ihr automatisch.</p><div class="row" style="margin-top:10px"><input type="text" id="nm" maxlength="24" placeholder="Teamname"><button class="go" id="ok">Los</button></div></div>
        <div class="card"><h3>Lehrkraft?</h3><p class="mut">Wichtrup meldet sich nicht als Team an, sondern mit der PIN, die am TFT unter „Wichtrup“ steht.</p><div class="row" style="margin-top:10px"><input type="text" id="wpin" inputmode="numeric" maxlength="6" placeholder="PIN" style="max-width:140px"><button id="wgo">Ich bin Wichtrup</button></div></div></div>`;
      const go = () => { const n = $('#nm').value.trim(); if (!n) return; me.name = n; padStore.set(key, me); net.send({t: 'hello', cid: me.cid, role, name: n}); render(); };
      $('#ok').onclick = go; $('#nm').onkeydown = e => { if (e.key === 'Enter') go(); };
      const wgo = () => { const p = $('#wpin').value.trim(); if (!p) return; location.search = '?join=' + encodeURIComponent(code) + '&role=wichtrup&pin=' + encodeURIComponent(p) + (LOCAL ? '&local=1' : ''); };
      $('#wgo').onclick = wgo; $('#wpin').onkeydown = e => { if (e.key === 'Enter') wgo(); };
    }

    function ensureMap() {
      if (!mapApi) { const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'map'); mapApi = WMap.create(svg, B); mapApi.svg = svg; }
      const box = $('#padmap'); if (box) box.appendChild(mapApi.svg);
    }
    function chooser(to, types, send) {
      const sh = $('#sheet');
      if (types.length === 1) { send(types[0], to); return; }
      sh.hidden = false;
      sh.innerHTML = `<h3>Wie wollt ihr zu Feld ${to}?</h3><div class="row">${types.map(t => `<button data-t="${t}" class="${t === 'taxi' ? '' : 'main'}">${ICON[t]}</button>`).join('')}<button id="cx">Abbrechen</button></div>`;
      sh.querySelectorAll('[data-t]').forEach(b => { b.onclick = () => { sh.hidden = true; send(b.dataset.t, to); }; });
      $('#cx').onclick = () => { sh.hidden = true; };
    }
    function targetsFrom(reach) {
      const by = new Map();
      Object.keys(reach || {}).forEach(t => reach[t].forEach(id => { if (!by.has(id)) by.set(id, []); by.get(id).push(t); }));
      return by;
    }

    function render() {
      if (role === 'team' && !me.name) { nameScreen(); return; }
      if (!view) {
        app.innerHTML = banner('<b>Spielcode ' + esc(code) + '</b>') + `<div class="pad"><div class="status">${error ? esc(error) : 'Verbinde mit dem Spiel …'}</div><p class="mut" id="conn">${connText()}</p></div>`;
        return;
      }
      const v = view;
      // Neu zeichnen nur bei Änderungen (Timer läuft separat)
      const k = JSON.stringify([v.phase, v.round, v.move, v.answer, v.correct, v.canMove, v.canDoppel, v.me && v.me.pos, v.w && v.w.pos, v.w && v.w.doppelNext, v.teams.map(t => t.pos + (t.connected ? '' : 'x')).join(), v.lastSeen && v.lastSeen.move, error, (v.settings && JSON.stringify(v.settings))]);
      if (k === lastKey) return; lastKey = k;
      if (role === 'wichtrup') renderW(v); else renderTeam(v);
    }

    function header(v, title) {
      return banner(`<b>${title}</b>${v.phase === 'lobby' ? 'Warten auf Start' : 'Zug ' + v.move + ' von ' + v.maxMoves}`);
    }
    function figuresFor(v, showW) {
      mapApi.figures(v.phase === 'lobby' ? [] : v.teams, showW);
    }

    function renderTeam(v) {
      const m = v.me;
      if (!m) { app.innerHTML = banner('') + `<div class="pad"><div class="status">${esc(error || 'Ihr seid (noch) nicht im Spiel.')}</div></div>`; return; }
      let top = '';
      const tickets = `<div class="tickets">${chip('taxi')} ${chip('bus')} ×${m.tickets.bus ?? '–'} ${chip('ubahn')} ×${m.tickets.ubahn ?? '–'} ${chip('boot')} ×${m.tickets.boot ?? '–'} <span class="chip next">Doppelzug ×${m.tickets.doppel ?? '–'}</span></div>`;
      if (v.phase === 'lobby') top = `<div class="status">Ihr seid dabei als Team ${esc(m.colorName)}. Gleich geht es los!</div>`;
      else if (v.phase === 'hunt' && v.q) {
        const s = secsLeft(v);
        if (v.answer === null) {
          top = `<div class="qcard"><div class="row"><span class="mut" style="color:#bbb">${esc(v.q.topic)}</span><span class="timer" id="timer" style="margin-left:auto">${s} s</span></div><div class="bar2"><i id="tbar" style="width:${s / 60 * 100}%"></i></div><div class="qt">${esc(v.q.text)}</div><div class="answers">${v.q.answers.map((a, i) => `<button data-a="${i}">${esc(a)}</button>`).join('')}</div></div>`;
        } else if (v.correct === false) {
          top = `<div class="qcard"><div class="qt">${esc(v.q.text)}</div><div class="answers">${v.q.answers.map((a, i) => `<button disabled class="${i === v.right ? 'right' : i === v.answer ? 'wrong' : ''}">${esc(a)}</button>`).join('')}</div><div>Leider falsch, diese Runde zieht ihr nicht.${v.expl ? ' ' + esc(v.expl) : ''}</div></div>`;
        } else if (v.canMove) {
          top = `<div class="qcard"><div class="row"><div class="qt">Richtig! Tippt auf ein markiertes Feld.</div><span class="timer" id="timer" style="margin-left:auto">${s} s</span></div><div class="bar2"><i id="tbar" style="width:${s / 60 * 100}%"></i></div>${tickets}<div class="row"><button id="skip">Diesmal nicht ziehen</button></div></div>`;
        } else if (v.canDoppel) {
          top = `<div class="qcard"><div class="qt">Gezogen! Wollt ihr euren Doppelzug einsetzen?</div><div class="row"><button class="main" id="dop">Doppelzug einsetzen</button><span class="timer" id="timer">${s} s</span></div></div>`;
        } else top = `<div class="status">Fertig für diese Runde. Warten auf die anderen Teams …</div>`;
      } else if (v.phase === 'wichtrup') top = `<div class="status">${v.log && v.log.length && v.log[v.log.length - 1].doppel ? 'Wichtrup macht einen Doppelzug …' : 'Wichtrup ist am Zug und versteckt sich …'}</div>`;
      else if (v.phase === 'end') top = `<div class="win"><h2>${v.winner === 'faenger' ? 'Die Fänger gewinnen!' : 'Wichtrup gewinnt!'}</h2><p style="margin:6px 0 0;font-weight:700">${esc(v.winText)}</p></div>`;
      app.innerHTML = header(v, 'Team ' + esc(m.name)) + `<div class="pad">${top}<div id="padmap"></div><div class="row"><span class="mut">Zuletzt gesehen: ${v.lastSeen ? 'Feld ' + v.lastSeen.pos : '–'}</span><span class="mut" id="conn"></span></div></div>`;
      ensureMap();
      const w = v.phase === 'end' && v.path ? {pos: v.path[v.path.length - 1].pos, label: 'Wichtrup'} : v.lastSeen && v.phase !== 'lobby' ? {pos: v.lastSeen.pos, ghost: true, label: v.lastSeen.move ? 'Zug ' + v.lastSeen.move : 'Start'} : null;
      figuresFor(v, w);
      mapApi.path(v.phase === 'end' ? v.path : null);
      if (v.canMove && v.reach) {
        const by = targetsFrom(v.reach);
        mapApi.targets([...by.keys()], to => chooser(to, by.get(to), (type, id) => { net.send({t: 'move', type, to: id}); }), '#0bd16a');
      } else mapApi.targets(v.phase === 'hunt' || v.phase === 'wichtrup' ? [m.pos] : [], null, m.color);
      document.querySelectorAll('[data-a]').forEach(b => { b.onclick = () => { document.querySelectorAll('[data-a]').forEach(x => { x.disabled = true; }); net.send({t: 'answer', idx: +b.dataset.a}); }; });
      const sk = $('#skip'); if (sk) sk.onclick = () => net.send({t: 'skip'});
      const dp = $('#dop'); if (dp) dp.onclick = () => net.send({t: 'doppel'});
    }

    function renderW(v) {
      const w = v.w;
      if (!w) { app.innerHTML = banner('<b>Wichtrup</b>') + `<div class="pad"><div class="status">${esc(error || 'Verbunden. Warte auf den Spielstart …')}</div></div>`; return; }
      let top = '';
      const tickets = `<div class="tickets">${chip('taxi')} ${chip('bus')} ×${w.tickets.bus ?? '–'} ${chip('ubahn')} ×${w.tickets.ubahn ?? '–'} ${chip('boot')} ×${w.tickets.boot ?? '–'} <span class="chip next">Tarnung ×${w.tickets.tarnung ?? '–'}</span> <span class="chip next">Geheimfahrt ×${w.tickets.geheim ?? '–'}</span> <span class="chip next">Doppelzug ×${w.tickets.doppel ?? '–'}</span></div>`;
      if (v.phase === 'lobby') top = `<div class="status">Du bist Wichtrup. Warte auf den Spielstart am TFT.</div>`;
      else if (v.phase === 'hunt') top = `<div class="status">Die Fänger sind dran (<span id="timer">${secsLeft(v)} s</span>). Du stehst auf Feld ${w.pos}.</div>${tickets}`;
      else if (v.phase === 'wichtrup') {
        const tarnOk = w.tickets.tarnung > 0 && !w.tarnNext;
        top = `<div class="qcard"><div class="qt">${w.doppelNext ? 'Doppelzug: Zieh gleich noch einmal!' : 'Dein Zug! Tippe auf ein markiertes Feld.'}</div>${tickets}<p style="margin:0">Nächste Sichtung nach Zug ${v.nextReveal}.${w.tarnNext ? ' Deine Tarnung ist aktiv.' : ''}</p>${tarnOk ? '<label style="display:flex;gap:10px;align-items:center;font-weight:700"><input type="checkbox" id="tarn" style="width:24px;height:24px"> Tarnung einsetzen (nächste Sichtung zeigt dich nicht)</label>' : ''}${w.tickets.geheim > 0 ? '<label style="display:flex;gap:10px;align-items:center;font-weight:700"><input type="checkbox" id="geheim" style="width:24px;height:24px"> Geheimfahrt (die Fänger sehen nicht, womit du fährst)</label>' : ''}${!w.doppelNext && w.tickets.doppel > 0 ? '<label style="display:flex;gap:10px;align-items:center;font-weight:700"><input type="checkbox" id="wdop" style="width:24px;height:24px"> Doppelzug (danach sofort noch einmal ziehen)</label>' : ''}</div>`;
      } else top = `<div class="win"><h2>${v.winner === 'faenger' ? 'Erwischt!' : 'Du hast gewonnen!'}</h2><p style="margin:6px 0 0;font-weight:700">${esc(v.winText)}</p></div>`;
      app.innerHTML = header(v, 'Du bist Wichtrup') + `<div class="pad">${top}<div id="padmap"></div><p class="mut" id="conn"></p></div>`;
      ensureMap();
      figuresFor(v, {pos: w.pos, label: 'Du'});
      mapApi.path(v.phase === 'end' ? w.history : null);
      if (v.phase === 'wichtrup' && v.reach) {
        const by = targetsFrom(v.reach);
        mapApi.targets([...by.keys()], to => chooser(to, by.get(to), (type, id) => { const t = $('#tarn'), gh = $('#geheim'), dp = $('#wdop'); net.send({t: 'wmove', type, to: id, tarn: !!(t && t.checked), geheim: !!(gh && gh.checked), doppel: !!(dp && dp.checked)}); }), '#d61fd0');
      } else mapApi.targets([], null);
    }

    render();
  }

  // ---------------- Start ----------------
  if (params.get('host')) hostView();
  else if (params.get('join')) padView(params.get('join').toLowerCase().replace(/[^a-z0-9]/g, ''), params.get('role') === 'wichtrup' ? 'wichtrup' : 'team');
  else home();
})();
