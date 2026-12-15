/* Spannende, monotone Hintergrundmusik für den TFT, live erzeugt mit der Web Audio API (keine Audiodatei nötig).
   Bausteine: tiefer Brummton, Herzschlag-Bass, tickende "Uhr" und ein sich wiederholendes Moll-Motiv.
   WMusic.play(), WMusic.stop(), WMusic.setTense(true) macht sie schneller (z. B. in den letzten Sekunden). */
(function () {
  'use strict';
  let ctx = null, master = null, drone = null, timer = null, next = 0, step = 0, tense = false, playing = false, noiseBuf = null;
  const MOTIF = [45, 45, 48, 45, 46, 45, 52, 45]; // MIDI: A2 A2 C3 A2 B♭2 A2 E3 A2
  const hz = m => 440 * Math.pow(2, (m - 69) / 12);

  function setup() {
    if (ctx) return;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0.0; master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.05, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  function startDrone() {
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 260; lp.Q.value = 6;
    const g = ctx.createGain(); g.gain.value = 0.09;
    const lfo = ctx.createOscillator(), lfoG = ctx.createGain(); lfo.frequency.value = 0.07; lfoG.gain.value = 120; lfo.connect(lfoG); lfoG.connect(lp.frequency);
    const oscs = [55, 55.4, 82.4].map((f, i) => { const o = ctx.createOscillator(); o.type = i === 2 ? 'triangle' : 'sawtooth'; o.frequency.value = f; o.connect(lp); o.start(); return o; });
    lp.connect(g); g.connect(master); lfo.start();
    drone = {stop() { oscs.forEach(o => o.stop()); lfo.stop(); g.disconnect(); }};
  }
  function thump(t, vol) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.18);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.3);
  }
  function tick(t, vol) {
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 6000;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
    s.connect(hp); hp.connect(g); g.connect(master); s.start(t); s.stop(t + 0.05);
  }
  function note(t, midi, len) {
    const o = ctx.createOscillator(), lp = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = 'square'; o.frequency.value = hz(midi);
    lp.type = 'lowpass'; lp.frequency.value = 900;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.035, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(lp); lp.connect(g); g.connect(master); o.start(t); o.stop(t + len + 0.02);
  }
  function schedule() {
    const bpm = tense ? 132 : 96, eighth = 60 / bpm / 2;
    while (next < ctx.currentTime + 0.15) {
      const s = step % 8;
      if (s === 0 || s === 4) { thump(next, 0.55); thump(next + 0.16, 0.3); }
      tick(next, s % 2 ? 0.05 : 0.09);
      if (step % 64 >= 16) note(next, MOTIF[s] + (step % 128 >= 96 ? 1 : 0), eighth * 0.9);
      next += eighth; step++;
    }
  }

  const api = {
    get playing() { return playing; },
    play() {
      try { setup(); } catch (e) { return false; }
      if (ctx.state === 'suspended') ctx.resume();
      if (playing) return true;
      playing = true; step = 0; next = ctx.currentTime + 0.1;
      startDrone();
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.setValueAtTime(0, ctx.currentTime); master.gain.linearRampToValueAtTime(0.6, ctx.currentTime + 2);
      timer = setInterval(schedule, 40);
      return true;
    },
    stop() {
      if (!playing) return;
      playing = false; clearInterval(timer);
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.setValueAtTime(master.gain.value, ctx.currentTime); master.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.4);
      const d = drone; setTimeout(() => d && d.stop(), 500); drone = null;
    },
    setTense(v) { tense = !!v; }
  };
  window.WMusic = api;
})();
