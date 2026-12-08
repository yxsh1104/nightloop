// Likes + taste learning.
//
// Every generated loop is described by a set of "features" (lead instrument,
// chord style, production character, hook structure, …). The app counts how
// often each feature was SHOWN and how often it was LIKED. A feature's "lift"
// is how much more likely you are to like a loop that has it than a random
// loop; with smoothing, so a handful of likes only nudges things.
//
// Lifts are used in two places:
//   - choosing which 5 of the candidate loops to show (App)
//   - weighting hook choices inside the melody writer (spec.taste → Composer)
// Learning is per artist, with a lighter share borrowed from all artists.
// Everything lives in localStorage and can be exported as JSON.
const Taste = (() => {
  const K_LIKES = 'nightloop.likes.v1';
  const K_SEEN = 'nightloop.seen.v1';
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (_) { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };

  let likes = load(K_LIKES, []);    // [{ id, artistId, likedAt, spec, features }]
  let seen = load(K_SEEN, {});      // { artistId: { _n: loops shown, feature: count } }

  // one-time migration from the old style ids to the genre ids
  const RENAMED = { drake: 'underwater', travis: 'psychtrap', weeknd: 'noir', lilbaby: 'paintrap', kendrick: 'jazzrap',
    tory: 'guitarrnb', jcole: 'boombap', kanye: 'chipsoul', don: 'wavyrnb', migos: 'drill' };
  (() => {
    let changed = false;
    likes.forEach(l => {
      const n = RENAMED[l.artistId];
      if (!n) return;
      changed = true;
      l.artistId = n; l.spec.artistId = n; l.id = `${n}:${l.spec.seed}`;
    });
    Object.keys(seen).forEach(k => { if (RENAMED[k]) { const n = RENAMED[k]; seen[n] = seen[n] || seen[k]; delete seen[k]; changed = true; } });
    if (changed) { save(K_LIKES, likes); save(K_SEEN, seen); }
  })();
  const listeners = new Set();
  const emit = () => listeners.forEach(f => f());

  const idOf = spec => `${spec.artistId}:${spec.seed}`;

  /* ---------- features ---------- */
  const tempoBand = bpm => (bpm < 90 ? 'slow' : bpm < 120 ? 'mid' : 'fast');
  function features(spec) {
    const L = id => spec.layers.find(l => l.id === id);
    const lead = L('melody'), ch = L('chords'), ex = L('extra'), dbl = L('double');
    const f = [
      `lead:${lead.inst}`, `chords:${ch.inst}`, `style:${ch.style}`,
      `extra:${ex ? ex.role : 'none'}`, `double:${dbl ? 'yes' : 'no'}`,
      `tone:${spec.tone ? spec.tone.character : 'clean'}`, `scale:${spec.scaleId}`, `prog:${spec.progName}`,
      `tempo:${tempoBand(spec.originalBpm || spec.bpm)}`,
    ];
    const m = spec.melodyInfo;
    if (m) f.push(`structure:${m.structure}`, `contour:${m.contour}`, `pop:${m.pop ? 'yes' : 'no'}`,
      `grace:${m.grace ? 'yes' : 'no'}`, `rhythm:${m.triplet ? 'triplet' : 'straight'}`);
    return f;
  }

  /* ---------- counting ---------- */
  function markSeen(spec) {
    const a = (seen[spec.artistId] ||= { _n: 0 });
    a._n++;
    features(spec).forEach(f => (a[f] = (a[f] || 0) + 1));
    save(K_SEEN, seen);
  }

  function likedCounts(artistId) {
    const c = { _n: 0 };
    likes.forEach(l => {
      if (artistId && l.artistId !== artistId) return;
      c._n++;
      l.features.forEach(f => (c[f] = (c[f] || 0) + 1));
    });
    return c;
  }
  function seenCounts(artistId) {
    if (artistId) return seen[artistId] || { _n: 0 };
    const c = { _n: 0 };
    Object.values(seen).forEach(a => Object.entries(a).forEach(([k, v]) => (c[k] = (c[k] || 0) + v)));
    return c;
  }

  // lift = P(like | feature) / P(like), smoothed toward 1, artist data first,
  // other artists' likes count 30%. Confidence grows with the number of likes.
  function model(artistId) {
    const la = likedCounts(artistId), sa = seenCounts(artistId);
    const lg = likedCounts(null), sg = seenCounts(null);
    const W = 0.3, A = 4;
    const likesN = la._n + W * (lg._n - la._n);
    const seenN = Math.max(1, sa._n + W * (sg._n - sa._n));
    const base = Math.min(0.95, Math.max(0.02, likesN / seenN));
    const keys = new Set([...Object.keys(la), ...Object.keys(lg), ...Object.keys(sa)].filter(k => k !== '_n'));
    const lift = {};
    keys.forEach(k => {
      const l = (la[k] || 0) + W * ((lg[k] || 0) - (la[k] || 0));
      const s = Math.max(l, (sa[k] || 0) + W * ((sg[k] || 0) - (sa[k] || 0)));
      lift[k] = Math.max(0.35, Math.min(3, (l + A * base) / (s + A) / base));
    });
    return { lift, confidence: Math.min(1, likesN / 8), likes: likesN };
  }

  // how well a candidate loop matches what you've liked (0 = neutral)
  function score(spec, m) {
    if (!m.likes) return 0;
    return m.confidence * features(spec).reduce((s, f) => s + Math.log(m.lift[f] || 1), 0);
  }

  // multipliers for the melody writer, blended toward 1 while confidence is low
  function hookTaste(m) {
    const t = { structure: {}, contour: {}, pop: {}, grace: {} };
    Object.entries(m.lift).forEach(([k, v]) => {
      const [g, val] = k.split(':');
      if (t[g]) t[g][val] = +(1 + m.confidence * (v - 1)).toFixed(3);
    });
    return t;
  }

  /* ---------- likes ---------- */
  const isLiked = spec => likes.some(l => l.id === idOf(spec));
  function like(spec) {
    if (isLiked(spec)) return;
    // keep the spec exactly as generated (incl. its taste snapshot) so it re-renders identically
    const copy = JSON.parse(JSON.stringify({ ...spec, bpm: spec.bpm }));
    likes.unshift({ id: idOf(spec), artistId: spec.artistId, likedAt: Date.now(), spec: copy, features: features(spec) });
    save(K_LIKES, likes); emit();
  }
  function unlike(specOrId) {
    const id = typeof specOrId === 'string' ? specOrId : idOf(specOrId);
    likes = likes.filter(l => l.id !== id);
    save(K_LIKES, likes); emit();
  }
  const toggle = spec => (isLiked(spec) ? (unlike(spec), false) : (like(spec), true));

  /* ---------- reporting ---------- */
  const LABEL = {
    lead: v => `${Synth.META[v]?.name || v} melodies`, chords: v => `${Synth.META[v]?.name || v} chords`,
    style: v => ({ sustain: 'held chords', stabs: 'chord stabs', arp: 'arpeggios', broken: 'broken chords', pulse: 'pulsing chords' }[v] || v),
    extra: v => ({ chops: 'vocal chops', arp: 'an extra arp', answer: 'a counter melody', pad: 'a pad layer', none: 'fewer layers' }[v] || v),
    double: v => (v === 'yes' ? 'doubled melodies' : 'single melodies'),
    tone: v => ({ clean: 'a clean mix', tape: 'tape warble', lofi: 'lo-fi', sweep: 'filter sweeps' }[v] || v),
    scale: v => `${Core.SCALES[v]?.name || v}`, prog: v => `the "${v}" progression`,
    tempo: v => `${v} tempos`,
    structure: v => ({ AAAB: 'hook ×3 + twist', ABAB: 'call & response', AABA: 'hook with a lift', SEQ: 'sequenced hooks', AAAA: 'hypnotic repeats' }[v] || v),
    contour: v => ({ motif: 'repeating motifs', sigh: 'sighing falls', pedal: 'pedal-note hooks', arpUp: 'chord-tone ostinatos', leap: 'leap-and-fall hooks',
      run: 'melisma runs', bounce: 'triplet bounces', stutter: 'chopped stutters', glide: 'gliding lines', blues: 'bluesy pentatonics' }[v] || `${v}-shaped hooks`),
    pop: v => (v === 'yes' ? 'octave pops' : 'no octave pops'), grace: v => (v === 'yes' ? 'grace notes' : 'clean attacks'),
    rhythm: v => (v === 'triplet' ? 'triplet flows' : 'straight rhythms'),
  };
  function learned(artistId, n = 6) {
    const m = model(artistId);
    if (m.likes < 3) return []; // too few likes to call it a pattern
    return Object.entries(m.lift)
      .filter(([k, v]) => (!artistId || (seenCounts(artistId)[k] || 0) > 0) && v > 1.2 && !k.endsWith(':no') && !k.startsWith('double:no'))
      .sort((a, b) => b[1] - a[1]).slice(0, n)
      .map(([k, v]) => { const [g, val] = k.split(':'); return { key: k, label: (LABEL[g] || (x => x))(val), lift: +v.toFixed(2) }; });
  }

  // everything Claude Code (or anyone) needs to study what you like
  function exportData() {
    const perArtist = {};
    new Set(likes.map(l => l.artistId)).forEach(a => {
      const m = model(a);
      perArtist[a] = Object.fromEntries(Object.entries(m.lift).sort((x, y) => y[1] - x[1]).map(([k, v]) => [k, +v.toFixed(3)]));
    });
    return {
      app: 'Nightloop', version: 1, exportedAt: new Date().toISOString(),
      howToRead: 'likes[].spec re-renders the exact loop (Composer.compose + Render.renderSample). lift > 1 = liked more often than average when that feature was present.',
      totals: { liked: likes.length, shown: seenCounts(null)._n },
      lift: { all: Object.fromEntries(Object.entries(model(null).lift).map(([k, v]) => [k, +v.toFixed(3)])), ...perArtist },
      seen,
      likes: likes.map(l => {
        const ev = Composer.compose(JSON.parse(JSON.stringify(l.spec)));
        return { ...l, likedAt: new Date(l.likedAt).toISOString(),
          melody: (ev.melody || []).map(e => ({ step: e.step, len: e.len, midi: e.midi, note: Core.NOTE_NAMES[e.midi % 12] + (Math.floor(e.midi / 12) - 1) })) };
      }),
    };
  }

  return {
    features, markSeen, model, score, hookTaste, learned,
    like, unlike, toggle, isLiked, idOf,
    list: () => likes.slice(), count: () => likes.length,
    exportData, onChange: f => listeners.add(f),
  };
})();
