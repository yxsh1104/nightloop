// Offline rendering: each layer becomes a stem; stems sum exactly to the mix.
// Reverb/delay tails are folded back onto the start so every loop is seamless.
const Render = (() => {
  const SR = Synth.SR;
  const TAIL = 4;

  async function renderLayer(spec, layer, events, loopSec) {
    const loopFrames = Math.round(loopSec * SR);
    const ctx = new OfflineAudioContext(2, loopFrames + TAIL * SR, SR);
    const fx = Composer.fxFor(spec, layer);
    const input = Synth.chain(ctx, ctx.destination, fx, spec.bpm);
    const meta = Synth.META[layer.inst];
    input.gain.value = fx.level * (meta ? meta.gain : 1);
    if (layer.role === 'texture') {
      Synth.texture(ctx, input, layer.inst, loopSec + TAIL);
    } else {
      const stepSec = 60 / spec.bpm / 4;
      const voice = Synth.voices[layer.inst];
      // tiny timing drift on played (non-sustained) parts so it feels performed, not gridded
      const human = ['lead', 'chops', 'arp', 'answer'].includes(layer.role) || layer.style === 'stabs' ? 0.006 : 0;
      for (const e of events) {
        const t = e.step * stepSec + (e.off || 0) + (e.step > 0 ? (Math.random() * 2 - 1) * human : 0);
        voice(ctx, input, { midi: e.midi, t, dur: e.len * stepSec, vel: e.vel, prev: e.prev });
      }
    }
    const buf = await ctx.startRendering();
    const chans = [0, 1].map(c => {
      const src = buf.getChannelData(c);
      const out = new Float32Array(loopFrames);
      out.set(src.subarray(0, loopFrames));
      const tail = Math.min(src.length - loopFrames, loopFrames);
      if (layer.role !== 'texture') for (let i = 0; i < tail; i++) out[i] += src[loopFrames + i];
      return out;
    });
    if (layer.role === 'texture') crossfadeLoop(chans, Math.floor(SR * 0.05));
    else polish(chans, layer);
    return chans;
  }

  // Per-stem finishing, the way a mix engineer would treat each track:
  // rumble cut, gentle analog-style saturation (adds harmonics so parts read on
  // small speakers) and a touch of mid/side width on everything but the bass.
  // Done per stem, so the stems still sum exactly to the mix.
  function polish(chans, layer) {
    const isBass = layer.role === 'bass';
    const hpA = Math.exp(-2 * Math.PI * (isBass ? 25 : 45) / SR);
    const drive = { lead: 1.35, double: 1.2, chords: 1.25, chops: 1.3, answer: 1.3, arp: 1.2, pad: 1.1, bass: 1.6 }[layer.role] || 1.2;
    chans.forEach(d => {
      let x1 = 0, y1 = 0;
      for (let i = 0; i < d.length; i++) {
        const x = d[i];
        const y = hpA * (y1 + x - x1); // one-pole high-pass (sub-rumble / DC)
        x1 = x; y1 = y;
        // soft, slightly asymmetric tape-style curve; unity gain at low level
        const v = y * 1.6;
        d[i] = (Math.tanh(drive * (v + 0.06 * v * v)) / drive) / 1.6; // unity for quiet signals, rounds off peaks
      }
    });
    if (!isBass && layer.role !== 'pad') {
      const w = layer.role === 'lead' ? 1.12 : 1.25;
      const [L, R] = chans;
      for (let i = 0; i < L.length; i++) {
        const m = (L[i] + R[i]) / 2, sd = ((L[i] - R[i]) / 2) * w;
        L[i] = m + sd; R[i] = m - sd;
      }
    }
  }

  // textures are continuous noise: blend the end into the start to hide the seam
  function crossfadeLoop(chans, n) {
    chans.forEach(d => {
      const len = d.length;
      for (let i = 0; i < n; i++) {
        const k = i / n;
        d[i] = d[i] * k + d[len - n + i] * (1 - k);
      }
    });
  }

  function toBuffer(chans) {
    const b = new AudioBuffer({ length: chans[0].length, numberOfChannels: 2, sampleRate: SR });
    b.copyToChannel(chans[0], 0);
    b.copyToChannel(chans[1], 1);
    return b;
  }

  async function renderSample(spec) {
    const events = Composer.compose(spec);
    const loopSec = (spec.bars * 4 * 60) / spec.bpm;
    // layers render in parallel (each OfflineAudioContext has its own render thread)
    const raw = await Promise.all(spec.layers.map(layer => renderLayer(spec, layer, events[layer.id], loopSec)));

    const len = raw[0][0].length;
    const mix = [new Float32Array(len), new Float32Array(len)];
    raw.forEach(ch => { for (let c = 0; c < 2; c++) for (let i = 0; i < len; i++) mix[c][i] += ch[c][i]; });
    let peak = 0;
    for (let c = 0; c < 2; c++) for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(mix[c][i]));
    const g = peak > 0 ? 0.89 / peak : 1; // ≈ -1 dBFS
    const scale = arr => arr.forEach(d => { for (let i = 0; i < d.length; i++) d[i] *= g; });
    scale(mix); raw.forEach(scale);

    return {
      spec,
      events,
      loopSec,
      mix: toBuffer(mix),
      stems: spec.layers.map((l, i) => ({ id: l.id, label: l.label, instName: l.instName, buffer: toBuffer(raw[i]) })),
    };
  }

  function peaks(buffer, n, start = 0, end = buffer.length) {
    const a = buffer.getChannelData(0), b = buffer.getChannelData(1);
    const out = new Float32Array(n);
    const span = (end - start) / n;
    for (let i = 0; i < n; i++) {
      let m = 0;
      const s = Math.floor(start + i * span), e = Math.floor(start + (i + 1) * span);
      for (let j = s; j < e; j += 4) m = Math.max(m, Math.abs(a[j]), Math.abs(b[j]));
      out[i] = m;
    }
    return out;
  }

  function wav(buffer) {
    return new Blob([Core.encodeWav([buffer.getChannelData(0), buffer.getChannelData(1)], buffer.sampleRate)], { type: 'audio/wav' });
  }

  return { renderSample, peaks, wav };
})();
