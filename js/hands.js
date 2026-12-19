// Mains dessinées sur le clavier, vues de dessus, comme si on regardait ses propres mains.
// Chaque main est un petit squelette (jointures, pouce, poignet, avant-bras) dont les bouts
// des doigts sont posés sur les touches à jouer ; la paume suit, tourne vers l'épaule, et les
// doigts libres restent au naturel à côté. Gère le passage du pouce sous la main, les grands
// écarts et le croisement des mains (la main qui croise passe par-dessus l'autre).
(function () {
  const PA = (window.PA = window.PA || {});
  const H = (PA.hands = {});

  // ---------- Anatomie ----------
  // Unité : la largeur d'une touche blanche (≈ 23,5 mm). Repère local d'une main droite :
  // origine au milieu des jointures, x vers l'auriculaire, y vers le poignet.
  const MCP = [null, null, [-1.28, 0.16], [-0.42, 0], [0.43, 0.1], [1.22, 0.4]];
  // bouts des doigts d'une main posée, doigts arrondis (position « cinq doigts » Do Ré Mi Fa Sol)
  const REST = [null, [-2.0, -1.25], [-1.0, -2.35], [0, -2.62], [1.0, -2.42], [1.98, -1.82]];
  const WIDTH = [0, 0.84, 0.7, 0.74, 0.69, 0.6];
  const CMC = [-1.3, 2.4]; // base du pouce
  const THUMB_MCP = [-2.7, 1.45]; // articulation du pouce
  const PALM = [
    [-1.62, 0.32], [-1.5, -0.12], [-0.9, -0.3], [-0.42, -0.36], [0.05, -0.32], [0.45, -0.27], [0.9, -0.14],
    [1.3, 0.1], [1.64, 0.46], [1.84, 1.25], [1.8, 2.3], [1.56, 3.35], [1.3, 4.15], [-0.15, 4.32], [-1.3, 4.15],
    [-1.6, 3.45], [-1.86, 2.55], [-2.05, 1.7], [-1.9, 0.95],
  ];
  const ARM = [[-1.28, 3.7], [-1.5, 12], [1.55, 12], [1.28, 3.7]];

  const SKINS = {
    light: { base: '#f2cdb2', light: '#fde4d2', dark: '#d4a083', nail: '#f8e2da', line: '#9a6a55', hi: 1 },
    medium: { base: '#e2ad88', light: '#f3c9a8', dark: '#bd8260', nail: '#f0d3c6', line: '#7e4f3a', hi: 0.9 },
    tan: { base: '#c48a62', light: '#dba77f', dark: '#9c6645', nail: '#e3bfae', line: '#643a26', hi: 0.6 },
    dark: { base: '#8a5739', light: '#a87352', dark: '#653a24', nail: '#c9a08f', line: '#36200f', hi: 0.35 },
  };
  H.skins = Object.keys(SKINS);

  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // Passage repère local -> écran pour une main (m = 1 main droite, -1 main gauche).
  // fy < 1 : clavier écrasé en hauteur, on écrase la main pareil (comme vue en perspective).
  function frame(K, th, m, s, fy) {
    const c = Math.cos(th), sn = Math.sin(th);
    const ux = sn, uy = -c * fy, ul = Math.hypot(ux, uy);
    return {
      to: (lx, ly) => ({ x: K.x + (m * lx * c - ly * sn) * s, y: K.y + (m * lx * sn + ly * c) * s * fy }),
      from: (x, y) => {
        const dx = (x - K.x) / s, dy = (y - K.y) / (s * fy);
        return { x: (dx * c + dy * sn) * m, y: -dx * sn + dy * c };
      },
      up: { x: ux / ul, y: uy / ul }, // direction des doigts
    };
  }

  // ---------- Pose cible d'une main ----------
  // presses[f] = { x, y, black } pour chaque doigt qui a une touche à jouer.
  function solvePose(hd, presses, s, fy, shoulder, prevTh) {
    const m = hd === 'R' ? 1 : -1;
    const fs = [1, 2, 3, 4, 5].filter((f) => presses[f]);
    if (!fs.length) return null;
    let th = prevTh || 0, K = { x: 0, y: 0 };
    for (let it = 0; it < 3; it++) {
      const c = Math.cos(th), sn = Math.sin(th);
      K = { x: 0, y: 0 };
      let wsum = 0;
      fs.forEach((f) => {
        const lx = m * REST[f][0], ly = REST[f][1], wt = presses[f].press ? 1 : 0.5;
        K.x += (presses[f].x - (lx * c - ly * sn) * s) * wt;
        K.y += (presses[f].y - (lx * sn + ly * c) * s * fy) * wt;
        wsum += wt;
      });
      K.x /= wsum;
      K.y /= wsum;
      // l'avant-bras pointe vers l'épaule : la main tourne quand elle s'éloigne du corps
      th = clamp(Math.atan2(K.x - shoulder.x, (shoulder.y - K.y) / fy) * 0.85, -0.62, 0.62);
    }
    const F = frame(K, th, m, s, fy);
    const loc = [];
    fs.forEach((f) => (loc[f] = F.from(presses[f].x, presses[f].y)));
    // doigts libres : au naturel, en suivant l'écart des doigts posés autour d'eux
    for (let f = 2; f <= 5; f++) {
      if (loc[f]) continue;
      const lo = fs.filter((g) => g < f && g > 1).pop() || (loc[1] && loc[1].x < (loc[2] ? loc[2].x : 9) ? 1 : 0);
      const hi = fs.find((g) => g > f);
      let x;
      if (lo && hi && loc[hi].x > loc[lo].x + 0.4) x = lerp(loc[lo].x, loc[hi].x, (REST[f][0] - REST[lo][0]) / (REST[hi][0] - REST[lo][0]));
      else if (lo && lo > 1) x = loc[lo].x + (REST[f][0] - REST[lo][0]) * 0.95;
      else if (hi) x = loc[hi].x - (REST[hi][0] - REST[f][0]) * 0.95;
      else if (lo) x = Math.max(loc[1].x + 0.9, REST[f][0]);
      else x = REST[f][0];
      loc[f] = { x, y: REST[f][1] * 0.94, free: true };
    }
    // pas deux doigts libres l'un sur l'autre
    for (let f = 3; f <= 5; f++) if (loc[f].free && loc[f].x < loc[f - 1].x + 0.74) loc[f].x = loc[f - 1].x + 0.74;
    for (let f = 4; f >= 2; f--) if (loc[f].free && loc[f].x > loc[f + 1].x - 0.74) loc[f].x = loc[f + 1].x - 0.74;
    if (!loc[1]) {
      // pouce libre : sur le côté, sans gêner l'index
      let x = REST[1][0];
      if (!loc[2].free && loc[2].x < -0.6) x = Math.min(x, loc[2].x - 0.95);
      loc[1] = { x, y: REST[1][1] * 0.94, free: true };
    }
    const tips = [null];
    for (let f = 1; f <= 5; f++) tips[f] = { ...F.to(loc[f].x, loc[f].y), on: !loc[f].free, press: !!(presses[f] && presses[f].press), black: !!(presses[f] && presses[f].black) };
    // pouce glissé sous la main (gamme qui monte) ou doigt qui passe par-dessus le pouce
    const tucked = [2, 3, 4, 5].some((f) => loc[1].x > loc[f].x - 0.35);
    return { K, th, tips, tucked };
  }

  // ---------- Formes ----------
  // Membre (doigt ou pouce) : bord gauche, bout arrondi, bord droit. Renvoie aussi les points.
  function limb(P0, P1, P2, P3, wAt, t0) {
    const N = 18, pts = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N, u = 1 - t;
      const x = u * u * u * P0.x + 3 * u * u * t * P1.x + 3 * u * t * t * P2.x + t * t * t * P3.x;
      const y = u * u * u * P0.y + 3 * u * u * t * P1.y + 3 * u * t * t * P2.y + t * t * t * P3.y;
      let tx = 3 * u * u * (P1.x - P0.x) + 6 * u * t * (P2.x - P1.x) + 3 * t * t * (P3.x - P2.x);
      let ty = 3 * u * u * (P1.y - P0.y) + 6 * u * t * (P2.y - P1.y) + 3 * t * t * (P3.y - P2.y);
      const l = Math.hypot(tx, ty) || 1;
      tx /= l;
      ty /= l;
      pts.push({ x, y, tx, ty, w: wAt(t), t });
    }
    const side = (p, k) => ({ x: p.x - p.ty * (p.w / 2) * k, y: p.y + p.tx * (p.w / 2) * k });
    const end = pts[N], a = Math.atan2(end.ty, end.tx);
    const build = (from, closed) => {
      const path = new Path2D();
      for (let i = from; i <= N; i++) {
        const q = side(pts[i], 1);
        i === from ? path.moveTo(q.x, q.y) : path.lineTo(q.x, q.y);
      }
      path.arc(end.x, end.y, end.w / 2, a + Math.PI / 2, a - Math.PI / 2, true);
      for (let i = N; i >= from; i--) {
        const q = side(pts[i], -1);
        path.lineTo(q.x, q.y);
      }
      if (closed) path.closePath();
      return path;
    };
    return { fill: build(0, true), edge: build(Math.round(t0 * N), false), pts, end };
  }
  // morceau du doigt entre sa base et t (pour le fondu avec la paume)
  function segment(lm, t) {
    const n = Math.max(1, Math.round(t * (lm.pts.length - 1)));
    const path = new Path2D();
    for (let i = 0; i <= n; i++) {
      const p = lm.pts[i], x = p.x - p.ty * p.w * 0.52, y = p.y + p.tx * p.w * 0.52;
      i ? path.lineTo(x, y) : path.moveTo(x, y);
    }
    for (let i = n; i >= 0; i--) {
      const p = lm.pts[i];
      path.lineTo(p.x + p.ty * p.w * 0.52, p.y - p.tx * p.w * 0.52);
    }
    path.closePath();
    return path;
  }
  function smoothClosed(pts) {
    const p = new Path2D(), n = pts.length;
    const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const m0 = mid(pts[n - 1], pts[0]);
    p.moveTo(m0.x, m0.y);
    for (let i = 0; i < n; i++) {
      const q = mid(pts[i], pts[(i + 1) % n]);
      p.quadraticCurveTo(pts[i].x, pts[i].y, q.x, q.y);
    }
    p.closePath();
    return p;
  }
  const bump = (t, c, wd) => Math.exp(-(((t - c) / wd) ** 2));
  const ptAt = (lm, t) => lm.pts[Math.round(clamp(t, 0, 1) * (lm.pts.length - 1))];

  // Construit toutes les formes d'une main à partir de sa pose.
  function buildHand(hd, pose, s, fy) {
    const m = hd === 'R' ? 1 : -1;
    const F = frame(pose.K, pose.th, m, s, fy);
    const to = (p) => F.to(p[0], p[1]);
    const palmPts = PALM.map(to);
    const palm = smoothClosed(palmPts);
    // contour visible de la paume : sans le côté du pouce (le pouce en sort)
    const edgePts = [palmPts[18], ...palmPts.slice(0, 13)];
    const palmEdge = new Path2D();
    palmEdge.moveTo(edgePts[0].x, edgePts[0].y);
    for (let i = 1; i < edgePts.length - 1; i++) palmEdge.quadraticCurveTo(edgePts[i].x, edgePts[i].y, (edgePts[i].x + edgePts[i + 1].x) / 2, (edgePts[i].y + edgePts[i + 1].y) / 2);
    palmEdge.lineTo(edgePts[edgePts.length - 1].x, edgePts[edgePts.length - 1].y);
    const arm = smoothClosed(ARM.map(to));
    const fingers = [];
    for (let f = 2; f <= 5; f++) {
      const T = pose.tips[f];
      const B = F.to(MCP[f][0], MCP[f][1] + 0.45);
      const d = Math.hypot(T.x - B.x, T.y - B.y) || 1;
      const P1 = { x: B.x + F.up.x * d * 0.4, y: B.y + F.up.y * d * 0.4 };
      // le doigt arrive presque à la verticale de la touche
      const ax = (T.x - P1.x) / d, ay = (T.y - P1.y) / d;
      const dx = ax * 0.6 + F.up.x * 0.4, dy = ay * 0.6 + F.up.y * 0.4;
      const P2 = { x: T.x - dx * d * 0.3, y: T.y - dy * d * 0.3 };
      const w0 = WIDTH[f] * s;
      const lm = limb(B, P1, P2, T, (t) => w0 * (1.04 - 0.16 * t) * (1 + 0.05 * bump(t, 0.5, 0.08) + 0.04 * bump(t, 0.76, 0.06)), 0.3);
      lm.f = f;
      fingers[f] = lm;
    }
    // pouce : de sa base (dans la paume) à son articulation, puis vers la touche
    const T1 = pose.tips[1];
    const B1 = to(CMC), M1 = to(THUMB_MCP);
    const w1 = WIDTH[1] * s;
    const P1 = { x: lerp(B1.x, M1.x, 0.75), y: lerp(B1.y, M1.y, 0.75) };
    // le pouce se recourbe vers les autres doigts
    const o0 = F.to(0, 0), o1 = F.to(0.3, 0);
    const P2 = { x: lerp(M1.x, T1.x, 0.5) + o1.x - o0.x, y: lerp(M1.y, T1.y, 0.5) + o1.y - o0.y };
    const thumb = limb(B1, P1, P2, T1, (t) => w1 * lerp(1.35, 1.0, clamp(t / 0.5, 0, 1)) * (1 + 0.05 * bump(t, 0.72, 0.07)), 0.55);
    thumb.f = 1;
    fingers[1] = thumb;
    // ombre de la paume et cible du libellé
    return { F, palm, palmEdge, arm, fingers, m };
  }

  // ---------- Dessin ----------
  function fingerGradient(ctx, lm, sk, under) {
    const p = ptAt(lm, 0.55);
    const nx = -p.ty * p.w * 0.5, ny = p.tx * p.w * 0.5;
    const g = ctx.createLinearGradient(p.x + nx, p.y + ny, p.x - nx, p.y - ny);
    g.addColorStop(0, sk.dark);
    g.addColorStop(0.32, under ? sk.base : sk.light);
    g.addColorStop(0.62, sk.base);
    g.addColorStop(1, sk.dark);
    return g;
  }
  function drawLimb(ctx, lm, sk, s, under, palmFill) {
    ctx.fillStyle = fingerGradient(ctx, lm, sk, under);
    ctx.fill(lm.fill);
    if (lm.f > 1 && palmFill) {
      // la base du doigt se fond dans le dos de la main : on y repeint la paume en fondu
      ctx.save();
      ctx.fillStyle = palmFill;
      for (let k = 0; k < 7; k++) {
        ctx.globalAlpha = k === 0 ? 1 : 0.32;
        ctx.fill(segment(lm, k === 0 ? 0.07 : 0.07 + k * 0.045));
      }
      ctx.restore();
    }
    // reflet le long du doigt
    ctx.save();
    ctx.clip(lm.fill);
    ctx.strokeStyle = `rgba(255,248,240,${0.2 * sk.hi})`;
    ctx.lineWidth = ptAt(lm, 0.5).w * 0.22;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = Math.round(lm.pts.length * 0.3); i < lm.pts.length; i++) {
      const p = lm.pts[i], o = p.w * 0.16;
      i === Math.round(lm.pts.length * 0.3) ? ctx.moveTo(p.x - p.ty * o, p.y + p.tx * o) : ctx.lineTo(p.x - p.ty * o, p.y + p.tx * o);
    }
    ctx.stroke();
    ctx.restore();
    if (under) {
      ctx.fillStyle = 'rgba(40,20,10,0.16)';
      ctx.fill(lm.fill);
    }
    ctx.strokeStyle = R().alpha(sk.line, 0.6);
    ctx.lineWidth = Math.max(1, s * 0.045);
    ctx.stroke(lm.edge);
    // plis des articulations, discrets
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(0.7, s * 0.026);
    (lm.f === 1 ? [[0.74, 0.2, 1]] : [[0.5, 0.2, 2], [0.77, 0.14, 1]]).forEach(([t, al, nb]) => {
      const p = ptAt(lm, t);
      ctx.strokeStyle = R().alpha(sk.line, al);
      for (let k = 0; k < nb; k++) {
        const hw = p.w * (0.22 - k * 0.06), o = (k - (nb - 1) / 2) * p.w * 0.11;
        const cx = p.x + p.tx * o, cy = p.y + p.ty * o;
        ctx.beginPath();
        ctx.moveTo(cx - p.ty * hw, cy + p.tx * hw);
        ctx.quadraticCurveTo(cx + p.tx * p.w * 0.07, cy + p.ty * p.w * 0.07, cx + p.ty * hw, cy - p.tx * hw);
        ctx.stroke();
      }
    });
    // ongle
    const e = lm.end, a = Math.atan2(e.ty, e.tx), w = e.w;
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.rotate(a);
    const nl = w * (lm.f === 1 ? 0.82 : 0.74), nw = w * (lm.f === 1 ? 0.52 : 0.56);
    const x0 = -w * 0.46;
    const g = ctx.createLinearGradient(x0, 0, x0 + nl, 0);
    g.addColorStop(0, R().shade(sk.nail, -0.06));
    g.addColorStop(0.75, sk.nail);
    g.addColorStop(1, '#fff7f2');
    ctx.fillStyle = g;
    PA.render.roundRect(ctx, x0, -nw / 2, nl, nw, nw * 0.48);
    ctx.fill();
    ctx.strokeStyle = R().alpha(sk.line, 0.35);
    ctx.lineWidth = Math.max(0.7, s * 0.025);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath();
    ctx.ellipse(x0 + nl * 0.45, -nw * 0.16, nl * 0.26, nw * 0.1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    if (under) {
      ctx.fillStyle = 'rgba(40,20,10,0.12)';
      ctx.fill(lm.fill);
    }
  }
  const R = () => PA.render;

  function drawPalm(ctx, hb, sk, s) {
    const F = hb.F;
    const c = F.to(-0.35, 1.2);
    const g = ctx.createRadialGradient(c.x, c.y, s * 0.3, c.x, c.y, s * 3.6);
    g.addColorStop(0, sk.light);
    g.addColorStop(0.55, sk.base);
    g.addColorStop(1, sk.dark);
    ctx.fillStyle = g;
    ctx.fill(hb.palm);
    hb.palmFill = g;
    ctx.strokeStyle = R().alpha(sk.line, 0.6);
    ctx.lineWidth = Math.max(1, s * 0.045);
    ctx.stroke(hb.palmEdge);
    // tendons et reliefs des jointures
    ctx.lineCap = 'round';
    for (let f = 2; f <= 5; f++) {
      const a = F.to(MCP[f][0] * 0.95, MCP[f][1] + 0.35), b = F.to(MCP[f][0] * 0.32 - 0.15, 3.5);
      const q = F.to(MCP[f][0] * 0.7, 1.8);
      ctx.strokeStyle = `rgba(255,240,228,${0.06 * sk.hi})`;
      ctx.lineWidth = s * 0.16;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(q.x, q.y, b.x, b.y);
      ctx.stroke();
    }
  }
  function drawKnuckles(ctx, hb, sk, s) {
    const F = hb.F;
    for (let f = 2; f <= 5; f++) {
      const p = F.to(MCP[f][0], MCP[f][1] + 0.12);
      const g = ctx.createRadialGradient(p.x, p.y - s * 0.05, 0, p.x, p.y, s * 0.34);
      g.addColorStop(0, `rgba(255,245,236,${0.42 * sk.hi})`);
      g.addColorStop(1, 'rgba(255,245,236,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, s * 0.34, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  function drawArm(ctx, hb, sk, s, col) {
    const F = hb.F;
    const a = F.to(-1.0, 4), b = F.to(1.0, 4);
    const g = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
    g.addColorStop(0, sk.dark);
    g.addColorStop(0.4, sk.base);
    g.addColorStop(1, sk.dark);
    ctx.fillStyle = g;
    ctx.fill(hb.arm);
    // manche
    ctx.save();
    const o = F.to(0, 5.0);
    ctx.translate(o.x, o.y);
    ctx.rotate(Math.atan2(F.up.x, -F.up.y));
    const cw = 3.4 * s;
    const cg = ctx.createLinearGradient(-cw / 2, 0, cw / 2, 0);
    cg.addColorStop(0, R().shade(col, -0.55));
    cg.addColorStop(0.45, R().shade(col, -0.2));
    cg.addColorStop(1, R().shade(col, -0.6));
    ctx.fillStyle = cg;
    PA.render.roundRect(ctx, -cw / 2, 0, cw, 8 * s, s * 0.45);
    ctx.fill();
    ctx.fillStyle = R().alpha(R().shade(col, 0.25), 0.9);
    ctx.fillRect(-cw / 2 + s * 0.1, s * 0.22, cw - s * 0.2, Math.max(1.5, s * 0.08));
    ctx.restore();
  }
  function drawBadge(ctx, lm, f, st, col, s) {
    badge(ctx, ptAt(lm, f === 1 ? 0.66 : 0.6), f, st, col, s);
  }
  function badge(ctx, p, f, st, col, s, k) {
    const r = clamp(s * 0.32 * (k || 1), k ? 6 : 6.5, 11);
    const press = st.press, on = st.on;
    ctx.save();
    if (press > 0.05) {
      ctx.shadowColor = R().alpha(col, 0.9 * press);
      ctx.shadowBlur = r * 1.6 * (PA.hands._dpr || 1);
    }
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    if (on) {
      ctx.fillStyle = press > 0.5 ? col : 'rgba(255,255,255,0.94)';
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = Math.max(1.5, r * 0.2);
      ctx.strokeStyle = press > 0.5 ? '#ffffff' : col;
      ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(22,24,34,0.5)';
      ctx.fill();
    }
    ctx.shadowBlur = 0;
    ctx.fillStyle = on ? (press > 0.5 ? '#ffffff' : R().shade(col, -0.45)) : 'rgba(255,255,255,0.82)';
    ctx.font = `bold ${Math.round(r * 1.25)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(f), p.x, p.y + 0.5);
    ctx.restore();
  }

  // Ombre portée sur le clavier : on dessine les formes hors champ et on ne garde que leur ombre.
  function drawShadows(ctx, hb, st, s, dpr, raised) {
    const BIG = 5000;
    ctx.save();
    ctx.translate(-BIG, 0);
    ctx.shadowColor = 'rgba(0,0,0,0.42)';
    ctx.shadowBlur = s * 0.55 * dpr;
    const sh = (path, lift) => {
      const k = raised ? 1.7 : 1; // main qui passe au-dessus de l'autre : plus haute, ombre plus loin
      ctx.shadowOffsetX = (BIG + s * (0.12 + 0.3 * lift) * k) * dpr;
      ctx.shadowOffsetY = s * (0.18 + 0.42 * lift) * k * dpr;
      ctx.fill(path);
    };
    ctx.fillStyle = '#000';
    sh(hb.arm, 1);
    sh(hb.palm, 1);
    for (let f = 1; f <= 5; f++) sh(hb.fingers[f].fill, 1 - st.tips[f].press * 0.85);
    ctx.restore();
  }

  function drawHand(ctx, hd, st, o) {
    const s = o.s, sk = SKINS[o.skin] || SKINS.medium, col = o.colors[hd];
    const hb = buildHand(hd, st, s, o.fy);
    drawShadows(ctx, hb, st, s, o.dpr, o.raised === hd);
    const tucked = st.tucked > 0.5;
    // le pouce part de dessous la paume ; glissé sous la main, il est dans l'ombre
    drawArm(ctx, hb, sk, s, col);
    drawLimb(ctx, hb.fingers[1], sk, s, tucked);
    drawPalm(ctx, hb, sk, s);
    // doigts de l'extérieur vers le pouce
    [5, 4, 3, 2].forEach((f) => drawLimb(ctx, hb.fingers[f], sk, s, false, hb.palmFill));
    drawKnuckles(ctx, hb, sk, s);
    if (o.numbers) for (let f = 1; f <= 5; f++) drawBadge(ctx, hb.fingers[f], f, st.tips[f], col, s);
    // libellé sur le dos de la main
    const lp = hb.F.to(-0.1, 2.25);
    const y = Math.min(lp.y, o.h - 12);
    if (y > o.kbBottom + 10) {
      const txt = s > 19 ? (hd === 'R' ? 'Main droite' : 'Main gauche') : hd === 'R' ? 'MD' : 'MG';
      ctx.font = `600 ${Math.round(clamp(s * 0.42, 9, 12))}px system-ui, sans-serif`;
      const tw = ctx.measureText(txt).width + 12, th = Math.round(clamp(s * 0.62, 15, 19));
      ctx.fillStyle = R().alpha(R().shade(col, -0.35), 0.82);
      PA.render.roundRect(ctx, lp.x - tw / 2, y - th / 2, tw, th, th / 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, lp.x, y + 0.5);
      ctx.textBaseline = 'alphabetic';
    }
  }

  // Halo coloré sous les doigts qui jouent.
  function drawContacts(ctx, st, col, s) {
    for (let f = 1; f <= 5; f++) {
      const t = st.tips[f];
      if (!t.on || t.press < 0.05) continue;
      const g = ctx.createRadialGradient(t.x, t.y, 0, t.x, t.y, s * 1.1);
      g.addColorStop(0, R().alpha(col, 0.7 * t.press));
      g.addColorStop(1, R().alpha(col, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(t.x, t.y, s * 1.1, s * 0.9, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // ---------- Entrée ----------
  // o : { L, kbTop, kbH, w, h, targets, state, homes, colors, skin, numbers }
  // Calcule et lisse la pose des deux mains ; renvoie l'ordre de dessin (main du dessus en dernier).
  H.update = function (ctx, o) {
    const L = o.L, s = L.ww;
    const dpr = (o.dpr = ctx.getTransform().a || 1);
    PA.hands._dpr = dpr;
    o.s = s;
    o.kbBottom = o.kbTop + o.kbH;
    o.fy = clamp(o.kbH / (5 * s), 0.45, 1);
    const st = o.state;
    const nowMs = performance.now();
    const dt = st.t ? Math.min(0.1, (nowMs - st.t) / 1000) : 0;
    st.t = nowMs;
    const kPos = dt ? 1 - Math.exp(-dt / 0.07) : 1;
    const kPress = dt ? 1 - Math.exp(-dt / 0.035) : 1;
    const cx = L.x0 + L.width / 2;
    const shoulders = { L: { x: cx - 7.5 * s, y: o.kbBottom + 22 * s }, R: { x: cx + 7.5 * s, y: o.kbBottom + 22 * s } };
    ['L', 'R'].forEach((hd) => {
      const ev = o.targets && o.targets[hd];
      const hs = (st[hd] = st[hd] || {});
      let pose = null;
      if (ev) {
        const presses = [];
        ev.notes.forEach((n) => {
          const r = L.rects[n.midi];
          if (!n.finger || !r) return;
          const f = n.finger;
          const y = r.black ? o.kbTop + o.kbH * (f === 1 ? 0.5 : 0.44) : o.kbTop + o.kbH * (f === 1 ? 0.8 : f === 5 ? 0.73 : 0.69);
          presses[f] = { x: r.x + r.w / 2, y, black: r.black, press: ev.pressed.has(n) };
        });
        pose = solvePose(hd, presses, s, o.fy, shoulders[hd], hs.th);
      }
      if (pose) {
        if (!hs.K) {
          hs.K = { ...pose.K };
          hs.th = pose.th;
          hs.tips = pose.tips.map((t) => t && { x: t.x, y: t.y, press: 0, on: false });
          hs.tucked = pose.tucked ? 1 : 0;
        }
        hs.K.x = lerp(hs.K.x, pose.K.x, kPos);
        hs.K.y = lerp(hs.K.y, pose.K.y, kPos);
        hs.th = lerp(hs.th, pose.th, kPos);
        hs.tucked = lerp(hs.tucked, pose.tucked ? 1 : 0, kPress);
        for (let f = 1; f <= 5; f++) {
          const c = hs.tips[f], t = pose.tips[f];
          c.x = lerp(c.x, t.x, kPos);
          c.y = lerp(c.y, t.y, kPos);
          c.on = t.on && !ev.rest;
          c.black = t.black;
          c.press = lerp(c.press, c.on && t.press ? 1 : 0, kPress);
        }
        // retenir quand la main part vers une autre position (pour savoir qui croise)
        if (!hs.goal || Math.abs(pose.K.x - hs.goal.x) > 1.2 * s) hs.moved = nowMs;
        hs.goal = pose.K;
      } else if (hs.tips) hs.tips.forEach((c) => c && (c.press = lerp(c.press, 0, kPress)));
    });
    // Quelle main passe au-dessus de l'autre ?
    const ext = (hd) => {
      const hs = st[hd];
      if (!hs || !hs.K) return null;
      const xs = hs.tips.slice(1).map((t) => t.x);
      return [Math.min(hs.K.x - 2.2 * s, ...xs) - s * 0.5, Math.max(hs.K.x + 2.2 * s, ...xs) + s * 0.5];
    };
    const eL = ext('L'), eR = ext('R');
    let order = ['L', 'R'];
    // mains croisées (main droite à gauche de la main gauche) : les avant-bras se croisent aussi
    const crossed = eL && eR && st.R.K.x < st.L.K.x;
    if (eL && eR && (crossed || (eL[1] > eR[0] && eR[1] > eL[0]))) {
      // Quand les mains se chevauchent, celle qui vient de se déplacer passe par-dessus
      // (main gauche qui croise vers les aigus, main droite qui va chercher une basse…).
      if (!st.overlap) {
        const dm = (st.L.moved || 0) - (st.R.moved || 0);
        if (Math.abs(dm) > 60) st.top = dm > 0 ? 'L' : 'R';
        else {
          // arrivée directe dans cette position : la main la plus loin de sa place habituelle
          const disp = (hd) => (o.homes && o.homes[hd] != null ? Math.abs(st[hd].K.x - o.homes[hd]) : 0);
          st.top = disp('L') > disp('R') ? 'L' : 'R';
        }
      }
      st.overlap = true;
      order = st.top === 'L' ? ['R', 'L'] : ['L', 'R'];
    } else st.overlap = false;
    o.raised = st.overlap ? order[1] : null;
    return order;
  };

  H.draw = function (ctx, o) {
    const order = H.update(ctx, o), st = o.state, s = o.s;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, o.kbTop - 1, o.w, o.h - o.kbTop + 1);
    ctx.clip();
    order.forEach((hd) => st[hd] && st[hd].tips && drawContacts(ctx, st[hd], o.colors[hd], s));
    ctx.lineJoin = 'round';
    order.forEach((hd) => st[hd] && st[hd].tips && drawHand(ctx, hd, st[hd], o));
    ctx.restore();
  };

  // Place habituelle de chaque main dans un morceau (médiane des notes), en largeurs de touche.
  H.homes = function (song) {
    const out = {};
    ['R', 'L'].forEach((hd) => {
      const xs = song.notes.filter((n) => n.hand === hd).map((n) => PA.keyX(n.midi)).sort((a, b) => a - b);
      if (xs.length) out[hd] = xs[xs.length >> 1];
    });
    return out;
  };
  H._solvePose = solvePose;
  H.badge = badge;
  H.contacts = drawContacts;
  H.skinColors = SKINS;
})();
