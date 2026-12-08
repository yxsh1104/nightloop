// Brand: animated app icon (an original character: bearded guy with big
// over-ear headphones, slowly turning on a turntable), favicon, and the
// small UI sounds used by the artist wheel.
//
// The head is drawn as a 2.5D model on a canvas: features live at an angle
// around the head and are projected for the current turn, so it reads as a
// real rotation rather than a flipping card.
const Brand = (() => {
  const TAU = Math.PI * 2;
  const C = {
    bg0: '#1b0d14', bg1: '#050508', ring: '#e5484d',
    skin: '#8d5a3b', skinHi: '#a86e4a', skinLo: '#5e3924',
    hair: '#141010', hairHi: '#2a211e',
    hood: '#1c1d24', hoodHi: '#2b2d38',
    cup: '#18181d', cupFace: '#e5484d', band: '#24242b', bandHi: '#3a3a44',
    line: '#0a0708', lip: '#4a2a22',
  };

  // head model (64×64 design units)
  const CX = 32, CY = 29, RX = 12.2, RY = 15;
  const halfW = y => { const t = (y - CY) / RY; return t >= 1 || t <= -1 ? 0 : RX * Math.sqrt(1 - t * t); };
  const rad = d => (d * Math.PI) / 180;
  const lerp = (a, b, t) => a + (b - a) * t;
  // smooth piecewise curve over head angle (deg, -180..180) from control points
  const curve = pts => phi => {
    let p = ((phi + 180) % 360 + 360) % 360 - 180;
    const a = Math.abs(p);
    for (let i = 1; i < pts.length; i++) {
      if (a <= pts[i][0]) {
        const [a0, v0] = pts[i - 1], [a1, v1] = pts[i];
        const t = (a - a0) / (a1 - a0), s = t * t * (3 - 2 * t);
        return lerp(v0, v1, s);
      }
    }
    return pts[pts.length - 1][1];
  };
  // hairline height (y) by head angle: forehead → temples → nape
  const hairY = curve([[0, CY - RY * 0.5], [35, CY - RY * 0.47], [70, CY - RY * 0.3], [95, CY - RY * 0.12], [125, CY + RY * 0.42], [180, CY + RY * 0.78]]);
  // beard top line: under the mouth at front, cheeks, sideburns meet the hair
  const beardY = curve([[0, CY + RY * 0.36], [22, CY + RY * 0.3], [50, CY + RY * 0.06], [80, CY - RY * 0.08], [97, CY - RY * 0.14], [104, CY + RY * 2], [180, CY + RY * 2]]);

  // project a surface point at head angle phi (deg), height y, for turn theta
  function proj(phi, y, theta, out = 0) {
    const u = rad(phi) + theta;
    const r = halfW(y) + out;
    return { x: CX + r * Math.sin(u), y, z: Math.cos(u) };
  }

  // region of the head above (side=-1) or below (side=1) a surface line
  function surfaceRegion(ctx, lineY, theta, side, bleed = 0) {
    ctx.beginPath();
    let first = true;
    for (let s = -90; s <= 90; s += 4) {
      const u = rad(s), phi = (s * Math.PI / 180 - theta) * 180 / Math.PI;
      const y = Math.min(CY + RY - 0.01, Math.max(CY - RY + 0.01, lineY(phi)));
      const x = CX + (halfW(y) + bleed) * Math.sin(u);
      first ? ctx.moveTo(x, y) : ctx.lineTo(x, y); first = false;
    }
    const yEdge = side < 0 ? 0 : 64;
    ctx.lineTo(CX + RX + 4, yEdge); ctx.lineTo(CX - RX - 4, yEdge); ctx.closePath();
  }

  // a short stroke along the surface (eyes, brows, mouth)
  function surfaceStroke(ctx, phiA, phiB, yFn, theta, width, color, minZ = 0.15) {
    ctx.beginPath();
    let on = false;
    for (let k = 0; k <= 10; k++) {
      const phi = lerp(phiA, phiB, k / 10);
      const p = proj(phi, yFn(k / 10), theta, 0.2);
      if (p.z < minZ) { on = false; continue; }
      on ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); on = true;
    }
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.stroke();
  }

  /* ---- glossy black-lacquer sculpture look ----
     The studio lights are fixed in screen space while the head turns under
     them, so reflections stay put and the features slide through them —
     that is what makes it read as a real rotating object. */
  const LIGHT = (() => { const v = [-0.55, 0.6, 0.6], m = Math.hypot(...v); return v.map(c => c / m); })();
  // brightness of a surface point (screen angle u in rad, height y) under the key light
  function shine(u, y, power = 18) {
    const lat = Math.max(-0.98, Math.min(0.98, (CY - y) / RY));
    const c = Math.sqrt(1 - lat * lat);
    const n = [Math.sin(u) * c, lat, Math.cos(u) * c];
    const d = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
    return Math.pow(d, power);
  }
  function spot(ctx, x, y, rx, ry, alpha, rot = 0, color = '255,255,255') {
    if (alpha <= 0.01) return;
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(rx, ry);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, `rgba(${color},${alpha})`); g.addColorStop(0.55, `rgba(${color},${alpha * 0.45})`); g.addColorStop(1, `rgba(${color},0)`);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 1, 0, TAU); ctx.fill(); ctx.restore();
  }
  // a feature point on the head surface, with its lighting
  function feat(phi, y, theta, out = 0) {
    const p = proj(phi, y, theta, out);
    const u = rad(phi) + theta;
    p.lit = shine(u, y); p.diff = shine(u, y, 1.5);
    return p;
  }
  function litStroke(ctx, phiA, phiB, yFn, theta, width, base, gain, out = 0.3) {
    for (let k = 0; k < 8; k++) {
      const p0 = feat(lerp(phiA, phiB, k / 8), yFn(k / 8), theta, out);
      const p1 = feat(lerp(phiA, phiB, (k + 1) / 8), yFn((k + 1) / 8), theta, out);
      if (p0.z < 0.12 || p1.z < 0.12) continue;
      const a = Math.min(1, (base + gain * (p0.lit + p0.diff * 0.25)) * Math.min(1, p0.z * 2));
      ctx.strokeStyle = `rgba(255,255,255,${a.toFixed(3)})`; ctx.lineWidth = width; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
    }
  }
  function darkBlob(ctx, phi, y, theta, rx, ry, alpha, out = 0) {
    const p = proj(phi, y, theta, out);
    if (p.z < 0.1) return;
    ctx.fillStyle = `rgba(0,0,0,${(alpha * Math.min(1, p.z * 1.6)).toFixed(3)})`;
    ctx.beginPath(); ctx.ellipse(p.x, p.y, rx * Math.max(0.25, p.z), ry, 0, 0, TAU); ctx.fill();
  }

  function drawCup(ctx, sideSign, theta) {
    // glossy cylinder along the head's side axis
    const cosT = Math.cos(theta), sinT = Math.sin(theta);
    const xIn = sideSign * (RX + 0.4), xOut = sideSign * (RX + 4.8);
    const cy = CY + 1, rc = 6.6;
    const sx = lx => CX + lx * cosT;
    const ew = Math.max(0.35, rc * Math.abs(sinT));
    const outVisible = -sideSign * sinT < 0;
    const a = sx(xIn), b = sx(xOut);
    const body = ctx.createLinearGradient(0, cy - rc, 0, cy + rc);
    body.addColorStop(0, '#3c3c44'); body.addColorStop(0.18, '#0b0b0d'); body.addColorStop(0.7, '#050506'); body.addColorStop(1, '#25252b');
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.ellipse(a, cy, ew, rc, 0, 0, TAU); ctx.ellipse(b, cy, ew, rc, 0, 0, TAU); ctx.fill();
    ctx.fillRect(Math.min(a, b), cy - rc, Math.abs(b - a), rc * 2);
    // highlight streak along the top of the cylinder
    if (Math.abs(b - a) > 1) { ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fillRect(Math.min(a, b) + 0.6, cy - rc + 1.1, Math.max(0, Math.abs(b - a) - 1.2), 0.9); }
    // outer face: black disc, red brand ring, curved reflection
    ctx.beginPath(); ctx.ellipse(b, cy, ew, rc, 0, 0, TAU);
    ctx.fillStyle = outVisible ? '#070708' : '#141418'; ctx.fill();
    if (outVisible && ew > 1) {
      ctx.lineWidth = 1.1; ctx.strokeStyle = C.ring;
      ctx.beginPath(); ctx.ellipse(b, cy, ew * 0.62, rc * 0.62, 0, 0, TAU); ctx.stroke();
      ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath(); ctx.ellipse(b, cy, ew * 0.86, rc * 0.86, 0, Math.PI * 1.05, Math.PI * 1.45); ctx.stroke();
    }
  }

  function drawBand(ctx, theta) {
    const cosT = Math.cos(theta);
    const R = RX + 3.4, H = RY + 3.4, cy = CY + 1;
    const path = () => {
      ctx.beginPath();
      for (let k = 0; k <= 24; k++) {
        const t = (k / 24) * Math.PI;
        const x = CX + R * Math.cos(t) * cosT, y = cy - H * Math.sin(t) * (k === 0 || k === 24 ? 0.55 : 1);
        k ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
    };
    ctx.lineCap = 'round';
    path(); ctx.strokeStyle = '#050506'; ctx.lineWidth = 3.6; ctx.stroke();
    // reflection on the top-left of the band
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, CX + 2, cy - H * 0.35); ctx.clip();
    ctx.translate(-0.4, -0.7); path(); ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 0.8; ctx.stroke();
    ctx.restore();
  }

  // short twists: little glossy nubs over the hair cap
  const TWISTS = (() => {
    const out = [];
    for (let row = 0; row < 9; row++) {
      const lat = 0.99 - row * 0.12; // from crown down
      const n = Math.max(1, Math.round(4 + row * 4));
      for (let k = 0; k < n; k++) out.push({ lat, phi: (k / n) * 360 + (row % 2) * (180 / n) + ((k * 37) % 7) - 3, r: 2.05 - row * 0.05 });
    }
    return out;
  })();
  function drawTwists(ctx, theta) {
    const pts = [];
    TWISTS.forEach(t => {
      const y = CY - RY * t.lat;
      if (y > hairY(t.phi) + 0.6) return; // only above the hairline
      const p = proj(t.phi, y, theta, 0.9);
      if (p.z < -0.25) return;
      p.r = t.r; p.u = rad(t.phi) + theta; pts.push(p);
    });
    pts.sort((a, b) => a.z - b.z);
    pts.forEach(p => {
      const w = p.r * (0.55 + 0.45 * Math.max(0, p.z));
      ctx.fillStyle = '#060607';
      ctx.beginPath(); ctx.ellipse(p.x, p.y, w, p.r * 1.3, (p.x - CX) * 0.03, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.lineWidth = 0.3; ctx.stroke();
      const l = shine(p.u, p.y, 6);
      if (l > 0.03) { ctx.fillStyle = `rgba(255,255,255,${Math.min(0.95, 0.15 + l).toFixed(3)})`;
        ctx.beginPath(); ctx.ellipse(p.x - w * 0.35, p.y - p.r * 0.5, Math.max(0.3, w * 0.28), p.r * 0.42, -0.3, 0, TAU); ctx.fill(); }
    });
  }

  function draw(ctx, theta, size) {
    const s = size / 64;
    ctx.setTransform(s, 0, 0, s, 0, 0);
    ctx.clearRect(0, 0, 64, 64);

    // badge: pale studio backdrop
    ctx.save();
    ctx.beginPath(); ctx.arc(32, 32, 31, 0, TAU); ctx.clip();
    const g = ctx.createRadialGradient(28, 22, 2, 32, 32, 36);
    g.addColorStop(0, '#f4f4f6'); g.addColorStop(0.6, '#d4d4da'); g.addColorStop(1, '#8e8e98');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
    spot(ctx, 32, 60, 22, 5, 0.18, 0, '0,0,0'); // contact shadow

    // neck: bust-style column flaring to the base
    const nk = ctx.createLinearGradient(22, 0, 42, 0);
    nk.addColorStop(0, '#2c2c32'); nk.addColorStop(0.18, '#9a9aa4'); nk.addColorStop(0.26, '#0c0c0e'); nk.addColorStop(0.8, '#050506'); nk.addColorStop(1, '#3a3a42');
    ctx.fillStyle = nk;
    ctx.beginPath(); ctx.moveTo(26.5, 38); ctx.lineTo(37.5, 38);
    ctx.quadraticCurveTo(38.5, 54, 45, 66); ctx.lineTo(19, 66); ctx.quadraticCurveTo(25.5, 54, 26.5, 38); ctx.fill();

    const leftBehind = Math.sin(theta) >= 0;
    drawCup(ctx, leftBehind ? -1 : 1, theta);

    // head: black lacquer with fixed studio reflections
    ctx.save();
    ctx.beginPath(); ctx.ellipse(CX, CY, RX, RY, 0, 0, TAU);
    const sk = ctx.createRadialGradient(CX - 5, CY - 8, 0.5, CX, CY, RY + 3);
    sk.addColorStop(0, '#5a5a62'); sk.addColorStop(0.22, '#17171b'); sk.addColorStop(0.75, '#050506'); sk.addColorStop(1, '#202026');
    ctx.fillStyle = sk; ctx.fill();
    ctx.clip();
    // matte-ish beard with a faint stipple
    ctx.fillStyle = 'rgba(20,20,24,0.9)'; surfaceRegion(ctx, beardY, theta, 1, 0.5); ctx.fill();
    for (let ph = -100; ph <= 100; ph += 9) for (let yy = CY - RY * 0.1; yy < CY + RY; yy += 1.6) {
      if (yy < beardY(ph) + 0.5) continue;
      const p = proj(ph + ((yy * 7) % 5), yy, theta, 0.2);
      if (p.z < 0.15) continue;
      ctx.fillStyle = `rgba(255,255,255,${(0.05 + 0.35 * shine(rad(ph) + theta, yy, 4)).toFixed(3)})`;
      ctx.fillRect(p.x, p.y, 0.45, 0.45);
    }
    // key-light window reflection + rim lights (screen-fixed)
    spot(ctx, CX - 5.2, CY - 8.5, 2.6, 5.2, 0.9, -0.45);
    spot(ctx, CX - 5.8, CY - 7.2, 1.1, 2.4, 1, -0.45);
    ctx.lineWidth = 1.1; ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath(); ctx.ellipse(CX, CY, RX - 0.6, RY - 0.6, 0, -0.6, 0.9); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.beginPath(); ctx.ellipse(CX, CY, RX - 0.6, RY - 0.6, 0, 2.2, 2.9); ctx.stroke();

    ctx.fillStyle = '#060607'; surfaceRegion(ctx, hairY, theta, -1, 0.6); ctx.fill();

    // sculpted face: eye sockets, brow ridge, nose, lips, cheekbones
    [-1, 1].forEach(sd => {
      darkBlob(ctx, sd * 30, CY - RY * 0.06, theta, 2.8, 1.5, 0.85);
      litStroke(ctx, sd * 14, sd * 44, t => CY - RY * 0.2 - Math.sin(t * Math.PI) * 0.7, theta, 1, 0.05, 1.4);  // brow ridge
      litStroke(ctx, sd * 22, sd * 38, t => CY - RY * 0.02 + Math.sin(t * Math.PI) * 0.5, theta, 0.6, 0.04, 0.9); // closed lid
      const ck = feat(sd * 48, CY + RY * 0.1, theta, 0.3);
      if (ck.z > 0.15) spot(ctx, ck.x, ck.y, 2.2 * ck.z, 1.4, Math.min(0.8, ck.lit * 1.6 + 0.05), 0.3);
    });
    litStroke(ctx, -3, -3, t => CY - RY * 0.16 + t * RY * 0.3, theta, 0.9, 0.1, 1.3, 0.8); // nose bridge
    const tip = feat(0, CY + RY * 0.15, theta, 2.1);
    if (tip.z > 0.05) {
      ctx.fillStyle = '#060607';
      ctx.beginPath(); ctx.ellipse(tip.x, tip.y, 2.6 * Math.max(0.45, tip.z), 1.6, 0, 0, TAU); ctx.fill();
      spot(ctx, tip.x - 0.8, tip.y - 0.6, 0.9, 0.6, Math.min(1, 0.35 + tip.lit * 1.5));
      darkBlob(ctx, -10, CY + RY * 0.22, theta, 0.7, 0.45, 1, 1.2);
      darkBlob(ctx, 10, CY + RY * 0.22, theta, 0.7, 0.45, 1, 1.2);
    }
    darkBlob(ctx, 0, CY + RY * 0.38, theta, 3.6, 0.5, 0.95, 0.4);                              // mouth line
    litStroke(ctx, -14, 12, t => CY + RY * 0.33 - Math.sin(t * Math.PI) * 0.4, theta, 0.7, 0.08, 1.1); // upper lip
    litStroke(ctx, -9, 7, () => CY + RY * 0.45, theta, 1, 0.15, 1.6);                           // lower lip
    ctx.restore();

    // hair: short twists (they also make the silhouette bumpy)
    drawTwists(ctx, theta);

    drawBand(ctx, theta);
    drawCup(ctx, leftBehind ? 1 : -1, theta);
    ctx.restore();

    // ring
    ctx.lineWidth = 1.6; ctx.strokeStyle = C.ring;
    ctx.beginPath(); ctx.arc(32, 32, 30.6, 0, TAU); ctx.stroke();
  }

  /* ---------- animated icon ---------- */
  function mountIcon(canvas, { size = 36, period = 9 } = {}) {
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = canvas.height = Math.round(size * dpr);
    canvas.style.width = canvas.style.height = size + 'px';
    const ctx = canvas.getContext('2d');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    let last = 0, t0 = performance.now(), speed = 1, phase = 0;
    const frame = now => {
      requestAnimationFrame(frame);
      if (now - last < 33) return; // ~30 fps is plenty for an icon
      phase += ((now - (last || now)) / 1000) * speed / period;
      last = now;
      if (reduce.matches) { draw(ctx, 0.35, canvas.width); return; }
      // linger a little when facing front, swing faster through the back
      const s = phase % 1;
      draw(ctx, TAU * s - 0.55 * Math.sin(TAU * s), canvas.width);
    };
    requestAnimationFrame(frame);
    return { spin(on) { speed = on ? 3 : 1; } };
  }

  function setFavicon() {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    draw(c.getContext('2d'), 0.35, 128);
    let link = document.querySelector('link[rel="icon"]');
    if (!link) { link = document.createElement('link'); link.rel = 'icon'; document.head.appendChild(link); }
    link.type = 'image/png'; link.href = c.toDataURL('image/png');
  }

  /* ---------- wordmark: smoky pink brush script ---------- */
  // An original connected signature script ("nightl∞p", the ∞ written as one of
  // the script's loops). Each stroke is a centre line with a brush-pressure
  // profile (p: radii along the stroke), filled with overlapping discs; a filter
  // stack then turns it into glowing pink smoke: soft haze, drifting wisps and
  // a hot pale core.
  const GLYPHS = [
    // lead-in wisp + n + i + g (one pen stroke)
    { d: 'M14 196 C10 176 22 160 44 152 C54 132 62 108 70 102 C78 98 76 122 72 150 C82 120 96 98 112 100 C124 103 116 130 120 150 C124 162 138 152 146 132 C150 120 152 110 154 104 C152 122 150 140 156 150 C164 158 176 146 186 128 C194 108 218 98 222 114 C226 130 204 150 192 140 C182 128 202 102 222 104 C220 140 230 182 214 206 C200 226 160 222 148 202 C138 184 176 172 240 170',
      p: [1.5, 3.5, 7, 6, 8, 5, 8, 5, 7, 4, 7, 5, 8, 6, 9, 7, 9, 6, 8, 5, 3, 2] },
    // h (tall looped ascender) + t stem + l (second pen stroke)
    { d: 'M248 150 C256 112 268 62 276 38 C282 24 292 34 284 62 C278 90 268 122 264 150 C274 124 288 102 304 102 C318 104 310 132 314 150 C318 162 332 152 342 134 C346 112 350 84 354 62 C350 94 346 124 350 146 C354 160 370 152 380 136 C388 110 400 62 410 40 C416 28 424 40 418 64 C412 92 404 124 408 146 C412 158 424 156 434 144',
      p: [6, 9, 7, 4, 3, 5, 9, 6, 8, 5, 8, 5, 7, 9, 7, 5, 8, 6, 8, 4, 3, 5, 9, 6, 7, 4] },
    // t crossbar: one long sweeping slash
    { d: 'M318 94 C350 84 392 80 446 70', p: [2, 6, 7, 5, 1.5] },
    // ∞ — written as the loop that carries into the p
    { d: 'M434 144 C446 134 456 122 470 118 C488 112 506 128 516 134 C530 144 552 150 562 132 C570 116 552 102 534 108 C518 114 506 128 494 136 C478 146 452 150 446 132 C440 116 462 106 482 114 C500 122 512 132 524 138 C540 146 562 144 576 132',
      p: [4, 6, 8, 6, 7, 9, 7, 6, 8, 6, 7, 9, 6, 7, 5] },
    // p: descender with a brush tail, then the bowl and a long smoky exit flourish
    { d: 'M582 112 C590 104 598 100 602 104 C600 140 596 182 588 220', p: [3, 6, 9, 7, 3, 1] },
    { d: 'M602 114 C624 92 662 100 656 128 C650 154 616 158 598 142 C640 152 690 146 724 126 C740 116 752 110 764 112', p: [5, 8, 9, 7, 6, 5, 3, 1.2] },
    // the i's flicked dot
    { d: 'M144 84 C149 76 157 70 168 66', p: [3, 7, 5, 1.5] },
    // stray smoke wisps drifting off the ends
    { d: 'M20 190 C8 204 14 220 32 224', p: [0.5, 1.8, 1.2, 0.4] },
  ];
  const LOOP = GLYPHS[3];
  const prof = (g, t) => {
    const p = g.p.map(v => v * 1.35), x = t * (p.length - 1), i = Math.min(p.length - 2, Math.floor(x)), f = x - i;
    const sm = f * f * (3 - 2 * f);
    return p[i] + (p[i + 1] - p[i]) * sm;
  };
  let discCache = null;
  function glyphDiscs() {
    if (discCache) return discCache;
    const tmp = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    tmp.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
    document.body.appendChild(tmp);
    const out = [];
    GLYPHS.forEach(g => {
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', g.d); tmp.appendChild(p);
      const L = p.getTotalLength(), n = Math.ceil(L / 1.2);
      for (let k = 0; k <= n; k++) {
        const t = k / n, q = p.getPointAtLength(t * L);
        out.push([q.x, q.y, prof(g, t)]);
      }
    });
    tmp.remove();
    return (discCache = out.map(([x, y, r]) => [+x.toFixed(1), +y.toFixed(1), +r.toFixed(2)]));
  }
  let wmId = 0;
  function wordmarkSVG() {
    const id = 'wm' + (++wmId);
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const discs = glyphDiscs().map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('');
    const drift = still ? '' : '<animate attributeName="baseFrequency" dur="9s" values="0.012 0.03;0.016 0.024;0.012 0.03" repeatCount="indefinite"/>';
    return `<svg class="wm-svg" viewBox="0 0 770 236" aria-hidden="true">
  <defs>
    <g id="${id}s">${discs}</g>
    <!-- drifting smoke around the letters -->
    <filter id="${id}smoke" x="-8%" y="-30%" width="116%" height="160%" color-interpolation-filters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency="0.012 0.03" numOctaves="3" seed="4" result="n">${drift}</feTurbulence>
      <feGaussianBlur in="SourceAlpha" stdDeviation="3" result="a"/>
      <feDisplacementMap in="a" in2="n" scale="38" xChannelSelector="R" yChannelSelector="G" result="d"/>
      <feGaussianBlur in="d" stdDeviation="5" result="db"/>
      <feFlood flood-color="#b8509d"/>
      <feComposite in2="db" operator="in"/>
    </filter>
    <!-- glowing body: pink edges, hot pale core -->
    <filter id="${id}body" x="-6%" y="-20%" width="112%" height="140%" color-interpolation-filters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency="0.035 0.06" numOctaves="2" seed="9" result="n"/>
      <feDisplacementMap in="SourceAlpha" in2="n" scale="7" xChannelSelector="R" yChannelSelector="G" result="shape"/>
      <feGaussianBlur in="shape" stdDeviation="3.4" result="h"/>
      <feColorMatrix in="h" type="matrix" values="0 0 0 1 0  0 0 0 1 0  0 0 0 1 0  0 0 0 1 0" result="hg"/>
      <feComponentTransfer in="hg">
        <feFuncR type="table" tableValues="0.34 0.6 0.78 0.9 0.97 1"/>
        <feFuncG type="table" tableValues="0.08 0.18 0.32 0.5 0.72 0.9"/>
        <feFuncB type="table" tableValues="0.3 0.52 0.7 0.82 0.9 0.96"/>
        <feFuncA type="table" tableValues="0 0.8 1 1 1 1"/>
      </feComponentTransfer>
    </filter>
    <filter id="${id}glow" x="-10%" y="-30%" width="120%" height="160%"><feGaussianBlur stdDeviation="9"/></filter>
  </defs>
  <use class="wm-glow" href="#${id}s" filter="url(#${id}glow)"/>
  <use class="wm-smoke" href="#${id}s" filter="url(#${id}smoke)"/>
  <use href="#${id}s" filter="url(#${id}body)"/>
  <circle class="wm-runner" r="3.6"><animateMotion dur="3.4s" repeatCount="indefinite" path="M470 118 C488 112 506 128 516 134 C530 144 552 150 562 132 C570 116 552 102 534 108 C518 114 506 128 494 136 C478 146 452 150 446 132 C440 116 462 106 470 118Z"/></circle>
</svg>`;
  }
  function mountWordmark(el) { el.innerHTML = wordmarkSVG(); }

  /* ---------- UI sounds (wheel hover / pick) ---------- */
  // Mechanical, like spinning a revolver cylinder: each segment is one ratchet
  // "tick" (pawl snap + small metallic ring + body knock). Picking an artist is
  // the heavier double clack of the cylinder locking in.
  const SND_KEY = 'nightloop.uiSound';
  let soundOn = (() => { try { return localStorage.getItem(SND_KEY) !== '0'; } catch (_) { return true; } })();
  let out = null, noise = null, lastHover = 0;
  function bus(ctx) {
    if (out && out.context === ctx) return out;
    // own path straight to the speakers (never in renders), with a tiny metal-room slap
    out = ctx.createGain(); out.gain.value = 0.7;
    const dl = ctx.createDelay(0.2), fb = ctx.createGain(), wet = ctx.createGain(), hp = ctx.createBiquadFilter();
    dl.delayTime.value = 0.031; fb.gain.value = 0.22; wet.gain.value = 0.14; hp.type = 'highpass'; hp.frequency.value = 900;
    out.connect(ctx.destination);
    out.connect(hp).connect(dl); dl.connect(fb).connect(dl); dl.connect(wet).connect(ctx.destination);
    const len = ctx.sampleRate * 0.5;
    noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noise.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return out;
  }
  const live = () => soundOn && typeof AppAudio !== 'undefined' && AppAudio.ctx && AppAudio.ctx.state === 'running';

  // filtered noise burst
  function burst(ctx, t, { f, q = 1, type = 'bandpass', dur, vel }) {
    const src = ctx.createBufferSource(), flt = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = noise; flt.type = type; flt.frequency.value = f; flt.Q.value = q;
    g.gain.setValueAtTime(vel, t); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    src.connect(flt).connect(g).connect(bus(ctx));
    src.start(t, Math.random() * 0.4); src.stop(t + dur + 0.01);
  }
  // inharmonic metal ring (steel partials)
  function ring(ctx, t, f0, vel, dur) {
    [[1, 1], [2.76, 0.55], [5.4, 0.3], [8.93, 0.15]].forEach(([m, a]) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = f0 * m;
      g.gain.setValueAtTime(vel * a, t); g.gain.exponentialRampToValueAtTime(0.0005, t + dur / Math.sqrt(m));
      o.connect(g).connect(bus(ctx)); o.start(t); o.stop(t + dur + 0.02);
    });
  }
  function ratchet(ctx, t, i, vel) {
    const jit = 1 + (Math.random() - 0.5) * 0.06;            // no two ticks identical
    const pitch = (1 + ((i * 7) % 10) * 0.012) * jit;          // each chamber a hair different
    bus(ctx);
    burst(ctx, t, { f: 4200 * pitch, q: 2.2, dur: 0.012, vel: vel * 1.1 });          // pawl snap
    burst(ctx, t + 0.006, { f: 2600 * pitch, q: 3, dur: 0.02, vel: vel * 0.55 });     // second edge
    burst(ctx, t, { f: 520 * pitch, q: 1.2, type: 'lowpass', dur: 0.03, vel: vel * 0.7 }); // body knock
    ring(ctx, t + 0.002, 1850 * pitch, vel * 0.07, 0.09);                              // steel ring
  }
  function hover(i) {
    if (!live()) return;
    const ctx = AppAudio.ctx, now = ctx.currentTime;
    if (now - lastHover < 0.03) return;
    // fast sweeps tick quieter, like a free-spinning cylinder
    const vel = now - lastHover < 0.12 ? 0.32 : 0.45;
    lastHover = now;
    ratchet(ctx, now, i, vel);
  }
  function pick(i) {
    if (!live()) return;
    const ctx = AppAudio.ctx, t = ctx.currentTime + 0.005;
    bus(ctx);
    // cylinder locks: two heavy clacks + a short slide of metal
    burst(ctx, t, { f: 3000, q: 1.5, dur: 0.018, vel: 0.8 });
    burst(ctx, t, { f: 260, q: 0.9, type: 'lowpass', dur: 0.07, vel: 1.0 });
    ring(ctx, t + 0.002, 1240, 0.09, 0.16);
    burst(ctx, t + 0.075, { f: 3600, q: 1.8, dur: 0.02, vel: 0.9 });
    burst(ctx, t + 0.075, { f: 320, q: 0.9, type: 'lowpass', dur: 0.06, vel: 0.9 });
    ring(ctx, t + 0.077, 1620, 0.08, 0.2);
    burst(ctx, t + 0.02, { f: 6500, q: 0.7, type: 'highpass', dur: 0.05, vel: 0.12 });
  }
  function setSound(on) {
    soundOn = on;
    try { localStorage.setItem(SND_KEY, on ? '1' : '0'); } catch (_) {}
    listeners.forEach(f => f(on));
  }
  const listeners = new Set();

  return {
    draw, mountIcon, setFavicon, mountWordmark,
    sound: { hover, pick, set: setSound, get on() { return soundOn; }, onChange: f => listeners.add(f) },
  };
})();
