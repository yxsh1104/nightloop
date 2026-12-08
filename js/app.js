// Views, loop playback, tempo, stems, export.
const AppAudio = {
  ctx: null, master: null,
  ensure() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -6; comp.ratio.value = 3; comp.attack.value = 0.003; comp.release.value = 0.15;
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.9;
      this.master.connect(comp).connect(this.ctx.destination);
      // tap for the background scene (waves swell with the music)
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      comp.connect(this.analyser);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  },
};

(() => {
  const $ = id => document.getElementById(id);
  const ICON_PLAY = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M7 4.5v15l13-7.5z" fill="currentColor"/></svg>';
  const ICON_STOP = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor"/></svg>';
  const ICON_HEART = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>';
  const ICON_OPEN = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M14 5h5v5M19 5l-8 8M10 5H5v14h14v-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ICON_DL = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M12 4v11m0 0l-4-4m4 4l4-4M5 20h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  const state = {
    view: 'artists',
    artist: null,
    samples: [],     // { spec, result, rendering, mute:Set, solo:Set }
    selected: -1,
    gen: 0,          // bumps on regenerate to cancel stale renders
  };

  /* ---------- helpers ---------- */
  let toastTimer;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg; t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('on'), 2200);
  }
  const fileBase = s => `${s.spec.name} ${s.spec.bpm}bpm ${Core.NOTE_NAMES[s.spec.root]}${s.spec.scaleId === 'minor' ? 'min' : ' ' + Core.SCALES[s.spec.scaleId].short}`;
  const artistById = id => ARTISTS.find(a => a.id === id);

  /* ---------- views ---------- */
  function show(view) {
    state.view = view;
    ['artists', 'samples', 'sampler', 'liked'].forEach(v => ($('view-' + v).hidden = v !== view));
    if (view !== 'sampler') Sampler.close();
    if (view !== 'liked') stopLiked();
    if (view === 'artists' || view === 'liked') Backdrop.set('home');
    if (view === 'artists' && wheel) { wheel.reset(); wheel.replay(); }
    if (view === 'liked') renderLiked();
    $('likedTab').classList.toggle('on', view === 'liked');
    renderCrumbs();
    window.scrollTo({ top: 0 });
  }

  function renderCrumbs() {
    const c = $('crumbs');
    c.innerHTML = '';
    const add = (label, fn) => {
      if (c.children.length) { const s = document.createElement('span'); s.className = 'sep'; s.textContent = '/'; c.appendChild(s); }
      const el = document.createElement(fn ? 'button' : 'span');
      el.textContent = label;
      if (fn) { el.type = 'button'; el.addEventListener('click', fn); } else el.className = 'cur';
      c.appendChild(el);
    };
    if (state.view === 'artists') return;
    add('Genres', () => { stopLoop(); show('artists'); });
    if (state.view === 'liked') { add('Liked'); return; }
    if (state.view === 'samples') add(state.artist.name);
    if (state.view === 'sampler') {
      add(state.artist.name, () => show('samples'));
      add(state.samples[state.selected].spec.name);
    }
  }

  /* ---------- artists ---------- */
  const HUES = [350, 15, 330, 270, 210, 40, 300, 25, 0, 190];
  let wheel = null;

  /* ---------- brand: animated icon, favicon, interface-sound toggle ---------- */
  const brandIcon = Brand.mountIcon($('brandIcon'), { size: 34 });
  $('home').addEventListener('pointerenter', () => brandIcon.spin(true));
  $('home').addEventListener('pointerleave', () => brandIcon.spin(false));
  Brand.setFavicon();
  Brand.mountWordmark($('wordmark'));
  const SND_ON = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
  const SND_OFF = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M16 9.5l5 5m0-5l-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
  const syncSnd = on => { $('uiSnd').innerHTML = on ? SND_ON : SND_OFF; $('uiSnd').setAttribute('aria-pressed', on); $('uiSnd').classList.toggle('off', !on); };
  syncSnd(Brand.sound.on); Brand.sound.onChange(syncSnd);
  $('uiSnd').addEventListener('click', () => { AppAudio.ensure(); Brand.sound.set(!Brand.sound.on); if (Brand.sound.on) setTimeout(() => Brand.sound.hover(4), 30); });
  // browsers only allow audio after a click or key press: unlock on the first one
  const unlock = () => { AppAudio.ensure(); removeEventListener('pointerdown', unlock, true); removeEventListener('keydown', unlock, true); };
  addEventListener('pointerdown', unlock, true); addEventListener('keydown', unlock, true);
  function renderArtists() {
    // circular picker on larger screens, card grid on phones (see styles.css)
    wheel = ArtistWheel.mount($('wheel'), ARTISTS, {
      hues: HUES,
      onPick: (a, i) => { AppAudio.ensure(); Brand.sound.pick(i); selectArtist(a); },
      onHover: (a, i) => Brand.sound.hover(i),
      onPreview: a => { if (state.view === 'artists') Backdrop.set(a.id); },
      onLeave: () => { if (state.view === 'artists') Backdrop.set('home'); },
    });
    const wrap = $('artists');
    ARTISTS.forEach((a, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'artist';
      b.style.setProperty('--h', HUES[i]);
      const tempos = a.tempos.map(t => `${t[0]}–${t[1]}`).join(' / ');
      b.innerHTML = `<span class="initial">${String(i + 1).padStart(2, '0')}</span><span class="nm"></span><span class="vb"></span><span class="tp">${tempos} BPM</span>`;
      b.querySelector('.nm').textContent = a.name;
      b.querySelector('.vb').textContent = a.vibe;
      b.addEventListener('click', () => { AppAudio.ensure(); selectArtist(a); });
      wrap.appendChild(b);
    });
  }

  function selectArtist(a) {
    stopLoop();
    state.artist = a;
    Backdrop.set(a.id);
    $('samplesTitle').textContent = `${a.name} loops`;
    $('samplesSub').textContent = `${a.vibe}. Pick one, set the tempo, export it or chop it.`;
    show('samples');
    generate();
  }

  /* ---------- generation ---------- */
  // How different two loops will sound: instruments weigh most, then how the
  // chords are played, the extra part, tempo feel, key colour and production.
  function specDistance(x, y) {
    const L = (sp, id) => sp.layers.find(l => l.id === id) || {};
    let d = 0;
    if (L(x, 'melody').inst !== L(y, 'melody').inst) d += 3;
    if (L(x, 'chords').inst !== L(y, 'chords').inst) d += 2;
    if (L(x, 'chords').style !== L(y, 'chords').style) d += 1.2;
    if (L(x, 'extra').role !== L(y, 'extra').role) d += 0.8;
    if (L(x, 'extra').inst !== L(y, 'extra').inst) d += 0.6;
    if (!!L(x, 'double').inst !== !!L(y, 'double').inst) d += 0.6;
    if (x.chordBars !== y.chordBars) d += 1;
    d += Math.min(1, Math.abs(x.bpm - y.bpm) / 20);
    if (x.scaleId !== y.scaleId) d += 0.7;
    if (x.progName !== y.progName) d += 0.6;
    if (x.root !== y.root) d += 0.5;
    if (x.tone.character !== y.tone.character) d += 1;
    return d;
  }
  // Greedy selection over a pool of candidates: each pick is as different as possible
  // from the ones already chosen, plus a bonus for matching what you've liked.
  // With no likes this is pure variety; the taste bonus grows as you like more.
  function pickVaried(artist, n) {
    const model = Taste.model(artist.id);
    const taste = Taste.hookTaste(model);
    const pool = [];
    for (let i = 0; i < 32; i++) {
      const sp = Composer.makeSpec(artist, (Math.random() * 2 ** 31) >>> 0);
      sp.taste = taste;
      sp.match = Taste.score(sp, model);
      pool.push(sp);
    }
    const first = model.likes
      ? pool.reduce((b, c, i) => (c.match + Math.random() * 0.4 > pool[b].match ? i : b), 0)
      : Math.floor(Math.random() * pool.length);
    const chosen = [pool.splice(first, 1)[0]];
    while (chosen.length < n) {
      let best = 0, bestD = -Infinity;
      pool.forEach((c, i) => {
        const d = Math.min(...chosen.map(x => specDistance(c, x))) + 1.2 * c.match + Math.random() * 0.3;
        if (d > bestD) { bestD = d; best = i; }
      });
      chosen.push(pool.splice(best, 1)[0]);
    }
    return chosen;
  }

  async function generate() {
    stopLoop();
    const gen = ++state.gen;
    const a = state.artist;
    state.samples = pickVaried(a, 5).map(spec => ({ spec, result: null, rendering: true, mute: new Set(), solo: new Set() }));
    state.selected = -1;
    $('detail').hidden = true;
    renderList();
    $('regenerate').disabled = true;
    // two at a time: the first loops show up quickly instead of all five at the end
    let next = 0;
    const worker = async () => {
      while (next < state.samples.length && gen === state.gen) {
        const i = next++;
        const s = state.samples[i];
        const res = await Render.renderSample(s.spec);
        if (gen !== state.gen) return;
        s.result = res; s.rendering = false;
        Taste.markSeen(s.spec); // counts as "shown" for learning
        renderRow(i);
        if (state.selected === -1) select(i);
      }
    };
    await Promise.all([worker(), worker()]);
    if (gen === state.gen) $('regenerate').disabled = false;
  }

  /* ---------- sample list ---------- */
  function renderList() {
    const list = $('sampleList');
    list.innerHTML = '';
    state.samples.forEach((_, i) => {
      const row = document.createElement('div');
      row.className = 'sample';
      row.id = 'sample-' + i;
      list.appendChild(row);
      renderRow(i);
    });
  }

  function renderRow(i) {
    const s = state.samples[i];
    const row = $('sample-' + i);
    const sp = s.spec;
    row.className = 'sample' + (s.rendering ? ' loading' : '') + (i === state.selected ? ' sel' : '') + (loop.idx === i ? ' playing' : '');
    row.innerHTML = `
      <button class="btn icon" type="button" aria-label="Play">${loop.idx === i ? ICON_STOP : ICON_PLAY}</button>
      <div><div class="nm"></div><div class="meta"></div></div>
      ${s.rendering ? '<div class="shimmer"></div>' : '<canvas></canvas>'}
      <div class="tags"></div>
      <button class="heart ${Taste.isLiked(sp) ? 'on' : ''}" type="button" aria-label="Like" aria-pressed="${Taste.isLiked(sp)}" title="Like — teaches Nightloop your taste">${ICON_HEART}</button>`;
    row.querySelector('.nm').textContent = sp.name;
    const heart = row.querySelector('.heart');
    heart.disabled = s.rendering;
    heart.addEventListener('click', e => { e.stopPropagation(); toggleLike(sp); });
    row.querySelector('.meta').textContent = s.rendering ? 'rendering…' : `${sp.bpm} BPM · ${Composer.keyLabel(sp)} · ${sp.bars} bars · ${Composer.toneLabel(sp)}`;
    const tags = row.querySelector('.tags');
    sp.layers.filter(l => l.role !== 'texture' && l.role !== 'bass').forEach(l => {
      const t = document.createElement('span'); t.className = 'tag'; t.textContent = l.instName; tags.appendChild(t);
    });
    const btn = row.querySelector('.btn');
    btn.disabled = s.rendering;
    btn.addEventListener('click', e => {
      e.stopPropagation();
      if (loop.idx === i) stopLoop();
      else { select(i); playLoop(i); }
    });
    row.onclick = () => { if (!s.rendering) select(i); };
    if (!s.rendering) requestAnimationFrame(() => Sampler.drawWave(row.querySelector('canvas'), s.result.mix, 0, s.result.mix.length, { color: '#23947a' }));
  }

  function select(i) {
    if (state.selected === i) return;
    const prev = state.selected;
    state.selected = i;
    if (prev >= 0) renderRow(prev);
    renderRow(i);
    if (loop.idx >= 0 && loop.idx !== i) stopLoop();
    renderDetail();
  }

  /* ---------- detail ---------- */
  function renderDetail() {
    const s = state.samples[state.selected];
    if (!s || !s.result) { $('detail').hidden = true; return; }
    $('detail').hidden = false;
    const sp = s.spec;
    $('dName').textContent = sp.name;
    syncDetailLike();
    const chips = $('dChips');
    chips.innerHTML = '';
    [`${sp.bpm} BPM`, Composer.keyLabel(sp), `${sp.bars} bars`, `${s.result.loopSec.toFixed(1)}s`, Composer.toneLabel(sp)].forEach(t => {
      const c = document.createElement('span'); c.className = 'chip'; c.textContent = t; chips.appendChild(c);
    });
    $('tempo').value = sp.bpm;
    $('tempoNum').value = sp.bpm;
    $('tempoReset').disabled = sp.bpm === sp.originalBpm;
    $('dPlay').innerHTML = loop.idx === state.selected ? ICON_STOP : ICON_PLAY;
    requestAnimationFrame(() => Sampler.drawWave($('dWave'), s.result.mix, 0, s.result.mix.length, { color: '#6dffd2' }));
    renderStems();
  }

  function renderStems() {
    const s = state.samples[state.selected];
    const wrap = $('stems');
    wrap.innerHTML = '';
    s.result.stems.forEach(st => {
      const row = document.createElement('div');
      row.className = 'stem' + (isAudible(s, st.id) ? '' : ' muted');
      row.innerHTML = `<div><div class="nm"></div><div class="in"></div></div><canvas></canvas>
        <div class="ctl">
          <button class="ms m ${s.mute.has(st.id) ? 'on' : ''}" type="button" title="Mute">M</button>
          <button class="ms s ${s.solo.has(st.id) ? 'on' : ''}" type="button" title="Solo">S</button>
          <button class="ms dl" type="button" title="Download this stem (WAV)">${ICON_DL}</button>
        </div>`;
      row.querySelector('.nm').textContent = st.label;
      row.querySelector('.in').textContent = st.instName;
      row.querySelector('.m').addEventListener('click', () => { toggle(s.mute, st.id); applyStemGains(); renderStems(); });
      row.querySelector('.s').addEventListener('click', () => { toggle(s.solo, st.id); applyStemGains(); renderStems(); });
      row.querySelector('.dl').addEventListener('click', () => {
        Core.download(Render.wav(st.buffer), `${fileBase(s)} - ${st.label} (${st.instName}).wav`);
      });
      wrap.appendChild(row);
      requestAnimationFrame(() => Sampler.drawWave(row.querySelector('canvas'), st.buffer, 0, st.buffer.length, { color: '#35c9a0' }));
    });
  }
  const toggle = (set, id) => (set.has(id) ? set.delete(id) : set.add(id));
  const isAudible = (s, id) => (s.solo.size ? s.solo.has(id) : !s.mute.has(id));

  /* ---------- loop playback ---------- */
  const loop = { idx: -1, sources: [], gains: {}, start: 0, dur: 1 };

  function playLoop(i, offsetFrac = 0) {
    stopLoop(true);
    const s = state.samples[i];
    if (!s?.result) return;
    const ctx = AppAudio.ensure();
    const t0 = ctx.currentTime + 0.04;
    const off = offsetFrac * s.result.loopSec;
    s.result.stems.forEach(st => {
      const src = ctx.createBufferSource();
      src.buffer = st.buffer; src.loop = true;
      const g = ctx.createGain();
      src.connect(g).connect(AppAudio.master);
      src.start(t0, off);
      loop.sources.push(src);
      loop.gains[st.id] = g;
    });
    loop.idx = i; loop.start = t0 - off; loop.dur = s.result.loopSec;
    applyStemGains();
    refreshPlayUI();
  }

  function stopLoop(silent) {
    loop.sources.forEach(s => { try { s.stop(); } catch (_) {} });
    loop.sources = []; loop.gains = {};
    const was = loop.idx;
    loop.idx = -1;
    if (!silent && was >= 0) refreshPlayUI(was);
  }

  function refreshPlayUI(extra) {
    state.samples.forEach((_, i) => { if ($('sample-' + i)) renderRow(i); });
    $('dPlay').innerHTML = loop.idx === state.selected && loop.idx >= 0 ? ICON_STOP : ICON_PLAY;
    $('dPlay').setAttribute('aria-label', loop.idx === state.selected ? 'Stop' : 'Play');
  }

  function applyStemGains() {
    const s = state.samples[loop.idx];
    if (!s) return;
    const t = AppAudio.ctx.currentTime;
    Object.entries(loop.gains).forEach(([id, g]) => g.gain.setTargetAtTime(isAudible(s, id) ? 1 : 0, t, 0.01));
  }

  function frame() {
    const head = $('dHead');
    if (loop.idx >= 0 && loop.idx === state.selected && AppAudio.ctx) {
      const pos = (((AppAudio.ctx.currentTime - loop.start) % loop.dur) + loop.dur) % loop.dur / loop.dur;
      head.style.left = pos * 100 + '%';
      head.classList.add('on');
    } else head.classList.remove('on');
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  /* ---------- tempo ---------- */
  let tempoTimer, renderToken = 0;
  function setTempo(bpm) {
    const s = state.samples[state.selected];
    if (!s?.result) return;
    bpm = Math.max(60, Math.min(180, Math.round(bpm) || s.spec.bpm));
    $('tempo').value = bpm; $('tempoNum').value = bpm;
    clearTimeout(tempoTimer);
    tempoTimer = setTimeout(() => rerender(s, bpm), 220);
  }
  async function rerender(s, bpm) {
    if (bpm === s.spec.bpm) return;
    const token = ++renderToken;
    $('dRendering').hidden = false;
    const wasPlaying = loop.idx === state.selected;
    const pos = wasPlaying ? (((AppAudio.ctx.currentTime - loop.start) % loop.dur) / loop.dur) : 0;
    const spec = { ...s.spec, bpm };
    const res = await Render.renderSample(spec);
    if (token !== renderToken) return;
    s.spec = spec; s.result = res;
    $('dRendering').hidden = true;
    const idx = state.samples.indexOf(s);
    renderRow(idx);
    renderDetail();
    if (wasPlaying && state.selected === idx) playLoop(idx, pos);
  }

  /* ---------- export ---------- */
  function exportStems() {
    const s = state.samples[state.selected];
    if (!s?.result) return;
    const base = fileBase(s);
    const files = [{ name: `${base}/${base} - Full Loop.wav`, data: Core.encodeWav([s.result.mix.getChannelData(0), s.result.mix.getChannelData(1)], s.result.mix.sampleRate) }];
    s.result.stems.forEach((st, i) => files.push({
      name: `${base}/${base} - ${String(i + 1).padStart(2, '0')} ${st.label} (${st.instName}).wav`,
      data: Core.encodeWav([st.buffer.getChannelData(0), st.buffer.getChannelData(1)], st.buffer.sampleRate),
    }));
    Core.download(Core.zip(files), `${base} - Stems.zip`);
    toast(`Exported ${s.result.stems.length} stems + full loop`);
  }

  /* ---------- quick guide ---------- */
  const guide = $('guideDialog');
  $('guideBtn').addEventListener('click', () => guide.showModal());
  guide.addEventListener('click', e => { if (e.target === guide) guide.close(); }); // click outside closes

  /* ---------- chop dialog ---------- */
  function openChop() {
    const s = state.samples[state.selected];
    if (!s?.result) return;
    const wrap = $('chopOptions');
    wrap.innerHTML = '';
    Sampler.DIVS.forEach(d => {
      const n = Sampler.sliceCount(s.result, d.beats);
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = `<strong>${d.label}</strong><span>${n} slices${n > 16 ? ` · ${Math.ceil(n / 16)} banks` : ''}</span>`;
      b.addEventListener('click', () => {
        $('chopDialog').close();
        stopLoop();
        $('sTitle').textContent = s.spec.name;
        $('sSub').textContent = `${s.spec.bpm} BPM · ${Composer.keyLabel(s.spec)} · chopped by ${d.label.toLowerCase()}`;
        show('sampler');
        Sampler.open(s.result, d.beats);
      });
      wrap.appendChild(b);
    });
    $('chopDialog').showModal();
  }

  /* ---------- likes ---------- */
  function toggleLike(spec) {
    const on = Taste.toggle(spec);
    toast(on ? `Liked “${spec.name}” — new loops will lean this way` : `Removed “${spec.name}” from likes`);
  }
  function syncDetailLike() {
    const s = state.samples[state.selected];
    const on = !!s && Taste.isLiked(s.spec);
    $('dLike').classList.toggle('on', on);
    $('dLike').setAttribute('aria-pressed', String(on));
    $('dLike').querySelector('span').textContent = on ? 'Liked' : 'Like';
  }
  function updateLikeCount(bump) {
    $('likedCount').textContent = Taste.count();
    if (bump) { const t = $('likedTab'); t.classList.remove('bump'); void t.offsetWidth; t.classList.add('bump'); }
  }
  let lastCount = Taste.count();
  Taste.onChange(() => {
    const n = Taste.count();
    updateLikeCount(n > lastCount);
    lastCount = n;
    if (state.view === 'samples') { state.samples.forEach((_, i) => $('sample-' + i) && renderRow(i)); syncDetailLike(); }
    if (state.view === 'liked') renderLiked();
  });

  // Liked view: play straight from the list (rendered on demand), or open in the editor
  const likedCache = new Map();          // id → render result
  const liked = { filter: 'all', playing: null, src: null, loading: null };

  async function likedResult(entry) {
    if (likedCache.has(entry.id)) return likedCache.get(entry.id);
    const res = await Render.renderSample(JSON.parse(JSON.stringify(entry.spec)));
    likedCache.set(entry.id, res);
    return res;
  }
  function stopLiked() {
    if (liked.src) { try { liked.src.stop(); } catch (_) {} }
    liked.src = null; liked.playing = null; liked.loading = null;
  }
  async function playLiked(entry) {
    stopLoop();
    if (liked.playing === entry.id || liked.loading === entry.id) { stopLiked(); renderLiked(); return; }
    stopLiked();
    liked.loading = entry.id; renderLiked();
    const res = await likedResult(entry);
    if (liked.loading !== entry.id) return;
    const ctx = AppAudio.ensure();
    const src = ctx.createBufferSource();
    src.buffer = res.mix; src.loop = true;
    src.connect(AppAudio.master); src.start(ctx.currentTime + 0.03);
    liked.src = src; liked.playing = entry.id; liked.loading = null;
    renderLiked();
  }
  async function openLiked(entry) {
    stopLiked(); stopLoop();
    const a = artistById(entry.artistId);
    const gen = ++state.gen;
    state.artist = a;
    Backdrop.set(a.id);
    $('samplesTitle').textContent = `${a.name} loops`;
    $('samplesSub').textContent = 'Opened from your likes. Regenerate for fresh loops in this style.';
    const cached = likedCache.get(entry.id);
    state.samples = [{ spec: JSON.parse(JSON.stringify(entry.spec)), result: cached || null, rendering: !cached, fromLikes: true, mute: new Set(), solo: new Set() }];
    state.selected = -1;
    $('detail').hidden = true;
    show('samples');
    renderList();
    const s = state.samples[0];
    if (!cached) {
      s.result = await likedResult(entry);
      if (gen !== state.gen) return;
      s.rendering = false;
    }
    $('regenerate').disabled = false;
    select(0);
  }

  function renderLiked() {
    if (state.view !== 'liked') return;
    const all = Taste.list();
    // artist filter
    const artists = [...new Set(all.map(l => l.artistId))];
    if (liked.filter !== 'all' && !artists.includes(liked.filter)) liked.filter = 'all';
    const f = $('likedFilter');
    f.hidden = artists.length < 2;
    f.innerHTML = '';
    ['all', ...artists].forEach(id => {
      const b = document.createElement('button');
      b.type = 'button'; b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(liked.filter === id));
      const n = id === 'all' ? all.length : all.filter(l => l.artistId === id).length;
      b.textContent = `${id === 'all' ? 'All' : artistById(id).name} · ${n}`;
      b.addEventListener('click', () => { liked.filter = id; renderLiked(); });
      f.appendChild(b);
    });
    // what has been learned
    const learned = Taste.learned(liked.filter === 'all' ? null : liked.filter);
    const lw = $('learned');
    lw.innerHTML = '';
    if (all.length) {
      const lead = document.createElement('span');
      lead.textContent = learned.length ? 'You tend to like' : `Learning your taste — ${all.length < 3 ? 'like a few more loops to see patterns' : 'no strong pattern yet'}.`;
      lw.appendChild(lead);
      learned.forEach(x => {
        const c = document.createElement('span'); c.className = 'chip'; c.textContent = x.label;
        c.title = `${x.lift}× more likely to be liked`;
        lw.appendChild(c);
      });
    }
    $('exportLikes').disabled = !all.length;
    // list
    const items = all.filter(l => liked.filter === 'all' || l.artistId === liked.filter);
    $('likedEmpty').hidden = items.length > 0;
    const list = $('likedList');
    list.innerHTML = '';
    items.forEach(entry => {
      const sp = entry.spec, a = artistById(entry.artistId);
      const playing = liked.playing === entry.id, loading = liked.loading === entry.id;
      const row = document.createElement('div');
      row.className = 'sample liked-row' + (playing ? ' playing' : '');
      row.innerHTML = `
        <button class="btn icon" type="button" aria-label="${playing ? 'Stop' : 'Play'}">${playing ? ICON_STOP : ICON_PLAY}</button>
        <div><div class="nm"></div><div class="meta"></div></div>
        ${likedCache.has(entry.id) ? '<canvas></canvas>' : `<div class="wave-slot">${loading ? 'rendering…' : ''}</div>`}
        <div class="tags"></div>
        <div class="row-actions">
          <button class="heart" type="button" title="Open in the editor (tempo, stems, export, slicer)" aria-label="Open">${ICON_OPEN}</button>
          <button class="heart on" type="button" title="Unlike" aria-label="Unlike" aria-pressed="true">${ICON_HEART}</button>
        </div>`;
      row.querySelector('.nm').textContent = sp.name;
      row.querySelector('.meta').textContent = `${a.name} · ${sp.bpm} BPM · ${Composer.keyLabel(sp)} · ${Composer.toneLabel(sp)}`;
      const tags = row.querySelector('.tags');
      sp.layers.filter(l => l.role !== 'texture' && l.role !== 'bass').forEach(l => {
        const t = document.createElement('span'); t.className = 'tag'; t.textContent = l.instName; tags.appendChild(t);
      });
      const [play] = row.querySelectorAll('.btn.icon');
      const [open, un] = row.querySelectorAll('.row-actions .heart');
      play.addEventListener('click', e => { e.stopPropagation(); AppAudio.ensure(); playLiked(entry); });
      open.addEventListener('click', e => { e.stopPropagation(); AppAudio.ensure(); openLiked(entry); });
      un.addEventListener('click', e => {
        e.stopPropagation();
        if (liked.playing === entry.id) stopLiked();
        Taste.unlike(entry.id);
        toast(`Removed “${sp.name}” from likes`);
      });
      row.onclick = () => { AppAudio.ensure(); openLiked(entry); };
      list.appendChild(row);
      const res = likedCache.get(entry.id);
      if (res) requestAnimationFrame(() => Sampler.drawWave(row.querySelector('canvas'), res.mix, 0, res.mix.length, { color: playing ? '#6dffd2' : '#23947a' }));
    });
  }

  function exportLikes() {
    const data = Taste.exportData();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    Core.download(blob, 'nightloop-likes.json');
    toast(`Exported ${data.likes.length} liked loops`);
  }

  /* ---------- wiring ---------- */
  $('likedTab').addEventListener('click', () => { stopLoop(); show('liked'); });
  $('dLike').addEventListener('click', () => { const s = state.samples[state.selected]; if (s) toggleLike(s.spec); });
  $('exportLikes').addEventListener('click', exportLikes);
  $('home').addEventListener('click', () => { stopLoop(); show('artists'); });
  $('regenerate').addEventListener('click', generate);
  $('dPlay').addEventListener('click', () => (loop.idx === state.selected ? stopLoop() : playLoop(state.selected)));
  $('dWaveWrap').addEventListener('pointerdown', e => {
    const r = e.currentTarget.getBoundingClientRect();
    playLoop(state.selected, Math.max(0, Math.min(0.999, (e.clientX - r.left) / r.width)));
  });
  $('tempo').addEventListener('input', e => setTempo(+e.target.value));
  $('tempoNum').addEventListener('change', e => setTempo(+e.target.value));
  $('tempoReset').addEventListener('click', () => setTempo(state.samples[state.selected].spec.originalBpm));
  $('exportMix').addEventListener('click', () => {
    const s = state.samples[state.selected];
    if (s?.result) Core.download(Render.wav(s.result.mix), `${fileBase(s)}.wav`);
  });
  $('exportStems').addEventListener('click', exportStems);
  $('chop').addEventListener('click', openChop);

  document.addEventListener('keydown', e => {
    if (e.code !== 'Space' || state.view !== 'samples') return;
    if (['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(document.activeElement?.tagName) && document.activeElement.type !== 'range') return;
    e.preventDefault();
    if (state.selected >= 0) loop.idx === state.selected ? stopLoop() : playLoop(state.selected);
  });
  window.addEventListener('resize', () => { if (state.view === 'samples') renderDetail(); });
  // mouse clicks shouldn't leave buttons focused, so Space / pad keys keep working
  document.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b && e.detail > 0) b.blur();
  });

  renderArtists();
  updateLikeCount();
  show('artists');
})();
