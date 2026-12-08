// Circular artist picker (weapon-wheel style). Ten ring segments around a hub
// that shows the highlighted artist. Highlight follows the pointer's direction
// from the centre (anywhere over the wheel), hover, focus or arrow keys.
// The highlighted segment's boundary glows in the artist's colour.
const ArtistWheel = (() => {
  const NS = 'http://www.w3.org/2000/svg';
  const R_OUT = 296, R_IN = 168, GAP = 5, R_TEXT = 232;
  const el = (tag, attrs = {}, parent) => {
    const n = document.createElementNS(NS, tag);
    Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, v));
    if (parent) parent.appendChild(n);
    return n;
  };
  const pt = (r, deg) => [r * Math.cos((deg * Math.PI) / 180), r * Math.sin((deg * Math.PI) / 180)];

  // annular sector with a constant-width gap between neighbours
  function sector(a0, a1, ri, ro) {
    const go = (GAP / 2 / ro) * (180 / Math.PI), gi = (GAP / 2 / ri) * (180 / Math.PI);
    const [x0, y0] = pt(ro, a0 + go), [x1, y1] = pt(ro, a1 - go);
    const [x2, y2] = pt(ri, a1 - gi), [x3, y3] = pt(ri, a0 + gi);
    return `M${x0} ${y0} A${ro} ${ro} 0 0 1 ${x1} ${y1} L${x2} ${y2} A${ri} ${ri} 0 0 0 ${x3} ${y3}Z`;
  }

  function mount(root, artists, { hues, onPick, onPreview, onLeave, onHover }) {
    root.innerHTML = '';
    const n = artists.length, step = 360 / n;
    const svg = el('svg', { viewBox: '-320 -320 640 640', class: 'wheel-svg', role: 'group', 'aria-label': 'Genres' }, root);

    // chrome / glass / iridescent paints used by the theme
    const defs = el('defs', {}, svg);
    const grad = (tag, id, attrs, stops) => {
      const g = el(tag, { id, ...attrs }, defs);
      stops.forEach(([o, c, a = 1]) => el('stop', { offset: o, 'stop-color': c, 'stop-opacity': a }, g));
    };
    grad('linearGradient', 'wheelChrome', { gradientUnits: 'userSpaceOnUse', x1: 0, y1: -320, x2: 0, y2: 320 },
      [[0, '#ffffff'], [0.2, '#c9ced9'], [0.46, '#4d5260'], [0.5, '#15171d'], [0.56, '#7d8494'], [0.8, '#e8ecf4'], [1, '#ffffff']]);
    grad('linearGradient', 'wheelIrid', { gradientUnits: 'userSpaceOnUse', x1: -300, y1: -300, x2: 300, y2: 300 },
      [[0, '#ff7ad9'], [0.2, '#9b7bff'], [0.4, '#5fd8ff'], [0.6, '#6dffd2'], [0.8, '#f6ff9a'], [1, '#ff9a7a']]);
    grad('radialGradient', 'wheelGlass', { gradientUnits: 'userSpaceOnUse', cx: 0, cy: -140, r: 460 },
      [[0, '#3a3f4c', 0.55], [0.45, '#0d0f15', 0.7], [1, '#020306', 0.82]]);
    grad('radialGradient', 'wheelGlassOn', { gradientUnits: 'userSpaceOnUse', cx: 0, cy: 0, r: 300 },
      [[0.5, '#0b2a24', 0.6], [0.8, '#174a40', 0.55], [1, '#3f6f8a', 0.6]]);

    // decoration: outer tick ring + inner ring
    const deco = el('g', { class: 'wheel-deco', 'aria-hidden': 'true' }, svg);
    el('circle', { r: 309, class: 'ring' }, deco);
    for (let k = 0; k < 120; k++) {
      const a = k * 3 - 90, long = k % 6 === 0;
      const [x0, y0] = pt(309, a), [x1, y1] = pt(long ? 316 : 313, a);
      el('line', { x1: x0, y1: y0, x2: x1, y2: y1, class: long ? 'tick long' : 'tick' }, deco);
    }
    el('circle', { r: R_IN - 8, class: 'ring inner' }, deco);
    const marker = el('path', { class: 'wheel-marker', d: '' }, deco);

    const segs = artists.map((a, i) => {
      const mid = -90 + i * step, a0 = mid - step / 2, a1 = mid + step / 2;
      const g = el('g', {
        class: 'wseg', tabindex: '0', role: 'button', 'data-i': i,
        'aria-label': `${a.name}: ${a.vibe}`, style: `--h:${hues[i]};--d:${i * 40}ms`,
      }, svg);
      const d = sector(a0, a1, R_IN, R_OUT);
      el('path', { d, class: 'fill' }, g);
      el('path', { d, class: 'edge' }, g);
      // upright label at the segment centre
      const [tx, ty] = pt(R_TEXT, mid);
      const words = a.name.split(' ');
      const lines = words.length > 1 && a.name.length > 8 ? [words.slice(0, -1).join(' '), words[words.length - 1]] : [a.name];
      const txt = el('text', { x: tx, y: ty - (lines.length - 1) * 11 + 4, class: 'nm', 'text-anchor': 'middle' }, g);
      lines.forEach((l, k) => { const s = el('tspan', { x: tx, dy: k ? 22 : 0 }, txt); s.textContent = l; });
      const [nx, ny] = pt(R_OUT - 22, mid);
      const num = el('text', { x: nx, y: ny + 4, class: 'num', 'text-anchor': 'middle' }, g);
      num.textContent = String(i + 1).padStart(2, '0');
      return { g, a0, a1, mid };
    });

    // hub (HTML, so text wraps nicely)
    const hub = document.createElement('div');
    hub.className = 'wheel-hub';
    hub.innerHTML = '<div class="hub-idx"></div><div class="hub-nm"></div><div class="hub-vb"></div><div class="hub-tp"></div><div class="hub-hint"></div>';
    root.appendChild(hub);

    let active = -1, previewTimer = null;
    function setActive(i, { focus = false } = {}) {
      if (i === active) return;
      active = i;
      segs.forEach((s, k) => s.g.classList.toggle('on', k === i));
      root.classList.toggle('has-active', i >= 0);
      if (i >= 0) {
        const a = artists[i];
        root.style.setProperty('--h', hues[i]);
        hub.querySelector('.hub-idx').textContent = String(i + 1).padStart(2, '0') + ' / ' + String(n).padStart(2, '0');
        hub.querySelector('.hub-nm').textContent = a.name;
        hub.querySelector('.hub-vb').textContent = a.vibe;
        hub.querySelector('.hub-tp').textContent = a.tempos.map(t => `${t[0]}–${t[1]}`).join(' / ') + ' BPM';
        hub.querySelector('.hub-hint').textContent = 'Click or press Enter';
        marker.setAttribute('d', sector(segs[i].a0 + 1.5, segs[i].a1 - 1.5, 309, 318));
        if (focus) segs[i].g.focus({ preventScroll: true });
        onHover && onHover(a, i);
        clearTimeout(previewTimer);
        previewTimer = setTimeout(() => onPreview && onPreview(a), 280); // calm: only after a short dwell
      } else {
        hub.querySelector('.hub-idx').textContent = '';
        hub.querySelector('.hub-nm').textContent = 'Pick a vibe';
        hub.querySelector('.hub-vb').textContent = 'Point at a genre to hear its sound';
        hub.querySelector('.hub-tp').textContent = '';
        hub.querySelector('.hub-hint').textContent = 'Arrow keys to browse';
        marker.setAttribute('d', '');
        clearTimeout(previewTimer);
      }
    }
    active = -2; setActive(-1); // render the idle hub text

    // direction from the centre picks the segment (only within the wheel's ring area)
    const toLocal = e => {
      const r = svg.getBoundingClientRect();
      const k = 640 / r.width;
      return [(e.clientX - r.left) * k - 320, (e.clientY - r.top) * k - 320];
    };
    const indexAt = (x, y) => {
      const dist = Math.hypot(x, y);
      if (dist < 48 || dist > R_OUT + 30) return -1;
      const deg = (Math.atan2(y, x) * 180) / Math.PI + 90 + step / 2;
      return Math.floor((((deg % 360) + 360) % 360) / step) % n;
    };
    root.addEventListener('pointermove', e => { const [x, y] = toLocal(e); const i = indexAt(x, y); if (i >= 0) setActive(i); });
    root.addEventListener('pointerleave', () => { setActive(-1); onLeave && onLeave(); });
    root.addEventListener('click', e => {
      const [x, y] = toLocal(e);
      const i = indexAt(x, y);
      if (i >= 0) onPick(artists[i], i);
    });

    segs.forEach((s, i) => {
      s.g.addEventListener('focus', () => setActive(i));
      s.g.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(artists[i], i); }
      });
    });
    root.addEventListener('keydown', e => {
      const fwd = e.key === 'ArrowRight' || e.key === 'ArrowDown', back = e.key === 'ArrowLeft' || e.key === 'ArrowUp';
      if (!fwd && !back) return;
      e.preventDefault();
      const cur = active < 0 ? (fwd ? -1 : 0) : active;
      setActive((cur + (fwd ? 1 : -1) + n) % n, { focus: true });
    });
    root.addEventListener('focusout', e => { if (!root.contains(e.relatedTarget)) { setActive(-1); onLeave && onLeave(); } });

    return {
      replay() { root.classList.remove('intro'); void root.offsetWidth; root.classList.add('intro'); },
      reset() { setActive(-1); },
    };
  }

  return { mount };
})();
