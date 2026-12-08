// Synthesized instruments and effects. Every voice works in any BaseAudioContext,
// so the same code renders offline (loops/stems) and live (sound check).
// Voice signature: (ctx, out, n) with n = { midi, t, dur, vel, prev }.
const Synth = (() => {
  const f0 = Core.midiToFreq;
  const SR = 44100;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const rand = (a, b) => a + Math.random() * (b - a);

  /* =================== shared resources =================== */
  let noiseBuf = null;
  function noise() {
    if (!noiseBuf) {
      noiseBuf = new AudioBuffer({ length: SR * 2, numberOfChannels: 1, sampleRate: SR });
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    return noiseBuf;
  }

  // Natural-sounding reverb impulse: early reflections + exponentially decaying,
  // progressively darker diffuse tail (RT60 = seconds).
  const irCache = {};
  function impulse(rt60, bright = 0.55) {
    const key = rt60 + ':' + bright;
    if (irCache[key]) return irCache[key];
    const len = Math.floor(SR * (rt60 * 1.1 + 0.1));
    const b = new AudioBuffer({ length: len, numberOfChannels: 2, sampleRate: SR });
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      for (let k = 0; k < 12; k++) {
        const at = Math.floor(SR * rand(0.004, 0.085));
        d[at] += (Math.random() < 0.5 ? -1 : 1) * rand(0.15, 0.55) * (1 - at / (SR * 0.1));
      }
      let lp = 0;
      const start = Math.floor(SR * 0.012);
      for (let i = start; i < len; i++) {
        const t = i / SR;
        const k = bright * (1 - 0.8 * Math.min(1, t / rt60)); // highs die first
        lp += k * ((Math.random() * 2 - 1) - lp);
        const fade = Math.min(1, (i - start) / (SR * 0.03));
        d[i] += lp * Math.exp((-6.9 * t) / rt60) * fade * 0.9;
      }
    }
    return (irCache[key] = b);
  }

  const curveCache = {};
  function driveCurve(k, asym = 0) {
    const key = k + ':' + asym;
    if (curveCache[key]) return curveCache[key];
    const c = new Float32Array(2048);
    const norm = Math.tanh(k * (1 + asym));
    for (let i = 0; i < 2048; i++) {
      const x = (i / 2047) * 2 - 1;
      c[i] = Math.tanh(k * (x + asym * x * x)) / norm;
    }
    return (curveCache[key] = c);
  }

  // band-limited custom waveforms, cached per context
  const waveCache = new WeakMap();
  function wave(ctx, kind) {
    let m = waveCache.get(ctx);
    if (!m) waveCache.set(ctx, (m = {}));
    if (m[kind]) return m[kind];
    const N = 96, re = new Float32Array(N), im = new Float32Array(N);
    for (let k = 1; k < N; k++) {
      if (kind === 'glottal') im[k] = Math.pow(k, -1.2) * (1 - 0.35 * Math.exp(-k / 3)); // voice-like source
      else if (kind === 'warm') im[k] = (1 / k) * Math.exp(-k / 30);                     // softened saw
      else if (kind === 'hollow') im[k] = k % 2 ? 1 / k : 0.25 / k;                       // square-ish, softer
    }
    return (m[kind] = ctx.createPeriodicWave(re, im));
  }

  /* ---------- guitar string physics ----------
     Digital waveguide string (extended Karplus–Strong):
     - excitation = string's initial shape at the pick point (triangle) + pick noise
     - loss filter per round trip sets sustain and how fast highs die
     - first-order allpass gives exact fractional tuning (no resampling)
     - two polarisations (slightly detuned, different decay) → natural beating
     - magnetic pickup modelled as a comb at its position along the string */
  function runString(P, t60, S, ex, len) {
    let L = Math.floor(P - S);
    let d = P - S - L;
    if (d < 0.2) { L -= 1; d += 1; }
    const C = (1 - d) / (1 + d);
    const g = Math.pow(10, (-3 * P) / (SR * t60));
    const line = new Float32Array(L);
    const y = new Float32Array(len);
    let ptr = 0, prev = 0, apIn = 0, apOut = 0;
    for (let n = 0; n < len; n++) {
      const x = line[ptr];
      const lp = g * ((1 - S) * x + S * prev);
      prev = x;
      const ap = C * lp + apIn - C * apOut;
      apIn = lp; apOut = ap;
      line[ptr] = ap + (n < ex.length ? ex[n] : 0);
      y[n] = x;
      if (++ptr === L) ptr = 0;
    }
    return y;
  }

  const gtrCache = new Map();
  function guitarString(midi, o) {
    const key = [midi, o.pickup, o.pick, o.bright, o.t60.toFixed(2), o.variant, o.seconds].join(':');
    if (gtrCache.has(key)) return gtrCache.get(key);
    if (gtrCache.size > 160) gtrCache.delete(gtrCache.keys().next().value);
    const P = SR / f0(midi);
    const len = Math.floor(SR * o.seconds);
    const N = Math.round(P);
    // excitation: triangle displaced at the pick point, plus filtered pick noise
    const apex = Math.max(1, Math.round(N * o.pick));
    const ex = new Float32Array(N);
    let lp = 0;
    for (let i = 0; i < N; i++) {
      const tri = i < apex ? i / apex : (N - i) / (N - apex);
      lp += o.bright * ((Math.random() * 2 - 1) - lp);
      ex[i] = 0.75 * (tri - 0.5) + 0.35 * lp;
    }
    // smooth the excitation a little (softer pick / flesh)
    for (let k = 0; k < (o.bright > 0.7 ? 0 : 2); k++) for (let i = 1; i < N; i++) ex[i] = 0.5 * (ex[i] + ex[i - 1]);
    let mean = 0; for (let i = 0; i < N; i++) mean += ex[i]; mean /= N;
    for (let i = 0; i < N; i++) ex[i] -= mean;

    const S = o.bright > 0.7 ? 0.28 : 0.36;
    const a = runString(P, o.t60, S, ex, len);
    const b = runString(P * (1 + 0.00035 + o.variant * 0.0002), o.t60 * 0.55, S + 0.05, ex, len);
    const D = Math.max(1, Math.round(P * o.pickup));
    const buf = new AudioBuffer({ length: len, numberOfChannels: 1, sampleRate: SR });
    const out = buf.getChannelData(0);
    let hpPrevIn = 0, hpPrevOut = 0;
    for (let n = 0; n < len; n++) {
      const s = 0.65 * a[n] + 0.35 * b[n];
      const sd = n >= D ? 0.65 * a[n - D] + 0.35 * b[n - D] : 0;
      const pu = s - 0.9 * sd;                            // pickup comb
      const hp = pu - hpPrevIn + 0.9985 * hpPrevOut;       // DC blocker
      hpPrevIn = pu; hpPrevOut = hp;
      out[n] = hp;
    }
    let peak = 0;
    for (let n = 0; n < Math.min(len, 8000); n++) peak = Math.max(peak, Math.abs(out[n]));
    if (peak > 0) for (let n = 0; n < len; n++) out[n] /= peak;
    // short fade at the end of the buffer
    const fade = Math.min(len, 2000);
    for (let n = 0; n < fade; n++) out[len - 1 - n] *= n / fade;
    gtrCache.set(key, buf);
    return buf;
  }

  /* =================== node helpers =================== */
  function osc(ctx, type, freq, detune = 0) {
    const o = ctx.createOscillator();
    if (type === 'glottal' || type === 'warm' || type === 'hollow') o.setPeriodicWave(wave(ctx, type));
    else o.type = type;
    o.frequency.value = freq; o.detune.value = detune;
    return o;
  }
  function gain(ctx, v = 0) { const g = ctx.createGain(); g.gain.value = v; return g; }
  function filter(ctx, type, freq, Q = 0.7, dB = 0) {
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = Q; f.gain.value = dB;
    return f;
  }
  function panner(ctx, v) { const p = ctx.createStereoPanner(); p.pan.value = clamp(v, -1, 1); return p; }
  function shaper(ctx, k, asym = 0, os = '2x') {
    const w = ctx.createWaveShaper(); w.curve = driveCurve(k, asym); w.oversample = os; return w;
  }
  function series(...nodes) { for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]); return nodes[nodes.length - 1]; }

  function adsr(param, t, dur, { a = 0.01, peak = 1, d = 0.3, s = 0.7, r = 0.2 }) {
    const hold = Math.max(dur, a + 0.01);
    param.setValueAtTime(0, t);
    param.linearRampToValueAtTime(peak, t + a);
    param.setTargetAtTime(peak * s, t + a, d / 3);
    param.setTargetAtTime(0, t + hold, r / 4);
    return t + hold + r * 1.6;
  }

  // vibrato on detune params; independent LFOs make ensembles breathe
  function vibrato(ctx, targets, { t, end, rate = 5.5, depth = 15, delay = 0.25, independent = false }) {
    const make = list => {
      const l = osc(ctx, 'sine', independent ? rate * rand(0.88, 1.12) : rate);
      const g = gain(ctx, 0);
      const dp = independent ? depth * rand(0.75, 1.25) : depth;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(dp, t + delay);
      l.connect(g);
      list.forEach(o => g.connect(o.detune));
      l.start(t); l.stop(end);
    };
    if (independent) targets.forEach(o => make([o])); else make(targets);
  }

  // stereo unison stack
  function unison(ctx, dest, { t, end, freq, from, glide = 0.06, voices = 3, detune = 10, spread = 0.6, type = 'sawtooth', level = 1, stagger = 0 }) {
    const oscs = [];
    for (let i = 0; i < voices; i++) {
      const pos = voices === 1 ? 0 : (i / (voices - 1)) * 2 - 1;
      const o = osc(ctx, type, freq, pos * detune + rand(-0.15, 0.15) * detune);
      if (from && from !== freq) {
        o.frequency.setValueAtTime(from, t);
        o.frequency.exponentialRampToValueAtTime(freq, t + glide);
      }
      const g = gain(ctx, level / Math.sqrt(voices));
      o.connect(g).connect(panner(ctx, pos * spread)).connect(dest);
      const st = t + (stagger ? Math.random() * stagger : 0);
      o.start(st); o.stop(end);
      oscs.push(o);
    }
    return oscs;
  }

  /* =================== voices =================== */
  const V = {};

  // Grand piano: inharmonic partials, unison-string beating, two-stage decay,
  // velocity-dependent brightness, hammer noise and pitch-based stereo image.
  V.piano = (ctx, out, n) => {
    const f = f0(n.midi), t = n.t, vel = n.vel, hold = Math.max(n.dur, 0.08);
    const end = t + hold + 0.8;
    const out2 = panner(ctx, (n.midi - 64) / 60);
    const cut = Math.min(11000, 900 + vel * vel * 5200 + f * 2);
    const tone = filter(ctx, 'lowpass', cut, 0.5);
    tone.frequency.setValueAtTime(cut, t);
    tone.frequency.setTargetAtTime(cut * 0.4, t, 0.7);
    const body = gain(ctx, 0.3 * vel);
    series(tone, body, out2).connect(out);

    const B = n.midi > 72 ? 0.0005 : 0.00025;
    const maxK = Math.min(12, Math.floor(10000 / f));
    const hammer = Math.sin(Math.PI * 0.13);
    const slowBase = n.midi < 55 ? 4.8 : n.midi < 70 ? 3.4 : 2.1;
    for (let k = 1; k <= maxK; k++) {
      const amp = Math.pow(k, -(2.4 - vel)) * Math.abs(Math.sin(Math.PI * k * 0.13)) / hammer;
      if (amp < 0.004) continue;
      const fk = f * k * Math.sqrt(1 + B * k * k);
      const strings = k <= 3 ? 2 : 1;
      const tauFast = 0.3 / (1 + k * 0.25), tauSlow = slowBase / (1 + k * 0.35);
      for (let s = 0; s < strings; s++) {
        const o = osc(ctx, 'sine', fk, strings === 2 ? (s ? 1 : -1) * (0.7 + k * 0.35) : 0);
        const g = gain(ctx, 0);
        const a = amp / strings;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(a, t + 0.002);
        g.gain.setTargetAtTime(a * 0.35, t + 0.002, tauFast);
        if (hold > 0.25) g.gain.setTargetAtTime(0, t + 0.25, tauSlow);
        g.gain.setTargetAtTime(0, t + hold, n.midi < 50 ? 0.14 : 0.07); // damper
        o.connect(g).connect(tone);
        o.start(t); o.stop(end);
      }
    }
    const h = ctx.createBufferSource(); h.buffer = noise();
    const hg = gain(ctx, 0);
    hg.gain.setValueAtTime(0.07 * vel, t); hg.gain.setTargetAtTime(0, t, 0.008);
    series(h, filter(ctx, 'bandpass', 1400 + vel * 1600, 0.9), hg, out2);
    h.start(t, Math.random()); h.stop(t + 0.06);
  };

  // Electric piano: two slightly detuned FM tines, velocity "bark", warm saturation.
  V.rhodes = (ctx, out, n) => {
    const f = f0(n.midi), t = n.t, vel = n.vel, hold = Math.max(n.dur, 0.08);
    const end = t + hold + 0.6;
    const sat = shaper(ctx, 1.1 + vel * 1.6);
    const post = gain(ctx, 0.32);
    series(sat, filter(ctx, 'lowpass', 7000, 0.5), post).connect(out);
    const decay = n.midi < 60 ? 2.4 : 1.6;
    [-1, 1].forEach(side => {
      const car = osc(ctx, 'sine', f, side * 3), mod = osc(ctx, 'sine', f, side * 3);
      const mg = gain(ctx, 0);
      mg.gain.setValueAtTime(f * (0.35 + 1.7 * vel * vel), t);
      mg.gain.setTargetAtTime(f * 0.07, t, 0.3);
      mod.connect(mg).connect(car.frequency);
      const amp = gain(ctx, 0);
      amp.gain.setValueAtTime(0, t);
      amp.gain.linearRampToValueAtTime(0.5, t + 0.003);
      amp.gain.setTargetAtTime(0, t + 0.003, decay);
      amp.gain.setTargetAtTime(0, t + hold, 0.09);
      series(car, amp, panner(ctx, side * 0.28), sat);
      [car, mod].forEach(o => { o.start(t); o.stop(end); });
    });
    const tine = osc(ctx, 'sine', Math.min(f * 7.03, 14000));
    const tg = gain(ctx, 0);
    tg.gain.setValueAtTime(0.05 * vel, t); tg.gain.setTargetAtTime(0, t, 0.035);
    series(tine, tg, sat);
    tine.start(t); tine.stop(t + 0.3);
  };

  // Bells: struck-bar modes (glockenspiel/celesta) + a little FM sparkle, shimmering pair.
  V.bell = (ctx, out, n) => {
    const f = f0(n.midi), t = n.t, vel = n.vel;
    const end = t + Math.max(n.dur, 0.2) + 2.8;
    const bus = gain(ctx, 0.26 * vel);
    bus.connect(out);
    const modes = [[1, 1, 1.25], [2.756, 0.38, 0.45], [5.404, 0.2, 0.2], [8.933, 0.09, 0.09]];
    modes.forEach(([r, a, tau], i) => {
      if (f * r > 16000) return;
      [-1, 1].forEach(side => {
        if (i > 1 && side > 0) return;
        const o = osc(ctx, 'sine', f * r, i === 0 ? side * 2.5 : 0);
        const g = gain(ctx, 0);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(a * (i === 0 ? 0.6 : 1), t + 0.0015);
        g.gain.setTargetAtTime(0, t + 0.0015, tau);
        series(o, g, panner(ctx, i === 0 ? side * 0.35 : 0), bus);
        o.start(t); o.stop(end);
      });
    });
    const car = osc(ctx, 'sine', f), mod = osc(ctx, 'sine', f * 3.5);
    const mg = gain(ctx, 0);
    mg.gain.setValueAtTime(f * 1.6 * vel, t); mg.gain.setTargetAtTime(0, t, 0.25);
    mod.connect(mg).connect(car.frequency);
    const cg = gain(ctx, 0);
    cg.gain.setValueAtTime(0.3, t); cg.gain.setTargetAtTime(0, t, 0.5);
    series(car, cg, bus);
    [car, mod].forEach(o => { o.start(t); o.stop(end); });
  };

  // Electric guitar: physical string → pickup → amp → speaker cabinet.
  // Clean = neck pickup, warm R&B tone. Dirty = bridge pickup, driven amp, double-tracked.
  const rigs = new WeakMap();
  function guitarRig(ctx, out, dirty) {
    let m = rigs.get(out);
    if (!m) rigs.set(out, (m = {}));
    const k = dirty ? 'dirty' : 'clean';
    if (m[k]) return m[k];
    const head = gain(ctx, 1);
    let tail;
    if (dirty) {
      tail = series(head, filter(ctx, 'highpass', 100), filter(ctx, 'peaking', 900, 0.7, 6), gain(ctx, 7),
        shaper(ctx, 4.5, 0.18, '4x'), shaper(ctx, 1.6, 0, 'none'),
        filter(ctx, 'peaking', 420, 0.9, -4), filter(ctx, 'lowshelf', 130, 0.7, 3), filter(ctx, 'peaking', 2200, 1, 3),
        filter(ctx, 'lowpass', 4300, 0.8), filter(ctx, 'lowpass', 5200, 0.6));
    } else {
      tail = series(head,
        filter(ctx, 'highpass', 70),
        filter(ctx, 'peaking', 3600, 2, 4),           // pickup resonance
        shaper(ctx, 1.25, 0.08),                       // clean valve preamp warmth
        filter(ctx, 'lowshelf', 160, 0.7, 2),          // tone stack
        filter(ctx, 'peaking', 480, 0.8, -3),
        filter(ctx, 'peaking', 2400, 1.1, 2.5),
        filter(ctx, 'peaking', 110, 1.4, 2),           // 12" speaker resonance
        filter(ctx, 'lowpass', 5400, 0.7),             // cabinet roll-off (24 dB/oct)
        filter(ctx, 'lowpass', 6500, 0.5));
    }
    tail.connect(gain(ctx, dirty ? 0.09 : 0.4)).connect(out);
    return (m[k] = head);
  }

  let gtrTake = 0;
  function guitar(ctx, out, n, dirty) {
    const t = n.t, vel = n.vel, hold = Math.max(n.dur, 0.06);
    const hard = vel > 0.8 ? 1 : 0;
    const seconds = dirty ? 4 : 2.6;
    const t60 = dirty ? 7 : 5 * Math.pow(0.5, (n.midi - 40) / 22);
    const end = t + Math.min(hold + 0.35, seconds);

    // one amp + cabinet per stem (like a real rig), shared by every note
    const head = guitarRig(ctx, out, dirty);
    const amp = gain(ctx, 0);
    amp.gain.setValueAtTime(dirty ? 1 : 0.55 + 0.45 * vel, t);
    amp.gain.setTargetAtTime(0, t + hold, dirty ? 0.05 : 0.035); // fretting hand mutes the string
    amp.connect(head);

    const takes = dirty ? [0, 1] : [0];
    takes.forEach(take => {
      const buf = guitarString(n.midi, dirty
        ? { pickup: 0.1, pick: 0.12, bright: 0.85, t60, seconds, variant: take }
        : { pickup: 0.24, pick: 0.17 + 0.03 * ((gtrTake++) % 2), bright: hard ? 0.62 : 0.48, t60, seconds, variant: gtrTake % 2 });
      const s = ctx.createBufferSource();
      s.buffer = buf;
      const st = t + (take ? 0.011 : 0);
      // a plucked string starts slightly sharp, then settles
      s.detune.setValueAtTime(vel * (dirty ? 10 : 6), st);
      s.detune.setTargetAtTime(0, st, 0.04);
      if (hold > 0.45) vibrato(ctx, [s], { t: st, end, rate: dirty ? 5.4 : 4.8, depth: dirty ? 24 : 11, delay: 0.32 });
      series(s, panner(ctx, dirty ? (take ? 0.65 : -0.65) : 0), amp);
      s.start(st); s.stop(end);
    });

    // finger noise sliding to the next note on clean lead lines
    if (!dirty && n.prev != null && n.prev !== n.midi && t > 0.04 && Math.random() < 0.35) {
      const nz = ctx.createBufferSource(); nz.buffer = noise();
      const bp = filter(ctx, 'bandpass', 1300, 3);
      bp.frequency.setValueAtTime(1300, t - 0.04);
      bp.frequency.linearRampToValueAtTime(2800, t);
      const ng = gain(ctx, 0);
      ng.gain.setValueAtTime(0, t - 0.04);
      ng.gain.linearRampToValueAtTime(0.012, t - 0.015);
      ng.gain.linearRampToValueAtTime(0, t + 0.01);
      series(nz, bp, ng, out);
      nz.start(t - 0.04, Math.random()); nz.stop(t + 0.02);
    }
  }
  V.guitar = (ctx, out, n) => guitar(ctx, out, n, false);
  V.distGuitar = (ctx, out, n) => guitar(ctx, out, n, true);

  /* ---------- voices: formant synthesis ---------- */
  const FORMANTS = {
    ah: { f: [800, 1150, 2800, 3500, 4950], a: [1, 0.5, 0.1, 0.04, 0.005], bw: [80, 90, 120, 130, 140] },
    oh: { f: [450, 800, 2830, 3500, 4950], a: [1, 0.3, 0.1, 0.05, 0.004], bw: [70, 80, 100, 130, 135] },
    oo: { f: [325, 700, 2530, 3500, 4950], a: [1, 0.2, 0.03, 0.015, 0.001], bw: [50, 60, 170, 180, 200] },
    eh: { f: [400, 1600, 2700, 3300, 4950], a: [1, 0.25, 0.1, 0.06, 0.006], bw: [60, 80, 120, 150, 200] },
    ih: { f: [350, 1700, 2700, 3700, 4950], a: [1, 0.1, 0.08, 0.04, 0.006], bw: [50, 100, 120, 150, 200] },
  };
  function formantBank(ctx, input, dest, { from, to, t, morph, shift = 1, comp = 4 }) {
    const A = FORMANTS[from], Bv = FORMANTS[to || from];
    for (let i = 0; i < 5; i++) {
      const fa = A.f[i] * shift, fb = Bv.f[i] * shift;
      const bp = filter(ctx, 'bandpass', fa, fa / A.bw[i]);
      if (fb !== fa) {
        bp.frequency.setValueAtTime(fa, t);
        bp.frequency.linearRampToValueAtTime(fb, t + morph);
      }
      const g = gain(ctx, A.a[i] * comp);
      if (Bv.a[i] !== A.a[i]) { g.gain.setValueAtTime(A.a[i] * comp, t); g.gain.linearRampToValueAtTime(Bv.a[i] * comp, t + morph); }
      input.connect(bp).connect(g).connect(dest);
    }
  }
  function singer(ctx, out, n, o) {
    const f = f0(n.midi), t = n.t;
    const amp = gain(ctx, 0);
    const end = adsr(amp.gain, t, n.dur, { a: o.a, peak: o.level * n.vel, d: 0.5, s: 0.88, r: o.r });
    amp.connect(out);
    const src = gain(ctx, 1);
    formantBank(ctx, src, amp, { from: o.from, to: o.to, t, morph: o.morph, shift: o.shift });
    const from = o.scoop ? f * Math.pow(2, -o.scoop / 12) : null;
    const oscs = unison(ctx, src, { t, end, freq: f, from, glide: o.glide || 0.06, voices: o.voices, detune: o.detune, spread: o.spread, type: 'glottal', stagger: o.stagger || 0 });
    vibrato(ctx, oscs, { t, end, rate: o.vibRate, depth: o.vibDepth, delay: o.vibDelay, independent: o.voices > 2 });
    // breath / aspiration through the same vocal tract
    const b = ctx.createBufferSource(); b.buffer = noise();
    series(b, filter(ctx, 'highpass', 1200), gain(ctx, o.breath), src);
    b.start(t, Math.random()); b.stop(end);
    if (o.consonant) {
      const c = ctx.createBufferSource(); c.buffer = noise();
      const cg = gain(ctx, 0);
      cg.gain.setValueAtTime(o.consonant * n.vel, t); cg.gain.setTargetAtTime(0, t, 0.012);
      series(c, filter(ctx, 'bandpass', 5200, 1.2), cg, amp);
      c.start(t, Math.random()); c.stop(t + 0.08);
    }
  }
  V.choir = (ctx, out, n) => singer(ctx, out, n, {
    voices: 5, detune: 14, spread: 0.85, stagger: 0.03,
    from: 'oo', to: n.midi > 62 ? 'ah' : 'oh', morph: 0.9, shift: n.midi < 57 ? 0.88 : 1,
    a: 0.4, r: 0.8, level: 0.2, vibRate: 5, vibDepth: 16, vibDelay: 0.35, breath: 0.035,
  });
  const CHOP_VOWELS = [['ah', 'eh'], ['oo', 'ah'], ['eh', 'ih'], ['oh', 'ah'], ['ah', 'oh']];
  V.vox = (ctx, out, n) => {
    const [from, to] = CHOP_VOWELS[(n.midi * 7 + Math.floor(n.t * 4)) % CHOP_VOWELS.length];
    singer(ctx, out, n, {
      voices: 2, detune: 6, spread: 0.2, from, to, morph: 0.12, shift: 1.12, glide: 0.05,
      a: 0.008, r: 0.07, level: 0.3, scoop: 1.3, vibRate: 5.6, vibDepth: 7, vibDelay: 0.15,
      breath: 0.05, consonant: 0.12,
    });
  };

  /* ---------- pads, strings, winds, synths ---------- */
  V.pad = (ctx, out, n) => {
    const f = f0(n.midi), t = n.t, vel = n.vel;
    const lp = filter(ctx, 'lowpass', 250, 0.9);
    const open = 900 + vel * 900;
    lp.frequency.setValueAtTime(250, t);
    lp.frequency.linearRampToValueAtTime(open, t + 0.9);
    const amp = gain(ctx, 0);
    const end = adsr(amp.gain, t, n.dur, { a: 0.7, peak: 0.13 * vel, d: 1.2, s: 0.85, r: 1.2 });
    const lfo = osc(ctx, 'sine', 0.13), lg = gain(ctx, open * 0.22);
    lfo.connect(lg).connect(lp.frequency); lfo.start(t); lfo.stop(end);
    series(lp, amp).connect(out);
    unison(ctx, lp, { t, end, freq: f, voices: 7, detune: 18, spread: 0.9, type: 'warm' });
    const sub = osc(ctx, 'triangle', f / 2);
    series(sub, gain(ctx, 0.22), lp);
    sub.start(t); sub.stop(end);
  };

  V.strings = (ctx, out, n) => {
    const f = f0(n.midi), t = n.t;
    const amp = gain(ctx, 0);
    const end = adsr(amp.gain, t, n.dur, { a: 0.35, peak: 0.12 * n.vel, d: 0.8, s: 0.9, r: 0.7 });
    const head = gain(ctx, 1);
    series(head, filter(ctx, 'highpass', 180), filter(ctx, 'peaking', 350, 1, 2),
      filter(ctx, 'peaking', 3000, 0.8, 3), filter(ctx, 'lowpass', 5200, 0.6), amp).connect(out);
    const oscs = unison(ctx, head, { t, end, freq: f, voices: 6, detune: 10, spread: 0.85, type: 'warm', stagger: 0.02 });
    vibrato(ctx, oscs, { t, end, rate: 5.2, depth: 12, delay: 0.3, independent: true });
    const bow = ctx.createBufferSource(); bow.buffer = noise();
    series(bow, filter(ctx, 'bandpass', Math.min(f * 3, 9000), 2), gain(ctx, 0.03), head);
    bow.start(t, Math.random()); bow.stop(end);
  };

  // gliding, vocal-ish auto-tune lead
  V.wavy = (ctx, out, n) => {
    const f = f0(n.midi), t = n.t;
    const from = n.prev != null && Math.abs(n.prev - n.midi) <= 7 ? f0(n.prev) : f * Math.pow(2, -1 / 12);
    const amp = gain(ctx, 0);
    const end = adsr(amp.gain, t, n.dur, { a: 0.015, peak: 0.16 * n.vel, d: 0.4, s: 0.85, r: 0.15 });
    amp.connect(out);
    const sat = shaper(ctx, 1.8);
    sat.connect(amp);
    const src = gain(ctx, 1);
    formantBank(ctx, src, sat, { from: 'oh', to: 'ah', t, morph: 0.2, shift: 1.05, comp: 2.2 });
    series(src, filter(ctx, 'lowpass', 2200, 2), gain(ctx, 0.5), sat);
    const oscs = unison(ctx, src, { t, end, freq: f, from, glide: 0.07, voices: 3, detune: 9, spread: 0.5, type: 'sawtooth' });
    vibrato(ctx, oscs, { t, end, rate: 6.2, depth: 30, delay: 0.18 });
  };

  V.synthPluck = (ctx, out, n) => {
    const f = f0(n.midi), t = n.t, hold = Math.max(n.dur, 0.05);
    const start = Math.min(9000, 2500 + f * 4) * (0.6 + 0.4 * n.vel);
    const lp = filter(ctx, 'lowpass', start, 3.5);
    lp.frequency.setValueAtTime(start, t);
    lp.frequency.exponentialRampToValueAtTime(Math.max(300, f * 1.5), t + 0.3);
    const amp = gain(ctx, 0);
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(0.22 * n.vel, t + 0.002);
    amp.gain.setTargetAtTime(0, t + 0.002, 0.28);
    amp.gain.setTargetAtTime(0, t + hold, 0.05);
    series(lp, amp).connect(out);
    const end = t + hold + 1;
    unison(ctx, lp, { t, end, freq: f, voices: 3, detune: 12, spread: 0.6, type: 'sawtooth' });
    const sub = osc(ctx, 'hollow', f / 2);
    series(sub, gain(ctx, 0.25), lp); sub.start(t); sub.stop(end);
  };

  V.sub = (ctx, out, n) => {
    const f = f0(n.midi), t = n.t;
    const amp = gain(ctx, 0);
    const end = adsr(amp.gain, t, n.dur, { a: 0.004, peak: 0.6 * n.vel, d: 0.8, s: 0.75, r: 0.1 });
    series(amp, shaper(ctx, 2.2), filter(ctx, 'lowpass', 1200, 0.6)).connect(out);
    const o = osc(ctx, 'sine', f);
    o.frequency.setValueAtTime(f * 2.2, t);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.04); // punch
    o.connect(amp); o.start(t); o.stop(end);
  };

  /* ---------- more colours: keys, mallets, plucks, brass, synths ---------- */
  // Tonewheel organ: drawbar sines, key click, rotating-speaker stereo tremolo.
  V.organ = (ctx, out, n) => {
    const f = f0(n.midi), t = n.t, hold = Math.max(n.dur, 0.08);
    const end = t + hold + 0.3;
    const amp = gain(ctx, 0);
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(0.09 * (0.6 + 0.4 * n.vel), t + 0.006);
    amp.gain.setTargetAtTime(0, t + hold, 0.045);
    const body = series(amp, shaper(ctx, 1.5, 0.05), filter(ctx, 'lowpass', 5200, 0.6));
    const lfo = osc(ctx, 'sine', 5.9);
    [-1, 1].forEach(side => {
      const g = gain(ctx, 0.8), lg = gain(ctx, side * 0.22);
      lfo.connect(lg).connect(g.gain);
      series(body, g, panner(ctx, side * 0.55), out);
    });
    lfo.start(t); lfo.stop(end);
    const bars = [[0.5, 0.55], [1, 1], [1.5, 0.45], [2, 0.6], [3, 0.28], [4, 0.3], [6, 0.1]];
    const oscs = [];
    bars.forEach(([r, a]) => {
      if (f * r > 12000) return;
      const o = osc(ctx, 'sine', f * r, rand(-2, 2));
      series(o, gain(ctx, a), amp);
      o.start(t); o.stop(end); oscs.push(o);
    });
    vibrato(ctx, oscs, { t, end, rate: 6.6, depth: 5, delay: 0.05 });
    const c = ctx.createBufferSource(); c.buffer = noise();
    const cg = gain(ctx, 0);
    cg.gain.setValueAtTime(0.05 * n.vel, t); cg.gain.setTargetAtTime(0, t, 0.004);
    series(c, filter(ctx, 'bandpass', 2600, 1), cg, out);
    c.start(t, Math.random()); c.stop(t + 0.04);
  };

  // Concert harp: plucked partials that ring, darker and longer in the low register.
  V.harp = (ctx, out, n) => {
    const f = f0(n.midi), t = n.t, vel = n.vel;
    const ring = n.midi < 60 ? 1.4 : 1;
    const end = t + Math.max(n.dur, 0.2) + 2.6 * ring;
    const bus = gain(ctx, 0.24 * vel);
    series(bus, filter(ctx, 'lowpass', 2500 + vel * 4000, 0.5), panner(ctx, (n.midi - 66) / 45), out);
    const pos = 0.28, norm = Math.sin(Math.PI * pos);
    for (let k = 1; k <= 9; k++) {
      if (f * k > 12000) break;
      const a = Math.pow(k, -1.5) * Math.abs(Math.sin(Math.PI * k * pos)) / norm;
      if (a < 0.01) continue;
      const o = osc(ctx, 'sine', f * k * (1 + 0.0002 * k * k), rand(-1, 1));
      const g = gain(ctx, 0);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(a, t + 0.003);
      g.gain.setTargetAtTime(0, t + 0.003, (2.2 * ring) / (1 + k * 0.7));
      series(o, g, bus);
      o.start(t); o.stop(end);
    }
    const p = ctx.createBufferSource(); p.buffer = noise();
    const pg = gain(ctx, 0);
    pg.gain.setValueAtTime(0.12, t); pg.gain.setTargetAtTime(0, t, 0.006);
    series(p, filter(ctx, 'bandpass', Math.min(f * 3, 7000), 2), pg, bus);
    p.start(t, Math.random()); p.stop(t + 0.05);
  };

  // Music box: tuned steel comb — bright, glassy, short, with a mechanical tick.
  V.musicBox = (ctx, out, n) => {
    const f = f0(n.midi), t = n.t, vel = n.vel;
    const end = t + 2.4;
    const bus = gain(ctx, 0.22 * vel);
    series(bus, filter(ctx, 'highpass', 300), out);
    [[1, 1, 0.9], [2.0, 0.18, 0.5], [5.2, 0.14, 0.14], [9.6, 0.05, 0.05]].forEach(([r, a, tau], i) => {
      if (f * r > 16000) return;
      [-1, 1].forEach(side => {
        if (i && side > 0) return;
        const o = osc(ctx, 'sine', f * r, i ? 0 : side * 3);
        const g = gain(ctx, 0);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(a * (i ? 1 : 0.6), t + 0.001);
        g.gain.setTargetAtTime(0, t + 0.001, tau);
        series(o, g, panner(ctx, i ? 0 : side * 0.4), bus);
        o.start(t); o.stop(end);
      });
    });
    const c = ctx.createBufferSource(); c.buffer = noise();
    const cg = gain(ctx, 0);
    cg.gain.setValueAtTime(0.15, t); cg.gain.setTargetAtTime(0, t, 0.002);
    series(c, filter(ctx, 'bandpass', 6000, 2), cg, bus);
    c.start(t, Math.random()); c.stop(t + 0.02);
  };

  // Marimba: wooden bar modes (1 : 3.93 : 9.24) + soft mallet thump, tube resonance.
  V.marimba = (ctx, out, n) => {
    const f = f0(n.midi), t = n.t, vel = n.vel;
    const decay = clamp(0.9 - (n.midi - 48) * 0.016, 0.25, 1.1);
    const end = t + decay * 5 + 0.1;
    const bus = gain(ctx, 0.34 * vel);
    series(bus, filter(ctx, 'peaking', f, 4, 3), panner(ctx, (n.midi - 64) / 40), out);
    [[1, 1, decay], [3.93, 0.32 * vel, decay * 0.22], [9.24, 0.1 * vel, decay * 0.07]].forEach(([r, a, tau]) => {
      if (f * r > 15000) return;
      const o = osc(ctx, 'sine', f * r);
      const g = gain(ctx, 0);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(a, t + 0.002);
      g.gain.setTargetAtTime(0, t + 0.002, tau);
      series(o, g, bus);
      o.start(t); o.stop(end);
    });
    const m = ctx.createBufferSource(); m.buffer = noise();
    const mg = gain(ctx, 0);
    mg.gain.setValueAtTime(0.25 * vel, t); mg.gain.setTargetAtTime(0, t, 0.005);
    series(m, filter(ctx, 'lowpass', 900 + vel * 1200, 0.8), mg, bus);
    m.start(t, Math.random()); m.stop(t + 0.04);
  };

  // Kalimba: thumb piano tine — round fundamental, inharmonic ping, slight buzz.
  V.kalimba = (ctx, out, n) => {
    const f = f0(n.midi), t = n.t, vel = n.vel;
    const end = t + 2.2;
    const bus = gain(ctx, 0.3 * vel);
    series(bus, filter(ctx, 'peaking', 300, 1, 3), panner(ctx, ((n.midi % 2) ? 1 : -1) * 0.25), out);
    [[1, 1, 0.75], [5.95, 0.2, 0.06], [15.9, 0.06, 0.018]].forEach(([r, a, tau]) => {
      if (f * r > 16000) return;
      const o = osc(ctx, 'sine', f * r);
      const g = gain(ctx, 0);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(a, t + 0.002);
      g.gain.setTargetAtTime(0, t + 0.002, tau);
      series(o, g, bus);
      o.start(t); o.stop(end);
    });
    const bz = osc(ctx, 'sawtooth', f);
    const bg = gain(ctx, 0);
    bg.gain.setValueAtTime(0.025, t); bg.gain.setTargetAtTime(0, t, 0.08);
    series(bz, filter(ctx, 'bandpass', 3200, 2), bg, bus);
    bz.start(t); bz.stop(t + 0.5);
    const th = ctx.createBufferSource(); th.buffer = noise();
    const tg = gain(ctx, 0);
    tg.gain.setValueAtTime(0.18, t); tg.gain.setTargetAtTime(0, t, 0.004);
    series(th, filter(ctx, 'lowpass', 700), tg, bus);
    th.start(t, Math.random()); th.stop(t + 0.03);
  };

  /* ---------- winds & brass ----------
     One breath-driven engine, configured per instrument. What makes these read
     as real players rather than synths:
     - brightness follows breath pressure: the tone filter opens with the attack
       and with velocity (soft = dark/round, loud = brassy/edgy), then relaxes
     - fixed body formants (bore/bell resonances) that don't move with pitch
     - breath noise shaped by the same body, plus an attack "chiff"/lip buzz
     - onset pitch scoop or a legato slide from the previous note
     - vibrato that arrives late, with slightly irregular rate, plus slow drift
     - long notes swell a little and the vibrato deepens (how players phrase)
     - optional growl (sax), reed/lip saturation, key clicks */
  function wind(ctx, out, n, P) {
    const f = f0(n.midi), t = n.t, vel = clamp(n.vel, 0.2, 1.1);
    const hold = Math.max(n.dur, 0.06);
    const legato = n.prev != null && n.prev !== n.midi && Math.abs(n.prev - n.midi) <= 7 && P.slide;
    const atk = legato ? P.attack * 0.5 : P.attack;
    const end = t + hold + P.release * 1.8 + 0.05;

    // output: body formants → tone/drive → amp → pan
    const amp = gain(ctx, 0);
    const peak = P.level * (0.55 + 0.45 * vel);
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(peak * (P.burst || 1), t + atk);
    amp.gain.setTargetAtTime(peak * P.sustain, t + atk, P.decay);
    if (hold > 0.45) { // swell on long notes
      amp.gain.setTargetAtTime(peak * P.sustain * (1 + (P.swell || 0.12)), t + hold * 0.45, hold * 0.3);
    }
    amp.gain.setTargetAtTime(0, t + hold, P.release / 3);
    let tail = amp;
    if (P.mute) tail = series(amp, ...P.mute(ctx));
    series(tail, panner(ctx, (P.pan || 0) + (n.midi - P.center) / 90)).connect(out);

    const body = gain(ctx, 1);
    let node = body;
    P.formants.forEach(([fr, q, db]) => { const fl = filter(ctx, 'peaking', fr, q, db); node.connect(fl); node = fl; });
    const hp = filter(ctx, 'highpass', P.hp || 120, 0.6); node.connect(hp); node = hp;
    const top = filter(ctx, 'lowpass', P.top || 9000, 0.5); node.connect(top); node = top;
    node.connect(amp);

    // tone filter that opens with breath pressure
    const open = Math.min(16000, f * (P.bright[0] + P.bright[1] * vel));
    const tone = filter(ctx, 'lowpass', f * 1.3, P.toneQ || 0.8);
    tone.frequency.setValueAtTime(f * 1.3, t);
    tone.frequency.linearRampToValueAtTime(open * (P.blat || 1), t + atk * 0.8);
    tone.frequency.setTargetAtTime(open * (P.settle || 0.8), t + atk, 0.12);
    tone.frequency.setTargetAtTime(f * 1.5, t + hold, P.release / 2.5);
    const drive = shaper(ctx, P.drive[0] + P.drive[1] * vel, P.asym || 0);
    series(tone, drive, body);

    // pitch: scoop / slide in, late vibrato, slow drift
    const oscs = [];
    const from = legato ? f0(n.prev) : f * Math.pow(2, -(P.scoop * (0.6 + 0.6 * Math.random())) / 1200);
    const glide = legato ? 0.055 : P.scoopTime;
    P.source.forEach(([type, mul, lvl, det]) => {
      const o = osc(ctx, type, f * mul, det || 0);
      o.frequency.setValueAtTime(from * mul, t);
      o.frequency.exponentialRampToValueAtTime(f * mul, t + glide);
      if (P.overshoot && !legato) { // lip buzz: overshoot then settle
        o.detune.setValueAtTime((det || 0) + P.overshoot, t + glide);
        o.detune.setTargetAtTime(det || 0, t + glide, 0.03);
      }
      series(o, gain(ctx, lvl), tone);
      o.start(t); o.stop(end);
      oscs.push(o);
    });
    const vibDepth = P.vib[1] * (hold > 0.8 ? 1.35 : 1);
    vibrato(ctx, oscs, { t, end, rate: P.vib[0] * rand(0.94, 1.06), depth: vibDepth, delay: Math.min(P.vib[2], hold * 0.6) });
    if (hold > 0.3) { // slow, human pitch drift
      const dr = osc(ctx, 'sine', rand(0.6, 1.4)), dg = gain(ctx, rand(2, 4));
      dr.connect(dg); oscs.forEach(o => dg.connect(o.detune)); dr.start(t); dr.stop(end);
    }
    if (P.tremolo) { // flute vibrato is mostly breath (amplitude)
      const l = osc(ctx, 'sine', P.vib[0]), lg = gain(ctx, 0);
      lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(peak * P.tremolo, t + Math.min(P.vib[2] + 0.2, hold));
      l.connect(lg).connect(amp.gain); l.start(t); l.stop(end);
    }
    if (P.growl && vel > 0.8 && hold > 0.2) { // throat growl on hard notes
      const g = osc(ctx, 'sine', rand(28, 38)), gg = gain(ctx, peak * P.growl);
      g.connect(gg).connect(amp.gain); g.start(t); g.stop(end);
    }

    // breath: steady air through the body + an attack chiff / buzz
    const nz = ctx.createBufferSource(); nz.buffer = noise();
    const ng = gain(ctx, 0);
    const br = P.breath * (0.6 + 0.6 * vel);
    ng.gain.setValueAtTime(0, t);
    ng.gain.linearRampToValueAtTime(br * (legato ? 1 : P.chiff), t + 0.012);
    ng.gain.setTargetAtTime(br, t + 0.012, 0.04);
    ng.gain.setTargetAtTime(0, t + hold, P.release / 3);
    series(nz, filter(ctx, 'bandpass', Math.min(14000, P.breathAt === 'pitch' ? f * 2 : P.breathAt), P.breathQ || 0.9), ng, body);
    nz.start(t, Math.random() * 1.5); nz.stop(end);
    if (P.click && !legato) { // key / valve click
      const c = ctx.createBufferSource(); c.buffer = noise();
      const cg = gain(ctx, 0);
      cg.gain.setValueAtTime(P.click, t); cg.gain.setTargetAtTime(0, t, 0.006);
      series(c, filter(ctx, 'bandpass', 3200, 1.5), cg, amp);
      c.start(t, Math.random()); c.stop(t + 0.05);
    }
  }

  const WIND = {
    // Alto sax: conical bore, every harmonic, honky mids, breathy and growly when pushed
    sax: {
      center: 67, level: 0.2, attack: 0.045, decay: 0.25, sustain: 0.82, release: 0.14, swell: 0.15,
      source: [['warm', 1, 0.75, -3], ['warm', 1, 0.75, 3], ['hollow', 1, 0.25, 0]],
      bright: [2.2, 7], toneQ: 0.9, blat: 1.15, settle: 0.75, drive: [1.3, 2.4], asym: 0.12,
      formants: [[620, 1.3, 5], [1450, 1.6, 4], [2800, 2, 3.5], [250, 1, -3]], hp: 170, top: 7500,
      scoop: 45, scoopTime: 0.07, vib: [5.1, 14, 0.32], slide: true, growl: 0.1,
      breath: 0.05, breathAt: 2400, breathQ: 0.7, chiff: 2.2, click: 0.05,
    },
    // Tenor sax: bigger, darker, more breath — late-night R&B and soul
    tenorSax: {
      center: 58, level: 0.21, attack: 0.05, decay: 0.3, sustain: 0.84, release: 0.17, swell: 0.18,
      source: [['warm', 1, 0.75, -4], ['warm', 1, 0.75, 4], ['hollow', 1, 0.3, 0]],
      bright: [2, 6], toneQ: 0.85, blat: 1.1, settle: 0.72, drive: [1.4, 2.6], asym: 0.15,
      formants: [[470, 1.2, 5], [1150, 1.5, 4], [2400, 2, 3], [180, 1, -2]], hp: 110, top: 6500,
      scoop: 55, scoopTime: 0.08, vib: [4.8, 16, 0.35], slide: true, growl: 0.14,
      breath: 0.07, breathAt: 1900, breathQ: 0.7, chiff: 2, click: 0.05,
    },
    // Trumpet: bright saw-like buzz, lip "blat" on the attack, bell resonance
    trumpet: {
      center: 70, level: 0.15, attack: 0.03, burst: 1.12, decay: 0.18, sustain: 0.8, release: 0.1, swell: 0.1,
      source: [['sawtooth', 1, 0.7, -2], ['sawtooth', 1, 0.7, 2]],
      bright: [2.5, 9], toneQ: 1.3, blat: 1.4, settle: 0.7, drive: [1.2, 2], asym: 0.08,
      formants: [[1250, 1.4, 5], [2600, 2, 4], [500, 1, -2]], hp: 230, top: 10000,
      scoop: 60, scoopTime: 0.045, overshoot: 9, vib: [5.6, 11, 0.35], slide: true,
      breath: 0.02, breathAt: 3000, breathQ: 0.8, chiff: 3, click: 0.03,
    },
    // Harmon-muted trumpet: nasal, intimate — lo-fi / R&B / jazz-rap staple
    muteTrumpet: {
      center: 70, level: 0.2, attack: 0.035, decay: 0.2, sustain: 0.85, release: 0.12, swell: 0.08,
      source: [['sawtooth', 1, 0.7, -2], ['sawtooth', 1, 0.7, 2]],
      bright: [3, 6], toneQ: 1, blat: 1.2, settle: 0.8, drive: [1.1, 1.4],
      formants: [[1700, 2.4, 9], [3200, 3, 5], [600, 1, -8]], hp: 450, top: 6000,
      mute: c => [filter(c, 'bandpass', 1750, 1.1), filter(c, 'peaking', 3000, 2, 3)],
      scoop: 40, scoopTime: 0.05, overshoot: 5, vib: [5.4, 10, 0.3], slide: true,
      breath: 0.03, breathAt: 2600, breathQ: 1, chiff: 2, click: 0.02,
    },
    // Trombone: section foundation for horn stabs
    trombone: {
      center: 55, level: 0.17, attack: 0.05, burst: 1.08, decay: 0.25, sustain: 0.85, release: 0.15,
      source: [['sawtooth', 1, 0.7, -3], ['sawtooth', 1, 0.7, 3]],
      bright: [2, 6], toneQ: 1.1, blat: 1.25, settle: 0.7, drive: [1.2, 1.8],
      formants: [[520, 1.2, 4], [1100, 1.6, 3], [2300, 2, 2]], hp: 80, top: 7000,
      scoop: 50, scoopTime: 0.06, vib: [5, 8, 0.4], slide: true,
      breath: 0.02, breathAt: 1500, chiff: 2,
    },
    // Concert flute: near-sine tone, airy breath around the pitch, breath vibrato, chiff
    flute: {
      center: 77, level: 0.24, attack: 0.06, decay: 0.25, sustain: 0.88, release: 0.16, swell: 0.12,
      source: [['sine', 1, 0.9, 0], ['sine', 2, 0.14, 2], ['sine', 3, 0.05, -2]],
      bright: [3, 3], toneQ: 0.5, settle: 0.9, drive: [1.05, 0.5],
      formants: [[2600, 1, 2]], hp: 260, top: 9000,
      scoop: 22, scoopTime: 0.06, vib: [5, 9, 0.25], tremolo: 0.11, slide: true,
      breath: 0.06, breathAt: 'pitch', breathQ: 2.2, chiff: 4,
    },
    // Pan flute: breathy, hollow, strong chiff — the trap-flute colour
    panFlute: {
      center: 74, level: 0.24, attack: 0.03, burst: 1.15, decay: 0.12, sustain: 0.78, release: 0.14,
      source: [['sine', 1, 0.9, 0], ['sine', 3, 0.1, 0]],
      bright: [4, 2], toneQ: 0.5, settle: 0.9, drive: [1.1, 0.6],
      formants: [[1800, 1, 2]], hp: 300, top: 10000,
      scoop: 30, scoopTime: 0.04, vib: [5.5, 7, 0.3], tremolo: 0.08, slide: true,
      breath: 0.12, breathAt: 'pitch', breathQ: 1.4, chiff: 5,
    },
    // Clarinet: odd harmonics (closed cylinder), woody and round
    clarinet: {
      center: 64, level: 0.2, attack: 0.05, decay: 0.3, sustain: 0.9, release: 0.13,
      source: [['hollow', 1, 0.9, 0], ['sine', 1, 0.3, 0]],
      bright: [2.5, 4.5], toneQ: 0.7, settle: 0.85, drive: [1.1, 1.2],
      formants: [[1500, 1.6, 3], [3400, 2, 2]], hp: 140, top: 7000,
      scoop: 20, scoopTime: 0.05, vib: [5, 5, 0.4], slide: true,
      breath: 0.035, breathAt: 2800, breathQ: 0.8, chiff: 2, click: 0.03,
    },
  };
  /* ---------- physical-model winds (see winds.js) ----------
     The model renders the instrument's own sound (reed/jet/lips + air column);
     here it only gets the body/bell resonances, a little air and placement. */
  const MODEL = {
    sax:         { model: 'sax', cone: 0.1, pressure: [0.64, 0.92], noise: 0.07, attack: 0.03, release: 0.08, swell: 0.12, push: 0.15, scoop: 40, scoopTime: 0.06, vib: [5.1, 13, 0.32], growl: 0.12, lo: 49,
                   body: [[650, 1.2, 3], [1500, 1.5, 2.5], [2900, 2, 2]], hp: 150, top: 9500, level: 0.34 },
    tenorSax:    { model: 'sax', cone: 0.1, pressure: [0.64, 0.9], noise: 0.11, attack: 0.035, release: 0.1, swell: 0.15, push: 0.12, scoop: 50, scoopTime: 0.07, vib: [4.8, 15, 0.35], growl: 0.16, lo: 44,
                   body: [[480, 1.2, 3], [1200, 1.5, 2], [2500, 2, 1.5]], hp: 95, top: 7500, level: 0.34 },
    clarinet:    { model: 'clarinet', pressure: [0.62, 0.85], noise: 0.09, attack: 0.04, release: 0.08, swell: 0.08, scoop: 15, scoopTime: 0.05, vib: [5, 4, 0.4], lo: 50,
                   body: [[1500, 1.5, 2]], hp: 130, top: 8500, level: 0.3 },
    flute:       { model: 'flute', pressure: [0.8, 1.0], noise: 0.12, attack: 0.05, release: 0.1, swell: 0.1, push: 0.2, tremolo: 0.05, scoop: 20, scoopTime: 0.05, vib: [5, 7, 0.25], lo: 60,
                   body: [[2600, 1, 1.5]], hp: 240, top: 12000, level: 0.55 },
    panFlute:    { model: 'flute', pressure: [0.78, 0.98], noise: 0.32, attack: 0.02, release: 0.12, swell: 0.05, push: 0.35, tremolo: 0.04, scoop: 30, scoopTime: 0.04, vib: [5.5, 5, 0.3], lo: 60,
                   body: [[1800, 1, 2]], hp: 280, top: 12000, level: 0.55 },
    trumpet:     { model: 'brass', k0: 0.8, k1: 3.2, asym: 0.1, noise: 0.08, pressure: [0.55, 1], attack: 0.025, release: 0.07, swell: 0.08, push: 0.25, overshoot: 10, scoop: 55, scoopTime: 0.04, vib: [5.6, 9, 0.35], lo: 52,
                   body: [[1250, 1.4, 4], [2600, 2, 3], [500, 1, -2]], hp: 220, top: 11000, level: 0.2 },
    muteTrumpet: { model: 'brass', k0: 0.7, k1: 2.2, asym: 0.08, noise: 0.06, pressure: [0.55, 0.95], attack: 0.03, release: 0.08, swell: 0.06, push: 0.15, overshoot: 6, scoop: 40, scoopTime: 0.05, vib: [5.4, 9, 0.3], lo: 52,
                   body: [[1700, 2.4, 9], [3200, 3, 5], [600, 1, -8]], hp: 450, top: 6500, mute: true, level: 0.22 },
    trombone:    { model: 'brass', k0: 0.7, k1: 2.6, asym: 0.12, noise: 0.06, pressure: [0.55, 1], attack: 0.04, release: 0.1, swell: 0.08, push: 0.2, overshoot: 8, scoop: 50, scoopTime: 0.06, vib: [5, 7, 0.4], lo: 34,
                   body: [[520, 1.2, 3], [1100, 1.6, 2]], hp: 70, top: 8000, level: 0.2 },
  };
  function modelVoice(ctx, out, n, C, pan = 0) {
    let midi = n.midi;
    while (midi < C.lo) midi += 12; // keep inside the instrument's real range
    const data = Winds.note({ midi, dur: Math.max(0.06, n.dur), vel: n.vel, prevMidi: n.prev != null ? n.prev + (midi - n.midi) : null, cfg: C });
    const buf = new AudioBuffer({ length: data.length, numberOfChannels: 1, sampleRate: SR });
    buf.copyToChannel(data, 0);
    const src = ctx.createBufferSource(); src.buffer = buf;
    let node = src;
    const add = x => { node.connect(x); node = x; };
    C.body.forEach(([fr, q, db]) => add(filter(ctx, 'peaking', fr, q, db)));
    if (C.mute) { add(filter(ctx, 'bandpass', 1750, 1.1)); add(filter(ctx, 'peaking', 3000, 2, 3)); }
    add(filter(ctx, 'highpass', C.hp, 0.6));
    add(filter(ctx, 'lowpass', C.top, 0.5));
    add(gain(ctx, C.level));
    add(panner(ctx, pan + (midi - 64) / 100));
    node.connect(out);
    src.start(n.t);
  }
  Object.entries(MODEL).forEach(([id, C]) => { V[id] = (ctx, out, n) => modelVoice(ctx, out, n, C); });

  // Horn section: two trumpets (slightly apart in time, tuning and space) over a
  // trombone an octave down — soul/hip-hop horn stabs.
  V.brass = (ctx, out, n) => {
    modelVoice(ctx, out, { ...n, vel: n.vel * 0.95 }, { ...MODEL.trumpet, level: 0.13 }, -0.35);
    modelVoice(ctx, out, { ...n, t: n.t + 0.013, vel: n.vel * 0.9, midi: n.midi }, { ...MODEL.trumpet, level: 0.12, vib: [5.9, 8, 0.4] }, 0.35);
    if (n.midi - 12 >= 40) modelVoice(ctx, out, { ...n, midi: n.midi - 12, t: n.t + 0.007, prev: n.prev != null ? n.prev - 12 : null }, { ...MODEL.trombone, level: 0.16 }, 0);
  };


  // Koto: bright plucked silk string (waveguide) with the player's press-bend.
  V.koto = (ctx, out, n) => {
    const t = n.t, vel = n.vel, hold = Math.max(n.dur, 0.08);
    const seconds = 2.4, end = t + Math.min(hold + 0.6, seconds);
    const buf = guitarString(n.midi, { pickup: 0.05, pick: 0.08, bright: 0.9, t60: 3.2, seconds, variant: n.midi % 2 });
    const s = ctx.createBufferSource(); s.buffer = buf;
    s.detune.setValueAtTime(35 * vel, t);
    s.detune.setTargetAtTime(0, t, 0.035);
    if (hold > 0.5) {
      s.detune.setTargetAtTime(60, t + 0.3, 0.12);      // oshide: press behind the bridge
      s.detune.setTargetAtTime(0, t + 0.3 + hold * 0.4, 0.15);
    }
    const amp = gain(ctx, 0.36 * (0.5 + 0.5 * vel));
    amp.gain.setTargetAtTime(0, t + hold + 0.25, 0.12);
    series(s, filter(ctx, 'highpass', 160), filter(ctx, 'peaking', 2500, 1.3, 5), filter(ctx, 'peaking', 700, 1, -3),
      filter(ctx, 'lowpass', 7500, 0.6), amp, panner(ctx, (n.midi - 66) / 50), out);
    s.start(t); s.stop(end);
  };

  // Cello: bowed low string with body resonances, wide vibrato and rosin noise.
  V.cello = (ctx, out, n) => {
    const f = f0(n.midi), t = n.t;
    const amp = gain(ctx, 0);
    const end = adsr(amp.gain, t, n.dur, { a: 0.12, peak: 0.15 * n.vel, d: 0.6, s: 0.9, r: 0.35 });
    const head = gain(ctx, 1);
    series(head, filter(ctx, 'highpass', 55), filter(ctx, 'peaking', 260, 1.2, 5), filter(ctx, 'peaking', 700, 1, 2),
      filter(ctx, 'peaking', 2500, 1, 3), filter(ctx, 'lowpass', 4200, 0.6), amp, panner(ctx, -0.1)).connect(out);
    const oscs = unison(ctx, head, { t, end, freq: f, voices: 2, detune: 5, spread: 0.3, type: 'warm' });
    vibrato(ctx, oscs, { t, end, rate: 5, depth: 18, delay: 0.35 });
    const bow = ctx.createBufferSource(); bow.buffer = noise();
    const bg = gain(ctx, 0);
    bg.gain.setValueAtTime(0.09, t); bg.gain.setTargetAtTime(0.035, t, 0.08);
    series(bow, filter(ctx, 'bandpass', Math.min(f * 4, 6000), 1.5), bg, head);
    bow.start(t, Math.random()); bow.stop(end);
  };

  // Rage lead: wide 7-voice supersaw, driven, gliding between notes.
  V.rageLead = (ctx, out, n) => {
    const f = f0(n.midi), t = n.t;
    const from = n.prev != null && n.prev !== n.midi && Math.abs(n.prev - n.midi) <= 12 ? f0(n.prev) : null;
    const amp = gain(ctx, 0);
    const end = adsr(amp.gain, t, n.dur, { a: 0.005, peak: 0.09 * n.vel, d: 0.35, s: 0.8, r: 0.12 });
    const lp = filter(ctx, 'lowpass', 5200, 0.9);
    series(lp, shaper(ctx, 2.6, 0.1), filter(ctx, 'highpass', 220), filter(ctx, 'peaking', 3000, 0.8, 2), amp).connect(out);
    unison(ctx, lp, { t, end, freq: f, from, glide: 0.045, voices: 7, detune: 26, spread: 0.95, type: 'sawtooth' });
    const o2 = osc(ctx, 'square', f / 2);
    series(o2, gain(ctx, 0.18), lp); o2.start(t); o2.stop(end);
  };

  // Glass pad: slow-blooming FM pairs — airy, crystalline, cold.
  V.glassPad = (ctx, out, n) => {
    const f = f0(n.midi), t = n.t;
    const amp = gain(ctx, 0);
    const end = adsr(amp.gain, t, n.dur, { a: 0.45, peak: 0.12 * n.vel, d: 1, s: 0.85, r: 1.1 });
    series(amp, filter(ctx, 'lowpass', 7000, 0.5)).connect(out);
    [-1, 1].forEach(side => {
      const car = osc(ctx, 'sine', f, side * 6), mod = osc(ctx, 'sine', f * 2, side * 6);
      const mg = gain(ctx, 0);
      mg.gain.setValueAtTime(f * 0.15, t);
      mg.gain.linearRampToValueAtTime(f * 1.1, t + 0.6);
      mg.gain.setTargetAtTime(f * 0.6, t + 0.6, 1.2);
      mod.connect(mg).connect(car.frequency);
      series(car, gain(ctx, 0.5), panner(ctx, side * 0.75), amp);
      [car, mod].forEach(o => { o.start(t); o.stop(end); });
    });
    const sh = osc(ctx, 'sine', f * 4, 4);
    series(sh, gain(ctx, 0.05), amp); sh.start(t); sh.stop(end);
  };

  /* =================== textures =================== */
  function texture(ctx, out, kind, seconds) {
    if (kind === 'vinyl') {
      const len = Math.floor(SR * seconds);
      const b = new AudioBuffer({ length: len, numberOfChannels: 2, sampleRate: SR });
      for (let c = 0; c < 2; c++) {
        const d = b.getChannelData(c);
        let lp = 0;
        for (let i = 0; i < len; i++) {
          lp += 0.08 * ((Math.random() * 2 - 1) - lp);
          d[i] = lp * 0.25;
          if (Math.random() < 0.00018) {
            const amp = rand(0.2, 1) * (Math.random() < 0.5 ? -1 : 1);
            for (let k = 0; k < 40 && i + k < len; k++) d[i + k] += amp * Math.exp(-k / 5);
          }
        }
      }
      const s = ctx.createBufferSource(); s.buffer = b;
      series(s, filter(ctx, 'highpass', 400), gain(ctx, 0.5), out);
      s.start(0);
    } else {
      [0, 1].forEach(c => {
        const s = ctx.createBufferSource(); s.buffer = noise(); s.loop = true;
        const bp = filter(ctx, 'bandpass', 700, 0.8);
        const lfo = osc(ctx, 'sine', 0.07 + c * 0.03), lg = gain(ctx, 450);
        lfo.connect(lg).connect(bp.frequency);
        series(s, bp, gain(ctx, 0.35), panner(ctx, c ? 0.6 : -0.6), out);
        s.start(0, c * 0.5); lfo.start(0);
      });
    }
  }

  /* =================== per-stem effect chain =================== */
  // fx: { wobble, hp, lp, sweep, sat, air, reverb, size, bright, delay, delayBeats, pan, chorus, tremolo }
  function chain(ctx, dest, fx, bpm) {
    const input = gain(ctx, 1);
    let node = input;
    const add = n => { node.connect(n); node = n; };
    if (fx.wobble) {
      // tape wow: a slowly modulated delay bends pitch by ±cents (rate fits the loop exactly)
      const { rate, cents } = fx.wobble;
      const amt = (cents / 1731) / (2 * Math.PI * rate);
      const d = ctx.createDelay(0.1); d.delayTime.value = 0.004 + amt;
      const l = osc(ctx, 'sine', rate), lg = gain(ctx, amt);
      l.connect(lg).connect(d.delayTime); l.start(0);
      add(d);
    }
    if (fx.hp) add(filter(ctx, 'highpass', fx.hp, 0.7));
    if (fx.lp) add(filter(ctx, 'lowpass', fx.lp, 0.7));
    if (fx.sweep) {
      // slow filter sweep, one cycle per loop (or per half loop) so it repeats seamlessly
      const { rate, lo, hi } = fx.sweep;
      const f = filter(ctx, 'lowpass', Math.sqrt(lo * hi), 1.1);
      const l = osc(ctx, 'sine', rate), lg = gain(ctx, 600 * Math.log2(hi / lo));
      l.connect(lg).connect(f.detune); l.start(0);
      add(f);
    }
    if (fx.sat) add(shaper(ctx, fx.sat));
    if (fx.air) add(filter(ctx, 'highshelf', 8000, 0.7, fx.air));
    if (fx.tremolo) {
      const tg = gain(ctx, 1 - fx.tremolo / 2);
      const l = osc(ctx, 'sine', (bpm / 60) * 2), lg = gain(ctx, fx.tremolo / 2);
      l.connect(lg).connect(tg.gain); l.start(0);
      add(tg);
    }
    const pan = panner(ctx, fx.pan || 0);
    node.connect(pan);
    if (fx.chorus) {
      [-1, 1].forEach(side => {
        const d = ctx.createDelay(0.05); d.delayTime.value = 0.014 + side * 0.003;
        const l = osc(ctx, 'sine', 0.6 + side * 0.13), lg = gain(ctx, 0.0025);
        l.connect(lg).connect(d.delayTime); l.start(0);
        series(node, d, gain(ctx, fx.chorus), panner(ctx, side * 0.7), dest);
      });
    }
    pan.connect(dest);
    if (fx.reverb) {
      const cv = ctx.createConvolver(); cv.buffer = impulse(fx.size || 2.5, fx.bright || 0.55);
      const pre = ctx.createDelay(0.1); pre.delayTime.value = 0.02;
      series(pan, gain(ctx, fx.reverb), filter(ctx, 'highpass', 200), pre, cv, dest);
    }
    if (fx.delay) {
      const t = (60 / bpm) * (fx.delayBeats || 0.75);
      const merger = ctx.createChannelMerger(2);
      const dl = ctx.createDelay(4), dr = ctx.createDelay(4);
      dl.delayTime.value = t; dr.delayTime.value = t;
      series(pan, gain(ctx, fx.delay), filter(ctx, 'highpass', 300), dl);
      series(dl, filter(ctx, 'lowpass', 2600), dr);
      series(dr, gain(ctx, 0.38), dl);
      dl.connect(merger, 0, 0); dr.connect(merger, 0, 1);
      merger.connect(dest);
    }
    return input;
  }

  // gain: loudness calibration so every instrument sits at a similar level
  const META = {
    piano:      { name: 'Piano',           center: 64, gain: 1.2 },
    rhodes:     { name: 'Electric Piano',  center: 62, gain: 0.73 },
    bell:       { name: 'Bells',           center: 79, gain: 1.0 },
    guitar:     { name: 'Electric Guitar', center: 64, gain: 2.0 },
    distGuitar: { name: 'Dirty Guitar',    center: 62, gain: 1.15 },
    choir:      { name: 'Choir',           center: 62, gain: 1.13 },
    vox:        { name: 'Vocal Chops',     center: 72, gain: 0.79 },
    pad:        { name: 'Dark Pad',        center: 60, gain: 1.95 },
    strings:    { name: 'Strings',         center: 64, gain: 1.6 },
    wavy:       { name: 'Wavy Lead',       center: 69, gain: 1.55 },
    synthPluck: { name: 'Synth Pluck',     center: 67, gain: 2.7 },
    sub:        { name: 'Sub Bass',        center: 38, gain: 0.6 },
    organ:      { name: 'Organ',           center: 62, gain: 0.6 },
    harp:       { name: 'Harp',            center: 67, gain: 0.95 },
    musicBox:   { name: 'Music Box',       center: 84, gain: 1.53 },
    marimba:    { name: 'Marimba',         center: 66, gain: 0.75 },
    kalimba:    { name: 'Kalimba',         center: 72, gain: 0.97 },
    koto:       { name: 'Koto',            center: 69, gain: 5.4 },
    cello:      { name: 'Cello',           center: 52, gain: 1.05 },
    rageLead:   { name: 'Rage Lead',       center: 72, gain: 1.95 },
    glassPad:   { name: 'Glass Pad',       center: 64, gain: 3.0 },
    sax:        { name: 'Alto Sax',        center: 67, gain: 0.64 },
    tenorSax:   { name: 'Tenor Sax',       center: 58, gain: 0.62 },
    trumpet:    { name: 'Trumpet',         center: 70, gain: 1.15 },
    muteTrumpet:{ name: 'Muted Trumpet',   center: 70, gain: 1.35 },
    trombone:   { name: 'Trombone',        center: 55, gain: 0.92 },
    flute:      { name: 'Flute',           center: 77, gain: 0.76 },
    panFlute:   { name: 'Pan Flute',       center: 74, gain: 0.71 },
    clarinet:   { name: 'Clarinet',        center: 64, gain: 0.72 },
    brass:      { name: 'Horn Section',    center: 62, gain: 0.91 },
  };

  return { voices: V, texture, chain, META, SR };
})();
