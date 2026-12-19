// Écran « Jouer » : partition défilante, notes qui tombent, clavier, boucle, vitesse,
// mode Accords, repères, entraîneur, enregistrement, impro.
(function () {
  const PA = (window.PA = window.PA || {});
  const T = PA.theory, R = PA.render, S = PA.settings;
  const $ = (s) => document.querySelector(s);
  const player = (PA.player = new PA.Player());
  const C = { ok: '#3ddc84', bad: '#ff5470', user: '#b18cff', A: '#8a90a6', chord: '#c58cff', scale: '#ffe7a3', root: '#ffd166' };

  const V = (PA.play = { free: [], layout: null, lastFrame: 0 });
  const handColor = (h) => (h === 'R' ? S.get('rhColor') : h === 'L' ? S.get('lhColor') : h === 'C' ? C.chord : C.A);
  const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  V.init = function () {
    $('#pPlay').onclick = () => player.toggle();
    $('#pRestart').onclick = () => {
      player.seek(player.loop.on ? player.loopStart() : player.startTime());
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
        if (PA.coach.active) PA.coach.stop();
        player.setPractice(b.dataset.mode);
        syncControls();
      };
    });
    $('#pWait').onchange = (e) => player.setWait(e.target.checked);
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
      player.loop = { on: false, a: 0, b: 0, pre: 0 };
      syncControls();
    };
    [['#pShowStaff', 'showStaff'], ['#pShowNames', 'noteLabels'], ['#pShowChords', 'showChords'], ['#pMetro', 'metronome'], ['#pStaffNames', 'staffNames'], ['#pShowGrid', 'showGrid'], ['#pDrumsMuted', 'drumsMuted'], ['#pEngraved', 'engraved'], ['#pShowFingers', 'showFingers'], ['#pShowHands', 'showHands']].forEach(([sel, key]) => {
      const el = $(sel);
      el.checked = !!S.get(key);
      el.onchange = () => {
        S.set(key, el.checked);
        if (key === 'engraved' || (key === 'showStaff' && el.checked && PA.score.wanted(player.song) && !PA.score.active)) PA.score.load(player.song);
        layoutStage();
      };
    });
    const z = $('#pZoom');
    z.value = S.get('zoom') * 100;
    z.oninput = () => S.set('zoom', z.value / 100);
    $('#pTracks').onclick = () => player.song && PA.app.editTracks(player.song.id);
    $('#pSimplify').onchange = (e) => player.song && PA.app.reloadSong(player.song.id, { simplify: e.target.value });
    $('#pMarkAdd').onclick = addMarker;
    $('#pMarkSel').onchange = (e) => {
      const v = e.target.value;
      e.target.value = '';
      if (!v || !player.song) return;
      const [cmd, idx] = v.split(':');
      const list = PA.markers.get(player.song.id);
      const m = list[+idx];
      if (!m) return;
      if (cmd === 'go') player.seek(m.time);
      else if (cmd === 'loop') {
        const next = list[+idx + 1];
        player.loop = { on: true, a: m.time, b: next ? next.time : player.song.duration, pre: 0 };
        player.seek(m.time);
        syncControls();
      } else if (cmd === 'del') {
        list.splice(+idx, 1);
        PA.markers.set(player.song.id, list);
        renderMarkers();
      }
    };
    $('#pCoachBtn').onclick = () => (PA.coach.active ? PA.coach.stop() : PA.coach.start());
    $('#pHandsBtn').onclick = () => {
      const on = !(S.get('showHands') && S.get('showFingers'));
      S.set('showHands', on);
      S.set('showFingers', on);
      $('#pShowHands').checked = $('#pShowFingers').checked = on;
      syncControls();
    };
    $('#pGridBtn').onclick = showGridDialog;
    $('#pRec').onclick = () => PA.recorder.toggle();
    $('#pRecPlay').onclick = () => (PA.recorder.playing ? PA.recorder.stopPlayback() : PA.recorder.play(false));
    $('#pRecPlayOrig').onclick = () => (PA.recorder.playing ? PA.recorder.stopPlayback() : PA.recorder.play(true));
    $('#pRecExport').onclick = () => PA.recorder.export();
    $('#pRecSave').onclick = () => PA.recorder.saveToLibrary();

    player.on((ev, data) => {
      if (ev === 'state' || ev === 'load') syncControls();
      if (ev === 'end') showResult(data);
      if (ev === 'loop' && PA.coach.active) PA.coach.onLoop(data);
    });
    PA.input.on('noteon', (m, vel) => {
      if (document.body.dataset.view !== 'play') return;
      V.free.push({ midi: m, start: performance.now(), end: null });
      if (player.song && !PA.recorder.playing) player.userNote(m, vel);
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
      const el = document.activeElement;
      if (el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && el.type !== 'range' && el.type !== 'checkbox') return;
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
    player.speed = v / 100;
    V.setSpeedUI(v);
  }
  V.setSpeedUI = (v) => {
    $('#pSpeed').value = v;
    $('#pSpeedVal').textContent = v + ' %';
  };
  function setLoopEdge(which) {
    const s = player.song;
    if (!s) return;
    const bars = s.bars;
    const i = player.barAt(player.t);
    if (which === 'a') {
      player.loop.a = bars[i] ? bars[i].time : 0;
      const j = Math.min(bars.length - 1, i + 4);
      if (player.loop.b <= player.loop.a) player.loop.b = bars[j] && j > i ? bars[j].time : s.duration;
    } else {
      player.loop.b = bars[i + 1] ? bars[i + 1].time : s.duration;
      if (player.loop.a >= player.loop.b) player.loop.a = bars[Math.max(0, i - 3)].time;
    }
    player.loop.on = true;
    player.loop.pre = 0;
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
    player.loop = { on: true, a: a ? a.time : 0, b: b && b !== a ? b.time : s.duration, pre: 0 };
    syncControls();
    player.seek(player.loop.a);
  }
  function barNumber(i) {
    const bars = player.song.bars;
    return bars[0] && bars[0].pickup ? i : i + 1;
  }

  function addMarker() {
    const s = player.song;
    if (!s) return;
    const i = player.barAt(player.t + 0.05);
    const t = s.bars[i] ? s.bars[i].time : player.t;
    const name = prompt('Nom du repère (mesure ' + barNumber(i) + ') :', ['Intro', 'Couplet', 'Refrain', 'Pont', 'Passage difficile', 'Fin'][PA.markers.get(s.id).length % 6]);
    if (!name) return;
    const list = PA.markers.get(s.id).filter((m) => Math.abs(m.time - t) > 0.01);
    list.push({ time: t, name: name.slice(0, 40), bar: barNumber(i) });
    PA.markers.set(s.id, list);
    renderMarkers();
  }
  function renderMarkers() {
    const sel = $('#pMarkSel');
    const s = player.song;
    const list = s ? PA.markers.get(s.id) : [];
    sel.innerHTML = `<option value="">📍 Repères${list.length ? ' (' + list.length + ')' : ''}</option>` + list.map((m, i) => `<optgroup label="${escapeHtml(m.name)} – mes. ${m.bar}"><option value="go:${i}">→ Aller à « ${escapeHtml(m.name)} »</option><option value="loop:${i}">🔁 Boucler ce passage</option><option value="del:${i}">🗑 Supprimer</option></optgroup>`).join('');
  }

  function syncControls() {
    const s = player.song;
    $('#pPlay').textContent = player.playing ? '⏸' : '▶';
    $('#pPlay').title = player.playing ? 'Pause (espace)' : 'Lecture (espace)';
    document.querySelectorAll('#pMode button').forEach((b) => {
      b.classList.toggle('active', b.dataset.mode === player.practice);
      if (b.dataset.mode === 'chords') b.hidden = !(s && s.grid && s.grid.length);
    });
    $('#pWait').checked = player.wait;
    $('#pWait').disabled = player.practice === 'listen';
    const L = player.loop;
    $('#pLoopOn').checked = L.on;
    if (s && L.b > L.a) {
      const ia = player.barAt(L.a), ib = player.barAt(L.b - 0.01);
      $('#pLoopFrom').value = barNumber(ia);
      $('#pLoopTo').value = barNumber(ib);
    }
    $('#pTitle').textContent = s ? s.title + (s.composer ? ' — ' + s.composer : '') : 'Jeu libre';
    // étoile des favoris (pas pour les exercices générés)
    const canFav = !!(s && !s.generated && !s.jam && PA.app.songs && PA.app.songs.some((x) => x.id === s.id));
    $('#pFav').hidden = !canFav;
    if (canFav) {
      const on = PA.favorites.has(s.id);
      $('#pFav').textContent = on ? '★' : '☆';
      $('#pFav').classList.toggle('on', on);
      $('#pFav').title = on ? 'Retirer des favoris' : 'Ajouter aux favoris';
      $('#pFav').onclick = () => {
        const now = PA.favorites.toggle(s.id);
        $('#pFav').textContent = now ? '★' : '☆';
        $('#pFav').classList.toggle('on', now);
        $('#pFav').title = now ? 'Retirer des favoris' : 'Ajouter aux favoris';
        PA.app.toast(now ? '⭐ Ajouté aux favoris' : 'Retiré des favoris', 1500);
      };
    }
    const view = document.querySelector('#view-play');
    view.classList.toggle('free', !s);
    view.classList.toggle('jam', !!(s && s.jam));
    $('#pSimplify').value = (s && s.simplify) || 'full';
    $('#pSimplify').disabled = !s || !!s.generated;
    $('#pCoachBtn').classList.toggle('active', PA.coach.active);
    $('#pHandsBtn').classList.toggle('active', !!(S.get('showHands') && S.get('showFingers')));
    $('#pCoachBtn').disabled = !s || !!s.jam;
    const rec = PA.recorder;
    $('#pRec').classList.toggle('recording', rec.recording);
    $('#pRec').textContent = rec.recording ? '⏹' : '⏺';
    $('#pRec').title = rec.recording ? 'Arrêter l’enregistrement' : 'Enregistrer ma prise';
    ['#pRecPlay', '#pRecPlayOrig', '#pRecExport', '#pRecSave'].forEach((id) => ($(id).disabled = !rec.take || rec.recording));
    $('#pRecPlay').textContent = rec.playing ? '⏹' : '▶';
    $('#pRecPlayOrig').disabled = !rec.take || rec.recording || !s || s.id !== rec.take.meta.songId;
    PA.coach.render();
    renderMarkers();
    PA.system.updateWakeLock();
  }
  V.sync = syncControls;

  function showResult(r) {
    const s = player.song;
    if (player.practice === 'listen' || !r.total) return;
    PA.progress.record('song:' + s.id, { score: r.score });
    if (PA.stats) PA.stats.songPlayed(s.id, r.score);
    const box = $('#pResult');
    box.hidden = false;
    const timing = r.avgAbs != null ? `<br>Rythme : ${r.onTime} % des notes bien en place · écart moyen ${r.avgAbs} ms (${r.avg > 15 ? 'plutôt en retard' : r.avg < -15 ? 'plutôt en avance' : 'bien centré'})` : '';
    const dyn = r.dynAvg != null && Math.abs(r.dynAvg) > 12 ? `<br>Nuances : tu joues en moyenne ${r.dynAvg > 0 ? 'plus fort' : 'plus doucement'} que le morceau` : '';
    box.innerHTML = `<h2>${r.score >= 90 ? '🎉 Superbe !' : r.score >= 70 ? '👏 Bien joué !' : '💪 Continue !'}</h2>
      <p class="big">${r.score} %</p><p>${r.correct} notes justes · ${r.wrong} fausses notes${player.wait ? '' : ' · ' + r.missed + ' oubliées'}<br>Meilleure série : ${r.bestStreak}${timing}${dyn}</p>
      <div class="row center"><button class="btn primary" id="resAgain">↻ Rejouer</button><button class="btn" id="resClose">Fermer</button></div>`;
    $('#resAgain').onclick = () => {
      box.hidden = true;
      player.seek(player.loop.on ? player.loopStart() : player.startTime());
      player.resetStats();
      player.play();
    };
    $('#resClose').onclick = () => (box.hidden = true);
  }

  V.loadSong = function (song) {
    if (PA.coach.active) PA.coach.stop();
    $('#pResult').hidden = true;
    player.loop = { on: false, a: 0, b: 0, pre: 0 };
    if (!song.grid) {
      song.grid = PA.detectGrid(song);
      song.gridNotes = PA.gridNotes(song.grid);
    }
    // doigtés : ceux de la partition, complétés par un calcul automatique
    PA.fingering.assign(song);
    song.handEvents = handEvents(song);
    V.hands = {};
    player.load(song);
    PA.score.load(song);
    if (song.jam) player.setPractice('listen');
    else if (player.practice === 'listen') player.setPractice('R');
    layoutStage();
    syncControls();
  };
  V.freePlay = function () {
    if (PA.coach.active) PA.coach.stop();
    player.pause();
    player.song = null;
    PA.score.load(null);
    $('#pResult').hidden = true;
    layoutStage();
    syncControls();
  };

  // ---------- Grille d'accords ----------
  function showGridDialog() {
    const s = player.song;
    if (!s || !s.grid) return;
    const dlg = $('#gridDlg');
    const bars = s.bars.filter((b) => !b.pickup);
    const cells = bars.map((b, i) => {
      const end = bars[i + 1] ? bars[i + 1].time : s.duration;
      const chords = s.grid.filter((g) => g.time < end - 0.01 && g.end > b.time + 0.01);
      const starting = chords.filter((g) => g.time >= b.time - 0.01);
      const label = starting.map((g) => g.short).join(' · ');
      return `<button class="grid-cell${starting.length ? '' : ' cont'}" data-t="${b.time}"><small>${i + 1}</small>${starting.length ? label : chords.length ? '%' : '–'}</button>`;
    });
    $('#gridBody').innerHTML = `<p class="muted small">${s.generated ? 'Grille du morceau.' : 'Grille estimée automatiquement à partir des notes : vérifie-la à l’oreille !'} « % » = même accord que la mesure précédente. Clique sur une mesure pour t’y placer.</p><div class="grid-cells">${cells.join('')}</div>`;
    $('#gridBody').querySelectorAll('.grid-cell').forEach((c) => (c.onclick = () => {
      player.seek(parseFloat(c.dataset.t));
      dlg.close();
    }));
    $('#gridPractice').onclick = () => {
      dlg.close();
      if (PA.coach.active) PA.coach.stop();
      player.setPractice('chords');
      syncControls();
    };
    $('#gridClose').onclick = () => dlg.close();
    dlg.showModal();
  }

  // ---------- Mise en page ----------
  function keyRange() {
    const mode = S.get('range');
    if (mode === '88') return [21, 108];
    if (mode === '61') return [36, 96];
    const s = player.song;
    if (!s) return [36, 96];
    let [lo, hi] = s.range;
    if (player.practice === 'chords') {
      lo = Math.min(lo, 36);
      hi = Math.max(hi, 77);
    }
    if (s.jam) {
      lo = 36;
      hi = 95;
    }
    lo -= 2;
    hi += 2;
    while (hi - lo < 36) {
      lo -= 1;
      hi += 1;
    }
    while (lo > 21 && T.pc(lo) !== 0 && T.pc(lo) !== 5) lo--;
    while (hi < 108 && T.pc(hi) !== 4 && T.pc(hi) !== 11) hi++;
    return [Math.max(21, lo), Math.min(108, hi)];
  }
  function layoutStage() {
    $('#pStaffWrap').hidden = !S.get('showStaff');
    $('#pStaff').hidden = PA.score.active;
    $('#pStaffWrap').classList.toggle('engraved', PA.score.active || PA.score.loading);
  }
  V.relayout = layoutStage;

  // ---------- Boucle d'animation ----------
  function frame(ts) {
    const dt = V.lastFrame ? Math.min(0.1, (ts - V.lastFrame) / 1000) : 0;
    V.lastFrame = ts;
    if (document.body.dataset.view === 'play') {
      player.update(dt);
      drawFall();
      if (S.get('showStaff')) PA.score.active ? PA.score.update(player.t, player.waiting()) : drawStaff();
      drawTimeline();
      drawInfo();
    } else if (player.playing) player.update(dt);
    if (PA.stats) PA.stats.tick(dt);
    requestAnimationFrame(frame);
  }

  function drawFall() {
    const canvas = $('#pFall');
    const { ctx, w, h } = R.setupCanvas(canvas);
    const [lo, hi] = keyRange();
    const L = new R.KeyLayout(lo, hi).layout(0, w);
    V.layout = L;
    const s0 = player.song;
    const handsOn = !!(S.get('showHands') && s0 && !s0.jam && s0.handEvents);
    const kbH = Math.max(80, Math.min(170, L.ww * 5.2, h * (handsOn ? 0.26 : 0.32)));
    const handH = handsOn ? Math.round(Math.max(50, Math.min(kbH * 0.62, h * 0.16))) : 0;
    const hitY = h - kbH - handH;
    V.kbTop = hitY + 3;
    V.kbH = kbH - 3;
    const bg = ctx.createLinearGradient(0, 0, 0, hitY);
    bg.addColorStop(0, '#0d1018');
    bg.addColorStop(1, '#161a26');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, hitY);
    const s = player.song;
    for (let m = L.lo; m <= L.hi; m++) {
      const r = L.rects[m];
      const pc = T.pc(m);
      if (s && s.highlightPcs && s.highlightPcs.has(pc)) {
        ctx.fillStyle = pc === s.highlightRoot ? 'rgba(255,209,102,0.10)' : 'rgba(255,231,163,0.05)';
        ctx.fillRect(r.x, 0, r.w, hitY);
      }
      if (!r.black && (pc === 0 || pc === 5)) {
        const x = Math.round(r.x) + 0.5;
        ctx.strokeStyle = pc === 0 ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.04)';
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, hitY);
        ctx.stroke();
      }
    }
    const colors = new Map();
    const now = player.t;
    const pps = (hitY / 3) * S.get('zoom');
    const nowMs = performance.now();
    if (s) {
      const tTop = now + hitY / pps;
      ctx.font = '11px system-ui, sans-serif';
      ctx.textAlign = 'left';
      const bars = s.bars;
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
      PA.markers.get(s.id).forEach((m) => {
        const y = hitY - (m.time - now) * pps;
        if (y < 0 || y > hitY) return;
        ctx.fillStyle = '#ffd166';
        ctx.font = 'bold 12px system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText('📍 ' + m.name, 26, y - 4);
      });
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
      if (S.get('showGrid') && s.grid) {
        ctx.font = 'bold 14px system-ui, sans-serif';
        ctx.textAlign = 'right';
        s.grid.forEach((g) => {
          const y = hitY - (g.time - now) * pps;
          if (y < 12 || y > hitY + 2) return;
          ctx.fillStyle = 'rgba(197,140,255,0.9)';
          ctx.fillText(g.short, w - 8, y - 4);
        });
        ctx.textAlign = 'left';
      }
      const chordMode = player.practice === 'chords';
      const drawNotes = (list, isGrid) => {
        const i0 = PA.lowerBound(list, now - 12, (n) => n.time);
        const showNames = S.get('noteLabels'), showFingers = S.get('showFingers') && !isGrid;
        for (let i = i0; i < list.length; i++) {
          const n = list[i];
          if (n.time > tTop) break;
          if (n.hand === 'D' || n.time + n.dur < now - 0.2) continue;
          const r = L.rects[n.midi];
          if (!r) continue;
          const yb = hitY - (n.time - now) * pps;
          const yt = hitY - (n.time + n.dur - now) * pps;
          const practiced = isGrid || (!chordMode && player.isPracticed(n));
          let col = handColor(n.hand);
          const x = r.x + 1.5, ww = r.w - 3;
          ctx.globalAlpha = practiced ? 1 : chordMode ? 0.22 : 0.42;
          if (n.hit) col = R.shade(col, 0.25);
          ctx.fillStyle = col;
          R.roundRect(ctx, x, yt, ww, Math.max(4, yb - yt), Math.min(6, ww / 3));
          ctx.fill();
          if (practiced) {
            ctx.strokeStyle = n.missed ? C.bad : 'rgba(255,255,255,0.55)';
            ctx.lineWidth = n.missed ? 2 : 1;
            ctx.stroke();
          }
          let labelY = Math.min(yb, hitY) - 5;
          if (showFingers && n.finger && (n.hand === 'R' || n.hand === 'L') && ww > 8 && yb > 0 && ctx.globalAlpha > 0.3) {
            const rad = Math.max(6, Math.min(9, ww * 0.42));
            // note courte : le numéro déborde un peu, mais reste lisible
            const cy = Math.min(yb, hitY) - Math.min(rad + 3, Math.max(rad * 0.6, (yb - yt) / 2));
            {
              ctx.beginPath();
              ctx.arc(x + ww / 2, cy, rad, 0, Math.PI * 2);
              ctx.fillStyle = 'rgba(10,12,18,0.82)';
              ctx.fill();
              ctx.fillStyle = n.fingerAuto ? '#ffffff' : '#ffd166';
              ctx.font = `bold ${rad * 1.25}px system-ui, sans-serif`;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(String(n.finger), x + ww / 2, cy + 0.5);
              ctx.textBaseline = 'alphabetic';
              labelY = cy - rad - 4;
            }
          }
          if (showNames && ww > 11 && labelY - yt > 10 && yb > 0 && ctx.globalAlpha > 0.3) {
            ctx.fillStyle = '#0d1018';
            ctx.font = `bold ${Math.min(12, ww * 0.5)}px system-ui, sans-serif`;
            ctx.textAlign = 'center';
            ctx.fillText(T.pcName(n.midi, { short: true, flat: s.flat }).replace('♯', '#').replace('♭', 'b').slice(0, 4), x + ww / 2, labelY);
          }
          ctx.globalAlpha = 1;
          if (n.time <= now + 0.001 && n.time + n.dur > now && (!chordMode || isGrid)) colors.set(n.midi, practiced ? col : R.shade(col, -0.35));
        }
      };
      drawNotes(s.notes, false);
      if (chordMode && s.gridNotes) drawNotes(s.gridNotes, true);
      const g = player.currentGroup();
      if (player.wait && g && !g.done && player.practice !== 'listen') {
        const pulse = 0.55 + 0.45 * Math.sin(nowMs / 160);
        if (g.pcMatch) {
          const idx = s.grid.indexOf(g.chord);
          (s.gridNotes || []).forEach((n) => n.chordIdx === idx && !g.hit.has(T.pc(n.midi)) && colors.set(n.midi, R.shade(C.chord, pulse * 0.3)));
        } else g.notes.forEach((n) => !g.hit.has(n.midi) && colors.set(n.midi, R.shade(handColor(n.hand), pulse * 0.3)));
      }
    }
    V.free = V.free.filter((f) => !f.end || nowMs - f.end < 6000);
    if (!s || s.jam) {
      V.free.forEach((f) => {
        const r = L.rects[f.midi];
        if (!r) return;
        const yb = hitY - ((f.end ? nowMs - f.end : 0) / 1000) * 120;
        const yt = hitY - ((nowMs - f.start) / 1000) * 120;
        const inScale = !s || !s.highlightPcs || s.highlightPcs.has(T.pc(f.midi));
        ctx.fillStyle = R.alpha(inScale ? C.user : '#ff8fa3', 0.8);
        R.roundRect(ctx, r.x + 1.5, yt, r.w - 3, Math.max(3, yb - yt), 4);
        ctx.fill();
      });
    }
    const glow = ctx.createLinearGradient(0, hitY - 14, 0, hitY);
    glow.addColorStop(0, 'rgba(79,180,255,0)');
    glow.addColorStop(1, player.waiting() ? 'rgba(255,209,102,0.45)' : 'rgba(79,180,255,0.25)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, hitY - 14, w, 14);
    if (s && s.highlightPcs) for (let m = L.lo; m <= L.hi; m++) if (s.highlightPcs.has(T.pc(m)) && !colors.has(m)) colors.set(m, T.pc(m) === s.highlightRoot ? C.root : C.scale);
    PA.input.heldNotes().forEach((m) => colors.set(m, colors.has(m) && s && !s.jam ? C.ok : C.user));
    player.flash.forEach((f, m) => {
      if (f.until > nowMs) colors.set(m, f.ok ? C.ok : C.bad);
      else player.flash.delete(m);
    });
    ctx.fillStyle = '#0a0c12';
    ctx.fillRect(0, hitY, w, kbH + handH);
    // numéros des doigts sur les touches à jouer maintenant (ou juste après)
    const targets = handsOn || (S.get('showFingers') && s && s.handEvents) ? handTargets(s, now) : null;
    const marks = new Map();
    if (targets && S.get('showFingers') && !handsOn) ['R', 'L'].forEach((hd) => targets[hd] && targets[hd].notes.forEach((n) => n.finger && marks.set(n.midi, n.finger)));
    R.drawKeyboard(ctx, L, hitY + 3, kbH - 3, colors, { flat: s && s.flat, marks });
    if (handsOn) drawHands(ctx, L, hitY + 3, kbH - 3, handH, targets, w);
  }

  // ---------- Mains ----------
  // Événements de chaque main (notes attaquées ensemble), pour savoir où placer les doigts.
  function handEvents(song) {
    const out = { R: [], L: [] };
    song.notes.forEach((n) => {
      const list = out[n.hand];
      if (!list) return;
      const last = list[list.length - 1];
      if (last && n.time - last.time < 0.035) {
        last.notes.push(n);
        last.end = Math.max(last.end, n.time + n.dur);
      } else list.push({ time: n.time, end: n.time + n.dur, notes: [n] });
    });
    return out;
  }
  // Pour chaque main : les notes à jouer maintenant, ou les prochaines à préparer.
  function handTargets(s, now) {
    const out = {};
    ['R', 'L'].forEach((hd) => {
      const ev = s.handEvents[hd];
      if (!ev || !ev.length) return;
      let i = PA.lowerBound(ev, now - 0.03, (e) => e.time);
      const next = ev[i], prev = ev[i - 1];
      // une note qui sonne encore reste affichée tant que la suivante est loin
      if (prev && prev.end > now && (!next || next.time - now > 0.35)) out[hd] = { ...prev, playing: true };
      else if (next && next.time - now < 6) out[hd] = { ...next, playing: next.time <= now + 0.03 };
      else if (prev) out[hd] = { ...prev, playing: false, rest: true };
    });
    return out;
  }
  // Position des cinq doigts : doigts posés sur leurs touches, les autres à côté, au naturel.
  function fingerTips(L, ev, hd) {
    const x0 = PA.keyX(L.whites[0]);
    const kxToPx = (k) => L.x0 + (k - x0 + 0.5) * L.ww;
    const tips = [null, null, null, null, null, null];
    ev.notes.forEach((n) => {
      if (!n.finger || !L.rects[n.midi]) return;
      const r = L.rects[n.midi];
      tips[n.finger] = { x: r.x + r.w / 2, black: r.black, on: true, n };
    });
    const known = [1, 2, 3, 4, 5].filter((f) => tips[f]);
    if (!known.length) return null;
    const dir = hd === 'R' ? 1 : -1;
    for (let f = 1; f <= 5; f++) {
      if (tips[f]) continue;
      const lo = known.filter((k) => k < f).pop(), hi = known.find((k) => k > f);
      let x;
      if (lo && hi) x = tips[lo].x + ((tips[hi].x - tips[lo].x) * (f - lo)) / (hi - lo);
      else if (lo) x = tips[lo].x + dir * (f - lo) * L.ww * 0.98;
      else x = tips[hi].x - dir * (hi - f) * L.ww * 0.98;
      // un doigt libre se pose au milieu d'une touche blanche
      const k = Math.round((x - L.x0) / L.ww - 0.5) + x0;
      tips[f] = { x: lo && hi ? x : kxToPx(k), black: false, on: false };
    }
    return tips;
  }
  function drawHands(ctx, L, kbTop, kbH, handH, targets, w) {
    const nowMs = performance.now();
    const dt = V.handsT ? Math.min(0.1, (nowMs - V.handsT) / 1000) : 0;
    V.handsT = nowMs;
    const k = 1 - Math.exp(-dt / 0.07);
    const base = kbTop + kbH; // bas du clavier
    ['L', 'R'].forEach((hd) => {
      const ev = targets && targets[hd];
      const tips = ev && fingerTips(L, ev, hd);
      const st = (V.hands[hd] = V.hands[hd] || {});
      if (tips) {
        if (!st.tips) st.tips = tips.map((t) => t && { ...t });
        for (let f = 1; f <= 5; f++) {
          const t = tips[f], c = st.tips[f];
          c.x += (t.x - c.x) * (dt ? k : 1);
          c.on = t.on && !ev.rest;
          c.black = t.black;
        }
        st.playing = ev.playing;
        st.rest = ev.rest;
      }
      if (!st.tips) return;
      const col = handColor(hd);
      const T5 = st.tips;
      const fw = Math.max(6, Math.min(L.ww * 0.62, 22));
      // articulations : sous les doigts longs, resserrées vers le centre de la main
      const mid = (T5[2].x + T5[3].x + T5[4].x + T5[5].x) / 4;
      const knX = [0, 0, 2, 3, 4, 5].map((f) => (f < 2 ? 0 : T5[f].x * 0.62 + (mid + (hd === 'R' ? 1 : -1) * (f - 3.5) * fw * 1.15) * 0.38));
      const kl = Math.min(knX[2], knX[5]) - fw * 0.7, kr = Math.max(knX[2], knX[5]) + fw * 0.7;
      const palmW = kr - kl, cx = (kl + kr) / 2;
      const palmTop = base + handH * 0.28;
      ctx.save();
      ctx.globalAlpha = st.rest ? 0.45 : 1;
      // paume
      ctx.fillStyle = R.alpha(col, 0.26);
      ctx.strokeStyle = R.alpha(col, 0.75);
      ctx.lineWidth = 1.5;
      R.roundRect(ctx, cx - palmW / 2, palmTop, palmW, handH * 1.2, Math.min(palmW / 2.6, handH * 0.8));
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = R.alpha(col, 0.9);
      ctx.font = `bold ${Math.max(10, Math.min(13, handH * 0.22))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(hd === 'R' ? 'Main droite' : 'Main gauche', cx, Math.min(base + handH - 6, palmTop + handH * 0.55));
      // doigts : du haut de la paume jusqu'à la touche
      for (let f = 1; f <= 5; f++) {
        const t = T5[f];
        const thumb = f === 1;
        const kx = thumb ? cx + (hd === 'R' ? -1 : 1) * (palmW * 0.5 - fw * 0.2) : knX[f];
        const ky = thumb ? palmTop + handH * 0.32 : palmTop + 2;
        const tipY = t.on ? (t.black ? kbTop + kbH * 0.42 : kbTop + kbH * 0.74) : kbTop + kbH * (thumb ? 0.9 : 0.82);
        const tx = t.x;
        ctx.lineCap = 'round';
        ctx.strokeStyle = t.on ? R.alpha(col, 0.85) : R.alpha(col, 0.38);
        ctx.lineWidth = thumb ? fw * 1.12 : f === 5 ? fw * 0.86 : fw;
        ctx.beginPath();
        ctx.moveTo(kx, ky);
        ctx.quadraticCurveTo((kx + tx) / 2, ky - (ky - tipY) * 0.35, tx, tipY);
        ctx.stroke();
        // bout du doigt et numéro
        const rad = Math.max(6, Math.min(10, fw * 0.62));
        ctx.beginPath();
        ctx.arc(tx, tipY, rad, 0, Math.PI * 2);
        ctx.fillStyle = t.on ? (st.playing ? '#ffffff' : R.shade(col, 0.45)) : 'rgba(10,12,18,0.78)';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = t.on ? col : R.alpha(col, 0.6);
        ctx.stroke();
        ctx.fillStyle = t.on ? '#0d1018' : R.alpha('#ffffff', 0.75);
        ctx.font = `bold ${rad * 1.25}px system-ui, sans-serif`;
        ctx.textBaseline = 'middle';
        ctx.fillText(String(f), tx, tipY + 0.5);
        ctx.textBaseline = 'alphabetic';
      }
      ctx.restore();
    });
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
      if (S.get('showGrid') && s.grid) {
        ctx.font = `bold ${Math.max(11, geo.g * 1.2)}px system-ui, sans-serif`;
        ctx.fillStyle = C.chord;
        ctx.textAlign = 'left';
        s.grid.forEach((g) => {
          if (g.time < t0 - 2 || g.time > t1) return;
          ctx.fillText(g.short, playX + (g.time - now) * pps + 2, geo.g * 1.4);
        });
      }
      const notes = s.notes;
      const i0 = PA.lowerBound(notes, t0 - 4, (n) => n.time);
      const showNames = S.get('staffNames');
      let lastTime = -1, lastStep = { T: -99, B: -99 }, lastShift = { T: false, B: false };
      for (let i = i0; i < notes.length && notes[i].time <= t1; i++) {
        const n = notes[i];
        if (n.hand === 'D' || n.time + n.dur < t0) continue;
        const practiced = player.isPracticed(n);
        const col = practiced || player.practice === 'listen' ? handColor(n.hand) : C.A;
        const clef = n.staff || R.clefFor(n.midi, n.hand === 'A' ? null : n.hand);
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
        if (n.finger && S.get('showFingers')) {
          ctx.fillStyle = n.fingerAuto ? '#e6e8f0' : '#ffd166';
          ctx.font = `bold ${Math.max(9, geo.g * 0.9)}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          const y = (clef === 'T' ? geo.yT : geo.yB)(pos.step);
          ctx.fillText(String(n.finger), x, clef === 'T' ? y - geo.g * 1.4 : y + geo.g * 2.1);
        }
        ctx.globalAlpha = 1;
      }
    }
    ctx.restore();
    PA.input.heldNotes().forEach((m) => R.drawNote(ctx, playX, m, geo, { hollow: true, color: C.user, flat: s && s.flat }));
  }

  // ---------- Infos : accord, score, rythme, nuances ----------
  let lastInfo = '';
  function drawInfo() {
    const s = player.song;
    const held = PA.input.heldNotes();
    let html = '';
    if (s && s.jam) html += `<div class="chord-now"><span class="lbl">Improvise avec</span><b>${s.scaleName}</b><small>touches jaunes = notes de la gamme</small></div>`;
    if (S.get('showChords')) {
      if (s) {
        let label = null;
        if (s.grid && (player.practice === 'chords' || s.generated)) {
          const g = s.grid.find((c) => c.time <= player.t + 0.01 && c.end > player.t);
          if (g) label = { symbol: g.symbol, name: T.chordLongName(g.root, g.type), inv: '' };
        }
        if (!label) {
          const d = T.detectChord(player.soundingNotes().map((n) => n.midi));
          if (d && d.kind === 'chord') label = { symbol: d.symbol, name: d.name, inv: d.inversion > 0 ? ' · ' + d.inversionName : '' };
        }
        if (label) html += `<div class="chord-now"><span class="lbl">Accord</span><b>${label.symbol}</b><small>${label.name}${label.inv}</small></div>`;
        if ((player.practice === 'chords' || s.generated) && s.grid) {
          const i = s.grid.findIndex((c) => c.time > player.t + 0.01);
          if (i >= 0) html += `<div class="chord-next"><span class="lbl">Ensuite</span><b>${s.grid[i].short}</b></div>`;
        }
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
    const fb = $('#pFeedback');
    if (s && !s.jam) {
      const st = player.stats;
      const tot = st.correct + st.wrong + st.missed;
      $('#pStats').textContent = player.practice === 'listen' ? 'Écoute' : `✓ ${st.correct}  ✗ ${st.wrong}${player.wait ? '' : '  ⌀ ' + st.missed}  ·  ${tot ? Math.round((st.correct / tot) * 100) : 100} %  ·  série ${st.streak}`;
      $('#pWaitMsg').hidden = !player.waiting();
      const now = performance.now();
      let txt = '';
      const lt = player.lastTiming;
      if (lt && now - lt.at < 1200 && !player.wait) {
        const a = Math.abs(lt.ms);
        txt += a <= 70 ? '<span class="ok">⏱ Pile à l’heure</span>' : `<span class="${a > 160 ? 'bad' : 'warn'}">⏱ ${lt.ms > 0 ? 'En retard' : 'En avance'} de ${a} ms</span>`;
      }
      const ld = player.lastDyn;
      if (ld && now - ld.at < 1200 && Math.abs(ld.d) > 25) txt += `<span class="warn">${ld.d > 0 ? '🔊 Joue plus doux' : '🔈 Joue plus fort'}</span>`;
      if (fb.dataset.v !== txt) {
        fb.innerHTML = txt;
        fb.dataset.v = txt;
      }
    } else {
      $('#pStats').textContent = s && s.jam ? 'Impro libre' : '';
      $('#pWaitMsg').hidden = true;
      if (fb.dataset.v) {
        fb.innerHTML = '';
        fb.dataset.v = '';
      }
    }
  }

  // ---------- Frise du morceau ----------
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
    const cols = Math.floor(w / 3);
    if (!s._dens || s._dens.length !== cols) {
      const dens = new Array(cols).fill(0);
      s.notes.forEach((n) => n.hand !== 'D' && dens[Math.min(cols - 1, Math.floor((n.time / dur) * cols))]++);
      s._dens = dens;
    }
    const mx = Math.max(1, ...s._dens);
    ctx.fillStyle = 'rgba(79,180,255,0.35)';
    s._dens.forEach((d, i) => {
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
    PA.markers.get(s.id).forEach((m) => {
      const x = X(m.time);
      ctx.fillStyle = '#ffd166';
      ctx.beginPath();
      ctx.moveTo(x - 5, 0);
      ctx.lineTo(x + 5, 0);
      ctx.lineTo(x, 8);
      ctx.fill();
    });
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
        const ta = tAt(Math.min(d.x0, d.x1)), tb = tAt(Math.max(d.x0, d.x1));
        const ia = player.barAt(ta), ib = player.barAt(tb);
        player.loop = { on: true, a: s.bars[ia].time, b: s.bars[ib + 1] ? s.bars[ib + 1].time : s.duration, pre: 0 };
        player.seek(player.loop.a);
        syncControls();
      } else player.seek(Math.max(player.startTime(), tAt(d.x0) - 0.5));
    });
  }

  // Clavier à l'écran : souris et multi-touch.
  function bindKeyboardMouse() {
    const c = $('#pFall');
    const downs = new Map();
    c.addEventListener('pointerdown', (e) => {
      if (!V.layout) return;
      const r = c.getBoundingClientRect();
      const m = V.layout.hit(e.clientX - r.left, e.clientY - r.top, V.kbTop, V.kbH);
      if (m != null) {
        PA.audio.ensure();
        downs.set(e.pointerId, m);
        PA.input.noteOn(m, 90, 'mouse');
      }
    });
    const up = (e) => {
      const m = downs.get(e.pointerId);
      if (m != null) PA.input.noteOff(m, 'mouse');
      downs.delete(e.pointerId);
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('pointerleave', up);
  }
})();
