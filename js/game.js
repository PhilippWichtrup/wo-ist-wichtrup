/* Wo ist Wichtrup – Spiellogik (läuft nur auf dem Host / TFT-Computer).
   Reine Logik ohne DOM, damit sie auch in Node getestet werden kann. */
(function (root) {
  'use strict';

  const TRANSPORT = ['taxi', 'bus', 'ubahn', 'boot'];
  const TNAME = {taxi: 'Taxi', bus: 'Bus', ubahn: 'U-Bahn', boot: 'Boot'};
  const COLORS = ['#e6261f', '#0a5cff', '#00a05a', '#7b3fe4', '#ff7a00', '#ff4fa3', '#00b5d8', '#7cc400', '#8b5a2b', '#00897b', '#c2185b', '#283593'];
  const CNAMES = ['Rot', 'Blau', 'Grün', 'Lila', 'Orange', 'Pink', 'Türkis', 'Hellgrün', 'Braun', 'Petrol', 'Magenta', 'Dunkelblau'];

  const DEFAULTS = {
    grade: 9, maxMoves: 20, revealEvery: 5, seconds: 60,
    bus: {f: 3, w: 4}, ubahn: {f: 2, w: 3}, boot: {f: 1, w: 2},
    tarnung: 1, geheim: 3, doppel: 1, wdoppel: 1
  };

  function shuffle(a, rnd) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  // Nachbarn je Verkehrsmittel aus den Kanten des Spielfelds
  function buildGraph(board) {
    const g = {};
    TRANSPORT.forEach(t => { g[t] = new Map(); });
    board.fields.forEach(f => TRANSPORT.forEach(t => g[t].set(f.id, new Set())));
    board.edges.forEach(e => { if (g[e.type]) { g[e.type].get(e.a).add(e.b); g[e.type].get(e.b).add(e.a); } });
    return g;
  }

  class Game {
    constructor(board, questions, opts = {}) {
      this.board = board;
      this.questions = questions;
      this.rnd = opts.random || Math.random;
      this.now = opts.now || (() => Date.now());
      this.graph = buildGraph(board);
      this.fieldIds = board.fields.map(f => f.id);
      this.settings = JSON.parse(JSON.stringify(DEFAULTS));
      this.teams = [];          // {id, name, color, colorName, pos, tickets, connected, q, answer, correct, moved, steps}
      this.w = null;            // Wichtrup: {pos, tickets, history:[{move,type,pos,hidden}], connected}
      this.phase = 'lobby';     // lobby | hunt | wichtrup | end
      this.move = 0;            // Anzahl Wichtrup-Züge
      this.round = 0;
      this.deadline = 0;
      this.lastSeen = null;     // {pos, move}
      this.reveals = [];        // [{pos, move}]
      this.results = [];        // Ergebnisse der letzten Fängerphase
      this.log = [];            // [{move, type}] sichtbar für alle
      this.winner = null;       // 'faenger' | 'wichtrup'
      this.winText = '';
      this.used = new Set();    // benutzte Fragen-IDs
      this.custom = [];         // eingefügte eigene Fragen (z. B. von Claude erzeugt)
      this.useCustom = false;   // true: nur eigene Fragen verwenden
      this.paused = false;
    }

    field(id) { return this.board.fields.find(f => f.id === id); }
    startField() { const f = this.board.fields.find(f => /^MSMG/.test(f.name)); return f ? f.id : this.fieldIds[0]; }
    wichtrupStarts() { return this.board.fields.filter(f => f.tags.startL).map(f => f.id); }

    setSettings(s) {
      if (this.phase !== 'lobby') return;
      const n = (v, lo, hi, d) => { v = Math.round(+v); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
      const c = this.settings;
      if ('grade' in s) c.grade = n(s.grade, 7, 13, c.grade);
      if ('maxMoves' in s) c.maxMoves = n(s.maxMoves, 6, 30, c.maxMoves);
      ['bus', 'ubahn', 'boot'].forEach(t => { if (s[t]) { if ('f' in s[t]) c[t].f = n(s[t].f, 0, 10, c[t].f); if ('w' in s[t]) c[t].w = n(s[t].w, 0, 10, c[t].w); } });
      if ('tarnung' in s) c.tarnung = n(s.tarnung, 0, 5, c.tarnung);
      if ('geheim' in s) c.geheim = n(s.geheim, 0, 5, c.geheim);
      if ('doppel' in s) c.doppel = n(s.doppel, 0, 5, c.doppel);
      if ('wdoppel' in s) c.wdoppel = n(s.wdoppel, 0, 5, c.wdoppel);
      if ('revealEvery' in s) c.revealEvery = n(s.revealEvery, 3, 10, c.revealEvery);
    }

    addTeam(id, name) {
      let t = this.teams.find(x => x.id === id);
      if (t) { t.connected = true; if (name) t.name = String(name).slice(0, 24); return t; }
      if (this.phase !== 'lobby') return null;
      if (this.teams.length >= 12) return null;
      const used = new Set(this.teams.map(x => x.color));
      const k = COLORS.findIndex(c => !used.has(c));
      t = {id, name: String(name || ('Team ' + CNAMES[k])).slice(0, 24), color: COLORS[k], colorName: CNAMES[k], pos: null,
        tickets: {}, connected: true, q: null, answer: null, correct: null, moved: false, steps: 0};
      this.teams.push(t);
      return t;
    }
    // Teams können jederzeit entfernt werden, auch während einer Partie.
    removeTeam(id) {
      const before = this.teams.length;
      this.teams = this.teams.filter(t => t.id !== id);
      if (this.teams.length === before || this.phase === 'lobby' || this.phase === 'end') return before !== this.teams.length;
      if (!this.teams.length) { this.finish(null, 'Alle Teams wurden entfernt.'); return true; }
      if (this.phase === 'hunt') this.checkHuntDone();
      return true;
    }
    setConnected(id, on) { const t = this.teams.find(x => x.id === id); if (t) t.connected = on; if (this.w && this.w.id === id) this.w.connected = on; }
    setWichtrup(id) { if (!this.w) this.w = {id, pos: null, tickets: {}, history: [], connected: true, tarnNext: false, doppelNext: false}; else { this.w.id = id; this.w.connected = true; } return this.w; }

    start() {
      if (this.phase !== 'lobby' || !this.teams.length) return false;
      const s = this.settings;
      if (!this.w) this.w = {id: null, pos: null, tickets: {}, history: [], connected: false, tarnNext: false};
      this.w.doppelNext = false;
      const st = this.startField();
      this.teams.forEach(t => { t.queue = null; t.pos = st; t.tickets = {bus: s.bus.f, ubahn: s.ubahn.f, boot: s.boot.f, doppel: s.doppel}; });
      const starts = this.wichtrupStarts();
      this.w.pos = starts[Math.floor(this.rnd() * starts.length)];
      this.w.tickets = {bus: s.bus.w, ubahn: s.ubahn.w, boot: s.boot.w, tarnung: s.tarnung, geheim: s.geheim ?? 3, doppel: s.wdoppel ?? 1};
      this.w.history = [{move: 0, type: 'start', pos: this.w.pos, hidden: false}];
      this.move = 0; this.round = 0; this.log = []; this.results = [];
      this.lastSeen = {pos: this.w.pos, move: 0};
      this.reveals = [{pos: this.w.pos, move: 0}];
      this.startHunt();
      return true;
    }

    questionPool() {
      if (this.useCustom && this.custom.length) return this.custom;
      const g = this.settings.grade;
      const pool = this.questions.filter(q => q.min <= g && q.max >= g - 2);
      return pool.length ? pool : this.questions;
    }

    // Eigene Fragen setzen. Erwartet [{q, a:[richtig, falsch…], topic?, e?}]
    setCustom(list) {
      if (this.phase !== 'lobby') return false;
      this.custom = (list || []).map((q, i) => ({id: 'u' + (i + 1), min: 7, max: 13, topic: q.topic || 'Eigene Frage', q: q.q, a: q.a, e: q.e || ''}));
      this.useCustom = this.custom.length > 0;
      return true;
    }

    // Jedes Team arbeitet seinen eigenen, zufällig gemischten Stapel ab.
    // In einer Runde bekommen zwei Teams nie dieselbe Frage (solange genug Fragen da sind).
    pickQuestion(team, taken = new Set()) {
      const pool = this.questionPool();
      const byId = new Map(pool.map(q => [q.id, q]));
      if (!team) team = {};
      if (!Array.isArray(team.queue) || team.queueSrc !== this.poolKey()) { team.queue = []; team.queueSrc = this.poolKey(); }
      team.queue = team.queue.filter(id => byId.has(id));
      if (!team.queue.length) team.queue = shuffle(pool.map(q => q.id), this.rnd);
      let k = team.queue.findIndex(id => !taken.has(id));
      if (k < 0) {
        // Stapel enthält nur Fragen, die andere Teams gerade haben: neu mischen
        const rest = shuffle(pool.map(q => q.id).filter(id => !taken.has(id)), this.rnd);
        if (rest.length) { team.queue = rest.concat(team.queue); k = 0; } else k = 0;
      }
      const id = team.queue.splice(k, 1)[0];
      const q = byId.get(id);
      this.used.add(q.id);
      // Antworten mischen, richtige Antwort merken
      const order = shuffle([0, 1, 2, 3].slice(0, q.a.length), this.rnd);
      return {id: q.id, topic: q.topic, text: q.q, answers: order.map(i => q.a[i]), correct: order.indexOf(0), expl: q.e || ''};
    }
    poolKey() { return this.useCustom && this.custom.length ? 'u' + this.custom.length : 'k' + this.settings.grade; }

    startHunt() {
      this.round++;
      this.phase = 'hunt';
      this.deadline = this.now() + this.settings.seconds * 1000;
      const taken = new Set();
      this.teams.forEach(t => { t.q = this.pickQuestion(t, taken); taken.add(t.q.id); t.answer = null; t.correct = null; t.moved = false; t.steps = 0; t.doppelUsed = false; });
    }

    answer(teamId, idx) {
      const t = this.teams.find(x => x.id === teamId);
      if (!t || this.phase !== 'hunt' || t.answer !== null || this.now() > this.deadline) return false;
      t.answer = idx;
      t.correct = idx === t.q.correct;
      if (!t.correct) t.moved = true; // kein Zug
      this.checkHuntDone();
      return true;
    }

    reachable(from, tickets, blocked) {
      const out = {};
      TRANSPORT.forEach(t => {
        if (t !== 'taxi' && !(tickets[t] > 0)) { out[t] = []; return; }
        out[t] = [...this.graph[t].get(from)].filter(id => !blocked || !blocked.has(id));
      });
      return out;
    }
    teamReachable(t) { return this.reachable(t.pos, t.tickets, null); }
    wichtrupBlocked() { return new Set(this.teams.map(t => t.pos)); }
    wichtrupReachable() { return this.reachable(this.w.pos, this.w.tickets, this.wichtrupBlocked()); }

    moveTeam(teamId, type, to) {
      const t = this.teams.find(x => x.id === teamId);
      if (!t || this.phase !== 'hunt' || !t.correct || t.moved || this.now() > this.deadline) return false;
      const r = this.teamReachable(t);
      if (!r[type] || !r[type].includes(to)) return false;
      if (type !== 'taxi') t.tickets[type]--;
      t.pos = to; t.steps++;
      if (to === this.w.pos) { this.finish('faenger', t.name + ' hat Wichtrup erwischt'); return true; }
      if (t.doppelUsed && t.steps >= 2) t.moved = true;
      else if (!t.doppelUsed) t.moved = true;
      this.checkHuntDone();
      return true;
    }
    useDoppel(teamId) {
      const t = this.teams.find(x => x.id === teamId);
      if (!t || this.phase !== 'hunt' || !t.correct || t.steps !== 1 || t.doppelUsed || !(t.tickets.doppel > 0)) return false;
      t.tickets.doppel--; t.doppelUsed = true; t.moved = false;
      return true;
    }
    skipMove(teamId) {
      const t = this.teams.find(x => x.id === teamId);
      if (!t || this.phase !== 'hunt' || !t.correct || t.moved) return false;
      t.moved = true; this.checkHuntDone(); return true;
    }

    checkHuntDone() {
      if (this.phase !== 'hunt') return;
      if (this.teams.every(t => t.moved)) this.endHunt();
    }
    tick() {
      if (this.phase === 'hunt' && !this.paused && this.now() > this.deadline) { this.endHunt(); return true; }
      return false;
    }

    endHunt() {
      if (this.phase !== 'hunt') return;
      this.results = this.teams.map(t => ({team: t.name, color: t.color, text: t.q.text, answers: t.q.answers, correct: t.q.correct,
        answer: t.answer, ok: t.correct === true, expl: t.q.expl, steps: t.steps}));
      this.teams.forEach(t => { t.moved = true; });
      if (this.phase === 'end') return;
      // Kann Wichtrup überhaupt noch ziehen?
      const r = this.wichtrupReachable();
      if (!TRANSPORT.some(k => r[k].length)) { this.finish('faenger', 'Wichtrup ist eingekesselt und kann nicht mehr ziehen'); return; }
      this.phase = 'wichtrup';
    }

    // doppel: Wichtrup setzt einen Doppelzug ein und darf danach sofort noch einmal ziehen (zählt als zwei Züge)
    moveWichtrup(type, to, tarnung, geheim, doppel) {
      if (this.phase !== 'wichtrup') return false;
      const r = this.wichtrupReachable();
      if (!r[type] || !r[type].includes(to)) return false;
      if (type !== 'taxi') this.w.tickets[type]--;
      if (tarnung && this.w.tickets.tarnung > 0) { this.w.tickets.tarnung--; this.w.tarnNext = true; }
      const secret = !!geheim && this.w.tickets.geheim > 0;
      if (secret) this.w.tickets.geheim--;
      const second = !!this.w.doppelNext;
      this.w.doppelNext = false;
      const dop = !second && !!doppel && this.w.tickets.doppel > 0;
      if (dop) this.w.tickets.doppel--;
      this.move++;
      this.w.pos = to;
      const revealNow = this.move % this.settings.revealEvery === 0;
      let hidden = false;
      if (revealNow) {
        if (this.w.tarnNext) { hidden = true; this.w.tarnNext = false; }
        else { this.lastSeen = {pos: to, move: this.move}; this.reveals.push({pos: to, move: this.move}); }
      }
      this.w.history.push({move: this.move, type, pos: to, hidden, secret});
      this.log.push({move: this.move, type: secret ? 'geheim' : type, reveal: revealNow && !hidden, tarn: revealNow && hidden, doppel: dop || second});
      if (this.move >= this.settings.maxMoves) { this.finish('wichtrup', 'Wichtrup war ' + this.move + ' Züge lang unauffindbar'); return true; }
      if (dop) {
        const r2 = this.wichtrupReachable();
        if (TRANSPORT.some(k => r2[k].length)) { this.w.doppelNext = true; return true; }
      }
      this.startHunt();
      return true;
    }

    // Lehrkraft bricht die laufende Partie sofort ab (ohne Sieger)
    abort() {
      if (this.phase !== 'hunt' && this.phase !== 'wichtrup') return false;
      this.finish(null, 'Das Spiel wurde von der Lehrkraft beendet.');
      return true;
    }

    // Nach dem Ende zurück in die Lobby: Teams, Wichtrup, Regeln und Fragen bleiben
    toLobby() {
      if (this.phase !== 'end') return false;
      this.phase = 'lobby'; this.move = 0; this.round = 0; this.deadline = 0;
      this.lastSeen = null; this.reveals = []; this.results = []; this.log = [];
      this.winner = null; this.winText = ''; this.paused = false;
      this.teams.forEach(t => { t.pos = null; t.tickets = {}; t.q = null; t.answer = null; t.correct = null; t.moved = false; t.steps = 0; t.doppelUsed = false; });
      if (this.w) { this.w.pos = null; this.w.tickets = {}; this.w.history = []; this.w.tarnNext = false; this.w.doppelNext = false; }
      return true;
    }

    finish(winner, text) {
      this.phase = 'end'; this.winner = winner; this.winText = text;
      if (this.w) this.lastSeen = {pos: this.w.pos, move: this.move};
    }

    // ---------- Ansichten für die Geräte (nie mehr verraten als nötig) ----------
    common() {
      return {phase: this.phase, round: this.round, move: this.move, maxMoves: this.settings.maxMoves, revealEvery: this.settings.revealEvery,
        deadline: this.deadline, now: this.now(), paused: this.paused, settings: this.settings,
        teams: this.teams.map(t => ({id: t.id, name: t.name, color: t.color, pos: t.pos, connected: t.connected,
          answered: t.answer !== null, correct: this.phase === 'hunt' ? null : t.correct, moved: t.moved, tickets: t.tickets})),
        lastSeen: this.lastSeen, reveals: this.reveals, log: this.log, results: this.phase === 'hunt' ? [] : this.results,
        winner: this.winner, winText: this.winText, wConnected: !!(this.w && this.w.connected),
        path: this.phase === 'end' && this.w ? this.w.history : null};
    }
    viewForHost() {
      const v = this.common();
      v.live = this.phase === 'hunt' ? this.teams.map(t => ({name: t.name, color: t.color, answered: t.answer !== null, moved: t.moved})) : [];
      return v;
    }
    viewForTeam(id) {
      const t = this.teams.find(x => x.id === id);
      const v = this.common();
      if (!t) return Object.assign(v, {me: null});
      v.me = {id: t.id, name: t.name, color: t.color, colorName: t.colorName, pos: t.pos, tickets: t.tickets, steps: t.steps, doppelUsed: !!t.doppelUsed};
      if (this.phase === 'hunt' && t.q) {
        v.q = {text: t.q.text, topic: t.q.topic, answers: t.q.answers};
        v.answer = t.answer;
        if (t.answer !== null) { v.correct = t.correct; v.right = t.q.correct; v.expl = t.q.expl; }
        v.canMove = !!t.correct && !t.moved;
        v.reach = v.canMove ? this.teamReachable(t) : null;
        v.canDoppel = !!t.correct && t.steps === 1 && !t.doppelUsed && t.tickets.doppel > 0 && this.phase === 'hunt';
      }
      return v;
    }
    viewForWichtrup() {
      const v = this.common();
      if (!this.w) return v;
      v.w = {pos: this.w.pos, tickets: this.w.tickets, tarnNext: this.w.tarnNext, doppelNext: !!this.w.doppelNext, history: this.w.history};
      if (this.phase === 'wichtrup') v.reach = this.wichtrupReachable();
      v.nextReveal = Math.ceil((this.move + 1) / this.settings.revealEvery) * this.settings.revealEvery;
      return v;
    }
  }

  const api = {Game, DEFAULTS, TRANSPORT, TNAME, COLORS, CNAMES, buildGraph};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.WG = api;
})(typeof window !== 'undefined' ? window : globalThis);
