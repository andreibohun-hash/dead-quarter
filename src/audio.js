'use strict';
// ---------------------------------------------------------------------------
// Звук «Dead Quarter»: всё синтезируется в WebAudio, файлов нет. Включается по первому касанию.
// Слои: ветер и гул улицы, пульс боя, выстрелы с эхом улицы, зомби, взрывы, интерфейс.
// ---------------------------------------------------------------------------
const SND = (() => {
  const S = { ready: false, muted: false }, rnd = mulberry32(4242), R = (a = 0, b = 1) => a + rnd() * (b - a); let C = null, master, sfx, amb, mus, rev, white, brown, spinO, spinG, beat = 0, beatN = 0, groan = 0, hb = 0, live = 0;
  const now = () => C.currentTime, buf = (sec, f) => { const b = C.createBuffer(1, Math.ceil(C.sampleRate * sec), C.sampleRate), d = b.getChannelData(0); f(d, C.sampleRate); return b; };
  const G = (v, to) => { const g = C.createGain(); g.gain.value = v; if (to) g.connect(to); return g; }, F = (type, f, q, to) => { const b = C.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; };
  const env = (p, t, a, v, d) => { p.setValueAtTime(0.0001, t); p.linearRampToValueAtTime(v, t + a); p.exponentialRampToValueAtTime(0.0001, t + a + d); };
  const pan = (x, to) => { if (!C.createStereoPanner) return to; const p = C.createStereoPanner(); p.pan.value = Math.max(-0.8, Math.min(0.8, x)); p.connect(to); return p; };
  // шумовой удар: src — буфер, полоса f0 → f1
  function noise(t, dur, v, type, f0, f1, q, to, b, a = 0.001, rate = 1) { const s = C.createBufferSource(); s.buffer = b || white; s.playbackRate.value = rate; const g = G(0, to), f = F(type, f0, q, g); f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur); env(g.gain, t, a, v, dur); s.connect(f); s.start(t, R(0, 1.2), dur + a + 0.05); return g; }
  function tone(t, dur, v, type, f0, f1, to, a = 0.001) { const o = C.createOscillator(), g = G(0, to); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t + dur); env(g.gain, t, a, v, dur); o.connect(g); o.start(t); o.stop(t + dur + a + 0.05); return o; }
  const out = (x, wet, v = 1) => { const g = G(v, pan(x, sfx)); if (wet) { const w = G(wet); g.connect(w); w.connect(rev); } return g; };
  const click = (t, f, v, to, d = 0.03) => { noise(t, d, v, 'bandpass', f, f * 0.8, 3, to); tone(t, d * 0.8, v * 0.35, 'square', f * 0.5, f * 0.42, to); };
  const metal = (t, v, to, k = 1, d = 0.3) => { for (const [f, g] of [[2130, 1], [3170, 0.7], [4710, 0.45], [6240, 0.25]]) tone(t, d * R(0.7, 1.2), v * g, 'sine', f * k * R(0.98, 1.02), f * k * 0.995, to); };

  S.init = () => {
    if (C) { if (C.state === 'suspended') C.resume(); return; } const A = window.AudioContext || window.webkitAudioContext; if (!A) return; try { C = new A(); } catch (e) { return; }
    const lim = C.createDynamicsCompressor(); lim.threshold.value = -12; lim.knee.value = 8; lim.ratio.value = 9; lim.attack.value = 0.002; lim.release.value = 0.14; lim.connect(C.destination); master = G(S.muted ? 0 : 0.85, lim); sfx = G(1, master); amb = G(0.9, master); mus = G(0.5, master);
    white = buf(2, (d) => { for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1; }); brown = buf(4, (d) => { let l = 0; for (let i = 0; i < d.length; i++) { l = (l + (rnd() * 2 - 1) * 0.02) / 1.02; d[i] = l * 3.2; } const n = 4000; for (let i = 0; i < n; i++) { const k = i / n; d[i] = d[i] * k + d[d.length - n + i] * (1 - k); } });
    rev = C.createConvolver(); rev.buffer = buf(2.1, (d, sr) => { let l = 0; for (let i = 0; i < d.length; i++) { const t = i / sr, slap = Math.abs(t - 0.085) < 0.004 ? 2.2 : Math.abs(t - 0.19) < 0.006 ? 1.3 : 0; l += ((rnd() * 2 - 1) - l) * Math.max(0.08, 0.55 - t * 0.35); d[i] = l * (Math.exp(-t * 3.3) * 0.5 + slap * 0.5) * (t < 0.012 ? 0 : 1); } }); rev.connect(G(0.75, sfx));
    // ветер низкий и свист в проводах, шорох снега, гул костров
    const loop = (b, type, f, q, v) => { const s = C.createBufferSource(); s.buffer = b; s.loop = true; const g = G(v, amb), x = F(type, f, q, g); s.connect(x); s.start(); return g; }; loop(brown, 'lowpass', 340, 0.4, 0.26); loop(white, 'highpass', 7200, 0.4, 0.0045); const wh = loop(white, 'bandpass', 620, 9, 0.030), wl = C.createOscillator(); wl.frequency.value = 0.083; wl.connect(G(0.024, wh.gain)); wl.start(); S.fireG = loop(brown, 'bandpass', 260, 0.8, 0.10); const lfo = C.createOscillator(), lg = G(0.05, S.fireG.gain); lfo.frequency.value = 0.31; lfo.connect(lg); lfo.start();
    // низкий гудящий тон под боем
    S.dr = G(0, mus); const lp = F('lowpass', 210, 1.2, S.dr); for (const [f, v] of [[41.2, 0.5], [41.5, 0.45], [61.8, 0.22], [82.9, 0.10]]) { const o = C.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; const g = G(v, lp); o.connect(g); o.start(); } S.dl = lp;
    spinO = C.createOscillator(); spinO.type = 'sawtooth'; spinO.frequency.value = 40; spinG = G(0, sfx); spinO.connect(F('bandpass', 900, 0.8, spinG)); spinO.start(); S.ready = true;
  };
  S.set = (m) => { S.muted = m; if (master) master.gain.setTargetAtTime(m ? 0 : 0.85, now(), 0.03); };

  function shot(e, W) {
    const t = now(), p = W.run ? partsOf(W.run) : { barrel: 0 }, k = R(0.95, 1.06), hot = e.hot ? 1.18 : 1;
    if (e.gun === 'shotgun') { const o = out(0.05, 0.55); noise(t, 0.05, 1.2, 'highpass', 1800, 900, 0.5, o); noise(t, 0.30, 1.25, 'lowpass', 2600 * k, 180, 0.8, o); tone(t, 0.24, 1.3 * hot, 'sine', 128 * k, 32, o); const c = out(0.1, 0.1); click(t + 0.30, 1500, 0.35, c, 0.05); click(t + 0.42, 2100, 0.42, c, 0.045); return; }
    if (e.gun === 'minigun') { const o = out(0.05, 0.16); noise(t, 0.055, 0.60, 'lowpass', 3600 * k, 420, 0.8, o); tone(t, 0.055, 0.60, 'sine', 170 * k, 60, o); return; }
    const sup = p.barrel === 2 ? 0.5 : 1, o = out(0.05, 0.34 * sup + 0.08); noise(t, 0.022, 0.95 * sup, 'highpass', 2600 * k, 1500, 0.6, o); noise(t, 0.10, 0.95, 'lowpass', (sup < 1 ? 1500 : 3800) * k, 260, 1.0, o); noise(t, 0.16, 0.32 * sup, 'bandpass', 780 * k, 300, 0.7, o); tone(t, 0.10 + p.barrel * 0.012, 0.95 * hot, 'sine', (165 - p.barrel * 12) * k, 44, o); if (R() < 0.5) metal(t + 0.34 + R(0, 0.12), 0.018, out(0.35, 0.1), 1.5, 0.12);
  }
  // Голос зомби: пила и шум через две подвижные форманты
  function voice(x, dist, kind) {
    if (live > 5) return; live++; const t = now(), v = Math.min(0.9, 2.4 / (1.6 + dist * 0.42)), base = kind === 'boss' ? R(38, 48) : kind === 'runner' ? R(150, 230) : kind === 'attack' ? R(95, 140) : R(62, 98), dur = kind === 'boss' ? 1.9 : kind === 'runner' ? R(0.6, 0.95) : kind === 'attack' ? 0.55 : R(0.8, 1.5);
    const o = out(x * 0.22, 0.28), g = G(0, o); env(g.gain, t, dur * 0.22, v * (kind === 'boss' ? 1.6 : 0.75), dur * 0.85); const f1 = F('bandpass', R(380, 560), 4.5, g), f2 = F('bandpass', R(900, 1300), 6, G(0.7, g)); f1.frequency.linearRampToValueAtTime(R(500, 860), t + dur * 0.4); f1.frequency.linearRampToValueAtTime(R(300, 430), t + dur); f2.frequency.linearRampToValueAtTime(R(1200, 1900), t + dur * 0.5);
    const s = C.createOscillator(); s.type = 'sawtooth'; s.frequency.setValueAtTime(base * 0.85, t); s.frequency.linearRampToValueAtTime(base * (kind === 'runner' ? 1.5 : 1.15), t + dur * 0.35); s.frequency.linearRampToValueAtTime(base * 0.72, t + dur); const j = C.createOscillator(), jg = G(base * 0.16, s.frequency); j.type = 'square'; j.frequency.value = R(17, 31); j.connect(jg); const n = C.createBufferSource(); n.buffer = white; const ng = G(0.55); n.connect(ng); for (const q of [f1, f2]) { s.connect(q); ng.connect(q); } s.start(t); j.start(t); n.start(t, R(0, 0.4)); s.stop(t + dur + 0.1); j.stop(t + dur + 0.1); n.stop(t + dur + 0.1); s.onended = () => { live--; };
  }
  function boom(d, k) { const t = now(), v = Math.min(1.3, 7 / (4 + d * 0.45)) * k, o = out(0, 0.8); noise(t, 0.05, 1.1 * v, 'highpass', 1200, 500, 0.5, o); noise(t, 1.1 * k + 0.2, 1.4 * v, 'lowpass', 1900, 60, 0.7, o); tone(t, 0.75, 1.5 * v, 'sine', 84, 24, o); noise(t + 0.12, 1.5, 0.35 * v, 'bandpass', 700, 200, 0.6, o, brown); for (let i = 0; i < 6; i++) metal(t + 0.25 + R(0, 0.9), 0.02 * v, o, R(0.5, 1.2), 0.15); }
  const zs = (W, id) => W.z.find((z) => z.id === id);

  S.ev = (ev, W) => {
    if (!S.ready || S.muted) return; const t = now(); let hits = 0;
    for (const e of ev) {
      const z = e.id && W ? zs(W, e.id) : null, x = z ? z.x : 0, d = z ? z.s - W.base : 8;
      if (e.k === 'shot') shot(e, W);
      else if (e.k === 'hit' && e.p && hits++ < 3) { const o = out(x * 0.2, 0.05), v = Math.min(0.8, 4 / (3 + d * 0.5)); if (e.armor) metal(t, 0.13 * v, o, R(0.9, 1.15), 0.16); else { noise(t, e.part === 'head' ? 0.075 : 0.05, 0.75 * v, 'lowpass', e.part === 'head' ? 1700 : 1000, 220, 2, o); if (e.part === 'head') noise(t + 0.005, 0.05, 0.5 * v, 'bandpass', 2600, 1200, 1.4, o); } }
      else if (e.k === 'kill') { const o = out(x * 0.2, 0.12); if (e.head) { noise(t, 0.12, 0.85, 'lowpass', 2300, 300, 1.6, o); tone(t, 0.09, 0.4, 'sine', 330, 90, o); } noise(t + 0.55, 0.16, 0.42 * Math.min(1, 5 / (3 + d)), 'lowpass', 420, 90, 1, o); }
      else if (e.k === 'helmet') metal(t, 0.24, out(x * 0.2, 0.3), 0.62, 0.7);
      else if (e.k === 'spawn') { if (e.type === 'runner' || e.type === 'boss' || R() < 0.35) voice(x, d, e.type === 'boss' ? 'boss' : e.type === 'runner' ? 'runner' : 'walk'); }
      else if (e.k === 'windup') voice(x, d, 'attack'); else if (e.k === 'call' || e.k === 'bosswind') voice(x, 3, 'boss'); else if (e.k === 'bossdown') { voice(0, 1, 'boss'); boom(8, 1.2); }
      else if (e.k === 'boom') boom(e.s - W.base, Math.min(1, (e.r || 3.7) / 3.7)); else if (e.k === 'clang' || e.k === 'chip') metal(t, 0.10, out(0, 0.2), 0.5, 0.2);
      else if (e.k === 'junkbreak') { const o = out(0, 0.3); noise(t, 0.3, 0.9, 'lowpass', 2600, 200, 1, o); metal(t, 0.14, o, 0.4, 0.4); }
      else if (e.k === 'land') noise(t, 0.16, 0.6, 'lowpass', 520, 80, 1, out(x * 0.2, 0.1));
      else if (e.k === 'arc') { const o = out(0, 0.2); for (let i = 0; i < 5; i++) noise(t + i * 0.028, 0.03, 0.55, 'highpass', R(2500, 5200), 2000, 1, o); tone(t, 0.18, 0.22, 'sawtooth', 118, 86, o); } else if (e.k === 'rico') tone(t, 0.16, 0.10, 'sine', R(2600, 3400), 1100, out(0.2, 0.3));
      else if (e.k === 'reload') { const o = out(0.12, 0.06), T = e.time; click(t + T * 0.12, 1300, 0.5, o, 0.04); noise(t + T * 0.20, 0.07, 0.20, 'bandpass', 900, 500, 1.2, o); click(t + T * 0.60, 950, 0.55, o, 0.05); click(t + T * 0.67, 1900, 0.62, o, 0.035); click(t + T * 0.84, 1500, 0.5, o, 0.04); click(t + T * 0.90, 2500, 0.55, o, 0.035); }
      else if (e.k === 'loaded' && e.fresh) tone(t, 0.18, 0.12, 'triangle', 620, 930, out(0, 0.2)); else if (e.k === 'hurt') { const o = out((e.x || 0) * 0.4, 0.1); noise(t, 0.18, 1.1, 'lowpass', 900, 90, 1, o); tone(t, 0.3, 1.0, 'sine', 95, 34, o); tone(t + 0.02, 1.2, 0.05, 'sine', 3100, 3000, o); }
      else if (e.k === 'shield') { const o = out(0, 0.3); metal(t, 0.3, o, 0.42, 0.7); tone(t, 0.25, 0.7, 'sine', 120, 45, o); } else if (e.k === 'heal') S.ui('heal'); else if (e.k === 'slowmo') { tone(t, 0.7, 0.35, 'sine', 210, 48, out(0, 0.4)); } else if (e.k === 'win') S.ui('win'); else if (e.k === 'lose') { tone(t, 2.2, 0.5, 'sine', 90, 26, out(0, 0.5)); noise(t + 0.7, 0.25, 0.9, 'lowpass', 500, 70, 1, out(0, 0.2)); }
    }
  };
  // Каждый кадр: раскрутка минигана, стоны, пульс боя, сердце
  S.frame = (W, dt, screen) => {
    if (!S.ready || !W || S.muted) return; const t = now(), play = screen === 'play', sp = play ? W.spin : 0; spinO.frequency.setTargetAtTime(40 + sp * 260, t, 0.05); spinG.gain.setTargetAtTime(W.gun && W.gun.spin ? sp * 0.10 : 0, t, 0.04);
    const alive = play ? W.z.filter((z) => z.state !== 'dead') : [], near = alive.reduce((m, z) => Math.min(m, z.s - W.base), 40), heat = play ? Math.min(1, alive.length / 9) * 0.6 + Math.max(0, 1 - near / 12) * 0.4 : 0; S.dr.gain.setTargetAtTime(play && !W.done ? 0.10 + heat * 0.20 : 0.05, t, 0.8); S.dl.frequency.setTargetAtTime(150 + heat * 320, t, 0.6);
    groan -= dt; if (alive.length && groan < 0) { groan = R(0.7, 1.9); const z = alive[Math.floor(R(0, alive.length))]; voice(z.x, z.s - W.base, z.type === 'boss' ? 'boss' : z.type === 'runner' ? 'runner' : 'walk'); }
    if (play && !W.done && t > beat - 0.05) { const bpm = W.def.boss ? 112 : 84 + W.run.wave * 2.4, st = 60 / bpm / 2; if (beat < t - 0.3) beat = t; const n = beatN++ % 16; if (heat > 0.12) { const o = G(0.34 + heat * 0.5, mus); if ([0, 6, 8, 14].includes(n)) tone(beat, 0.22, 0.95, 'sine', 92, 38, o); if (n % 8 === 4 && heat > 0.35) noise(beat, 0.16, 0.30, 'bandpass', 1500, 700, 0.8, o); if (heat > 0.55 && n % 2) noise(beat, 0.03, 0.12, 'highpass', 7000, 6000, 0.6, o); if (n === 0 && beatN % 32 < 16) tone(beat, 1.6, 0.14, 'sawtooth', 82.4, 81, F('lowpass', 520, 2, o), 0.05); } beat += st; }
    hb -= dt; if (play && W.hearts === 1 && !W.done && hb < 0) { hb = 0.86; tone(t, 0.12, 0.6, 'sine', 66, 40, sfx); tone(t + 0.17, 0.12, 0.42, 'sine', 58, 36, sfx); }
  };
  S.ui = (k, a) => {
    if (!S.ready || S.muted) return; const t = now(), o = out(0, 0.12, 0.8);
    if (k === 'tap') click(t, 1700, 0.28, o, 0.025); else if (k === 'buy') { click(t, 1200, 0.5, o, 0.05); click(t + 0.07, 2300, 0.55, o, 0.04); tone(t + 0.07, 0.25, 0.12, 'triangle', 520, 780, o); } else if (k === 'epic') { click(t, 900, 0.6, o, 0.06); [220, 330, 440, 660].forEach((f, i) => tone(t + 0.05 + i * 0.07, 0.6, 0.15, 'triangle', f, f * 1.003, o, 0.01)); tone(t, 0.5, 0.6, 'sine', 90, 40, o); }
    else if (k === 'roll') for (let i = 0; i < 5; i++) click(t + i * 0.045, 1100 + i * 220, 0.28, o, 0.02); else if (k === 'no') tone(t, 0.16, 0.28, 'square', 130, 95, F('lowpass', 700, 1, o)); else if (k === 'heal') [392, 523, 659].forEach((f, i) => tone(t + i * 0.08, 0.35, 0.14, 'triangle', f, f, o, 0.01)); else if (k === 'win') [196, 294, 392].forEach((f, i) => tone(t + 0.15 + i * 0.12, 0.9, 0.13, 'triangle', f, f * 1.002, o, 0.02));
    else if (k === 'gust') { const d = a || 2.5, g = out(R(-0.8, 0.8), 0.25, 0.8); noise(t, d, 0.85, 'bandpass', 240, 520, 0.7, g, brown, d * 0.45); noise(t + 0.2, Math.min(1.7, d), 0.10, 'bandpass', 700, 1050, 7, g, white, 0.7); if (R() < 0.6) { const s = t + 0.8 + R(0, 0.8), w = out(0, 0.9, 0.5); tone(s, 0.7, 0.020, 'sawtooth', 610, 470, F('bandpass', 1400, 5, w), 0.2); tone(s + 0.95, 0.55, 0.016, 'sawtooth', 540, 660, F('bandpass', 1500, 5, w), 0.15); } }   // скрипит колесо обозрения
  };
  document.addEventListener('visibilitychange', () => { if (C) { if (document.hidden) C.suspend(); else C.resume(); } });
  return S;
})();
