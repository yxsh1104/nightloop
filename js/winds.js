// Physical-model wind instruments (sample-level DSP in plain JS).
//
// Instead of filtering oscillators, these simulate the instrument itself:
//   reed   (clarinet): breath pressure → nonlinear reed valve ↔ cylindrical bore (waveguide)
//   sax              : reed valve ↔ bore with a truncated-cone reflection (adds the
//                      even harmonics that make a sax sound like a sax, not a clarinet)
//   flute            : breath → jet delay → cubic jet nonlinearity ↔ open bore
//   brass            : lip buzz modelled by amplitude-driven waveshaping (the harder
//                      you blow, the more harmonics — the defining brass behaviour)
// Because tone comes from the physics, dynamics change timbre naturally, attacks
// "speak", legato slides bend the air column, and breath noise lives inside the
// sound instead of being layered on top.
//
// Each note is rendered to a buffer; tuning offsets of each model are measured once
// per note and cached, so everything plays in tune.
const Winds = (() => {
  const SR = 44100;

  class Delay {
    constructor(max) { this.b = new Float32Array(max); this.w = 0; this.n = max; }
    read(d) {
      let r = this.w - d; while (r < 0) r += this.n;
      const i = Math.floor(r), f = r - i, j = i + 1 === this.n ? 0 : i + 1;
      return this.b[i] * (1 - f) + this.b[j] * f;
    }
    write(x) { this.b[this.w] = x; if (++this.w === this.n) this.w = 0; }
  }

  // breath pressure over time: attack (with optional "push"), swell on long notes, release
  function breath(n, o) {
    const env = new Float32Array(n);
    const A = Math.max(8, o.attack * SR), D = o.dur * SR, R = Math.max(8, o.release * SR);
    let last = 0;
    for (let i = 0; i < n; i++) {
      let v;
      if (i < A) { const x = i / A; v = Math.sin(x * Math.PI / 2) * (1 + (o.push || 0) * Math.sin(x * Math.PI)); }
      else if (i < D) v = 1 + (o.swell || 0) * Math.min(1, (i - A) / Math.max(1, D - A)) ** 1.5;
      else v = last * Math.exp(-1 / (R / 4));
      if (i < D) last = v;
      else last = v;
      env[i] = v;
    }
    return env;
  }

  // pitch over time: scoop / legato slide, delayed irregular vibrato, slow drift
  function pitch(n, o) {
    const fr = new Float32Array(n);
    const ph = Math.random() * 6.283, rate = o.vibRate * (0.94 + Math.random() * 0.12);
    const dr = 0.4 + Math.random() * 0.8, dph = Math.random() * 6.283;
    const from = o.from, glide = Math.max(0.005, o.glide);
    const depth = o.vibCents * (o.dur > 0.9 ? 1.3 : 1);
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      const g = Math.min(1, t / glide), gs = g * g * (3 - 2 * g);
      const base = from * Math.pow(o.f / from, gs);
      const vd = Math.min(1, Math.max(0, (t - o.vibDelay) / 0.4));
      const cents = depth * vd * Math.sin(6.283 * rate * t + ph) * (1 + 0.15 * Math.sin(6.283 * 0.7 * t))
        + (o.drift || 3) * Math.sin(6.283 * dr * t + dph)
        + (o.overshoot || 0) * Math.max(0, 1 - Math.abs(t - glide) / 0.03) * (t > glide * 0.6 ? 1 : 0);
      fr[i] = base * Math.pow(2, cents / 1200);
    }
    return fr;
  }

  function dcBlockInPlace(x) {
    let px = 0, py = 0;
    for (let i = 0; i < x.length; i++) { const y = x[i] - px + 0.995 * py; px = x[i]; py = y; x[i] = y; }
  }

  /* ---------- models (fr = frequency track, bp = breath pressure track) ---------- */
  function clarinet(fr, bp, o) {
    const n = fr.length, out = new Float32Array(n), d = new Delay(4096);
    let lp = 0, nz = 0;
    for (let i = 0; i < n; i++) {
      nz += 0.3 * ((Math.random() * 2 - 1) - nz);
      const p = bp[i] * (1 + o.noise * nz * 2);
      const bore = d.read(SR / fr[i] * 0.5 - 1);
      lp = 0.5 * (bore + lp);
      const pd = -0.95 * lp - p;
      let refl = 0.7 - 0.3 * pd; refl = refl < -1 ? -1 : refl > 1 ? 1 : refl;
      d.write(p + pd * refl);
      out[i] = bore;
    }
    return out;
  }

  function sax(fr, bp, o) {
    const n = fr.length, out = new Float32Array(n), d = new Delay(4096), c = new Delay(4096);
    let lp = 0, nz = 0;
    for (let i = 0; i < n; i++) {
      nz += 0.3 * ((Math.random() * 2 - 1) - nz);
      const p = bp[i] * (1 + o.noise * nz * 2);
      const L = SR / fr[i] * 0.5 - 1;
      const bore = d.read(L);
      lp = 0.5 * bore + 0.5 * lp;
      const back = -0.95 * lp + o.cone * c.read(L * 0.3); // truncated-cone reflection
      const pd = back - p;
      let refl = 0.7 - 0.3 * pd; refl = refl < -1 ? -1 : refl > 1 ? 1 : refl;
      const y = p + pd * refl;
      d.write(y); c.write(y);
      out[i] = bore;
    }
    return out;
  }

  function flute(fr, bp, o) {
    const n = fr.length, out = new Float32Array(n), bore = new Delay(4096), jet = new Delay(4096);
    let lp = 0, nz = 0, dx = 0, dy = 0;
    const pole = 0.7 - 0.1 * 22050 / SR;
    for (let i = 0; i < n; i++) {
      nz += 0.5 * ((Math.random() * 2 - 1) - nz);
      const p = bp[i] * (1 + o.noise * nz);
      const L = SR / fr[i] - 2;
      const b = bore.read(L);
      lp = (1 - pole) * b + pole * lp;
      const t = lp - dx + 0.995 * dy; dx = lp; dy = t;
      const jd = jet.read(Math.max(1, L * 0.5));
      jet.write(p - 0.5 * t);
      let jt = jd * (jd * jd - 1); jt = jt < -1 ? -1 : jt > 1 ? 1 : jt;
      bore.write(jt + 0.5 * t);
      out[i] = 0.3 * b;
    }
    return out;
  }

  // brass: waveshaped lip buzz — harmonic richness follows breath pressure
  function brass(fr, bp, o) {
    const n = fr.length, out = new Float32Array(n);
    let ph = 0, nz = 0;
    for (let i = 0; i < n; i++) {
      ph += fr[i] / SR; if (ph >= 1) ph -= 1;
      nz += 0.4 * ((Math.random() * 2 - 1) - nz);
      const e = bp[i];
      const k = o.k0 + o.k1 * e;                     // drive rises with pressure
      const x = Math.sin(6.283185 * ph) + 0.18 * Math.sin(12.56637 * ph) * e; // lips: slight even harmonic
      const y = Math.tanh(k * x + o.asym * k * x * x) / Math.tanh(k);
      out[i] = e * y * (1 + o.noise * nz * e);
    }
    return out;
  }

  const MODELS = { clarinet, sax, flute, brass };

  /* ---------- tuning calibration (cached per model + note) ---------- */
  const tuneCache = new Map();
  function measure(x) {
    const st = Math.floor(x.length * 0.45), N = 2048;
    let best = 0, bl = 0;
    for (let lag = 18; lag < 1200 && st + N + lag < x.length; lag++) {
      let s = 0, e1 = 0, e2 = 0;
      for (let i = 0; i < N; i += 2) { const a = x[st + i], b = x[st + i + lag]; s += a * b; e1 += a * a; e2 += b * b; }
      const c = s / Math.sqrt(e1 * e2 + 1e-12);
      if (c > best) { best = c; bl = lag; }
      else if (best > 0.9 && c < best - 0.3) break;
    }
    if (!bl) return null;
    // parabolic refinement
    return SR / bl;
  }
  function offsetCents(model, midi, cfg) {
    const key = model + ':' + midi;
    if (tuneCache.has(key)) return tuneCache.get(key);
    const f = 440 * Math.pow(2, (midi - 69) / 12);
    const n = Math.floor(SR * 0.35);
    const fr = new Float32Array(n).fill(f), bp = new Float32Array(n);
    for (let i = 0; i < n; i++) bp[i] = cfg.pressure[0] + 0.6 * (cfg.pressure[1] - cfg.pressure[0]);
    const x = MODELS[model](fr, bp, { ...cfg, noise: 0 });
    const hz = measure(x);
    let c = hz ? 1200 * Math.log2(hz / f) : 0;
    if (!isFinite(c) || Math.abs(c) > 300) c = 0; // octave jumps etc. → don't "correct"
    tuneCache.set(key, c);
    return c;
  }

  /* ---------- render one note ---------- */
  // o: { model, midi, dur, vel, prevMidi, cfg }
  function note(o) {
    const cfg = o.cfg, model = cfg.model;
    const n = Math.floor(SR * (o.dur + cfg.release * 2 + 0.06));
    const legato = o.prevMidi != null && o.prevMidi !== o.midi && Math.abs(o.prevMidi - o.midi) <= 7;
    const vel = Math.max(0.2, Math.min(1.1, o.vel));
    const off = model === 'brass' ? 0 : offsetCents(model, o.midi, cfg);
    const f = 440 * Math.pow(2, (o.midi - 69) / 12) * Math.pow(2, -off / 1200);
    const from = legato ? 440 * Math.pow(2, (o.prevMidi - 69) / 12) * Math.pow(2, -off / 1200)
      : f * Math.pow(2, -(cfg.scoop * (0.6 + 0.7 * Math.random())) / 1200);
    const fr = pitch(n, {
      f, from, glide: legato ? 0.06 : cfg.scoopTime, dur: o.dur, vibRate: cfg.vib[0], vibCents: cfg.vib[1], vibDelay: Math.min(cfg.vib[2], o.dur * 0.6),
      overshoot: legato ? 0 : cfg.overshoot,
    });
    const env = breath(n, { attack: legato ? cfg.attack * 0.5 : cfg.attack, dur: o.dur, release: cfg.release, swell: cfg.swell, push: legato ? 0 : cfg.push });
    const P = cfg.pressure[0] + (cfg.pressure[1] - cfg.pressure[0]) * vel;
    const bp = new Float32Array(n);
    const growl = cfg.growl && vel > 0.8 && o.dur > 0.2 ? cfg.growl : 0, gr = 26 + Math.random() * 10;
    for (let i = 0; i < n; i++) {
      bp[i] = env[i] * P * (1 + growl * Math.sin(6.283 * gr * i / SR) + (cfg.tremolo || 0) * Math.sin(6.283 * cfg.vib[0] * i / SR) * Math.min(1, i / (SR * 0.4)));
    }
    const x = MODELS[model](fr, bp, cfg);
    dcBlockInPlace(x);
    // smooth fade at the very end (no clicks if a model rings on)
    const fade = Math.floor(SR * 0.02);
    for (let i = 0; i < fade; i++) x[n - 1 - i] *= i / fade;
    return x;
  }

  return { note, SR, _models: MODELS, _offset: offsetCents };
})();
