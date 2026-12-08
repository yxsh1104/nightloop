// Animated wallpapers behind the UI, one mood per artist.
// Scenes are abstract and deliberately calm: dark palettes, slow motion, soft
// focus (rendered below screen resolution) and a vignette, so the interface
// always stays readable. Switching artists crossfades between scenes.
// Motion swells gently with the music when a loop is playing (AppAudio.analyser).
//
//   Backdrop.set('home' | artistId)
const Backdrop = (() => {
  const canvas = document.createElement('canvas');
  canvas.id = 'bg';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.prepend(canvas);
  const main = canvas.getContext('2d');
  const off = document.createElement('canvas');
  const offG = off.getContext('2d');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const TAU = Math.PI * 2;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const frac = x => x - Math.floor(x);
  let W = 0, H = 0, level = 0;

  /* ---------- drawing helpers ---------- */
  function vgrad(g, stops, y0 = 0, y1 = H) {
    const gr = g.createLinearGradient(0, y0, 0, y1);
    stops.forEach((c, i) => gr.addColorStop(i / (stops.length - 1), c));
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
  }
  function glow(g, x, y, r, rgb, a) {
    if (r <= 0 || a <= 0) return;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(${rgb},${a})`);
    gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // soft luminous line: several strokes from wide/faint to thin/brighter
  function softPath(g, pts, rgb, a, width) {
    g.lineCap = 'round'; g.lineJoin = 'round';
    [[1, 0.25], [0.55, 0.45], [0.2, 1]].forEach(([w, k]) => {
      g.strokeStyle = `rgba(${rgb},${a * k})`;
      g.lineWidth = Math.max(1, width * w);
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.stroke();
    });
  }
  function vignette(g) {
    const v = g.createRadialGradient(W / 2, H * 0.45, Math.min(W, H) * 0.25, W / 2, H * 0.5, Math.max(W, H) * 0.8);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,0.6)');
    g.fillStyle = v; g.fillRect(0, 0, W, H);
  }

  /* ---------- scenes ----------
     Each scene: init() → state, draw(g, s, t, lvl). Coordinates are CSS pixels. */
  const SCENES = {};

  // Home: quiet night sky with stars and a faint aurora.
  SCENES.home = {
    init: () => ({
      stars: Array.from({ length: Math.round((W * H) / 5000) }, () => ({ x: rnd(0, W), y: rnd(0, H * 0.85), r: Math.random() < 0.08 ? rnd(0.9, 1.6) : rnd(0.3, 0.9), p: rnd(0, TAU), s: rnd(0.4, 1.6) })),
      shoot: null,
    }),
    draw(g, s, t, lvl) {
      vgrad(g, ['#020309', '#060818', '#0b0f22']);
      for (const st of s.stars) {
        g.globalAlpha = (0.35 + 0.5 * (0.5 + 0.5 * Math.sin(t * st.s + st.p))) * (1 - st.y / H);
        g.fillStyle = '#dfe6ff';
        g.beginPath(); g.arc(st.x, st.y, st.r, 0, TAU); g.fill();
      }
      g.globalAlpha = 1;
      [[0.3, '80,220,170', 0], [0.36, '90,140,255', 2], [0.42, '160,90,230', 4]].forEach(([yy, rgb, ph]) => {
        const pts = [];
        for (let x = -20; x <= W + 20; x += 20) pts.push([x, H * yy + Math.sin(x * 0.004 + t * 0.12 + ph) * H * 0.06 + Math.sin(x * 0.011 - t * 0.07) * H * 0.02]);
        softPath(g, pts, rgb, 0.05 + lvl * 0.04, H * 0.12);
      });
      if (!s.shoot && Math.random() < 0.002) s.shoot = { x: rnd(0, W * 0.6), y: rnd(0, H * 0.3), vx: rnd(6, 10), vy: rnd(2, 4), life: 1 };
      if (s.shoot) {
        const k = s.shoot;
        softPath(g, [[k.x, k.y], [k.x - k.vx * 10, k.y - k.vy * 10]], '230,236,255', 0.5 * k.life, 3);
        k.x += k.vx; k.y += k.vy; k.life -= 0.025;
        if (k.life <= 0) s.shoot = null;
      }
    },
  };

  // Underwater R&B: underwater at night — sweeping light shafts, caustics, rising bubbles.
  SCENES.underwater = {
    init: () => ({
      bubbles: Array.from({ length: 34 }, () => ({ x: rnd(0, W), y: rnd(0, H), r: rnd(1.5, 5), v: rnd(12, 30), p: rnd(0, TAU) })),
      snow: Array.from({ length: 90 }, () => ({ x: rnd(0, W), y: rnd(0, H), v: rnd(3, 9), r: rnd(0.4, 1.2) })),
    }),
    draw(g, s, t, lvl) {
      vgrad(g, ['#062330', '#03131c', '#010509']);
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 6; i++) {
        const x = W * (0.1 + i * 0.17) + Math.sin(t * 0.15 + i * 1.7) * W * 0.05;
        const w = W * (0.04 + 0.03 * Math.sin(i * 2.3 + t * 0.2) ** 2);
        const gr = g.createLinearGradient(0, 0, 0, H * 0.9);
        gr.addColorStop(0, `rgba(90,200,230,${0.07 + lvl * 0.04})`);
        gr.addColorStop(1, 'rgba(90,200,230,0)');
        g.fillStyle = gr;
        g.beginPath(); g.moveTo(x - w * 0.3, 0); g.lineTo(x + w * 0.3, 0); g.lineTo(x + w * 1.6 + W * 0.05, H * 0.9); g.lineTo(x - w * 0.4 + W * 0.05, H * 0.9); g.fill();
      }
      for (let k = 0; k < 7; k++) {
        const pts = [];
        for (let x = -20; x <= W + 20; x += 24) pts.push([x, H * (0.03 + k * 0.035) + Math.sin(x * 0.02 + t * (0.6 + k * 0.1) + k) * 6 + Math.sin(x * 0.007 - t * 0.4) * 9]);
        softPath(g, pts, '120,220,240', 0.05, 5);
      }
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = 'rgba(170,220,235,0.25)';
      for (const p of s.snow) {
        p.y += p.v / 30; if (p.y > H) { p.y = -2; p.x = rnd(0, W); }
        g.beginPath(); g.arc(p.x + Math.sin(t * 0.3 + p.x) * 4, p.y, p.r, 0, TAU); g.fill();
      }
      g.strokeStyle = 'rgba(170,230,245,0.22)'; g.lineWidth = 1;
      for (const b of s.bubbles) {
        b.y -= (b.v * (1 + lvl)) / 30; if (b.y < -10) { b.y = H + 10; b.x = rnd(0, W); }
        g.beginPath(); g.arc(b.x + Math.sin(t * 1.5 + b.p) * 5, b.y, b.r, 0, TAU); g.stroke();
      }
    },
  };

  // Psychedelic trap: slow psychedelic tunnel of warped rings in burnt orange and violet.
  SCENES.psychtrap = {
    init: () => ({}),
    draw(g, s, t, lvl) {
      vgrad(g, ['#0c0508', '#120712', '#05030a']);
      const cx = W / 2 + Math.sin(t * 0.13) * W * 0.06, cy = H * 0.45 + Math.cos(t * 0.11) * H * 0.05;
      glow(g, cx, cy, Math.min(W, H) * 0.35, '255,120,40', 0.08 + lvl * 0.06);
      g.globalCompositeOperation = 'lighter';
      const N = 22;
      for (let i = 0; i < N; i++) {
        const p = frac(i / N + t * 0.035);
        const r = (Math.min(W, H) * 0.035) / (1.04 - p);
        const a = Math.sin(p * Math.PI) * 0.16 * (1 + lvl * 0.8);
        const hue = (20 + 280 * frac(i / N * 0.5 + t * 0.01)) % 360;
        g.strokeStyle = `hsla(${hue},75%,55%,${a})`;
        g.lineWidth = 1 + p * 6;
        g.beginPath();
        for (let k = 0; k <= 48; k++) {
          const ang = (k / 48) * TAU;
          const wob = 1 + 0.08 * Math.sin(ang * 3 + t * 0.6 + i) + 0.05 * Math.sin(ang * 5 - t * 0.4);
          const x = cx + Math.cos(ang) * r * wob * 1.35, y = cy + Math.sin(ang) * r * wob;
          k ? g.lineTo(x, y) : g.moveTo(x, y);
        }
        g.stroke();
      }
      g.globalCompositeOperation = 'source-over';
    },
  };

  // Noir synth R&B: 80s noir — neon sun on the horizon, skyline, receding grid.
  SCENES.noir = {
    init: () => {
      const b = [];
      for (let x = 0; x < W;) { const w = rnd(18, 60); b.push({ x, w, h: rnd(0.05, 0.22) * H, lights: Array.from({ length: Math.floor(rnd(0, 6)) }, () => [rnd(0.15, 0.85), rnd(0.1, 0.9), rnd(0, TAU)]) }); x += w + rnd(0, 6); }
      return { b };
    },
    draw(g, s, t, lvl) {
      const hy = H * 0.62;
      vgrad(g, ['#05020a', '#14051a', '#2a0716'], 0, hy);
      const r = Math.min(W, H) * 0.2, sx = W / 2, sy = hy - r * 0.15;
      glow(g, sx, sy, r * 2.6, '255,40,80', 0.12 + lvl * 0.06);
      g.save();
      g.beginPath(); g.arc(sx, sy, r, 0, TAU); g.clip();
      const sg = g.createLinearGradient(0, sy - r, 0, sy + r);
      sg.addColorStop(0, 'rgba(255,150,70,0.5)'); sg.addColorStop(1, 'rgba(230,20,90,0.45)');
      g.fillStyle = sg;
      for (let y = sy - r; y < sy + r;) {
        const k = (y - (sy - r)) / (2 * r), gap = k < 0.45 ? 0 : 2 + (k - 0.45) * 14;
        const h = 9 - k * 4;
        g.fillRect(sx - r, y, r * 2, h);
        y += h + gap;
      }
      g.restore();
      for (const b of s.b) {
        g.fillStyle = '#07030b';
        g.fillRect(b.x, hy - b.h, b.w, b.h);
        for (const [lx, ly, ph] of b.lights) {
          g.fillStyle = `rgba(255,${120 + 60 * Math.sin(ph)},150,${0.25 + 0.15 * Math.sin(t * 0.5 + ph)})`;
          g.fillRect(b.x + lx * b.w, hy - b.h + ly * b.h, 2, 2);
        }
      }
      g.fillStyle = '#04020a'; g.fillRect(0, hy, W, H - hy);
      g.strokeStyle = 'rgba(255,40,110,0.22)'; g.lineWidth = 1;
      for (let i = -14; i <= 14; i++) { g.beginPath(); g.moveTo(W / 2 + i * 12, hy); g.lineTo(W / 2 + i * W * 0.14, H); g.stroke(); }
      for (let k = 0; k < 14; k++) {
        const u = frac(k / 14 + t * 0.05), y = hy + (H - hy) * u * u * u;
        g.strokeStyle = `rgba(255,40,110,${0.28 * u})`;
        g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke();
      }
      glow(g, W / 2, hy, W * 0.5, '255,40,110', 0.08);
    },
  };

  // Melodic drill: drifting gold and ice bokeh that pulses with the beat, with tiny glints.
  SCENES.drill = {
    // tower-block windows flickering through drifting fog and a fine drizzle
    init: () => {
      const blocks = [];
      let x = rnd(-40, 20);
      while (x < W) {
        const w = rnd(90, 170), h = rnd(H * 0.35, H * 0.75);
        const cols = Math.max(3, Math.floor(w / 18)), rows = Math.floor(h / 22);
        const win = [];
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (Math.random() < 0.28)
          win.push({ c, r, on: Math.random() < 0.7, warm: Math.random() < 0.7, p: rnd(0, TAU), s: rnd(0.02, 0.08) });
        blocks.push({ x, w, h, cols, rows, win, z: rnd(0.45, 1) });
        x += w + rnd(20, 70);
      }
      return {
        blocks,
        fog: Array.from({ length: 6 }, (_, i) => ({ y: H * (0.45 + i * 0.09), x: rnd(0, W), v: rnd(4, 10), a: rnd(0.04, 0.08) })),
        drops: Array.from({ length: 90 }, () => ({ x: rnd(0, W), y: rnd(0, H), l: rnd(6, 14), v: rnd(140, 220) })),
      };
    },
    draw(g, s, t, lvl) {
      vgrad(g, ['#04050a', '#080a12', '#0b0d16']);
      for (const b of s.blocks) {
        const top = H - b.h;
        g.fillStyle = `rgba(14,16,26,${0.55 + 0.35 * b.z})`;
        g.fillRect(b.x, top, b.w, b.h);
        const cw = b.w / b.cols;
        for (const w of b.win) {
          if (Math.sin(t * w.s + w.p) > 0.985) w.on = !w.on; // someone flicks a light
          if (!w.on) continue;
          const a = (0.25 + 0.2 * b.z) * (0.85 + 0.15 * Math.sin(t * 0.7 + w.p)) * (1 + lvl * 0.3);
          g.fillStyle = w.warm ? `rgba(255,190,120,${a})` : `rgba(150,190,255,${a * 0.8})`;
          g.fillRect(b.x + w.c * cw + cw * 0.25, top + 10 + w.r * 22, cw * 0.5, 9);
        }
      }
      for (const f of s.fog) {
        f.x = (f.x + f.v / 30) % (W + 600);
        const gr = g.createLinearGradient(0, f.y - 80, 0, f.y + 80);
        gr.addColorStop(0, 'rgba(120,130,160,0)'); gr.addColorStop(0.5, `rgba(120,130,160,${f.a})`); gr.addColorStop(1, 'rgba(120,130,160,0)');
        g.fillStyle = gr; g.fillRect(0, f.y - 80, W, 160);
      }
      g.strokeStyle = 'rgba(170,185,220,0.16)'; g.lineWidth = 1;
      g.beginPath();
      for (const d of s.drops) {
        d.y += d.v / 60; d.x -= d.v / 600;
        if (d.y > H) { d.y = -d.l; d.x = rnd(0, W + 40); }
        g.moveTo(d.x, d.y); g.lineTo(d.x - d.l * 0.1, d.y + d.l);
      }
      g.stroke();
    },
  };

  // Pain trap: rain at night, city lights blurred behind it.
  SCENES.paintrap = {
    init: () => ({
      lights: Array.from({ length: 28 }, () => ({ x: rnd(0, W), y: rnd(H * 0.35, H), r: rnd(20, 70), c: Math.random() < 0.6 ? '255,170,90' : '120,170,255', a: rnd(0.05, 0.13), p: rnd(0, TAU) })),
      drops: Array.from({ length: 150 }, () => ({ x: rnd(0, W), y: rnd(0, H), l: rnd(10, 26), v: rnd(220, 380) })),
    }),
    draw(g, s, t, lvl) {
      vgrad(g, ['#05080d', '#0a1019', '#0d1420']);
      g.globalCompositeOperation = 'lighter';
      for (const l of s.lights) glow(g, l.x + Math.sin(t * 0.05 + l.p) * 10, l.y, l.r, l.c, l.a * (0.85 + 0.15 * Math.sin(t * 0.7 + l.p)));
      g.globalCompositeOperation = 'source-over';
      g.strokeStyle = `rgba(180,200,230,${0.11 + lvl * 0.05})`; g.lineWidth = 1;
      g.beginPath();
      for (const d of s.drops) {
        d.y += d.v / 30; d.x -= d.v / 30 * 0.12;
        if (d.y > H + 30) { d.y = -30; d.x = rnd(0, W * 1.1); }
        g.moveTo(d.x, d.y); g.lineTo(d.x + d.l * 0.12, d.y - d.l);
      }
      g.stroke();
    },
  };

  // Jazz rap: smoky jazz room — an amber spotlight cutting through slow smoke.
  SCENES.jazzrap = {
    init: () => ({
      smoke: Array.from({ length: 20 }, () => ({ x: rnd(0, W), y: rnd(H * 0.2, H), r: rnd(120, 260), v: rnd(3, 9), p: rnd(0, TAU) })),
      motes: Array.from({ length: 60 }, () => ({ x: rnd(0, 1), y: rnd(0, H), v: rnd(2, 6), p: rnd(0, TAU) })),
    }),
    draw(g, s, t, lvl) {
      vgrad(g, ['#0b0907', '#0d0a08', '#060504']);
      const lx = W * 0.68 + Math.sin(t * 0.05) * W * 0.03;
      const cone = g.createLinearGradient(0, 0, 0, H);
      cone.addColorStop(0, `rgba(255,190,110,${0.12 + lvl * 0.05})`); cone.addColorStop(1, 'rgba(255,190,110,0.01)');
      g.fillStyle = cone;
      g.beginPath(); g.moveTo(lx - 20, 0); g.lineTo(lx + 20, 0); g.lineTo(lx + W * 0.2, H); g.lineTo(lx - W * 0.2, H); g.fill();
      glow(g, lx, 0, W * 0.15, '255,200,120', 0.18);
      for (const m of s.smoke) {
        m.x += m.v / 30; if (m.x - m.r > W) m.x = -m.r;
        const near = Math.max(0, 1 - Math.abs(m.x - lx) / (W * 0.35));
        glow(g, m.x, m.y + Math.sin(t * 0.1 + m.p) * 30, m.r, near > 0.3 ? '200,160,120' : '120,110,105', 0.035 + near * 0.04);
      }
      g.fillStyle = 'rgba(255,215,160,0.35)';
      for (const m of s.motes) {
        m.y -= m.v / 30; if (m.y < 0) { m.y = H; m.x = rnd(0, 1); }
        const x = lx + (m.x - 0.5) * (40 + (m.y / H) * W * 0.36) + Math.sin(t * 0.4 + m.p) * 6;
        g.fillRect(x, m.y, 1.4, 1.4);
      }
    },
  };

  // Guitar R&B: slow lava-lamp blobs in deep red and magenta.
  SCENES.guitarrnb = {
    init: () => ({ blobs: Array.from({ length: 7 }, (_, i) => ({ fx: rnd(0.05, 0.12), fy: rnd(0.04, 0.1), p: rnd(0, TAU), r: rnd(0.18, 0.32), c: ['200,20,70', '170,30,140', '230,60,60', '120,20,120'][i % 4] })) }),
    draw(g, s, t, lvl) {
      vgrad(g, ['#0d0308', '#09020a', '#050106']);
      g.globalCompositeOperation = 'lighter';
      const m = Math.min(W, H);
      for (const b of s.blobs) {
        const x = W * (0.5 + 0.42 * Math.sin(t * b.fx + b.p)), y = H * (0.5 + 0.42 * Math.sin(t * b.fy + b.p * 1.7));
        glow(g, x, y, m * b.r * (1 + lvl * 0.2), b.c, 0.27);
      }
      g.globalCompositeOperation = 'source-over';
    },
  };

  // Soulful boom bap: dusty room — warm window light, floating dust, a little film grain.
  SCENES.boombap = {
    init: () => ({ dust: Array.from({ length: 140 }, () => ({ x: rnd(0, W), y: rnd(0, H), vx: rnd(-3, 3), vy: rnd(-2, 2), r: rnd(0.5, 1.6) })) }),
    draw(g, s, t, lvl) {
      vgrad(g, ['#120d08', '#0e0a07', '#070504']);
      const ax = W * 0.08, ay = -H * 0.05, bx = W * 0.75, by = H * 1.05, w = Math.min(W, H) * 0.22;
      const beam = g.createLinearGradient(ax, ay, bx, by);
      beam.addColorStop(0, `rgba(255,200,130,${0.13 + lvl * 0.04})`); beam.addColorStop(1, 'rgba(255,200,130,0.02)');
      g.fillStyle = beam;
      g.beginPath(); g.moveTo(ax - w * 0.4, ay); g.lineTo(ax + w * 0.4, ay); g.lineTo(bx + w, by); g.lineTo(bx - w, by); g.fill();
      const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
      for (const d of s.dust) {
        d.x += (d.vx + Math.sin(t * 0.3 + d.y * 0.01) * 2) / 30; d.y += (d.vy + 1) / 30;
        if (d.x < 0) d.x += W; if (d.x > W) d.x -= W; if (d.y > H) d.y = 0; if (d.y < 0) d.y = H;
        const dist = Math.abs((d.x - ax) * dy - (d.y - ay) * dx) / len;
        const lit = Math.max(0, 1 - dist / (w * 0.9));
        g.fillStyle = `rgba(255,220,170,${0.06 + lit * 0.45})`;
        g.fillRect(d.x, d.y, d.r, d.r);
      }
      g.fillStyle = 'rgba(255,235,200,0.04)';
      for (let i = 0; i < 220; i++) g.fillRect(rnd(0, W), rnd(0, H), 1, 1);
      if (Math.random() < 0.03) { g.fillStyle = 'rgba(255,230,190,0.05)'; g.fillRect(rnd(0, W), 0, 1, H); }
    },
  };

  // Chipmunk soul: dark fantasy — embers rising past a faint gothic window, ash falling.
  SCENES.chipsoul = {
    init: () => ({
      embers: Array.from({ length: 80 }, () => ({ x: rnd(0, W), y: rnd(0, H), v: rnd(10, 30), r: rnd(0.8, 2), p: rnd(0, TAU) })),
      ash: Array.from({ length: 40 }, () => ({ x: rnd(0, W), y: rnd(0, H), v: rnd(4, 10), r: rnd(0.8, 1.8), p: rnd(0, TAU) })),
    }),
    draw(g, s, t, lvl) {
      vgrad(g, ['#060203', '#0e0405', '#1a0506']);
      glow(g, W / 2, H * 1.05, W * 0.6, '200,40,20', 0.18 + lvl * 0.08);
      const ww = Math.min(W * 0.28, H * 0.32), wx = W / 2, wb = H * 0.78, wt = wb - ww * 1.9;
      const arch = () => { g.beginPath(); g.moveTo(wx - ww / 2, wb); g.lineTo(wx - ww / 2, wt + ww * 0.55); g.quadraticCurveTo(wx - ww / 2, wt, wx, wt - ww * 0.15); g.quadraticCurveTo(wx + ww / 2, wt, wx + ww / 2, wt + ww * 0.55); g.lineTo(wx + ww / 2, wb); g.closePath(); };
      arch(); g.fillStyle = `rgba(150,30,30,${0.05 + 0.02 * Math.sin(t * 0.3)})`; g.fill();
      g.strokeStyle = 'rgba(220,70,50,0.10)'; g.lineWidth = 2; arch(); g.stroke();
      g.beginPath(); g.moveTo(wx, wt - ww * 0.15); g.lineTo(wx, wb); g.moveTo(wx - ww / 2, wt + ww * 0.9); g.lineTo(wx + ww / 2, wt + ww * 0.9); g.stroke();
      g.globalCompositeOperation = 'lighter';
      for (const e of s.embers) {
        e.y -= (e.v * (1 + lvl * 0.6)) / 30; if (e.y < -5) { e.y = H + 5; e.x = rnd(0, W); }
        const a = (0.3 + 0.3 * Math.sin(t * 3 + e.p)) * Math.min(1, e.y / (H * 0.4));
        glow(g, e.x + Math.sin(t * 0.8 + e.p) * 12, e.y, e.r * 4, '255,120,40', a * 0.6);
      }
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = 'rgba(170,160,160,0.18)';
      for (const a of s.ash) {
        a.y += a.v / 30; if (a.y > H) { a.y = -4; a.x = rnd(0, W); }
        g.fillRect(a.x + Math.sin(t * 0.5 + a.p) * 15, a.y, a.r, a.r);
      }
    },
  };

  // Wavy R&B: flowing silk ribbons in teal and violet.
  SCENES.wavyrnb = {
    init: () => ({ ribbons: Array.from({ length: 6 }, (_, i) => ({ y: 0.2 + i * 0.13, f: rnd(0.002, 0.004), s: rnd(0.1, 0.25), p: rnd(0, TAU), hue: 175 + i * 22 })) }),
    draw(g, s, t, lvl) {
      vgrad(g, ['#04070f', '#070612', '#030208']);
      g.globalCompositeOperation = 'lighter';
      g.lineWidth = 1;
      for (const r of s.ribbons) {
        for (let k = 0; k < 14; k++) {
          g.strokeStyle = `hsla(${r.hue + k * 2},75%,62%,${0.085 + lvl * 0.04})`;
          g.beginPath();
          for (let x = -20; x <= W + 20; x += 16) {
            const y = H * r.y + Math.sin(x * r.f + t * r.s + r.p + k * 0.06) * H * 0.08 + Math.sin(x * r.f * 2.3 - t * r.s * 0.7 + k * 0.12) * H * 0.03 + k * 2.2;
            x === -20 ? g.moveTo(x, y) : g.lineTo(x, y);
          }
          g.stroke();
        }
      }
      g.globalCompositeOperation = 'source-over';
    },
  };

  /* ---------- engine ---------- */
  let cur = { id: 'home', s: null }, prev = null, fadeStart = 0;
  const FADE = 1.4;

  function resize() {
    // soft focus: render below screen resolution and let CSS scale it up
    const scale = Math.min(1, window.devicePixelRatio || 1) * 0.75;
    W = window.innerWidth; H = window.innerHeight;
    [[canvas, main], [off, offG]].forEach(([c, g]) => {
      c.width = Math.round(W * scale); c.height = Math.round(H * scale);
      g.setTransform(scale, 0, 0, scale, 0, 0);
    });
    cur.s = SCENES[cur.id].init();
    if (prev) prev.s = SCENES[prev.id].init();
  }

  let buf = null;
  function readLevel() {
    const an = window.AppAudio && AppAudio.analyser;
    if (!an) return 0;
    if (!buf || buf.length !== an.fftSize) buf = new Float32Array(an.fftSize);
    an.getFloatTimeDomainData(buf);
    let s = 0;
    for (let i = 0; i < buf.length; i += 4) s += buf[i] * buf[i];
    return Math.min(1, Math.sqrt(s / (buf.length / 4)) * 4);
  }

  function render(t) {
    const k = prev ? Math.min(1, (t - fadeStart) / FADE) : 1;
    if (prev && k < 1) {
      SCENES[prev.id].draw(main, prev.s, t, level);
      SCENES[cur.id].draw(offG, cur.s, t, level);
      main.save(); main.setTransform(1, 0, 0, 1, 0, 0);
      main.globalAlpha = k * k * (3 - 2 * k);
      main.drawImage(off, 0, 0);
      main.restore();
    } else {
      prev = null;
      SCENES[cur.id].draw(main, cur.s, t, level);
    }
    main.globalAlpha = 1;
    vignette(main);
  }

  let last = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    if (document.hidden || now - last < 33) return; // ~30 fps is plenty for ambience
    last = now;
    level += (readLevel() - level) * 0.08;
    render(now / 1000);
  }

  function set(id) {
    if (!SCENES[id]) id = 'home';
    if (id === cur.id) return;
    prev = reduceMotion ? null : cur;
    cur = { id, s: SCENES[id].init() };
    fadeStart = performance.now() / 1000;
    canvas.dataset.scene = id;
    if (reduceMotion) render(0);
  }

  resize();
  canvas.dataset.scene = 'home';
  window.addEventListener('resize', () => { resize(); if (reduceMotion) render(0); });
  if (reduceMotion) render(0); else requestAnimationFrame(frame);

  return { set, scenes: Object.keys(SCENES) };
})();
