// Turns an artist profile + seed into a sample "spec", and a spec into note events.
// Time is measured in 16th-note steps. A loop has 4 chord segments
// (1 bar each at slow tempos, 2 bars each at trap tempos).
const Composer = (() => {
  const { rng, hash, pick, randInt, weighted, SCALES, NOTE_NAMES } = Core;

  const ADJ = ['Midnight', 'Velvet', 'Hollow', 'Cold', 'Phantom', 'Smoke', 'Crimson', 'Faded', 'Lost', 'Ghost',
    'Neon', 'Obsidian', 'After', 'Silent', 'Sinister', 'Lunar', 'Toxic', 'Broken', 'Static', 'Hazy', 'Black',
    'Frozen', 'Blurred', 'Empty', 'Sacred', 'Burning', 'Vacant', 'Wicked', 'Golden', 'Shadow'];
  const NOUN = ['Ritual', 'Hours', 'Halo', 'Tears', 'Mirage', 'Prayer', 'Tunnel', 'Heat', 'Signals', 'Visions',
    'Rain', 'Echo', 'Sirens', 'Motel', 'Kingdom', 'Riot', 'Mansion', 'Fever', 'Pressure', 'Orbit', 'Throne',
    'Requiem', 'Hearts', 'Skyline', 'Venom', 'Paradise', 'Cathedral', 'Exit', 'Ashes', 'Diamonds'];

  const ROLE_LABEL = {
    chords: 'Chords', lead: 'Melody', chops: 'Vocal Chops', arp: 'Arp', answer: 'Counter Melody', double: 'Melody Double',
    pad: 'Pad', bass: 'Bass', texture: 'Texture',
  };
  const TEXTURE_NAME = { vinyl: 'Vinyl', air: 'Atmosphere' };

  const SUSTAINED = new Set(['pad', 'choir', 'strings', 'organ', 'brass', 'glassPad', 'cello', 'trombone']);
  const WINDS = new Set(['sax', 'tenorSax', 'trumpet', 'muteTrumpet', 'trombone', 'flute', 'panFlute', 'clarinet', 'brass']);
  const DOUBLERS = ['bell', 'musicBox', 'flute', 'piano', 'glassPad', 'kalimba', 'marimba', 'harp', 'muteTrumpet', 'clarinet'];
  const CHARACTER = ['clean', 'tape', 'lofi', 'sweep'];

  // Per-loop production character: the same notes can sound like a clean studio
  // take, a warbly cassette, a dusty lo-fi bounce or a slowly breathing filter.
  function makeTone(artist, r) {
    const w = artist.character || [1, 1, 1, 1];
    return {
      character: weighted(r, CHARACTER, w),
      wobbleCycles: pick(r, [1, 2, 3]),        // tape wow cycles per loop (seamless)
      wobbleCents: 7 + r() * 9,
      sweepCycles: pick(r, [1, 1, 2]),
      delayBeats: pick(r, [0.75, 0.75, 0.5, 2 / 3, 1, 1.5]),
      verb: 0.7 + r() * 0.7,
      bright: 0.75 + r() * 0.6,
    };
  }

  /* ---------- spec ---------- */
  function makeSpec(artist, seed) {
    const r = rng(seed);
    const range = pick(r, artist.tempos);
    const bpm = randInt(r, range[0], range[1]);
    const root = randInt(r, 0, 11);
    let scaleId = pick(r, artist.scales);
    const progName = pick(r, artist.progs);
    if (progName === 'phryg') scaleId = 'phrygian'; // bII needs the Phrygian colour
    const chordBars = bpm >= 115 ? 2 : 1;

    const chords = { ...pick(r, artist.chords) };
    // now and then play the same instrument a different way
    if (r() < 0.3) chords.style = pick(r, SUSTAINED.has(chords.inst) ? ['sustain', 'pulse'] : ['sustain', 'stabs', 'arp', 'broken']);
    let lead = pick(r, artist.leads);
    if (lead === chords.inst) lead = pick(r, artist.leads);
    const layers = [
      { id: 'chords', role: 'chords', inst: chords.inst, style: chords.style },
      { id: 'melody', role: 'lead', inst: lead },
    ];
    const extras = artist.extras.filter(e => e.inst !== lead && !(e.role === 'pad' && chords.style === 'sustain'));
    if (extras.length && r() < 0.85) {
      const e = pick(r, extras);
      layers.push({ id: 'extra', role: e.role, inst: e.inst });
    }
    // a second instrument shadowing the hook an octave away makes it pop (stacked leads)
    const doublers = DOUBLERS.filter(d => d !== lead && d !== chords.inst && !layers.some(l => l.inst === d));
    if (doublers.length && r() < 0.35) {
      const inst = pick(r, doublers);
      let shift = Math.round((Synth.META[inst].center - Synth.META[lead].center) / 12) * 12;
      shift = Math.max(-12, Math.min(12, shift)) || 12;
      layers.push({ id: 'double', role: 'double', inst, shift, from: r() < 0.5 ? 0 : 1 });
    }
    if (artist.bass && r() < 0.85) layers.push({ id: 'bass', role: 'bass', inst: 'sub' });
    if (artist.texture && r() < 0.75) layers.push({ id: 'texture', role: 'texture', inst: artist.texture });

    layers.forEach(l => {
      l.label = ROLE_LABEL[l.role];
      l.instName = l.role === 'texture' ? TEXTURE_NAME[l.inst] : Synth.META[l.inst].name;
    });

    return {
      seed, artistId: artist.id,
      name: `${pick(r, ADJ)} ${pick(r, NOUN)}`,
      bpm, originalBpm: bpm, root, scaleId, progName, prog: PROGS[progName],
      chordBars, bars: chordBars * 4,
      rhythm: artist.rhythm, hook: HOOK_STYLE[artist.id] || HOOK_STYLE.default,
      sevenths: artist.sevenths, ninths: artist.ninths,
      space: artist.space, dark: artist.dark,
      tone: makeTone(artist, r),
      layers,
    };
  }

  const TONE_LABEL = { clean: 'Clean', tape: 'Tape warble', lofi: 'Lo-fi', sweep: 'Filter sweep' };
  function toneLabel(spec) { return spec.tone ? TONE_LABEL[spec.tone.character] : ''; }

  function keyLabel(spec) {
    return `${NOTE_NAMES[spec.root]} ${SCALES[spec.scaleId].short}`;
  }

  /* ---------- theory helpers ---------- */
  const steps = spec => SCALES[spec.scaleId].steps;
  const degSemis = (spec, i) => steps(spec)[((i % 7) + 7) % 7] + 12 * Math.floor(i / 7);

  function chordSemis(spec, deg, ext = true) {
    const t = [deg, deg + 2, deg + 4];
    if (ext && spec.sevenths) t.push(deg + 6);
    if (ext && spec.ninths) t.push(deg + 8);
    return t.map(i => degSemis(spec, i));
  }
  function chordPcs(spec, deg) {
    return new Set(chordSemis(spec, deg, true).map(s => (spec.root + s) % 12));
  }
  // close voicing around a centre note (smooth voice leading for free)
  function voicing(spec, deg, center, ext = true) {
    const out = chordSemis(spec, deg, ext).map(s => {
      let m = spec.root + s + 48;
      while (m < center - 7) m += 12;
      while (m > center + 6) m -= 12;
      return m;
    });
    return [...new Set(out)].sort((a, b) => a - b);
  }
  function rootMidi(spec, deg, lo) {
    let m = spec.root + degSemis(spec, deg);
    while (m < lo) m += 12;
    while (m >= lo + 12) m -= 12;
    return m;
  }
  function scalePool(spec, lo, hi) {
    const pool = [];
    for (let m = lo; m <= hi; m++) if (steps(spec).includes(((m - spec.root) % 12 + 12) % 12)) pool.push(m);
    return pool;
  }

  /* ---------- hook engine ----------
     Catchiness principles used here (from earworm research and chart hooks):
     1. Repetition: one short hook (1–2 bars), repeated with small variations.
     2. Familiar contour + one distinctive interval: common shapes (arch, fall,
        pedal) with one or two leaps, then a step back the other way (gap-fill).
     3. Narrow range (~5–12 semitones), mostly steps, a few repeated notes.
     4. Rhythmic hooks: syncopation, short-short-long cells, triplet flows.
     5. One clear peak note, placed inside the phrase.
     6. Call & response: phrases end "open" (5th) then "closed" (home).
     7. Small note set: minor pentatonic + one signature colour note.
     Candidates are generated, scored against these rules, and the best is kept. */

  const T = 4 / 3; // 8th-note triplet in 16th steps
  const CELLS = {
    sparse:  [[8, 8], [6, 2, 8], [-4, 4, 8], [-2, 6, 8], [6, 10], [-4, 2, 2, 8], [4, 4, 8]],
    mid:     [[3, 3, 2, 8], [2, 2, 4, 2, 2, 4], [-2, 2, 2, 2, 4, 4], [4, 2, 2, -2, 2, 4], [6, 2, 6, 2],
              [3, 3, 4, -2, 4], [3, 1, 4, 3, 1, 4], [2, 2, 4, 8]],
    busy:    [[3, 3, 2, 3, 3, 2], [1, 1, 2, 1, 1, 2, 4, -4], [2, 2, 1, 3, 4, -4], [2, -1, 1, 2, -1, 1, 4, 4],
              [3, 1, 2, 2, 3, 1, 4], [2, 2, 2, 2, 3, 3, 2]],
    triplet: [[T, T, T, 4, T, T, T, 4], [T, T, T, T, T, T, 8], [4, T, T, T, 4, T, T, T], [T, T, T, T, T, T, T, T, T, 4]],
  };
  const CONTOURS = ['arch', 'fall', 'pivot', 'wave', 'rise'];
  const GRACE_INSTS = new Set(['bell', 'piano', 'flute', 'musicBox', 'vox', 'koto', 'kalimba', 'marimba', 'harp', 'guitar', 'rhodes', 'sax', 'tenorSax', 'trumpet', 'muteTrumpet', 'clarinet', 'panFlute']);

  function cellsToNotes(cells) {
    const out = [];
    let step = 0;
    cells.forEach(cell => cell.forEach(d => {
      const len = Math.abs(d);
      if (d > 0) out.push({ step: Math.round(step * 1000) / 1000, len });
      step += len;
    }));
    return out;
  }

  const styleOf = spec => (typeof ARTIST_STYLE !== 'undefined' && ARTIST_STYLE[spec.artistId]) || null;

  function hookRhythm(r, spec, useStyle) {
    const st = styleOf(spec);
    if (useStyle && st) {
      // the artist's own rhythm cells; bar 2 repeats (rhythmic hook) or answers with another cell
      for (let tries = 0; tries < 6; tries++) {
        const c1 = pick(r, st.cells);
        const cells = [c1];
        if (spec.chordBars === 2) cells.push(r() < 0.6 ? c1 : pick(r, st.cells));
        const notes = cellsToNotes(cells);
        if (notes.length >= (spec.chordBars === 2 ? 3 : 2)) return notes;
      }
    }
    for (let tries = 0; tries < 6; tries++) {
      const group = r() < spec.hook.triplets ? 'triplet' : weighted(r, ['sparse', 'mid', 'busy'], spec.rhythm);
      const c1 = pick(r, CELLS[group]);
      const cells = [c1];
      if (spec.chordBars === 2) {
        // bar 2: repeat the rhythm (rhythmic hook) or let it breathe
        cells.push(r() < 0.55 ? c1 : pick(r, CELLS[r() < 0.5 ? 'sparse' : 'mid']));
      }
      const notes = cellsToNotes(cells);
      if (notes.length >= (spec.chordBars === 2 ? 4 : 3)) return notes;
    }
    return cellsToNotes([[3, 3, 2, 8], [3, 3, 2, 8]].slice(0, spec.chordBars));
  }

  function palette(spec, r) {
    const st = steps(spec);
    const set = new Set([0, 3, 5, 7, 10].filter(s => st.includes(s)));
    const signature = { phrygian: 1, harmonic: 11, dorian: 9, minor: 8 }[spec.scaleId];
    if (r() < 0.75) set.add(signature);
    if (r() < 0.3 && st.includes(2)) set.add(2);
    for (const s of st) if (set.size < 5) set.add(s);
    return set;
  }

  function contourDir(kind, frac) {
    switch (kind) {
      case 'arch': return frac < 0.55 ? 1 : -1;
      case 'fall': return frac < 0.2 ? 1 : -1;
      case 'rise': return frac < 0.85 ? 1 : -1;
      case 'wave': return Math.sin(frac * Math.PI * 3) >= 0 ? 1 : -1;
    }
    return 1;
  }

  function hookPitches(r, n, pool, start, contour, repeats) {
    const lo = Math.max(0, start - 4), hi = Math.min(pool.length - 1, start + 5);
    const idx = [start];
    let cur = start, lastLeap = 0;
    const pivotOffs = [pick(r, [1, 2]), pick(r, [1, 2, 3]), pick(r, [-1, 1, 2])];
    for (let i = 1; i < n; i++) {
      let next;
      if (contour === 'pivot') {
        // pedal hook: keep returning to the anchor note (very common in trap)
        next = i % 2 === 0 ? start : start + pivotOffs[Math.floor(i / 2) % pivotOffs.length];
      } else if (lastLeap) {
        next = cur - Math.sign(lastLeap); // gap-fill: step back after a leap
      } else if (r() < repeats) {
        next = cur;
      } else {
        const mag = weighted(r, [1, 2, 3, 4], [0.55, 0.25, 0.13, 0.07]);
        next = cur + contourDir(contour, i / (n - 1)) * mag;
      }
      next = Math.max(lo, Math.min(hi, next));
      const semis = Math.abs(pool[next] - pool[cur]);
      lastLeap = contour !== 'pivot' && semis >= 5 ? next - cur : 0;
      idx.push(next);
      cur = next;
    }
    return idx;
  }

  // Motif hooks: a 2–4 note pitch cell repeated over the rhythm and moved by a
  // sequence pattern (the "same shape, new step" trick behind many chart hooks).
  const SEQ_MOVES = [[0, 1, 0, -1], [0, -1, -2, 0], [0, 1, 2, 1], [0, 0, 1, -1], [0, -1, 0, 1], [0, 2, 1, 0], [0, 0, -1, -2]];
  function cellPitches(r, n, pool, start) {
    const size = n <= 4 ? 2 : pick(r, [2, 3, 3, 4]);
    const cell = [0];
    for (let i = 1; i < size; i++) cell.push(cell[i - 1] + weighted(r, [-2, -1, 1, 2, 3], [0.15, 0.35, 0.3, 0.12, 0.08]));
    const moves = pick(r, SEQ_MOVES);
    const lo = Math.max(0, start - 4), hi = Math.min(pool.length - 1, start + 5);
    const idx = [];
    for (let i = 0; i < n; i++) idx.push(Math.max(lo, Math.min(hi, start + cell[i % size] + moves[Math.floor(i / size) % moves.length])));
    return idx;
  }

  // Style devices (see ARTIST_STYLE in artists.js). Each returns pool indices
  // for the given rhythm, starting from a chord tone.
  const DEVICES = ['sigh', 'pedal', 'arpUp', 'leap', 'run', 'bounce', 'stutter', 'glide', 'blues'];
  function devicePitches(r, kind, rhythm, pool, start, spec) {
    const n = rhythm.length, out = [];
    const clamp = i => Math.max(0, Math.min(pool.length - 1, i));
    switch (kind) {
      case 'sigh': { // pairs falling by a step, each pair a little lower
        const top = start + pick(r, [2, 3]);
        const drop = pick(r, [[0, 1, 0, 2], [0, 1, 2, 1], [0, 0, 1, 2]]);
        for (let i = 0; i < n; i++) { const hi = top - drop[Math.floor(i / 2) % drop.length]; out.push(i % 2 ? hi - 1 : hi); }
        break;
      }
      case 'pedal': { // anchor, neighbour, anchor, other neighbour…
        const nb = pick(r, [[1, -1], [1, 2], [-1, -2], [1, 3], [2, -1]]);
        for (let i = 0; i < n; i++) out.push(i % 2 === 0 ? start : start + nb[Math.floor(i / 2) % nb.length]);
        break;
      }
      case 'arpUp': { // chord-tone ostinato
        const shape = pick(r, [[0, 2, 4, 2], [0, 2, 4, 7], [4, 2, 0, 2], [0, 4, 2, 4], [7, 4, 2, 0], [0, 2, 4, 5, 4, 2]]);
        for (let i = 0; i < n; i++) out.push(start + shape[i % shape.length] - (shape.includes(7) ? 2 : 0));
        break;
      }
      case 'leap': { // jump up a 4th/5th+, then fall back by step
        const up = pick(r, [3, 4, 4, 5]);
        let cur = start;
        for (let i = 0; i < n; i++) {
          if (i === 0) cur = start; else if (i === 1 || (i > 2 && cur <= start && r() < 0.5)) cur = start + up; else cur -= r() < 0.8 ? 1 : 0;
          out.push(cur);
        }
        break;
      }
      case 'run': { // quick notes fall stepwise, long notes land and the next run restarts higher
        let cur = start + pick(r, [3, 4]);
        for (let i = 0; i < n; i++) {
          out.push(cur);
          if (rhythm[i].len <= 1.01) cur -= 1; else cur = start + pick(r, [2, 3, 4]) - (i % 3);
        }
        break;
      }
      case 'bounce': { // triplet groups: repeat, repeat, flick
        const flick = pick(r, [[1, -1, 2, -2], [1, 2, 1, -1], [-1, 1, -2, 1], [2, 1, -1, 0]]);
        for (let i = 0; i < n; i++) out.push(i % 3 === 2 ? start + flick[Math.floor(i / 3) % flick.length] : start + (Math.floor(i / 3) % 4 === 3 ? 1 : 0));
        break;
      }
      case 'stutter': { // chopped: same note re-triggered, then a jump
        const jumps = pick(r, [[2, 1, -1, 3], [3, 2, 0, -1], [-1, 2, 4, 1], [4, 3, 2, 0]]);
        const g = pick(r, [3, 4]);
        for (let i = 0; i < n; i++) out.push(i % g === g - 1 ? start + jumps[Math.floor(i / g) % jumps.length] : start);
        break;
      }
      case 'glide': { // slow neighbour slides
        const path = pick(r, [[0, 1, 0, -1], [0, 2, 1, 0], [2, 1, 0, 1], [0, -1, 0, 2], [1, 0, -1, 0]]);
        for (let i = 0; i < n; i++) out.push(start + path[i % path.length]);
        break;
      }
      case 'blues': { // pentatonic call: up to the b7/5, tumble back down
        const shape = pick(r, [[2, 1, 0, -1, 0], [0, 2, 3, 2, 1, 0], [3, 2, 1, 0], [0, 1, 2, 1, 0, -1], [1, 0, 2, 1, 0]]);
        for (let i = 0; i < n; i++) out.push(start + shape[i % shape.length]);
        break;
      }
    }
    return out.map(clamp);
  }

  // how strongly a melody repeats its own interval pattern (internal motif)
  function motifStrength(m) {
    let best = 0;
    for (let p = 2; p <= 4; p++) {
      let hit = 0, tot = 0;
      for (let i = p + 1; i < m.length; i++) { tot++; if (m[i] - m[i - 1] === m[i - p] - m[i - p - 1]) hit++; }
      if (tot >= 2) best = Math.max(best, hit / tot);
    }
    return best;
  }

  function scoreHook(h, pool, pcs0, stepSec, motifSteps, r, st) {
    const m = h.idx.map(i => pool[i]);
    const n = m.length;
    let s = 0;
    const R = Math.max(...m) - Math.min(...m);
    const maxR = st ? st.range : 12;
    s += R >= Math.min(5, maxR - 3) && R <= maxR ? 2 : R > maxR ? -2 : R >= 3 ? 0.5 : -1.5;
    let steps = 0, leaps = 0, reps = 0;
    for (let i = 1; i < n; i++) {
      const d = Math.abs(m[i] - m[i - 1]);
      if (d === 0) reps++; else if (d <= 2) steps++; else if (d >= 5) leaps++;
    }
    s += 2 - 4 * Math.abs(steps / Math.max(1, n - 1) - 0.55);   // mostly stepwise
    s += leaps >= 1 && leaps <= 2 ? 1.5 : leaps === 0 ? 0 : -1.5; // one distinctive leap
    s += reps >= 1 && reps <= 3 ? 1 : reps > 4 ? -1 : 0;          // a few repeated notes
    const sync = h.rhythm.filter(x => x.step % 4 !== 0).length;
    s += sync >= 2 ? 1.5 : sync === 1 ? 0.5 : -0.5;               // syncopation
    const peak = Math.max(...m), pi = m.indexOf(peak);
    if (m.filter(x => x === peak).length === 1 && pi > 0 && pi < n - 1) s += 1; // one inner peak
    const strong = h.rhythm.map((x, i) => [x, m[i]]).filter(([x]) => x.step % 4 === 0);
    if (strong.length) s += 2 * strong.filter(([, v]) => pcs0.has(v % 12)).length / strong.length;
    const nps = n / (motifSteps * stepSec);
    s += nps >= 1.2 && nps <= 5.5 ? 1 : -1;
    if (h.rhythm[n - 1].len >= 3) s += 0.7;                       // ends on a long note
    if (pcs0.has(m[0] % 12)) s += 0.5;
    const ms = motifStrength(m);
    s += ms >= 0.5 ? 1.2 : ms >= 0.3 ? 0.5 : 0;                   // internal repetition = memorable
    return s + r() * 0.8;
  }

  // rewrite the tail of a motif so it lands on `target`, approaching by step
  function withEnding(idx, target, keepFrac, max) {
    const out = withEndingRaw(idx, target, keepFrac);
    return out.map(i => Math.max(0, Math.min(max, i)));
  }
  function withEndingRaw(idx, target, keepFrac) {
    const out = idx.slice();
    const n = out.length;
    const keep = Math.max(1, Math.min(n - 1, Math.ceil(n * keepFrac)));
    for (let i = keep; i < n; i++) {
      const cur = out[i - 1], left = n - 1 - i;
      if (left === 0) { out[i] = target; break; }
      const gap = target - cur;
      out[i] = gap === 0 ? cur + (i % 2 ? 1 : -1) : cur + Math.sign(gap) * (Math.abs(gap) > left + 1 ? 2 : 1);
    }
    return out;
  }

  function snapClashes(spec, notes, pool, segLen) {
    notes.forEach(n => {
      const pcs = chordPcs(spec, spec.prog[Math.floor(n.step / segLen) % 4]);
      const m = pool[n.idx];
      if (pcs.has(m % 12)) return;
      const strong = n.step % 4 === 0 || n.len >= 4;
      const rubs = pcs.has((m + 1) % 12) || pcs.has((m + 11) % 12);
      if (strong && rubs) {
        for (const d of [1, -1, 2, -2]) {
          const j = n.idx + d;
          if (pool[j] != null && pcs.has(pool[j] % 12)) { n.idx = j; break; }
        }
      }
    });
  }

  function melody(spec, layer, r, shared) {
    const seg = 16 * spec.chordBars;
    const stepSec = 60 / (spec.originalBpm || spec.bpm) / 4; // same hook at any tempo
    const center = Synth.META[layer.inst].center;
    const pal = palette(spec, r);
    const pool = [];
    for (let m = center - 8; m <= center + 10; m++) if (pal.has(((m - spec.root) % 12 + 12) % 12)) pool.push(m);
    const pcs0 = chordPcs(spec, spec.prog[0]);
    const starts = pool.map((m, i) => i).filter(i => pcs0.has(pool[i] % 12) && pool[i] >= center - 4 && pool[i] <= center + 5);
    const hookStyle = spec.hook;
    // learned taste (from liked loops) gently reweights the hook choices
    const taste = spec.taste || {};
    const tw = (group, key) => (taste[group] && taste[group][key]) || 1;

    // 1. generate candidates, keep one of the most catchy
    const cands = [];
    const st = styleOf(spec);
    const devNames = st ? Object.keys(st.devices) : [];
    // the device is chosen per loop from the artist's weights; candidates only compete on how well they realise it
    const loopDevice = st ? weighted(r, devNames, devNames.map(d => st.devices[d] * tw('contour', d))) : null;
    for (let k = 0; k < 56; k++) {
      // most candidates use the artist's own rhythm cells and melodic devices
      const styled = st && r() < 0.78;
      const rhythm = hookRhythm(r, spec, styled);
      const start = starts.length ? pick(r, starts) : Math.floor(pool.length / 2);
      let idx, contour;
      if (styled) {
        contour = loopDevice;
        idx = devicePitches(r, contour, rhythm, pool, start, spec);
      } else {
        contour = weighted(r, CONTOURS, CONTOURS.map(c => (hookStyle.contours[c] || 0.05) * tw('contour', c)));
        const motif = rhythm.length >= 4 && r() < Math.min(0.9, (hookStyle.motif ?? 0.45) * tw('contour', 'motif'));
        idx = motif ? cellPitches(r, rhythm.length, pool, start) : hookPitches(r, rhythm.length, pool, start, contour, hookStyle.repeats);
        if (motif) contour = 'motif';
      }
      const h = { rhythm, idx, contour };
      h.score = scoreHook(h, pool, pcs0, stepSec, seg, r, st) + (styled ? 3 : 0);
      cands.push(h);
    }
    cands.sort((a, b) => b.score - a.score);
    const A = pick(r, cands.slice(0, 3));

    // 2. phrase targets: "open" ending on the 5th, "closed" ending on home
    const nearest = pcSet => {
      const last = A.idx[A.idx.length - 1];
      let best = last, bd = 99;
      pool.forEach((m, i) => { if (pcSet.has(((m - spec.root) % 12 + 12) % 12) && Math.abs(i - last) < bd) { bd = Math.abs(i - last); best = i; } });
      return best;
    };
    const homeIdx = nearest(new Set([0]));
    const openIdx = nearest(new Set([7, 2, 5].filter(s => pal.has(s))));

    // 3. arrange the loop
    const sw = hookStyle.structures;
    const STRUCTS = ['AAAB', 'ABAB', 'AABA', 'SEQ', 'AAAA'];
    const structure = weighted(r, STRUCTS, [sw[0], sw[1], sw[2], sw[3] ?? 0.7, sw[4] ?? 0.5].map((w, i) => w * tw('structure', STRUCTS[i])));
    const last = pool.length - 1;
    const segs = [];
    if (structure === 'SEQ') {
      // A, then A moved up (or down) the scale, A again, resolve home
      const d = pick(r, [2, 2, 1, -1, -2]);
      const moved = A.idx.map(i => Math.max(0, Math.min(last, i + d)));
      segs.push(A.idx, moved, A.idx, withEnding(A.idx, homeIdx, 0.6, last));
    } else if (structure === 'AAAA') {
      // hypnotic loop: the hook four times, only the very last note resolves
      segs.push(A.idx, A.idx, A.idx, withEnding(A.idx, homeIdx, 0.85, last));
    } else if (structure === 'AAAB') {
      segs.push(A.idx, A.idx, A.idx, withEnding(A.idx, homeIdx, 0.6, pool.length - 1));
    } else if (structure === 'ABAB') {
      const call = withEnding(A.idx, openIdx, 0.6, pool.length - 1), resp = withEnding(A.idx, homeIdx, 0.6, pool.length - 1);
      segs.push(call, resp, call, resp);
    } else {
      // AABA: the B section lifts (same rhythm, new rising line a little higher)
      const bStart = Math.min(pool.length - 1, A.idx[0] + 2);
      const B = hookPitches(r, A.idx.length, pool, bStart, 'rise', hookStyle.repeats);
      segs.push(A.idx, A.idx, withEnding(B, openIdx, 0.7, pool.length - 1), withEnding(A.idx, homeIdx, 0.6, pool.length - 1));
    }

    // 3b. follow the harmony: over a new chord the motif moves with the chord root
    // (the "same idea, new chord" move behind most memorable loops). Pedal-type
    // hooks usually stay put — their hypnotic sameness is the point.
    const followP = { pedal: 0.12, stutter: 0.2, bounce: 0.2, pivot: 0.15 }[A.contour] ?? 0.6;
    const follow = structure !== 'SEQ' && r() < followP;
    if (follow) {
      const rootPc = deg => rootMidi(spec, deg, 0) % 12;
      for (let sIdx = 1; sIdx <= 2; sIdx++) {
        const semis = (((rootPc(spec.prog[sIdx]) - rootPc(spec.prog[0])) % 12) + 18) % 12 - 6;
        if (!semis) continue;
        const want = pool[segs[sIdx][0]] + semis;
        let bi = segs[sIdx][0], bd = 99;
        pool.forEach((m, i) => { const d = Math.abs(m - want); if (d < bd) { bd = d; bi = i; } });
        const shift = bi - segs[sIdx][0];
        segs[sIdx] = segs[sIdx].map(i => Math.max(0, Math.min(last, i + shift)));
      }
    }

    const notes = [];
    segs.forEach((idx, s) => A.rhythm.forEach((x, i) => notes.push({ step: s * seg + x.step, len: x.len, idx: idx[i] })));
    snapClashes(spec, notes, pool, seg);
    const nA = A.rhythm.length;

    // signature octave pop: one note of the hook jumps up an octave every time it comes round
    let popAt = -1;
    if (nA >= 4 && r() < Math.min(0.8, (hookStyle.octave ?? 0.25) * tw('pop', 'yes'))) {
      const inner = A.rhythm.map((x, i) => i).filter(i => i > 0 && i < nA - 1);
      const repeated = inner.filter(i => A.idx[i] === A.idx[i - 1]);
      popAt = repeated.length ? pick(r, repeated) : inner.reduce((b, i) => (A.rhythm[i].len > A.rhythm[b].len ? i : b), inner[0]);
    }

    // grace notes: a quick scoop from the note below into chosen accents, identical on every pass
    const scoopP = st ? st.scoop : 0;
    const graceOk = GRACE_INSTS.has(layer.inst) && r() < Math.min(0.9, (0.3 + scoopP) * tw('grace', 'yes'));
    const scoopSemi = graceOk && r() < scoopP * 1.4; // blue/chromatic scoop instead of a scale step
    const graceAt = new Set();
    if (graceOk) {
      A.rhythm.forEach((x, i) => {
        const gapBefore = i === 0 ? x.step >= 1 : x.step - (A.rhythm[i - 1].step + A.rhythm[i - 1].len) >= 0.5 || A.rhythm[i - 1].len >= 2;
        if (x.len >= 2 && gapBefore && (x.step % 4 === 0 || x.len >= 4)) graceAt.add(i);
      });
      while (graceAt.size > 2) graceAt.delete([...graceAt][Math.floor(r() * graceAt.size)]);
    }

    shared.hook = { rhythm: A.rhythm, seg, structure, contour: A.contour, score: A.score, pop: popAt >= 0, grace: graceAt.size,
      triplet: A.rhythm.some(x => x.step % 1 !== 0 || x.len % 1 !== 0), notes: A.rhythm.length };
    const loopSteps = seg * 4;
    let prev = null;
    const ev = [];
    const loM = Math.min(...notes.map(x => pool[x.idx])), hiM = Math.max(...notes.map(x => pool[x.idx]));
    notes.forEach((n, k) => {
      const i = k % nA;
      let midi = pool[n.idx];
      if (i === popAt && pool[notes[k - 1].idx] + 12 <= center + 15) midi = pool[notes[k - 1].idx] + 12;
      const accent = n.step % 4 === 0 ? 0.95 : n.step % 2 === 0 ? 0.84 : 0.9; // syncopated hits pop a little
      if (graceAt.has(i)) {
        const below = scoopSemi ? midi - 1 : (pool[n.idx - 1] ?? midi - 2);
        const gs = n.step >= 0.5 ? n.step - 0.5 : loopSteps - 0.5;
        ev.push({ step: gs, len: 0.5, midi: below, prev, vel: 0.62, grace: true });
        prev = below;
      }
      // players lean into higher notes and the middle of a phrase, and ease off at its end
      const lift = 0.86 + 0.14 * (midi - loM) / Math.max(1, hiM - loM);
      const frac = (n.step % seg) / seg, arc = 0.93 + 0.07 * Math.sin(Math.PI * frac);
      ev.push({ step: n.step, len: n.len, midi, prev, vel: (i === popAt ? 1 : accent) * lift * arc * (0.93 + 0.07 * r()) });
      prev = midi;
    });
    // pickup: a couple of quick notes leading back into the downbeat. A long final
    // note is shortened to make room, the way a player breathes before the turnaround.
    {
      const sorted = ev.filter(e => !e.grace).sort((a, b) => a.step - b.step);
      const firstN = sorted[0], lastN = sorted[sorted.length - 1];
      const pickupP = st ? (['pedal', 'stutter', 'bounce'].includes(A.contour) ? 0.25 : 0.55) : 0.4;
      if (firstN && lastN && firstN.step <= 0.5 && r() < pickupP) {
        if (lastN.step + lastN.len > loopSteps - 2.5 && loopSteps - 2.5 - lastN.step >= 1.5) lastN.len = loopSteps - 2.5 - lastN.step;
        const lastEnd = Math.max(...ev.map(e => e.step + e.len));
        if (loopSteps - lastEnd >= 2.4) {
          const ti = pool.indexOf(firstN.midi) >= 0 ? pool.indexOf(firstN.midi) : Math.max(0, pool.findIndex(m => m >= firstN.midi));
          const dir = r() < 0.6 ? 1 : -1; // from above (a sigh into the hook) or below (a lift)
          const p1 = pool[Math.max(0, Math.min(pool.length - 1, ti + 2 * dir))], p2 = pool[Math.max(0, Math.min(pool.length - 1, ti + dir))];
          ev.push({ step: loopSteps - 2, len: 0.85, midi: p1, prev: null, vel: 0.68, pickup: true });
          ev.push({ step: loopSteps - 1, len: 0.9, midi: p2, prev: p1, vel: 0.76, pickup: true });
          firstN.prev = p2;
        }
      }
    }

    // legato phrasing: notes hold into the next one, like a sung line
    const legatoLine = st && r() < st.legato;
    if (legatoLine) {
      const main = ev.filter(e => !e.grace).sort((a, b) => a.step - b.step);
      main.forEach((e, k) => {
        const nxt = main[k + 1];
        const gap = (nxt ? nxt.step : loopSteps + main[0].step) - (e.step + e.len);
        if (gap > 0 && gap <= 4) e.len += gap * 0.92;
      });
    } else if (WINDS.has(layer.inst) || layer.inst === 'vox') {
      // tongued articulation: short notes are clipped a little, long ones breathe before the next
      ev.forEach(e => { if (!e.grace) e.len *= e.len <= 1.01 ? 0.72 : 0.9; });
    }

    // stacked harmony on long notes (thirds/sixths below) — R&B, soul and jazz colour
    const harmStyles = ['noir', 'guitarrnb', 'boombap', 'chipsoul', 'jazzrap', 'underwater', 'wavyrnb'];
    if (harmStyles.includes(spec.artistId) && r() < 0.32) {
      ev.filter(e => !e.grace && e.len >= 4 && e.step >= seg).forEach(e => {
        const i = pool.indexOf(e.midi);
        const h = i >= 2 ? pool[i - 2] : null;
        if (h != null && e.midi - h >= 3 && e.midi - h <= 9) ev.push({ step: e.step + 0.02, len: e.len, midi: h, prev: null, vel: e.vel * 0.62, harm: true });
      });
    }
    shared.lead = ev;
    return ev;
  }

  /* ---------- other roles ---------- */
  function chords(spec, layer, r, hasBass) {
    const seg = 16 * spec.chordBars, center = Synth.META[layer.inst].center;
    const ev = [];
    const sustainy = SUSTAINED.has(layer.inst);
    const pulseAcc = pick(r, [[1, 0, 0, 1, 0, 0, 1, 0], [1, 0, 1, 0, 1, 0, 1, 0], [1, 0, 0, 1, 0, 1, 0, 0]]);
    const stabPattern = pick(r, [[0, 6, 10], [0, 3, 8, 11], [0, 10], [0, 7, 10, 14], [0, 6, 12]]);
    spec.prog.forEach((deg, i) => {
      const v = voicing(spec, deg, center);
      const bass = rootMidi(spec, deg, 38);
      const s0 = i * seg;
      if (layer.style === 'stabs') {
        for (let b = 0; b < spec.chordBars; b++) {
          stabPattern.forEach((p, k) => {
            const vel = (k === 0 ? 0.85 : 0.62) * (0.9 + 0.1 * r());
            // alternate down/up strums on guitar
            const strum = ['guitar', 'harp', 'koto'].includes(layer.inst) ? 0.012 : 0;
            v.forEach((m, j) => ev.push({ step: s0 + b * 16 + p, off: (k % 2 ? v.length - 1 - j : j) * strum, len: 3, midi: m, vel }));
            if (!hasBass && k === 0) ev.push({ step: s0 + b * 16 + p, len: 6, midi: bass + 12, vel: 0.7 });
          });
        }
      } else if (layer.style === 'pulse') {
        // pumping 8th-note chords, accents on the off-beat push
        for (let b = 0; b < spec.chordBars; b++) for (let p = 0; p < 16; p += 2) {
          const vel = (pulseAcc[(p / 2) % 8] ? 0.85 : 0.55) * (0.92 + 0.08 * r());
          v.forEach(m => ev.push({ step: s0 + b * 16 + p, len: 1.5, midi: m, vel }));
        }
        if (!hasBass) ev.push({ step: s0, len: seg, midi: bass + 12, vel: 0.55 });
      } else if (sustainy) {
        v.forEach(m => ev.push({ step: s0, len: seg, midi: m, vel: 0.75 }));
        if (!hasBass) ev.push({ step: s0, len: seg, midi: bass + 12, vel: 0.6 });
      } else {
        // decaying instruments re-strike each bar
        for (let b = 0; b < spec.chordBars; b++) {
          const len = 16 - (b === spec.chordBars - 1 ? 1 : 0);
          // guitars strum (low → high string), everything else hits together
          const strum = ['guitar', 'harp', 'koto'].includes(layer.inst) ? (layer.inst === 'harp' ? 0.035 : 0.018) : 0;
          v.forEach((m, k) => ev.push({ step: s0 + b * 16, off: k * strum, len, midi: m, vel: (b ? 0.6 : 0.78) * (1 - k * (strum ? 0.05 : 0)) }));
          if (!hasBass) ev.push({ step: s0 + b * 16, len, midi: bass + 12, vel: 0.65 });
        }
      }
    });
    return ev;
  }

  function arp(spec, layer, r, broken) {
    const seg = 16 * spec.chordBars, center = Synth.META[layer.inst].center - (broken ? 5 : 0);
    // broken chords: classic low–high–mid–high figure (Alberti), otherwise a random arp shape
    const shape = broken ? pick(r, [[0, 2, 1, 2], [0, 3, 1, 3], [0, 2, 3, 2]])
      : pick(r, [[0, 1, 2, 3, 2, 1], [0, 2, 1, 3], [0, 1, 2, 3], [3, 2, 1, 0, 1, 2], [0, 2, 3, 1]]);
    const ev = [];
    spec.prog.forEach((deg, i) => {
      const v = voicing(spec, deg, center, true);
      const tones = [...v, v[0] + 12];
      let k = 0;
      for (let s = 0; s < seg; s += 2, k++) {
        const m = tones[shape[k % shape.length] % tones.length];
        // guitar arps ring until the chord changes, like fingerpicking a held chord
        const len = ['guitar', 'harp', 'koto'].includes(layer.inst) ? Math.min(seg - s, 10) : broken ? 2 : 3;
        ev.push({ step: i * seg + s, len, midi: m, vel: (s % 4 === 0 ? 0.85 : 0.65) * (0.85 + 0.15 * r()) });
      }
    });
    return ev;
  }

  // Vocal chops reinforce the hook: they hit with its accented / longest notes
  // (rhythmic doubling makes a hook stickier), harmonised on chord tones.
  function chops(spec, layer, r, shared) {
    const seg = 16 * spec.chordBars, center = Synth.META[layer.inst].center;
    const hook = shared.hook;
    let hits;
    if (hook) {
      const ranked = hook.rhythm.map((x, i) => ({ ...x, i, w: x.len + (x.step % 4 !== 0 ? 1.5 : 0) + r() * 0.5 }))
        .sort((a, b) => b.w - a.w).slice(0, Math.min(4, Math.max(2, Math.ceil(hook.rhythm.length / 2))));
      hits = ranked.map(x => x.step).sort((a, b) => a - b);
    } else {
      hits = pick(r, [[6, 10], [3, 10], [2, 6, 10, 14]]);
    }
    const voiceIdx = hits.map(() => Math.floor(r() * 3));
    const ev = [];
    spec.prog.forEach((deg, i) => {
      // sit out one segment so the chops feel like a response, not wallpaper
      if (hook && hook.structure !== 'AAAB' && i % 2 === 0 && r() < 0.5) return;
      const v = voicing(spec, deg, center, false);
      const stut = (styleOf(spec)?.devices.stutter || 0) > 1;
      hits.forEach((p, k) => {
        const m = v[Math.min(v.length - 1, voiceIdx[k] + (v.length > 3 ? 1 : 0))];
        if (stut && k % 2 === 0) { // chopped-soul re-trigger: da-da-DAA
          ev.push({ step: i * seg + p, len: 0.9, midi: m, vel: 0.7 });
          ev.push({ step: i * seg + p + 1, len: 0.9, midi: m, vel: 0.75 });
          ev.push({ step: i * seg + p + 2, len: 2, midi: m, vel: 0.9 });
          return;
        }
        ev.push({ step: i * seg + p, len: 2, midi: m, vel: 0.85 * (0.85 + 0.15 * r()) });
      });
    });
    return ev;
  }

  // Counter-melody answers in the gaps the lead leaves (call & response),
  // echoing the start of the hook's rhythm.
  function answer(spec, layer, r, shared) {
    const seg = 16 * spec.chordBars, center = Synth.META[layer.inst].center;
    const pool = scalePool(spec, center - 7, center + 9);
    const lead = shared.lead || [];
    const hookR = shared.hook ? shared.hook.rhythm : [{ step: 0, len: 2 }, { step: 2, len: 2 }, { step: 4, len: 4 }];
    const ev = [];
    [1, 3].forEach(si => {
      const s0 = si * seg, s1 = s0 + seg;
      // find the longest silence of the lead inside this segment
      const busy = new Array(seg).fill(false);
      lead.forEach(n => {
        for (let k = Math.floor(n.step); k < Math.ceil(n.step + n.len); k++) if (k >= s0 && k < s1) busy[k - s0] = true;
      });
      let best = [0, 0], cur = null;
      for (let k = 0; k <= seg; k++) {
        if (k < seg && !busy[k]) { if (cur === null) cur = k; }
        else if (cur !== null) { if (k - cur > best[1] - best[0]) best = [cur, k]; cur = null; }
      }
      const [g0, g1] = best;
      if (g1 - g0 < 3) {
        // no room to answer: harmonise the end of the hook a third above instead
        lead.filter(n => n.step >= s1 - 8 && n.step < s1).forEach(n => {
          const i = pool.findIndex(m => m > n.midi);
          const m = pool[Math.min(pool.length - 1, Math.max(0, i + 1))];
          if (m != null) ev.push({ step: n.step, len: n.len, midi: m, vel: 0.65 });
        });
        return;
      }
      const pcs = chordPcs(spec, spec.prog[si]);
      let idx = pool.findIndex(m => pcs.has(m % 12) && m >= center);
      if (idx < 0) idx = Math.floor(pool.length / 2);
      const dir = r() < 0.5 ? -1 : 1;
      for (const x of hookR) {
        const st = g0 + x.step;
        if (st >= g1) break;
        const len = Math.min(x.len, g1 - st);
        ev.push({ step: s0 + st, len, midi: pool[Math.max(0, Math.min(pool.length - 1, idx))], vel: 0.75 });
        idx += r() < 0.3 ? 0 : dir;
      }
    });
    return ev;
  }

  // Melody double: the hook shadowed an octave away on a contrasting timbre
  // (bell over piano, flute over guitar…). Optionally enters after the first phrase.
  function double(spec, layer, shared) {
    const seg = 16 * spec.chordBars;
    return (shared.lead || []).filter(n => n.step >= layer.from * seg && !n.grace && !n.harm)
      .map(n => {
        // keep the shadow in a musical register
        let midi = n.midi + layer.shift;
        while (midi > 98) midi -= 12;
        while (midi < 45) midi += 12;
        return { step: n.step, len: n.len, midi, vel: n.vel * 0.85, prev: n.prev != null ? n.prev + (midi - n.midi) : null };
      });
  }

  function pad(spec, layer) {
    const seg = 16 * spec.chordBars, center = Synth.META[layer.inst].center + 7;
    const ev = [];
    spec.prog.forEach((deg, i) => voicing(spec, deg, center, false).forEach(m => ev.push({ step: i * seg, len: seg, midi: m, vel: 0.6 })));
    return ev;
  }

  function bass(spec, layer, r) {
    const seg = 16 * spec.chordBars;
    const ev = [];
    spec.prog.forEach((deg, i) => {
      const m = rootMidi(spec, deg, 33);
      if (spec.chordBars === 2) {
        ev.push({ step: i * seg, len: 14, midi: m, vel: 0.9 });
        ev.push({ step: i * seg + 16, len: r() < 0.5 ? 14 : 6, midi: m, vel: 0.8 });
      } else {
        ev.push({ step: i * seg, len: 10, midi: m, vel: 0.9 });
        if (r() < 0.6) ev.push({ step: i * seg + 12, len: 3, midi: m, vel: 0.7 });
      }
    });
    return ev;
  }

  function compose(spec) {
    const hasBass = spec.layers.some(l => l.role === 'bass');
    const out = {};
    const shared = {};
    // the lead (hook) is written first so the other parts can follow it
    const ordered = [...spec.layers].sort((a, b) => (b.role === 'lead') - (a.role === 'lead'));
    ordered.forEach(layer => {
      const r = rng(spec.seed ^ hash(layer.id));
      switch (layer.role) {
        case 'chords': out[layer.id] = layer.style === 'arp' || layer.style === 'broken' ? arp(spec, layer, r, layer.style === 'broken') : chords(spec, layer, r, hasBass); break;
        case 'double': out[layer.id] = double(spec, layer, shared); break;
        case 'lead': out[layer.id] = melody(spec, layer, r, shared); break;
        case 'chops': out[layer.id] = chops(spec, layer, r, shared); break;
        case 'arp': out[layer.id] = arp(spec, layer, r); break;
        case 'answer': out[layer.id] = answer(spec, layer, r, shared); break;
        case 'pad': out[layer.id] = pad(spec, layer); break;
        case 'bass': out[layer.id] = bass(spec, layer, r); break;
        default: out[layer.id] = [];
      }
    });
    // groove: push off-beat 16ths late (boom-bap / jazz swing)
    const sw = styleOf(spec)?.swing || 0;
    if (sw) Object.entries(out).forEach(([id, evs]) => {
      if (id === 'texture') return;
      evs.forEach(e => { if (Math.abs(e.step - Math.round(e.step)) < 1e-6 && Math.round(e.step) % 2 === 1) e.step += sw; });
    });
    // what the hook was built from (used to learn from liked loops)
    if (shared.hook) {
      const h = shared.hook;
      spec.melodyInfo = { structure: h.structure, contour: h.contour, pop: h.pop, grace: h.grace > 0, triplet: h.triplet, notes: h.notes };
    }
    return out;
  }

  /* ---------- mixing per role ---------- */
  function fxFor(spec, layer) {
    const fx = baseFx(spec, layer);
    const tone = spec.tone;
    if (!tone || layer.role === 'texture') return fx;
    const loopSec = (spec.bars * 4 * 60) / spec.bpm; // current tempo, so modulation stays loop-locked
    const tonal = layer.role !== 'bass';
    if (fx.size) fx.size = Math.round(fx.size * tone.verb * 4) / 4; // coarse steps keep the IR cache small
    if (fx.lp && tonal) fx.lp = Math.round(fx.lp * tone.bright);
    if (fx.delay) fx.delayBeats = layer.role === 'chops' ? fx.delayBeats : tone.delayBeats;
    switch (tone.character) {
      case 'tape':
        fx.wobble = { rate: tone.wobbleCycles / loopSec, cents: tone.wobbleCents * (tonal ? 1 : 0.5) };
        if (tonal) fx.sat = Math.max(fx.sat || 0, 1.3);
        break;
      case 'lofi':
        fx.wobble = { rate: 1 / loopSec, cents: 5 };
        if (tonal) { fx.lp = Math.min(fx.lp || 20000, Math.round(3600 * tone.bright)); fx.hp = Math.max(fx.hp || 0, 120); fx.sat = 1.7; fx.air = 0; }
        break;
      case 'sweep':
        if (layer.role === 'chords' || layer.role === 'pad' || layer.role === 'arp') {
          fx.sweep = { rate: tone.sweepCycles / loopSec, lo: 380, hi: Math.max(1800, (fx.lp || 5000) * 1.4) };
          delete fx.lp;
        }
        break;
    }
    return fx;
  }

  function baseFx(spec, layer) {
    const s = spec.space;
    const soft = SUSTAINED.has(layer.inst);
    const bright = ['rageLead', 'musicBox', 'vox', 'wavy', 'kalimba'].includes(layer.inst);
    switch (layer.role) {
      case 'chords': return {
        level: soft ? 0.5 : layer.style === 'arp' || layer.style === 'broken' ? 0.55 : layer.style === 'stabs' || layer.style === 'pulse' ? 0.5 : 0.36,
        hp: 70, lp: soft ? spec.dark : spec.dark * 1.6,
        reverb: 0.25 + 0.35 * s, size: 2.4 + 2 * s,
        chorus: ['rhodes', 'pad', 'synthPluck', 'glassPad'].includes(layer.inst) ? 0.35 : ['guitar', 'organ'].includes(layer.inst) ? 0.15 : 0,
        tremolo: layer.inst === 'rhodes' ? 0.3 : 0,
        delay: layer.style === 'arp' || layer.style === 'broken' ? 0.18 : 0, delayBeats: 0.75,
      };
      case 'lead': return WINDS.has(layer.inst)
        ? { level: 0.9, hp: 140, air: ['flute', 'panFlute'].includes(layer.inst) ? 2.5 : 1.5, reverb: 0.26 + 0.3 * s, size: 1.8 + 1.6 * s, bright: 0.62, delay: 0.08 + 0.12 * s, delayBeats: 0.75 }
        : { level: 0.9, hp: 160, air: bright ? 3 : 0, reverb: 0.2 + 0.3 * s, size: 2 + 2 * s, delay: 0.12 + 0.18 * s, delayBeats: 0.75 };
      case 'double': return { level: 0.42, hp: 250, air: 2, reverb: 0.35 + 0.3 * s, size: 2.5 + 2 * s, delay: 0.15, delayBeats: 0.75, pan: layer.shift > 0 ? 0.2 : -0.2, chorus: 0.2 };
      case 'chops': return { level: 0.75, hp: 300, air: 3, reverb: 0.35 + 0.3 * s, size: 3, delay: 0.28, delayBeats: 0.5, pan: -0.25 };
      case 'arp': return { level: ['guitar', 'harp', 'koto'].includes(layer.inst) ? 0.5 : 0.7, hp: 200, lp: 6500, reverb: 0.3, size: 2.5, delay: 0.2, delayBeats: 0.75, pan: 0.3, chorus: 0.3 };
      case 'answer': return { level: 0.85, hp: 200, reverb: 0.4 + 0.3 * s, size: 3, delay: 0.25, delayBeats: 0.75, pan: 0.35 };
      case 'pad': return { level: 0.38, hp: 150, lp: spec.dark, reverb: 0.5, size: 3.5 };
      case 'bass': return { level: 0.42, lp: 420 };
      case 'texture': return { level: layer.inst === 'vinyl' ? 0.25 : 0.18, hp: 150 };
    }
    return { level: 0.5 };
  }

  return { makeSpec, compose, fxFor, keyLabel, toneLabel };
})();
