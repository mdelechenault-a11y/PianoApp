// Écran « Jouer » : partition défilante, notes qui tombent, clavier, boucle, vitesse.
(function () {
  const PA = (window.PA = window.PA || {});
  const T = PA.theory, R = PA.render, S = PA.settings;
  const $ = (s) => document.querySelector(s);
  const player = (PA.player = new PA.Player());
  const C = { ok: '#3ddc84', bad: '#ff5470', user: '#b18cff', A: '#8a90a6' };

  const V = (PA.play = { free: [], layout: null, lastFrame: 0 });
  const handColor = (h) => (h === 'R' ? S.get('rhColor') : h === 'L' ? S.get('lhColor') : C.A);

  V.init = function () {
    $('#pPlay').onclick = () => player.toggle();
    $('#pRestart').onclick = () => {
      player.seek(player.loop.on ? player.loop.a : player.startTime());
      player.resetStats();
    };
    $('#pBack').onclick = () => {
      const bars = player.song ? player.song.bars : [];
      const i = player.barAt(player.t);
      const target = bars[Math.max(0, player.t - (bars[i] ? bars[i].time : 0) < 0.4 ? i - 1 : i)];
      player.seek(target ? target.time : player.startTime());
    };
    document.querySelectorAll('#pMode button').forEach((b) => {
      b.onclick = () => {
        player.setPractice(b.dataset.mode);
        syncControls();
      };
    });
    $('#pWait').onchange = (e) => {
      player.setWait(e.target.checked);
    };
    const sp = $('#pSpeed');
    sp.oninput = () => {
      player.speed = sp.value / 100;
      $('#pSpeedVal').textContent = sp.value + ' %';
    };
    $('#pSpeedDown').onclick = () => setSpeed(+sp.value - 10);
    $('#pSpeedUp').onclick = () => setSpeed(+sp.value + 10);
    $('#pLoopA').onclick = () => setLoopEdge('a');
    $('#pLoopB').onclick = () => setLoopEdge('b');
    $('#pLoopOn').onchange = (e) => {
      player.loop.on = e.target.checked && player.loop.b > player.loop.a;
      syncControls();
    };
    $('#pLoopFrom').onchange = $('#pLoopTo').onchange = loopFromBars;
    $('#pLoopClear').onclick = () => {
      player.loop = { on: false, a: 0, b: 0 };
      syncControls();
    };
    [['#pShowStaff', 'showStaff'], ['#pShowNames', 'noteLabels'], ['#pShowChords', 'showChords'], ['#pMetro', 'metronome'], ['#pStaffNames', 'staffNames']].forEach(([sel, key]) => {
      const el = $(sel);
      el.checked = !!S.get(key);
      el.onchange = () => {
        S.set(key, el.checked);
        layoutStage();
      };
    });
    const z = $('#pZoom');
    z.value = S.get('zoom') * 100;
    z.oninput = () => S.set('zoom', z.value / 100);
    $('#pTracks').onclick = () => player.song && PA.app.editTracks(player.song.id);

    player.on((ev, data) => {
      if (ev === 'state' || ev === 'load') syncControls();
      if (ev === 'end') showResult(data);
    });
    PA.input.on('noteon', (m) => {
      if (document.body.dataset.view !== 'play') return;
      V.free.push({ midi: m, start: performance.now(), end: null });
      if (player.song) player.userNote(m);
    });
    PA.input.on('noteoff', (m) => {
      for (let i = V.free.length - 1; i >= 0; i--)
        if (V.free[i].midi === m && V.free[i].end == null) {
          V.free[i].end = performance.now();
          break;
        }
    });
    window.addEventListener('keydown', (e) => {
      if (document.body.dataset.view !== 'play') return;
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement && document.activeElement.tagName) && document.activeElement.type !== 'range' && document.activeElement.type !== 'checkbox') return;
      if (e.code === 'Space') {
        e.preventDefault();
        player.toggle();
      } else if (e.code === 'Home') player.seek(player.startTime());
    });
    bindTimeline();
    bindKeyboardMouse();
    window.addEventListener('resize', layoutStage);
    layoutStage();
    requestAnimationFrame(frame);
  };

  function setSpeed(v) {
    v = Math.max(10, Math.min(150, v));
    $('#pSpeed').value = v;
    player.speed = v / 100;
    $('#pSpeedVal').textContent = v + ' %';
  }
  function setLoopEdge(which) {
    const s = player.song;
    if (!s) return;
    const bars = s.bars;
    const i = player.barAt(player.t);
    if (which === 'a') {
      player.loop.a = bars[i] ? bars[i].time : 0;
      if (player.loop.b <= player.loop.a) player.loop.b = bars[Math.min(bars.length - 1, i + 4)] ? bars[Math.min(bars.length - 1, i + 4)].time : s.duration;
    } else {
      player.loop.b = bars[i + 1] ? bars[i + 1].time : s.duration;
      if (player.loop.a >= player.loop.b) player.loop.a = bars[Math.max(0, i - 3)].time;
    }
    player.loop.on = true;
    syncControls();
  }
  function loopFromBars() {
    const s = player.song;
    if (!s) return;
    const bars = s.bars;
    const off = bars[0] && bars[0].pickup ? 0 : 1;
    let from = parseInt($('#pLoopFrom').value, 10) || 1;
    let to = parseInt($('#pLoopTo').value, 10) || from;
    if (to < from) [from, to] = [to, from];
    const a = bars[Math.max(0, from - off)];
    const b = bars[Math.min(bars.length - 1, to - off + 1)];
    player.loop = { on: true, a: a ? a.time : 0, b: b ? b.time : s.duration };
    syncControls();
    player.seek(player.loop.a);
  }
  function barNumber(i) {
    const bars = player.song.bars;
    return bars[0] && bars[0].pickup ? i : i + 1;
  }

  function syncControls() {
    $('#pPlay').textContent = player.playing ? '⏸' : '▶';
    $('#pPlay').title = player.playing ? 'Pause (espace)' : 'Lecture (espace)';
    document.querySelectorAll('#pMode button').forEach((b) => b.classList.toggle('active', b.dataset.mode === player.practice));
    $('#pWait').checked = player.wait;
    $('#pWait').disabled = player.practice === 'listen';
    const L = player.loop;
    $('#pLoopOn').checked = L.on;
    if (player.song && L.b > L.a) {
      const ia = player.barAt(L.a), ib = player.barAt(L.b - 0.01);
      $('#pLoopFrom').value = barNumber(ia);
      $('#pLoopTo').value = barNumber(ib);
    }
    const s = player.song;
    $('#pTitle').textContent = s ? s.title + (s.composer ? ' — ' + s.composer : '') : 'Jeu libre';
    document.querySelector('#view-play').classList.toggle('free', !s);
  }
  V.sync = syncControls;

  function showResult(r) {
    const s = player.song;
    if (player.practice === 'listen' || !r.total) return;
    PA.progress.record('song:' + s.id, { score: r.score });
    const box = $('#pResult');
    box.hidden = false;
    box.innerHTML = `<h2>${r.score >= 90 ? '🎉 Superbe !' : r.score >= 70 ? '👏 Bien joué !' : '💪 Continue !'}</h2>
      <p class="big">${r.score} %</p><p>${r.correct} notes justes · ${r.wrong} fausses notes${player.wait ? '' : ' · ' + r.missed + ' oubliées'}<br>Meilleure série : ${r.bestStreak}</p>
      <div class="row center"><button class="btn primary" id="resAgain">↻ Rejouer</button><button class="btn" id="resClose">Fermer</button></div>`;
    $('#resAgain').onclick = () => {
      box.hidden = true;
      player.seek(player.loop.on ? player.loop.a : player.startTime());
      player.resetStats();
      player.play();
    };
    $('#resClose').onclick = () => (box.hidden = true);
  }

  V.loadSong = function (song) {
    $('#pResult').hidden = true;
    player.loop = { on: false, a: 0, b: 0 };
    player.load(song);
    if (player.practice === 'listen') player.setPractice('R');
    layoutStage();
    syncControls();
  };
  V.freePlay = function () {
    player.pause();
    player.song = null;
    $('#pResult').hidden = true;
    layoutStage();
    syncControls();
  };

  // ---------- Mise en page ----------
  function keyRange() {
    const mode = S.get('range');
    if (mode === '88') return [21, 108];
    if (mode === '61') return [36, 96];
    const s = player.song;
    if (!s) return [36, 96];
    let [lo, hi] = s.range;
    lo -= 2;
    hi += 2;
    while (hi - lo < 36) {
      lo -= 1;
      hi += 1;
    }
    // On commence sur un Do ou un Fa et on finit sur un Mi ou un Si.
    while (lo > 21 && T.pc(lo) !== 0 && T.pc(lo) !== 5) lo--;
    while (hi < 108 && T.pc(hi) !== 4 && T.pc(hi) !== 11) hi++;
    return [lo, hi];
  }
  function layoutStage() {
    const showStaff = S.get('showStaff');
    $('#pStaffWrap').hidden = !showStaff;
  }

  // ---------- Boucle d'animation ----------
  function frame(ts) {
    const dt = V.lastFrame ? Math.min(0.1, (ts - V.lastFrame) / 1000) : 0;
    V.lastFrame = ts;
    if (document.body.dataset.view === 'play') {
      player.update(dt);
      drawFall();
      if (S.get('showStaff')) drawStaff();
      drawTimeline();
      drawInfo();
    } else if (player.playing) player.update(dt);
    requestAnimationFrame(frame);
  }

  function drawFall() {
    const canvas = $('#pFall');
    const { ctx, w, h } = R.setupCanvas(canvas);
    const [lo, hi] = keyRange();
    const L = new R.KeyLayout(lo, hi).layout(0, w);
    V.layout = L;
    const kbH = Math.max(80, Math.min(170, L.ww * 5.2, h * 0.32));
    const hitY = h - kbH;
    V.kbTop = hitY + 3;
    V.kbH = kbH - 3;
    // Fond
    const bg = ctx.createLinearGradient(0, 0, 0, hitY);
    bg.addColorStop(0, '#0d1018');
    bg.addColorStop(1, '#161a26');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, hitY);
    // Couloirs : lignes aux Do et aux Fa
    for (const m of L.whites) {
      const pc = T.pc(m);
      if (pc !== 0 && pc !== 5) continue;
      const x = Math.round(L.rects[m].x) + 0.5;
      ctx.strokeStyle = pc === 0 ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.04)';
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, hitY);
      ctx.stroke();
    }
    const s = player.song;
    const colors = new Map();
    const now = player.t;
    const pps = (hitY / 3) * S.get('zoom');
    if (s) {
      // Barres de mesure
      ctx.font = '11px system-ui, sans-serif';
      ctx.textAlign = 'left';
      const bars = s.bars;
      const tTop = now + hitY / pps;
      let bi = Math.max(0, PA.lowerBound(bars, now - 0.5, (b) => b.time));
      for (; bi < bars.length && bars[bi].time <= tTop; bi++) {
        const y = hitY - (bars[bi].time - now) * pps;
        if (y > hitY) continue;
        ctx.strokeStyle = 'rgba(255,255,255,0.09)';
        ctx.beginPath();
        ctx.moveTo(0, Math.round(y) + 0.5);
        ctx.lineTo(w, Math.round(y) + 0.5);
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.fillText(String(barNumber(bi)), 4, y - 3);
      }
      // Zone de boucle
      if (player.loop.on) {
        const ya = hitY - (player.loop.a - now) * pps, yb = hitY - (player.loop.b - now) * pps;
        ctx.fillStyle = 'rgba(255,209,102,0.07)';
        ctx.fillRect(0, Math.max(0, yb), w, Math.min(hitY, ya) - Math.max(0, yb));
        ctx.strokeStyle = 'rgba(255,209,102,0.6)';
        [ya, yb].forEach((y) => {
          if (y > 0 && y < hitY) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
            ctx.stroke();
          }
        });
      }
      // Notes qui tombent
      const notes = s.notes;
      const i0 = PA.lowerBound(notes, now - 10, (n) => n.time);
      const showNames = S.get('noteLabels');
      const g = player.currentGroup();
      const waitingG = player.wait && g && !g.done && player.practice !== 'listen' ? g : null;
      for (let i = i0; i < notes.length; i++) {
        const n = notes[i];
        if (n.time > tTop) break;
        if (n.time + n.dur < now - 0.2) continue;
        const r = L.rects[n.midi];
        if (!r) continue;
        const yb = hitY - (n.time - now) * pps;
        const yt = hitY - (n.time + n.dur - now) * pps;
        const practiced = player.isPracticed(n);
        let col = handColor(n.hand);
        const x = r.x + 1.5, ww = r.w - 3;
        ctx.globalAlpha = practiced ? 1 : 0.42;
        if (n.hit) col = R.shade(col, 0.25);
        ctx.fillStyle = col;
        R.roundRect(ctx, x, yt, ww, Math.max(4, yb - yt), Math.min(6, ww / 3));
        ctx.fill();
        if (practiced) {
          ctx.strokeStyle = n.missed ? C.bad : 'rgba(255,255,255,0.55)';
          ctx.lineWidth = n.missed ? 2 : 1;
          ctx.stroke();
        }
        if (showNames && ww > 11 && yb - yt > 14 && yb > 0) {
          ctx.fillStyle = '#0d1018';
          ctx.font = `bold ${Math.min(12, ww * 0.5)}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText(T.pcName(n.midi, { short: true, flat: s.flat }).replace('♯', '#').replace('♭', 'b').slice(0, 4), x + ww / 2, Math.min(yb, hitY) - 5);
        }
        ctx.globalAlpha = 1;
        // Touche correspondante
        if (n.time <= now + 0.001 && n.time + n.dur > now) colors.set(n.midi, practiced ? col : R.shade(col, -0.35));
      }
      if (waitingG) {
        const pulse = 0.55 + 0.45 * Math.sin(performance.now() / 160);
        waitingG.notes.forEach((n) => {
          if (!waitingG.hit.has(n.midi)) colors.set(n.midi, R.shade(handColor(n.hand), pulse * 0.3));
        });
      }
    }
    // Jeu libre : les notes jouées montent depuis le clavier.
    const nowMs = performance.now();
    V.free = V.free.filter((f) => !f.end || nowMs - f.end < 6000);
    if (!s) {
      const speed = 120;
      V.free.forEach((f) => {
        const r = L.rects[f.midi];
        if (!r) return;
        const yb = hitY - ((f.end ? nowMs - f.end : 0) / 1000) * speed;
        const yt = hitY - ((nowMs - f.start) / 1000) * speed;
        ctx.fillStyle = R.alpha(C.user, 0.8);
        R.roundRect(ctx, r.x + 1.5, yt, r.w - 3, Math.max(3, yb - yt), 4);
        ctx.fill();
      });
    }
    // Ligne de frappe
    const glow = ctx.createLinearGradient(0, hitY - 14, 0, hitY);
    glow.addColorStop(0, 'rgba(79,180,255,0)');
    glow.addColorStop(1, player.waiting() ? 'rgba(255,209,102,0.45)' : 'rgba(79,180,255,0.25)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, hitY - 14, w, 14);
    // Touches de l'utilisateur
    PA.input.heldNotes().forEach((m) => colors.set(m, colors.has(m) && s ? C.ok : C.user));
    player.flash.forEach((f, m) => {
      if (f.until > nowMs) colors.set(m, f.ok ? C.ok : C.bad);
      else player.flash.delete(m);
    });
    ctx.fillStyle = '#0a0c12';
    ctx.fillRect(0, hitY, w, kbH);
    R.drawKeyboard(ctx, L, hitY + 3, kbH - 3, colors, { flat: s && s.flat });
  }

  function drawStaff() {
    const canvas = $('#pStaff');
    const { ctx, w, h } = R.setupCanvas(canvas);
    ctx.fillStyle = '#121521';
    ctx.fillRect(0, 0, w, h);
    const geo = R.staffGeometry(0, h);
    const s = player.song;
    const playX = Math.max(110, w * 0.22);
    const pps = 120 * S.get('zoom');
    R.drawStaves(ctx, 6, w, geo);
    // Curseur de lecture
    ctx.fillStyle = player.waiting() ? 'rgba(255,209,102,0.25)' : 'rgba(79,180,255,0.18)';
    ctx.fillRect(playX - 10, 0, 20, h);
    ctx.fillStyle = player.waiting() ? '#ffd166' : '#4fb4ff';
    ctx.fillRect(playX - 1, 0, 2, h);
    const now = s ? player.t : 0;
    ctx.save();
    ctx.beginPath();
    ctx.rect(70, 0, w - 70, h);
    ctx.clip();
    if (s) {
      // Barres de mesure
      const t0 = now - (playX - 70) / pps, t1 = now + (w - playX) / pps;
      ctx.strokeStyle = 'rgba(230,232,240,0.35)';
      ctx.fillStyle = 'rgba(230,232,240,0.45)';
      ctx.font = '10px system-ui, sans-serif';
      ctx.textAlign = 'left';
      s.bars.forEach((b, i) => {
        if (b.time < t0 || b.time > t1 || b.pickup) return;
        const x = Math.round(playX + (b.time - now) * pps) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, geo.yT(38));
        ctx.lineTo(x, geo.yB(18));
        ctx.stroke();
        ctx.fillText(String(barNumber(i)), x + 3, geo.yT(38) - 4);
      });
      const notes = s.notes;
      const i0 = PA.lowerBound(notes, t0 - 4, (n) => n.time);
      const showNames = S.get('staffNames');
      // Décale les secondes (notes voisines dans un même accord).
      let lastTime = -1, lastStep = { T: -99, B: -99 }, lastShift = { T: false, B: false };
      for (let i = i0; i < notes.length && notes[i].time <= t1; i++) {
        const n = notes[i];
        if (n.time + n.dur < t0) continue;
        const practiced = player.isPracticed(n);
        const col = practiced || player.practice === 'listen' ? handColor(n.hand) : C.A;
        const clef = R.clefFor(n.midi, n.hand === 'A' ? null : n.hand);
        const pos = T.staffPos(n.midi, s.flat);
        if (Math.abs(n.time - lastTime) > 0.04) {
          lastStep = { T: -99, B: -99 };
          lastShift = { T: false, B: false };
        }
        let shift = 0;
        if (pos.step - lastStep[clef] === 1 && !lastShift[clef]) {
          shift = geo.g * 1.15;
          lastShift[clef] = true;
        } else lastShift[clef] = false;
        lastStep[clef] = pos.step;
        lastTime = n.time;
        const x = playX + (n.time - now) * pps + shift;
        const active = n.time <= now + 0.01 && n.time + n.dur > now;
        ctx.globalAlpha = n.time + n.dur < now ? 0.45 : practiced || player.practice === 'listen' ? 1 : 0.55;
        R.drawNote(ctx, x, n.midi, geo, {
          clef, flat: s.flat, color: n.hit ? C.ok : n.missed ? C.bad : col, durPx: n.dur * pps - 4,
          label: showNames ? T.pcName(n.midi, { short: true, flat: s.flat }) : '', glow: active ? '#ffffff' : null,
        });
        ctx.globalAlpha = 1;
      }
    }
    ctx.restore();
    // Notes tenues par l'utilisateur (fantômes sur le curseur)
    PA.input.heldNotes().forEach((m) => R.drawNote(ctx, playX, m, geo, { hollow: true, color: C.user, flat: s && s.flat }));
  }

  // ---------- Infos : accord, note, score ----------
  let lastInfo = '';
  function drawInfo() {
    const s = player.song;
    const held = PA.input.heldNotes();
    let html = '';
    if (S.get('showChords')) {
      if (s) {
        const sounding = player.soundingNotes().map((n) => n.midi);
        const d = T.detectChord(sounding);
        if (d && d.kind === 'chord') html += `<div class="chord-now"><span class="lbl">Accord</span><b>${d.symbol}</b><small>${d.name}${d.inversion > 0 ? ' · ' + d.inversionName : ''}</small></div>`;
      }
      if (held.length) {
        const d = T.detectChord(held);
        const names = held.map((m) => T.noteName(m, { flat: s && s.flat })).join(' ');
        html += `<div class="chord-you"><span class="lbl">Tu joues</span><b>${d ? (d.kind === 'chord' ? d.symbol : d.name) : names}</b><small>${d ? names : ''}</small></div>`;
      }
    }
    if (html !== lastInfo) {
      $('#pChord').innerHTML = html;
      lastInfo = html;
    }
    if (s) {
      const st = player.stats;
      const tot = st.correct + st.wrong + st.missed;
      $('#pStats').textContent = player.practice === 'listen' ? 'Écoute' : `✓ ${st.correct}  ✗ ${st.wrong}${player.wait ? '' : '  ⌀ ' + st.missed}  ·  ${tot ? Math.round((st.correct / tot) * 100) : 100} %  ·  série ${st.streak}`;
      $('#pWaitMsg').hidden = !player.waiting();
    } else {
      $('#pStats').textContent = '';
      $('#pWaitMsg').hidden = true;
    }
  }

  // ---------- Frise du morceau (déplacement, sélection de boucle) ----------
  function drawTimeline() {
    const canvas = $('#pTimeline');
    const { ctx, w, h } = R.setupCanvas(canvas);
    ctx.clearRect(0, 0, w, h);
    const s = player.song;
    if (!s) return;
    const dur = Math.max(1, s.duration);
    const X = (t) => (Math.max(0, t) / dur) * w;
    ctx.fillStyle = '#1d2232';
    R.roundRect(ctx, 0, 0, w, h, 6);
    ctx.fill();
    // Densité des notes
    const cols = Math.floor(w / 3);
    const dens = new Array(cols).fill(0);
    s.notes.forEach((n) => {
      const c = Math.min(cols - 1, Math.floor((n.time / dur) * cols));
      dens[c]++;
    });
    const mx = Math.max(1, ...dens);
    ctx.fillStyle = 'rgba(79,180,255,0.35)';
    dens.forEach((d, i) => {
      const hh = (d / mx) * (h - 6);
      ctx.fillRect(i * 3, h - 3 - hh, 2, hh);
    });
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    s.bars.forEach((b, i) => {
      if (i % 4) return;
      const x = Math.round(X(b.time)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    });
    if (player.loop.b > player.loop.a) {
      ctx.fillStyle = player.loop.on ? 'rgba(255,209,102,0.3)' : 'rgba(255,209,102,0.12)';
      ctx.fillRect(X(player.loop.a), 0, X(player.loop.b) - X(player.loop.a), h);
    }
    ctx.fillStyle = '#fff';
    ctx.fillRect(X(player.t) - 1, 0, 2, h);
    if (V.drag && V.drag.moved) {
      ctx.fillStyle = 'rgba(255,209,102,0.4)';
      ctx.fillRect(Math.min(V.drag.x0, V.drag.x1), 0, Math.abs(V.drag.x1 - V.drag.x0), h);
    }
  }
  function bindTimeline() {
    const c = $('#pTimeline');
    const tAt = (x) => (x / c.getBoundingClientRect().width) * player.song.duration;
    c.addEventListener('pointerdown', (e) => {
      if (!player.song) return;
      const x = e.clientX - c.getBoundingClientRect().left;
      V.drag = { x0: x, x1: x, moved: false };
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener('pointermove', (e) => {
      if (!V.drag) return;
      V.drag.x1 = e.clientX - c.getBoundingClientRect().left;
      if (Math.abs(V.drag.x1 - V.drag.x0) > 6) V.drag.moved = true;
    });
    c.addEventListener('pointerup', () => {
      if (!V.drag) return;
      const d = V.drag;
      V.drag = null;
      const s = player.song;
      if (d.moved) {
        // Sélection d'un passage : on l'aligne sur les mesures.
        const ta = tAt(Math.min(d.x0, d.x1)), tb = tAt(Math.max(d.x0, d.x1));
        const ia = player.barAt(ta), ib = player.barAt(tb);
        player.loop = { on: true, a: s.bars[ia].time, b: s.bars[ib + 1] ? s.bars[ib + 1].time : s.duration };
        player.seek(player.loop.a);
        syncControls();
      } else player.seek(Math.max(player.startTime(), tAt(d.x0) - 0.5));
    });
  }

  function bindKeyboardMouse() {
    const c = $('#pFall');
    let down = null;
    c.addEventListener('pointerdown', (e) => {
      if (!V.layout) return;
      const r = c.getBoundingClientRect();
      const m = V.layout.hit(e.clientX - r.left, e.clientY - r.top, V.kbTop, V.kbH);
      if (m != null) {
        PA.audio.ensure();
        down = m;
        PA.input.noteOn(m, 90, 'mouse');
      }
    });
    const up = () => {
      if (down != null) PA.input.noteOff(down, 'mouse');
      down = null;
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointerleave', up);
  }
})();
