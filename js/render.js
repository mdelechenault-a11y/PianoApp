// Dessin : clavier, portée (grand staff), utilitaires canvas.
(function () {
  const PA = (window.PA = window.PA || {});
  const T = PA.theory;
  const R = (PA.render = {});

  R.setupCanvas = function (canvas) {
    const dpr = window.devicePixelRatio || 1;
    const r = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h };
  };

  R.roundRect = function (ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };

  // ---------- Clavier ----------
  R.KeyLayout = class {
    constructor(lo, hi) {
      while (T.isBlack(lo)) lo--;
      while (T.isBlack(hi)) hi++;
      this.lo = lo;
      this.hi = hi;
      this.whites = [];
      for (let m = lo; m <= hi; m++) if (!T.isBlack(m)) this.whites.push(m);
    }
    layout(x0, width) {
      this.x0 = x0;
      this.width = width;
      this.ww = width / this.whites.length;
      this.bw = this.ww * 0.62;
      this.rects = {};
      let wi = 0;
      for (let m = this.lo; m <= this.hi; m++) {
        if (!T.isBlack(m)) {
          this.rects[m] = { x: x0 + wi * this.ww, w: this.ww, black: false };
          wi++;
        } else {
          // Léger décalage des touches noires, comme sur un vrai piano.
          const pc = T.pc(m);
          const off = { 1: -0.12, 3: 0.12, 6: -0.15, 8: 0, 10: 0.15 }[pc] || 0;
          const cx = x0 + wi * this.ww + off * this.bw;
          this.rects[m] = { x: cx - this.bw / 2, w: this.bw, black: true };
        }
      }
      return this;
    }
    rect(m) {
      return this.rects[m];
    }
    hit(x, y, top, h) {
      const blackH = h * 0.63;
      if (y < top || y > top + h) return null;
      if (y - top < blackH)
        for (let m = this.lo; m <= this.hi; m++) {
          const r = this.rects[m];
          if (r.black && x >= r.x && x <= r.x + r.w) return m;
        }
      for (const m of this.whites) {
        const r = this.rects[m];
        if (x >= r.x && x <= r.x + r.w) return m;
      }
      return null;
    }
  };

  // colors : Map midi -> couleur de surbrillance ; marks : Map midi -> texte (doigté, degré…)
  R.drawKeyboard = function (ctx, L, top, h, colors = new Map(), opts = {}) {
    const blackH = h * 0.63;
    const labels = opts.labels || PA.settings.get('keyLabels');
    // Bandeau supérieur (feutre rouge du piano).
    ctx.fillStyle = '#7a1f2b';
    ctx.fillRect(L.x0, top - 3, L.width, 3);
    for (const m of L.whites) {
      const r = L.rects[m];
      const c = colors.get(m);
      const grad = ctx.createLinearGradient(0, top, 0, top + h);
      if (c) {
        grad.addColorStop(0, c);
        grad.addColorStop(1, shade(c, -0.15));
      } else {
        grad.addColorStop(0, '#f4f1ea');
        grad.addColorStop(1, '#ffffff');
      }
      ctx.fillStyle = grad;
      R.roundRect(ctx, r.x + 0.5, top, r.w - 1, h, Math.min(5, r.w / 5));
      ctx.fill();
      ctx.strokeStyle = '#1b1d24';
      ctx.lineWidth = 1;
      ctx.stroke();
      const showLabel = labels === 'all' || labels === 'white' || (labels === 'c' && T.pc(m) === 0) || (opts.forceLabels && opts.forceLabels.has(m));
      if (showLabel && r.w > 9) {
        const pc = T.pc(m);
        ctx.fillStyle = c ? '#10131a' : pc === 0 ? '#5a2330' : '#666b78';
        ctx.font = `${pc === 0 ? 'bold ' : ''}${Math.max(8, Math.min(13, r.w * 0.42))}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        const txt = labels === 'c' && !opts.forceLabels ? T.noteName(m, { naming: PA.settings.get('naming') === 'en' ? 'en' : 'fr' }) : T.pcName(pc, { short: true });
        ctx.fillText(txt, r.x + r.w / 2, top + h - 8);
      }
      if (opts.marks && opts.marks.has(m)) drawMark(ctx, r.x + r.w / 2, top + h - (r.w > 9 ? 28 : 12), opts.marks.get(m), r.w);
    }
    for (let m = L.lo; m <= L.hi; m++) {
      const r = L.rects[m];
      if (!r.black) continue;
      const c = colors.get(m);
      const grad = ctx.createLinearGradient(0, top, 0, top + blackH);
      if (c) {
        grad.addColorStop(0, shade(c, -0.1));
        grad.addColorStop(1, c);
      } else {
        grad.addColorStop(0, '#16171c');
        grad.addColorStop(1, '#2d2f38');
      }
      ctx.fillStyle = grad;
      R.roundRect(ctx, r.x, top - 1, r.w, blackH, Math.min(3, r.w / 5));
      ctx.fill();
      if (!c) {
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fillRect(r.x + r.w * 0.2, top + 2, r.w * 0.6, blackH * 0.75);
      }
      if ((labels === 'all' || (opts.forceLabels && opts.forceLabels.has(m))) && r.w > 9) {
        ctx.fillStyle = c ? '#10131a' : '#c9ccd6';
        ctx.font = `${Math.max(7, Math.min(10, r.w * 0.4))}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        const nm = T.pcName(T.pc(m), { short: true, flat: opts.flat });
        ctx.fillText(nm.replace('♯', '♯').slice(0, 4), r.x + r.w / 2, top + blackH - 6);
      }
      if (opts.marks && opts.marks.has(m)) drawMark(ctx, r.x + r.w / 2, top + blackH - 22, opts.marks.get(m), r.w);
    }
  };

  function drawMark(ctx, x, y, text, w) {
    const rad = Math.max(7, Math.min(11, w * 0.38));
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fillStyle = '#10131a';
    ctx.fill();
    ctx.fillStyle = '#ffd166';
    ctx.font = `bold ${rad * 1.1}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(text), x, y + 0.5);
    ctx.textBaseline = 'alphabetic';
  }

  function shade(hex, amt) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex);
    if (!m) return hex;
    const n = parseInt(m[1], 16);
    const f = (c) => Math.max(0, Math.min(255, Math.round(c + c * amt)));
    return '#' + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => f(c).toString(16).padStart(2, '0')).join('');
  }
  R.shade = shade;
  R.alpha = function (hex, a) {
    const n = parseInt(hex.replace('#', ''), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  };

  // ---------- Portée (clé de sol + clé de fa) ----------
  // Pas diatoniques : Do central = 28 ; Mi3 (E4, 1re ligne clé de sol) = 30 ; Sol1 (G2, 1re ligne clé de fa) = 18.
  R.staffGeometry = function (top, h, single) {
    if (single === 'T' || single === 'B') {
      const g = h / 11;
      const bottom = top + 7.5 * g;
      return {
        g, top, h, single,
        yT: (s) => bottom - (s - 30) * (g / 2),
        yB: (s) => bottom - (s - 18) * (g / 2),
        lines: single === 'T' ? [[30, 'T']] : [[18, 'B']],
      };
    }
    const g = h / 17;
    const tb = top + 7 * g, bb = top + 14 * g;
    return { g, top, h, yT: (s) => tb - (s - 30) * (g / 2), yB: (s) => bb - (s - 18) * (g / 2), lines: [[30, 'T'], [18, 'B']] };
  };

  R.drawStaves = function (ctx, x0, x1, geo, opts = {}) {
    ctx.strokeStyle = opts.lineColor || 'rgba(230,232,240,0.55)';
    ctx.lineWidth = 1;
    for (const [base, clef] of geo.lines) {
      const y = clef === 'T' ? geo.yT : geo.yB;
      for (let k = 0; k < 5; k++) {
        const yy = Math.round(y(base + k * 2)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x0, yy);
        ctx.lineTo(x1, yy);
        ctx.stroke();
      }
    }
    // Clés : on ajuste la taille du glyphe à la portée, quelle que soit la police.
    ctx.fillStyle = opts.clefColor || '#e6e8f0';
    ctx.textAlign = 'left';
    for (const [, clef] of geo.lines) {
      if (clef === 'T') fitGlyph(ctx, '𝄞', x0 + 6, geo.yT(38) - geo.g * 1.5, geo.yT(30) + geo.g * 1.7);
      else fitGlyph(ctx, '𝄢', x0 + 8, geo.yB(26) - geo.g * 0.1, geo.yB(19));
    }
    if (geo.lines.length === 2) {
      ctx.strokeStyle = opts.lineColor || 'rgba(230,232,240,0.55)';
      ctx.beginPath();
      ctx.moveTo(x0 + 0.5, geo.yT(38));
      ctx.lineTo(x0 + 0.5, geo.yB(18));
      ctx.stroke();
    }
  };

  const MUSIC_FONTS = '"Segoe UI Symbol","Noto Music","Bravura","Apple Symbols",serif';
  function fitGlyph(ctx, ch, x, top, bottom) {
    ctx.textBaseline = 'alphabetic';
    ctx.font = '100px ' + MUSIC_FONTS;
    const m = ctx.measureText(ch);
    const asc = m.actualBoundingBoxAscent || 70, desc = m.actualBoundingBoxDescent || 30;
    const k = (bottom - top) / Math.max(1, asc + desc);
    ctx.font = 100 * k + 'px ' + MUSIC_FONTS;
    ctx.fillText(ch, x, top + asc * k);
  }

  R.clefFor = function (midi, hand) {
    if (hand === 'R') return 'T';
    if (hand === 'L') return 'B';
    return midi >= 60 ? 'T' : 'B';
  };

  // Dessine une tête de note avec lignes supplémentaires et altération.
  R.drawNote = function (ctx, x, midi, geo, opts = {}) {
    const clef = opts.clef || (geo.single || R.clefFor(midi, opts.hand));
    const pos = opts.spelled ? T.staffPosSpelled(midi, opts.spelled) : T.staffPos(midi, opts.flat);
    const yf = clef === 'T' ? geo.yT : geo.yB;
    const base = clef === 'T' ? 30 : 18;
    const y = yf(pos.step);
    const g = geo.g;
    const rx = g * 0.62, ry = g * 0.45;
    // Lignes supplémentaires
    ctx.strokeStyle = opts.ledgerColor || 'rgba(230,232,240,0.75)';
    ctx.lineWidth = 1.2;
    for (let s = base - 2; s >= pos.step; s -= 2) line(s);
    for (let s = base + 10; s <= pos.step; s += 2) line(s);
    function line(s) {
      const yy = Math.round(yf(s)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x - rx * 1.7, yy);
      ctx.lineTo(x + rx * 1.7, yy);
      ctx.stroke();
    }
    // Barre de durée (notation proportionnelle).
    if (opts.durPx > 4) {
      ctx.fillStyle = R.alpha(opts.color || '#ffffff', 0.28);
      R.roundRect(ctx, x, y - ry * 0.7, opts.durPx, ry * 1.4, ry * 0.7);
      ctx.fill();
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.33);
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    if (opts.hollow) {
      ctx.lineWidth = 2;
      ctx.strokeStyle = opts.color || '#fff';
      ctx.stroke();
    } else {
      ctx.fillStyle = opts.color || '#fff';
      ctx.fill();
    }
    ctx.restore();
    if (opts.glow) {
      ctx.beginPath();
      ctx.arc(x, y, rx * 1.9, 0, Math.PI * 2);
      ctx.strokeStyle = R.alpha(opts.glow, 0.8);
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    if (pos.acc) {
      ctx.fillStyle = opts.color || '#fff';
      ctx.font = `${g * 1.5}px "Segoe UI Symbol","Noto Music",serif`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText({ 1: '♯', '-1': '♭', 2: '𝄪', '-2': '𝄫' }[pos.acc], x - rx * 1.25, y);
      ctx.textBaseline = 'alphabetic';
    }
    if (opts.label) {
      ctx.fillStyle = opts.labelColor || opts.color || '#fff';
      ctx.font = `600 ${Math.max(9, g * 0.95)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      if (opts.labelSide === 'right') {
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(opts.label, x + rx * 1.9, y);
        ctx.textBaseline = 'alphabetic';
      } else {
        const below = clef === 'B' ? pos.step < 22 : pos.step < 34;
        ctx.fillText(opts.label, x, below ? y + g * 1.9 : y - g * 1.2);
      }
    }
    return { y, step: pos.step, clef };
  };
})();
