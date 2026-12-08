// Slicer + 4x4 pad sampler, playable with the computer keyboard.
const Sampler = (() => {
  const $ = id => document.getElementById(id);
  const CODES = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'KeyQ', 'KeyW', 'KeyE', 'KeyR',
                 'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyZ', 'KeyX', 'KeyC', 'KeyV'];
  const LABELS = '1234QWERASDFZXCV'.split('');
  const DIVS = [
    { beats: 0.5, label: '½ beat' },
    { beats: 1, label: 'Beat' },
    { beats: 2, label: '2 beats' },
    { beats: 4, label: 'Bar' },
    { beats: 8, label: '2 bars' },
  ];

  const st = { result: null, beats: 1, source: 'mix', bank: 0, mode: 'oneshot', choke: true, active: false };
  let slices = [];
  const voices = new Map();   // pad index → { src, g }
  const padEls = [];
  let hlTimer;

  const buffer = () => st.source === 'mix' ? st.result.mix : st.result.stems.find(s => s.id === st.source).buffer;
  const sliceCount = (result, beats) => Math.max(1, Math.round(result.loopSec / ((60 / result.spec.bpm) * beats)));

  function computeSlices() {
    const b = buffer();
    const n = sliceCount(st.result, st.beats);
    const frames = b.length / n;
    slices = Array.from({ length: n }, (_, i) => ({ start: Math.round(i * frames), end: Math.round((i + 1) * frames) }));
    st.bank = Math.min(st.bank, banks() - 1);
  }
  const banks = () => Math.ceil(slices.length / 16);

  /* ---------- drawing ---------- */
  function drawWave(canvas, buf, start, end, { markers = [], color = '#35c9a0' } = {}) {
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    canvas.width = w * dpr; canvas.height = h * dpr;
    const c = canvas.getContext('2d');
    c.scale(dpr, dpr);
    c.clearRect(0, 0, w, h);
    const n = Math.max(8, Math.floor(w / 3));
    const p = Render.peaks(buf, n, start, end);
    let max = 0; p.forEach(v => (max = Math.max(max, v)));
    const k = max > 0 ? 1 / max : 1;
    // oscilloscope graticule on the larger scopes
    if (h >= 60) {
      c.strokeStyle = 'rgba(109,255,210,.07)'; c.lineWidth = 1;
      c.beginPath();
      for (let gx = 1; gx < 16; gx++) { const x = Math.round(gx * w / 16) + 0.5; c.moveTo(x, 0); c.lineTo(x, h); }
      for (let gy = 1; gy < 6; gy++) { const y = Math.round(gy * h / 6) + 0.5; c.moveTo(0, y); c.lineTo(w, y); }
      c.stroke();
    }
    c.fillStyle = 'rgba(109,255,210,.18)';
    c.fillRect(0, Math.round(h / 2), w, 1);
    // phosphor bars: bright core fading to the edges, with glow
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, color + '55'); g.addColorStop(0.5, color); g.addColorStop(1, color + '55');
    c.fillStyle = g;
    c.shadowColor = color; c.shadowBlur = h >= 60 ? 8 : 4;
    const bw = w / n;
    for (let i = 0; i < n; i++) {
      const v = Math.max(1, p[i] * k * (h * 0.44));
      c.fillRect(i * bw + 0.5, h / 2 - v, Math.max(1, bw - 1), v * 2);
    }
    c.shadowBlur = 0;
    c.fillStyle = 'rgba(255,90,170,.85)';
    markers.forEach(x => c.fillRect(Math.round(x * w), 0, 1, h));
  }

  function drawSlicer() {
    const b = buffer();
    const markers = slices.slice(1).map(s => s.start / b.length);
    drawWave($('sWave'), b, 0, b.length, { markers });
  }

  /* ---------- UI ---------- */
  function buildControls() {
    const seg = $('sliceBy');
    seg.innerHTML = '';
    DIVS.forEach(d => {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.setAttribute('role', 'radio');
      btn.textContent = d.label;
      btn.setAttribute('aria-checked', String(d.beats === st.beats));
      btn.addEventListener('click', () => { st.beats = d.beats; st.bank = 0; refresh(); });
      seg.appendChild(btn);
    });
    const sel = $('sliceSource');
    sel.innerHTML = '';
    [{ id: 'mix', label: 'Full loop' }, ...st.result.stems.map(s => ({ id: s.id, label: `${s.label} · ${s.instName}` }))].forEach(o => {
      const opt = document.createElement('option');
      opt.value = o.id; opt.textContent = o.label;
      sel.appendChild(opt);
    });
    sel.value = st.source;
    [...$('playMode').children].forEach(b => b.setAttribute('aria-checked', String(b.dataset.v === st.mode)));
    $('choke').checked = st.choke;
  }

  function buildPads() {
    const wrap = $('pads');
    wrap.innerHTML = '';
    padEls.length = 0;
    const b = buffer();
    for (let p = 0; p < 16; p++) {
      const idx = st.bank * 16 + p;
      const s = slices[idx];
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'pad' + (s ? '' : ' empty');
      el.innerHTML = `<span class="key">${LABELS[p]}</span><span class="num">${s ? idx + 1 : ''}</span><canvas></canvas><span class="bar"></span>`;
      el.setAttribute('aria-label', s ? `Slice ${idx + 1}, key ${LABELS[p]}` : 'Empty pad');
      el.addEventListener('pointerdown', e => { e.preventDefault(); el.setPointerCapture(e.pointerId); trigger(p); });
      el.addEventListener('pointerup', () => release(p));
      el.addEventListener('pointercancel', () => release(p));
      wrap.appendChild(el);
      padEls.push(el);
      if (s) requestAnimationFrame(() => drawWave(el.querySelector('canvas'), b, s.start, s.end, { color: '#5fe8bf' }));
    }
    const nb = banks();
    $('bankLabel').textContent = nb > 1
      ? `Bank ${String.fromCharCode(65 + st.bank)} of ${nb} · slices ${st.bank * 16 + 1}–${Math.min(slices.length, st.bank * 16 + 16)} of ${slices.length}`
      : `${slices.length} slice${slices.length > 1 ? 's' : ''}`;
    $('bankPrev').disabled = st.bank === 0;
    $('bankNext').disabled = st.bank >= nb - 1;
  }

  function refresh() {
    stopAll();
    computeSlices();
    buildControls();
    drawSlicer();
    buildPads();
  }

  /* ---------- playback ---------- */
  function stopVoice(p, fade = 0.012) {
    const v = voices.get(p);
    if (!v) return;
    const ctx = AppAudio.ctx, t = ctx.currentTime;
    if (v.ev && v.ev.cut == null) v.ev.cut = t + fade - rec.t0;
    v.g.gain.cancelScheduledValues(t);
    v.g.gain.setValueAtTime(v.g.gain.value, t);
    v.g.gain.linearRampToValueAtTime(0, t + fade);
    try { v.src.stop(t + fade + 0.01); } catch (_) {}
    voices.delete(p);
    padEls[p]?.classList.remove('playing');
  }
  function stopAll() { [...voices.keys()].forEach(p => stopVoice(p)); }

  function playSlice(idx, padIdx) {
    const s = slices[idx];
    if (!s) return 0;
    const ctx = AppAudio.ensure();
    const b = buffer();
    const dur = (s.end - s.start) / b.sampleRate;
    const t = ctx.currentTime + 0.005;
    const src = ctx.createBufferSource(); src.buffer = b;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(1, t + 0.003);
    g.gain.setValueAtTime(1, t + Math.max(0.004, dur - 0.008));
    g.gain.linearRampToValueAtTime(0, t + dur);
    src.connect(g).connect(AppAudio.master);
    src.start(t, s.start / b.sampleRate, dur + 0.01);
    const ev = recordHit(t, s, dur);
    if (padIdx != null) {
      voices.set(padIdx, { src, g, ev });
      src.onended = () => {
        if (voices.get(padIdx)?.src === src) { voices.delete(padIdx); padEls[padIdx]?.classList.remove('playing'); }
      };
    }
    highlight(s, dur);
    return dur;
  }

  function highlight(s, dur) {
    const hl = $('sliceHl'), len = buffer().length;
    hl.style.left = (s.start / len) * 100 + '%';
    hl.style.width = ((s.end - s.start) / len) * 100 + '%';
    hl.classList.add('on');
    clearTimeout(hlTimer);
    hlTimer = setTimeout(() => hl.classList.remove('on'), Math.max(120, dur * 1000));
  }

  function trigger(p) {
    const idx = st.bank * 16 + p;
    if (!slices[idx]) return;
    if (st.choke) stopAll(); else stopVoice(p, 0.006);
    const dur = playSlice(idx, p);
    const el = padEls[p];
    el.classList.add('hit');
    el.classList.remove('playing');
    void el.offsetWidth; // restart the progress animation
    el.style.setProperty('--dur', dur + 's');
    el.classList.add('playing');
    const r = document.createElement('span');
    r.className = 'ripple';
    el.appendChild(r);
    r.addEventListener('animationend', () => r.remove());
  }

  function release(p) {
    padEls[p]?.classList.remove('hit');
    if (st.mode === 'hold') stopVoice(p, 0.03);
  }

  function setBank(b) {
    const nb = banks();
    const next = Math.max(0, Math.min(nb - 1, b));
    if (next === st.bank) return;
    st.bank = next;
    buildPads();
  }

  /* ---------- metronome + recorder ----------
     The metronome is scheduled on the audio clock (look-ahead scheduler), so clicks
     stay tight even when the UI is busy. Recording stores every hit as
     { time, source, slice frames, length, cut }. On stop the take is rebuilt sample-
     accurately from the loop's stems, so the take's stems sum exactly to its mix. */
  const rec = { state: 'idle', t0: 0, events: [] };
  const metro = { on: false, origin: 0, next: 0, k: 0, timer: null };
  const takesByResult = new WeakMap();
  const takes = () => {
    if (!takesByResult.has(st.result)) takesByResult.set(st.result, []);
    return takesByResult.get(st.result);
  };
  const beatSec = () => 60 / st.result.spec.bpm;
  const barSec = () => beatSec() * 4;
  let clickOut = null, takePlay = null;

  // Metronome clicks go straight to the speakers: never into recordings or exports.
  // Woodblock-style click: a bright noise snap + short tone in the 2–4 kHz range,
  // where bass, pads and chords leave room, so it cuts through without being loud.
  // Each click also dips the music ~2.5 dB for a moment (monitoring only).
  const VOL_KEY = 'nightloop.metroVol';
  let metroVol = (() => { try { const v = parseFloat(localStorage.getItem(VOL_KEY)); return isFinite(v) ? v : 1; } catch (_) { return 1; } })();
  let snapBuf = null;
  function click(ctx, t, accent) {
    if (!clickOut || clickOut.context !== ctx) {
      // soft limiter so even 150% never distorts
      const lim = ctx.createWaveShaper(), c = new Float32Array(1024);
      for (let i = 0; i < 1024; i++) { const x = (i / 1023) * 4 - 2; c[i] = Math.tanh(x * 1.1) * 0.92; }
      lim.curve = c;
      clickOut = ctx.createGain();
      clickOut.connect(lim).connect(ctx.destination);
    }
    clickOut.gain.setValueAtTime(metroVol * metroVol, t); // perceptual (squared) volume curve
    if (metroVol <= 0) return;
    if (!snapBuf || snapBuf.sampleRate !== ctx.sampleRate) {
      const n = Math.round(ctx.sampleRate * 0.03);
      snapBuf = ctx.createBuffer(1, n, ctx.sampleRate);
      const d = snapBuf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.004));
    }
    const peak = accent ? 1 : 0.7;
    const nz = ctx.createBufferSource(); nz.buffer = snapBuf;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = accent ? 3400 : 2600; bp.Q.value = 3;
    const ng = ctx.createGain(); ng.gain.value = peak * 1.5;
    nz.connect(bp).connect(ng).connect(clickOut);
    nz.start(t);
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.value = accent ? 2093 : 1568;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak * 0.8, t + 0.0008);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
    o.connect(g).connect(clickOut);
    o.start(t); o.stop(t + 0.05);
    // brief dip of the music under the click so it stays audible over loud pads
    const m = AppAudio.master;
    if (m && m.context === ctx && metroVol > 0.05) {
      const base = 0.9, dip = base * (1 - 0.25 * Math.min(1, metroVol));
      m.gain.setValueAtTime(base, t);
      m.gain.linearRampToValueAtTime(dip, t + 0.004);
      m.gain.setTargetAtTime(base, t + 0.03, 0.03);
    }
  }
  function setMetroVol(v) {
    metroVol = Math.max(0, Math.min(1.5, v));
    try { localStorage.setItem(VOL_KEY, String(metroVol)); } catch (_) {}
    $('metroVol').value = metroVol;
    $('metroVolVal').textContent = `${Math.round(metroVol * 100)}%`;
    $('metroVol').style.setProperty('--fill', `${(metroVol / 1.5) * 100}%`);
  }
  // clicks sound when the metronome is on, and always during the count-in
  const clicking = t => metro.on || (rec.state !== 'idle' && t < rec.t0 - 0.001);
  function schedule() {
    const ctx = AppAudio.ctx;
    while (metro.next < ctx.currentTime + 0.12) {
      const t = metro.next, k = metro.k;
      if (clicking(t)) {
        click(ctx, t, k % 4 === 0);
        setTimeout(() => flashBeat(k % 4), Math.max(0, (t - ctx.currentTime) * 1000));
      }
      metro.k++;
      metro.next = metro.origin + metro.k * beatSec();
    }
    if (rec.state === 'countin' && ctx.currentTime >= rec.t0) { rec.state = 'recording'; recUI(); }
    if (rec.state === 'recording') recStatusTick();
  }
  function runClock(origin) {
    const ctx = AppAudio.ensure();
    metro.origin = origin;
    metro.k = Math.max(0, Math.ceil((ctx.currentTime - origin) / beatSec() - 1e-6));
    metro.next = origin + metro.k * beatSec();
    clearInterval(metro.timer);
    metro.timer = setInterval(schedule, 25);
    schedule();
  }
  function stopClock() { clearInterval(metro.timer); metro.timer = null; }
  function flashBeat(i) {
    const dots = $('beatDots').children;
    [...dots].forEach((d, j) => d.classList.toggle('on', j === i));
    setTimeout(() => dots[i] && dots[i].classList.remove('on'), 110);
  }
  function setMetro(on) {
    metro.on = on;
    $('metroBtn').setAttribute('aria-pressed', String(on));
    if (on && !metro.timer) runClock(AppAudio.ensure().currentTime + 0.05);
    if (!on && rec.state === 'idle') stopClock();
  }

  function recordHit(t, s, dur) {
    if (rec.state === 'idle') return null;
    let time = t - rec.t0;
    if (time < 0) {
      if (time < -beatSec() / 2) return null; // hits during the count-in are ignored…
      time = 0;                               // …unless they're a hair early on the downbeat
    }
    const ev = { time, source: st.source, start: s.start, end: s.end, len: dur, cut: null };
    rec.events.push(ev);
    recStatusTick();
    return ev;
  }

  function startRecording() {
    if (rec.state !== 'idle') return;
    stopTake();
    const ctx = AppAudio.ensure();
    const origin = ctx.currentTime + 0.1;
    const countIn = $('countIn').checked;
    rec.events = [];
    rec.t0 = origin + (countIn ? barSec() : 0);
    rec.state = countIn ? 'countin' : 'recording';
    runClock(origin); // the metronome grid restarts on the recording's bar line
    recUI();
  }
  function stopRecording() {
    if (rec.state === 'idle') return;
    const ctx = AppAudio.ctx;
    const was = rec.state;
    stopAll(); // cuts held notes at the stop point (before leaving record mode)
    rec.state = 'idle';
    if (!metro.on) stopClock();
    recUI();
    if (was === 'countin' || !rec.events.length) { $('recStatus').textContent = 'Nothing recorded'; return; }
    const take = renderTake(rec.events, ctx.currentTime - rec.t0, +$('quantize').value);
    takes().unshift(take);
    renderTakes();
    $('recStatus').textContent = `Saved ${take.name} · ${take.bars} bar${take.bars > 1 ? 's' : ''}`;
  }
  const toggleRecording = () => (rec.state === 'idle' ? startRecording() : stopRecording());

  function recUI() {
    const b = $('recBtn');
    b.classList.toggle('armed', rec.state === 'countin');
    b.classList.toggle('on', rec.state === 'recording');
    b.setAttribute('aria-pressed', String(rec.state !== 'idle'));
    b.querySelector('.lbl').textContent = rec.state === 'idle' ? 'Record' : rec.state === 'countin' ? 'Count-in…' : 'Stop';
    $('recorder').classList.toggle('recording', rec.state !== 'idle');
    $('quantize').disabled = rec.state !== 'idle';
    if (rec.state === 'countin') $('recStatus').textContent = 'Get ready…';
    recStatusTick();
  }
  function recStatusTick() {
    if (rec.state !== 'recording') return;
    const e = Math.max(0, AppAudio.ctx.currentTime - rec.t0);
    const bar = Math.floor(e / barSec()) + 1, beat = Math.floor((e % barSec()) / beatSec()) + 1;
    const n = rec.events.length;
    $('recStatus').textContent = `REC · bar ${bar}.${beat} · ${n} hit${n === 1 ? '' : 's'}`;
  }

  // Rebuild a take from the stems. Length = whole bars, so it loops in a DAW;
  // anything ringing past the end wraps to the start (seamless loop).
  function renderTake(events, elapsed, q) {
    const res = st.result, sr = res.mix.sampleRate;
    const beat = beatSec(), grid = q * beat;
    const lastHit = Math.max(...events.map(e => e.time));
    const bars = Math.max(1, Math.ceil(Math.max(elapsed - beat, lastHit + 0.01) / barSec()));
    const len = Math.round(bars * barSec() * sr);
    const outs = res.stems.map(() => [new Float32Array(len), new Float32Array(len)]);
    const fadeIn = Math.round(0.003 * sr);
    events.forEach(ev => {
      const time = grid ? Math.round(ev.time / grid) * grid : ev.time;
      const cut = ev.cut != null && ev.cut - ev.time < ev.len;
      const dur = Math.max(0.01, cut ? ev.cut - ev.time : ev.len);
      const n = Math.min(ev.end - ev.start, Math.round(dur * sr));
      const o = Math.round(time * sr) % len;
      const fadeOut = Math.round((cut ? 0.012 : 0.008) * sr);
      res.stems.forEach((stem, k) => {
        if (ev.source !== 'mix' && ev.source !== stem.id) return;
        for (let c = 0; c < 2; c++) {
          const src = stem.buffer.getChannelData(c), dst = outs[k][c];
          for (let i = 0; i < n; i++) dst[(o + i) % len] += src[ev.start + i] * Math.min(1, i / fadeIn, (n - i) / fadeOut);
        }
      });
    });
    const mix = [new Float32Array(len), new Float32Array(len)];
    outs.forEach(ch => { for (let c = 0; c < 2; c++) for (let i = 0; i < len; i++) mix[c][i] += ch[c][i]; });
    let peak = 0;
    for (let c = 0; c < 2; c++) for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(mix[c][i]));
    if (peak > 0.99) { // overlapping hits: scale everything together so stems still sum to the mix
      const g = 0.99 / peak;
      [mix, ...outs].forEach(ch => ch.forEach(d => { for (let i = 0; i < len; i++) d[i] *= g; }));
    }
    const toBuf = ch => {
      const b = new AudioBuffer({ length: len, numberOfChannels: 2, sampleRate: sr });
      b.copyToChannel(ch[0], 0); b.copyToChannel(ch[1], 1);
      return b;
    };
    const audible = ch => ch[0].some(v => v !== 0) || ch[1].some(v => v !== 0);
    const n = (takes().reduce((m, t) => Math.max(m, t.n), 0)) + 1;
    return {
      id: `${Date.now()}-${n}`, n, name: `Take ${n}`, bars, bpm: res.spec.bpm, hits: events.length, quantize: q,
      mix: toBuf(mix),
      stems: res.stems.map((x, k) => ({ label: x.label, instName: x.instName, ch: outs[k] }))
        .filter(x => audible(x.ch)).map(x => ({ label: x.label, instName: x.instName, buffer: toBuf(x.ch) })),
    };
  }

  /* ---------- takes list ---------- */
  const ICON_PLAY = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M7 4.5v15l13-7.5z" fill="currentColor"/></svg>';
  const ICON_STOP = '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor"/></svg>';
  const ICON_DL = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M12 4v11m0 0l-4-4m4 4l4-4M5 20h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ICON_DEL = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const QLABEL = { 0: 'free timing', 0.25: '1/16 grid', 0.5: '1/8 grid', 1: '1/4 grid' };
  const base = take => `${st.result.spec.name} - ${take.name} ${take.bpm}bpm`;

  function playTake(take) {
    const same = takePlay && takePlay.id === take.id;
    stopTake();
    if (!same) {
      const ctx = AppAudio.ensure();
      const src = ctx.createBufferSource();
      src.buffer = take.mix; src.loop = true;
      src.connect(AppAudio.master); src.start(ctx.currentTime + 0.03);
      takePlay = { id: take.id, src };
    }
    renderTakes();
  }
  function stopTake() {
    if (takePlay) { try { takePlay.src.stop(); } catch (_) {} takePlay = null; }
  }
  function takeFiles(take, folder) {
    const b = base(take), dir = folder ? `${folder}/` : '';
    const enc = buf => Core.encodeWav([buf.getChannelData(0), buf.getChannelData(1)], buf.sampleRate);
    return [{ name: `${dir}${b} - Full.wav`, data: enc(take.mix) },
      ...take.stems.map((x, i) => ({ name: `${dir}${b} - ${String(i + 1).padStart(2, '0')} ${x.label} (${x.instName}).wav`, data: enc(x.buffer) }))];
  }

  function renderTakes() {
    const list = takes();
    $('takesWrap').hidden = !list.length;
    const wrap = $('takes');
    wrap.innerHTML = '';
    list.forEach(take => {
      const playing = takePlay && takePlay.id === take.id;
      const row = document.createElement('div');
      row.className = 'take' + (playing ? ' playing' : '');
      row.innerHTML = `
        <button class="btn icon" type="button" aria-label="${playing ? 'Stop' : 'Play'} ${take.name}">${playing ? ICON_STOP : ICON_PLAY}</button>
        <div><div class="nm"></div><div class="meta"></div></div>
        <canvas></canvas>
        <div class="acts">
          <button class="btn small" type="button" data-a="wav" title="Download the take as one WAV">${ICON_DL} WAV</button>
          <button class="btn small" type="button" data-a="stems" title="Download the take and each of its stems (ZIP)">${ICON_DL} Stems</button>
          <button class="btn small icon ghost" type="button" data-a="del" aria-label="Delete ${take.name}" title="Delete take">${ICON_DEL}</button>
        </div>`;
      row.querySelector('.nm').textContent = take.name;
      row.querySelector('.meta').textContent = `${take.bars} bar${take.bars > 1 ? 's' : ''} · ${take.bpm} BPM · ${take.hits} hits · ${QLABEL[take.quantize]} · ${take.stems.length} stem${take.stems.length === 1 ? '' : 's'}`;
      row.querySelector('.btn.icon').addEventListener('click', () => playTake(take));
      row.querySelector('[data-a="wav"]').addEventListener('click', () => Core.download(Render.wav(take.mix), `${base(take)}.wav`));
      row.querySelector('[data-a="stems"]').addEventListener('click', () => Core.download(Core.zip(takeFiles(take, base(take))), `${base(take)} - Stems.zip`));
      row.querySelector('[data-a="del"]').addEventListener('click', () => {
        if (takePlay && takePlay.id === take.id) stopTake();
        const arr = takes();
        arr.splice(arr.indexOf(take), 1);
        renderTakes();
      });
      wrap.appendChild(row);
      requestAnimationFrame(() => drawWave(row.querySelector('canvas'), take.mix, 0, take.mix.length, { color: playing ? '#8dffdc' : '#2fae8c' }));
    });
  }
  function downloadAllTakes() {
    const list = takes();
    if (!list.length) return;
    const files = list.slice().reverse().flatMap(t => takeFiles(t, base(t)));
    Core.download(Core.zip(files), `${st.result.spec.name} - Recordings.zip`);
  }

  $('recBtn').addEventListener('click', () => toggleRecording());
  $('metroBtn').addEventListener('click', () => setMetro(!metro.on));
  let previewAt = 0;
  $('metroVol').addEventListener('input', e => {
    setMetroVol(+e.target.value);
    // when the metronome is off, play a sample click so you can hear the new level
    const ctx = AppAudio.ensure();
    if (!metro.timer && ctx.currentTime - previewAt > 0.18) { previewAt = ctx.currentTime; click(ctx, ctx.currentTime + 0.01, true); }
  });
  setMetroVol(metroVol);
  $('takesZip').addEventListener('click', downloadAllTakes);

  /* ---------- events ---------- */
  const held = new Set();
  document.addEventListener('keydown', e => {
    if (!st.active || e.metaKey || e.ctrlKey || e.altKey) return;
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName) && document.activeElement.type !== 'range' && document.activeElement.type !== 'checkbox') return;
    const p = CODES.indexOf(e.code);
    if (p >= 0) {
      e.preventDefault();
      if (e.repeat || held.has(p)) return;
      held.add(p);
      trigger(p);
    } else if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) toggleRecording(); }
    else if (e.code === 'KeyM') { e.preventDefault(); if (!e.repeat) setMetro(!metro.on); }
    else if (e.code === 'ArrowLeft' || e.code === 'BracketLeft') { e.preventDefault(); setBank(st.bank - 1); }
    else if (e.code === 'ArrowRight' || e.code === 'BracketRight') { e.preventDefault(); setBank(st.bank + 1); }
  });
  document.addEventListener('keyup', e => {
    const p = CODES.indexOf(e.code);
    if (p >= 0 && held.has(p)) { held.delete(p); if (st.active) release(p); }
  });
  window.addEventListener('blur', () => { held.forEach(p => release(p)); held.clear(); });

  $('sliceSource').addEventListener('change', e => { st.source = e.target.value; refresh(); });
  $('playMode').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    st.mode = b.dataset.v;
    [...$('playMode').children].forEach(x => x.setAttribute('aria-checked', String(x === b)));
  });
  $('choke').addEventListener('change', e => { st.choke = e.target.checked; });
  $('bankPrev').addEventListener('click', () => setBank(st.bank - 1));
  $('bankNext').addEventListener('click', () => setBank(st.bank + 1));
  $('sWaveWrap').addEventListener('pointerdown', e => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const idx = slices.findIndex(s => x * buffer().length < s.end);
    if (idx >= 0) {
      if (st.choke) stopAll();
      playSlice(idx, null);
      const p = idx - st.bank * 16;
      if (p >= 0 && p < 16) { padEls[p].classList.add('hit'); setTimeout(() => padEls[p]?.classList.remove('hit'), 140); }
    }
  });
  window.addEventListener('resize', () => {
    if (!st.active) return;
    drawSlicer();
    const b = buffer();
    padEls.forEach((el, p) => { const s = slices[st.bank * 16 + p]; if (s) drawWave(el.querySelector('canvas'), b, s.start, s.end, { color: '#5fe8bf' }); });
  });

  return {
    DIVS,
    sliceCount,
    drawWave,
    open(result, beats) {
      st.result = result; st.beats = beats; st.source = 'mix'; st.bank = 0; st.active = true;
      $('recBpm').textContent = `${result.spec.bpm} BPM`;
      $('recStatus').textContent = '';
      recUI();
      requestAnimationFrame(() => { refresh(); renderTakes(); });
    },
    close() {
      if (rec.state !== 'idle') stopRecording();
      st.active = false; stopAll(); stopTake();
      setMetro(false); stopClock();
    },
  };
})();
