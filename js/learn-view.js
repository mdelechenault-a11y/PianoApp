// Écran « Apprendre » : liste des leçons et moteur d'exercices.
(function () {
  const PA = (window.PA = window.PA || {});
  const T = PA.theory, R = PA.render;
  const $ = (s) => document.querySelector(s);

  const C = { hint: '#ffd166', ok: '#3ddc84', bad: '#ff5470', user: '#b18cff', target: '#4fb4ff', done: '#2fae6a' };

  const V = (PA.learn = {
    lesson: null,
    steps: [],
    i: 0,
    seqPos: 0,
    mistakes: 0,
    stepMistake: false,
    hint: false,
    results: [],
    opts: {},
    flash: new Map(),
    preview: null,
    attemptBad: false,
    finished: false,
  });

  V.init = function () {
    renderList();
    PA.input.on('noteon', (m) => V.active() && onNote(m));
    PA.input.on('noteoff', () => V.active() && evalChord());
    $('#lHint').onclick = () => {
      V.hint = true;
      if (!V.stepMistake) V.stepUsedHint = true;
      draw();
    };
    $('#lListen').onclick = playExample;
    $('#lSkip').onclick = () => {
      V.stepMistake = true;
      next();
    };
    $('#lRestart').onclick = () => startLesson(V.lesson);
    $('#lBack').onclick = () => showList();
    window.addEventListener('resize', () => V.active() && draw());
  };
  V.active = () => document.body.dataset.view === 'learn' && V.lesson && !V.finished;
  // Quand on quitte l'écran : on arrête les exercices en cours (rythme, chrono).
  V.leave = function () {
    stopRhythm();
    if (V.timer && V.timer.start && !V.finished) {
      V.token++;
      clearInterval(V.timer.h);
      V.timer = null;
      if (V.lesson) startLesson(V.lesson);
    }
  };

  function renderList() {
    const box = $('#lessonList');
    const chapters = {};
    PA.lessons.forEach((l) => (chapters[l.chapter] = chapters[l.chapter] || []).push(l));
    box.innerHTML = Object.entries(chapters)
      .map(([chName, ls]) => `<div class="chapter"><h3>${chName}</h3>${ls.map((l) => {
        const p = PA.progress.get('lesson:' + l.id);
        const stars = l.launch ? '▶' : p ? (l.timed ? '🏆 ' + (p.best || 0) + ' ' : '') + '★'.repeat(p.stars || 0) + '☆'.repeat(3 - (p.stars || 0)) : '';
        return `<button class="lesson-item${V.lesson && V.lesson.id === l.id ? ' current' : ''}" data-id="${l.id}"><span>${l.title}</span><span class="stars">${stars}</span></button>`;
      }).join('')}</div>`)
      .join('');
    box.querySelectorAll('.lesson-item').forEach((b) => (b.onclick = () => openLesson(PA.lessons.find((l) => l.id === b.dataset.id))));
  }
  V.renderList = renderList;

  function showList() {
    stopRhythm();
    if (V.timer) clearInterval(V.timer.h);
    V.token = (V.token || 0) + 1;
    document.querySelector('#view-learn').classList.remove('in-lesson');
    V.lesson = null;
    renderList();
  }

  function openLesson(l) {
    V.lesson = l;
    V.opts = {};
    (l.options || []).forEach((o) => (V.opts[o.id] = o.def));
    document.querySelector('#view-learn').classList.add('in-lesson');
    $('#lTitle').textContent = l.title;
    $('#lIntro').innerHTML = l.intro || '';
    renderOptions();
    startLesson(l);
    renderList();
  }
  V.openLesson = (id) => openLesson(PA.lessons.find((l) => l.id === id));

  function renderOptions() {
    const l = V.lesson;
    const box = $('#lOptions');
    if (!l.options) {
      box.innerHTML = '';
    } else {
      box.innerHTML = l.options.map((o) => {
        if (o.type === 'tonic')
          return `<label>${o.label} <select data-opt="${o.id}">${T.TONICS.map((t) => `<option value="${t.pc}"${t.pc === V.opts[o.id] ? ' selected' : ''}>${T.spelledName(t)}</option>`).join('')}</select></label>`;
        if (o.type === 'select')
          return `<label>${o.label} <select data-opt="${o.id}">${o.values.map(([v, n]) => `<option value="${v}"${v === V.opts[o.id] ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`;
        if (o.type === 'check') return `<label><input type="checkbox" data-opt="${o.id}"${V.opts[o.id] ? ' checked' : ''}> ${o.label}</label>`;
        return '';
      }).join('');
      box.querySelectorAll('[data-opt]').forEach((el) => {
        el.onchange = () => {
          const o = l.options.find((x) => x.id === el.dataset.opt);
          V.opts[o.id] = o.type === 'tonic' ? parseInt(el.value, 10) : o.type === 'check' ? el.checked : el.value;
          renderExtra();
          startLesson(l);
        };
      });
    }
    renderExtra();
  }
  function renderExtra() {
    const ex = $('#lExtra');
    ex.innerHTML = V.lesson.extra ? V.lesson.extra(V.opts) : '';
    ex.querySelectorAll('[data-preview]').forEach((b) => {
      b.onclick = () => {
        const notes = b.dataset.preview.split(',').map(Number);
        V.preview = { notes, until: performance.now() + 1600 };
        PA.audio.ensure();
        PA.sound.preview(notes, 1.3, notes.length === 1 ? 0 : 0.04);
        draw();
        setTimeout(draw, 1650);
      };
    });
  }

  function startLesson(l) {
    V.token = (V.token || 0) + 1;
    stopRhythm();
    if (V.timer) clearInterval(V.timer.h);
    V.timer = null;
    V.results = [];
    V.finished = false;
    if (l.launch) return showLaunch(l);
    V.steps = l.build(V.opts);
    V.i = 0;
    if (l.timed) V.timer = { limit: l.timed, start: null, h: null };
    $('#lSummary').hidden = true;
    $('#lStage').hidden = false;
    startStep();
  }

  // Leçons qui ouvrent l'écran « Jouer » (accompagnement, improvisation).
  function showLaunch(l) {
    V.finished = true;
    V.steps = [];
    $('#lStage').hidden = true;
    const sum = $('#lSummary');
    sum.hidden = false;
    sum.innerHTML = `<h2>🎹 Prêt ?</h2><p>L’appli va créer un morceau d’entraînement avec ces réglages et l’ouvrir dans l’écran <b>Jouer</b>.${l.id === 'jam' ? ' Elle joue tout l’accompagnement : à toi d’inventer la mélodie avec les notes surlignées.' : ' Tu pourras y choisir la main, la vitesse et la boucle.'}</p>
      <div class="row center"><button class="btn primary" id="lLaunch">▶ Lancer</button></div>`;
    $('#lLaunch').onclick = () => {
      PA.audio.ensure();
      const song = l.launch(V.opts);
      PA.progress.record('lesson:' + l.id, { score: 100, stars: 0 });
      if (PA.stats) PA.stats.lessonDone();
      PA.play.loadSong(song);
      if (l.launchPractice) PA.player.setPractice(l.launchPractice);
      if (l.launchSpeed) PA.play.setSpeedUI(Math.round(l.launchSpeed * 100));
      PA.play.sync();
      PA.app.show('play');
    };
    renderList();
  }

  function step() {
    return V.steps[V.i];
  }

  function startStep() {
    const s = step();
    V.seqPos = 0;
    V.stepMistake = false;
    V.stepUsedHint = false;
    V.hint = !!s.hintAlways;
    V.attemptBad = false;
    V.solved = false;
    $('#lPrompt').innerHTML = s.prompt;
    $('#lSub').innerHTML = s.sub || '';
    setFeedback('', '');
    $('#lProgress').style.width = (V.i / V.steps.length) * 100 + '%';
    $('#lCount').textContent = V.i + 1 + ' / ' + V.steps.length;
    $('#lListen').hidden = !s.example;
    $('#lHint').hidden = s.mode === 'choice' || s.mode === 'rhythm';
    const choices = $('#lChoices');
    stopRhythm();
    if (V.timer) updateTimer();
    if (s.mode === 'rhythm') {
      V.rh = { state: 'idle', taps: [] };
      choices.hidden = false;
      choices.innerHTML = '<button class="btn primary choice" id="lRhythmGo">▶ À toi</button>';
      $('#lRhythmGo').onclick = startRhythm;
    } else if (s.mode === 'choice') {
      choices.hidden = false;
      choices.innerHTML = s.choices.map((c, k) => `<button class="btn choice" data-k="${k}">${c.label}</button>`).join('');
      choices.querySelectorAll('.choice').forEach((b) => (b.onclick = () => onChoice(b, s.choices[+b.dataset.k])));
      if (s.autoPlay) setTimeout(playExample, 300);
    } else {
      choices.hidden = true;
      choices.innerHTML = '';
      if (s.autoPlay) {
        const tok = V.token, idx = V.i;
        setTimeout(() => tok === V.token && idx === V.i && playExample(), 400);
      }
    }
    draw();
  }

  function playExample() {
    const s = step();
    if (!s || !s.example) return;
    PA.audio.ensure();
    const ex = s.example;
    if (ex.rhythm) return playRhythmExample(s);
    if (ex.chords) {
      const tok = V.token;
      ex.chords.forEach((c, i) => setTimeout(() => tok === V.token && PA.sound.preview(c, ex.dur * 0.95, 0.01), i * ex.dur * 1000));
      return;
    }
    if (ex.chord) PA.sound.preview(ex.notes, 1.5, 0.02);
    else PA.sound.preview(ex.notes, 0.45, ex.arpeggio || 0.4);
  }

  function setFeedback(text, cls) {
    const f = $('#lFeedback');
    f.innerHTML = text;
    f.className = 'feedback ' + (cls || '');
  }

  function mistake(msg, midi) {
    if (!V.stepMistake) V.stepMistake = true;
    if (midi != null) V.flash.set(midi, { ok: false, until: performance.now() + 400 });
    setFeedback(msg, 'bad');
    // Après une erreur, on montre l'aide si l'élève en a besoin.
    V.errCount = (V.errCount || 0) + 1;
    draw();
  }

  function success() {
    if (V.solved) return;
    V.solved = true;
    const s = step();
    V.results.push(!V.stepMistake && !V.stepUsedHint);
    setFeedback('✓ ' + (V.stepMistake ? 'C’est ça !' : pick(['Bravo !', 'Parfait !', 'Excellent !', 'Très bien !'])) + (s.reveal ? ' <span class="muted">' + s.reveal + '</span>' : ''), 'ok');
    if (s.revealNotes) V.preview = { notes: s.revealNotes, until: performance.now() + 1200 };
    draw();
    const tok = V.token, idx = V.i;
    setTimeout(() => tok === V.token && idx === V.i && next(), V.timer ? 200 : s.mode === 'choice' ? 1300 : s.mode === 'rhythm' ? 1600 : 900);
  }
  function pick(a) {
    return a[Math.floor(Math.random() * a.length)];
  }

  function next() {
    if (!V.lesson) return;
    if (!V.solved) V.results.push(false);
    V.i++;
    if (V.i >= V.steps.length || (V.timer && V.timer.start && performance.now() - V.timer.start >= V.timer.limit * 1000)) return finish();
    startStep();
  }

  function finish() {
    V.finished = true;
    stopRhythm();
    if (V.timer) clearInterval(V.timer.h);
    if (PA.stats) PA.stats.lessonDone();
    if (V.timer) return finishTimed();
    const ok = V.results.filter(Boolean).length;
    const pct = Math.round((ok / V.steps.length) * 100);
    const stars = pct >= 90 ? 3 : pct >= 70 ? 2 : pct >= 40 ? 1 : 0;
    const old = PA.progress.get('lesson:' + V.lesson.id);
    PA.progress.record('lesson:' + V.lesson.id, { score: pct, stars: Math.max(stars, (old && old.stars) || 0) });
    $('#lProgress').style.width = '100%';
    $('#lStage').hidden = true;
    const sum = $('#lSummary');
    sum.hidden = false;
    const idx = PA.lessons.indexOf(V.lesson);
    const nextL = PA.lessons[idx + 1];
    sum.innerHTML = `<div class="big-stars">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</div>
      <h2>${pct >= 90 ? 'Superbe !' : pct >= 70 ? 'Bien joué !' : pct >= 40 ? 'Pas mal, continue !' : 'Il faut encore t’entraîner'}</h2>
      <p>${ok} réussite${ok > 1 ? 's' : ''} du premier coup sur ${V.steps.length} (${pct} %).</p>
      <div class="row center"><button class="btn" id="sumAgain">↻ Recommencer</button>${nextL ? `<button class="btn primary" id="sumNext">Leçon suivante : ${nextL.title} →</button>` : ''}</div>`;
    $('#sumAgain').onclick = () => startLesson(V.lesson);
    if (nextL) $('#sumNext').onclick = () => openLesson(nextL);
    renderList();
  }

  function onNote(m) {
    const s = step();
    if (!s || V.solved) return;
    if (V.timer && !V.timer.start) startTimer();
    if (s.mode === 'rhythm') return onRhythmTap(m);
    if (s.mode === 'seq') {
      const t = s.targets[V.seqPos];
      const ok = t.midi != null ? m === t.midi : T.pc(m) === t.pc;
      if (ok) {
        V.flash.set(m, { ok: true, until: performance.now() + 250 });
        V.seqPos++;
        if (V.seqPos >= s.targets.length) success();
        else {
          setFeedback(V.seqPos + ' / ' + s.targets.length, '');
          draw();
        }
      } else {
        const want = t.midi != null ? T.noteName(t.midi) : T.pcName(t.pc);
        let msg = 'Tu as joué <b>' + T.noteName(m) + '</b>';
        if (t.midi != null && T.pc(m) === t.pc) msg += ' : bonne note, mais <b>mauvaise octave</b>';
        else if (s.staff || s.targets.length > 1) msg += '. Réessaie !';
        else msg += ', on cherche <b>' + want + '</b>';
        mistake(msg, m);
      }
    } else if (s.mode === 'chord') {
      evalChord();
    }
    draw();
  }

  function evalChord() {
    const s = step();
    if (!s || s.mode !== 'chord' || V.solved) return draw();
    const held = PA.input.heldNotes();
    if (!held.length) {
      V.attemptBad = false;
      return draw();
    }
    const pcs = new Set(held.map(T.pc));
    const want = new Set(s.pcs);
    const same = pcs.size === want.size && [...want].every((p) => pcs.has(p));
    const bassOk = s.bass == null || T.pc(held[0]) === s.bass;
    if (same && bassOk) return success();
    const extra = [...pcs].some((p) => !want.has(p));
    if ((extra || (same && !bassOk)) && held.length >= s.pcs.length && !V.attemptBad) {
      V.attemptBad = true;
      const d = T.detectChord(held);
      let msg = 'Tu joues ' + held.map((m) => T.pcName(T.pc(m), { short: true })).join(' – ');
      if (d && d.kind === 'chord') msg += ' = <b>' + d.symbol + '</b>';
      if (same && !bassOk) msg = 'Bonnes notes, mais la basse doit être <b>' + T.pcName(s.bass, { short: true }) + '</b>';
      mistake(msg);
    }
    draw();
  }

  function onChoice(btn, c) {
    if (V.solved) return;
    if (c.ok) {
      btn.classList.add('ok');
      success();
    } else {
      btn.classList.add('bad');
      mistake('Non… écoute encore une fois.');
      playExample();
    }
  }

  // ---------- Dessin ----------
  function draw() {
    if (!V.lesson || V.finished) return;
    const s = step();
    if (!s) return;
    drawStaff(s);
    drawKeys(s);
  }
  V.draw = draw;

  function drawStaff(s) {
    if (s.mode === 'rhythm') return drawRhythm(s);
    const canvas = $('#lStaff');
    const showStaff = !!s.staff;
    canvas.parentElement.hidden = !showStaff;
    if (!showStaff) return;
    const { ctx, w, h } = R.setupCanvas(canvas);
    ctx.clearRect(0, 0, w, h);
    let clef = s.clef || (s.staff.some((n) => n.midi < 60) && s.staff.some((n) => n.midi >= 60) ? 'G' : s.staff[0].midi >= 60 ? 'T' : 'B');
    if (clef === 'G') clef = null;
    const geo = R.staffGeometry(0, h, clef);
    R.drawStaves(ctx, 10, w - 10, geo);
    const n = s.staff.length;
    const x0 = 90, x1 = w - 40;
    const dx = n > 1 ? Math.min(70, (x1 - x0) / (n - 1)) : 0;
    const startX = n > 1 ? x0 + (x1 - x0 - dx * (n - 1)) / 2 : (x0 + x1) / 2;
    const chordMode = s.mode === 'chord';
    s.staff.forEach((nt, i) => {
      const x = chordMode ? (x0 + x1) / 2 : startX + i * dx;
      let color = '#e6e8f0';
      if (s.mode === 'seq' && s.targets.length > 1) {
        if (i < V.seqPos) color = C.ok;
        else if (i === V.seqPos) color = C.target;
      }
      if (V.solved) color = C.ok;
      const showName = V.solved || (s.labels !== 'none' && !V.lesson.reading && PA.settings.get('staffNames'));
      const label = showName ? (nt.spelled ? T.spelledName(nt.spelled, { short: true }) : T.pcName(T.pc(nt.midi), { short: true })) : '';
      R.drawNote(ctx, x, nt.midi, geo, { clef: clef || R.clefFor(nt.midi), spelled: nt.spelled, color, label, labelSide: chordMode ? 'right' : null, glow: !chordMode && i === V.seqPos && !V.solved && s.targets.length > 1 ? C.target : null });
    });
    // Notes tenues par l'élève, en fantôme à droite.
    const held = PA.input.heldNotes();
    if (held.length && !chordMode && n === 1) {
      held.forEach((m) => R.drawNote(ctx, x1 + 5, m, geo, { clef: clef || R.clefFor(m), hollow: true, color: C.user }));
    }
  }

  function drawKeys(s) {
    const canvas = $('#lKeys');
    const { ctx, w, h } = R.setupCanvas(canvas);
    ctx.clearRect(0, 0, w, h);
    const rg = V.lesson.range || (s.mode === 'chord' && s.bass != null ? [36, 84] : [48, 84]);
    const L = new R.KeyLayout(rg[0], rg[1]).layout(4, w - 8);
    V.layout = L;
    const colors = new Map();
    const now = performance.now();
    if (V.hint && s.hint) s.hint.forEach((m) => colors.set(m, C.hint));
    if (s.mode === 'seq' && s.targets.length > 1 && V.hint) {
      s.targets.forEach((t, i) => {
        if (t.midi == null) return;
        if (i < V.seqPos) colors.set(t.midi, C.done);
        else if (i === V.seqPos) colors.set(t.midi, C.target);
      });
    }
    if (V.preview && V.preview.until > now) V.preview.notes.forEach((m) => colors.set(m, C.target));
    PA.input.heldNotes().forEach((m) => colors.set(m, C.user));
    V.flash.forEach((f, m) => {
      if (f.until > now) colors.set(m, f.ok ? C.ok : C.bad);
      else V.flash.delete(m);
    });
    if (V.solved && s.mode === 'chord') PA.input.heldNotes().forEach((m) => colors.set(m, C.ok));
    let labels = PA.settings.get('keyLabels');
    let forceLabels = null;
    if (s.labels === 'scale' && s.hint) forceLabels = new Set(s.hint);
    if (V.lesson.reading) labels = 'none';
    const marks = V.hint && s.marks ? s.marks : null;
    R.drawKeyboard(ctx, L, 4, h - 6, colors, { labels, forceLabels, marks });
    if (V.flash.size) requestAnimationFrame(draw);
  }

  // ---------- Défis chronométrés ----------
  function startTimer() {
    const tok = V.token;
    V.timer.start = performance.now();
    V.timer.h = setInterval(() => {
      if (tok !== V.token || !V.timer) return;
      updateTimer();
      if (performance.now() - V.timer.start >= V.timer.limit * 1000) {
        clearInterval(V.timer.h);
        finish();
      }
    }, 200);
  }
  function updateTimer() {
    const T0 = V.timer;
    const left = T0.start ? Math.max(0, Math.ceil(T0.limit - (performance.now() - T0.start) / 1000)) : T0.limit;
    const ok = V.results.filter(Boolean).length;
    $('#lCount').innerHTML = `<b class="timer${left <= 10 && T0.start ? ' urgent' : ''}">⏱ ${left} s</b> · ✓ ${ok}${T0.start ? '' : ' · le chrono démarre à ta première note'}`;
    $('#lProgress').style.width = (T0.start ? ((performance.now() - T0.start) / 1000 / T0.limit) * 100 : 0) + '%';
  }
  function finishTimed() {
    const l = V.lesson;
    const ok = V.results.filter(Boolean).length;
    const tries = V.results.length;
    const [s1, s2, s3] = l.starAt || [10, 20, 30];
    const stars = ok >= s3 ? 3 : ok >= s2 ? 2 : ok >= s1 ? 1 : 0;
    const old = PA.progress.get('lesson:' + l.id) || {};
    const record = ok > (old.best || 0);
    PA.progress.record('lesson:' + l.id, { score: ok, stars: Math.max(stars, old.stars || 0) });
    $('#lProgress').style.width = '100%';
    $('#lStage').hidden = true;
    const sum = $('#lSummary');
    sum.hidden = false;
    sum.innerHTML = `<div class="big-stars">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</div>
      <h2>${record ? '🏆 Nouveau record !' : ok >= s2 ? 'Bien joué !' : 'Continue, ça vient !'}</h2>
      <p><b>${ok}</b> bonne${ok > 1 ? 's' : ''} réponse${ok > 1 ? 's' : ''} en ${l.timed} s${tries > ok ? ' (' + (tries - ok) + ' erreur' + (tries - ok > 1 ? 's' : '') + ')' : ''}. Record : <b>${Math.max(ok, old.best || 0)}</b>.</p>
      <p class="muted small">Étoiles : ★ dès ${s1}, ★★ dès ${s2}, ★★★ dès ${s3}.</p>
      <div class="row center"><button class="btn primary" id="sumAgain">↻ Rejouer</button></div>`;
    $('#sumAgain').onclick = () => startLesson(l);
    renderList();
  }

  // ---------- Lecture rythmique ----------
  const rhythmTotal = (s) => s.pattern.reduce((a, x) => a + x.d, 0);
  function onsets(s) {
    const out = [];
    let b = 0;
    s.pattern.forEach((x, i) => {
      if (!x.rest) out.push({ beat: b, i });
      b += x.d;
    });
    return out;
  }
  function stopRhythm() {
    if (V.rh && V.rh.timers) V.rh.timers.forEach(clearTimeout);
    if (V.rh) {
      V.rh.timers = [];
      if (V.rh.state === 'count' || V.rh.state === 'run' || V.rh.state === 'demo') V.rh.state = 'idle';
    }
    PA.audio.allOff && PA.audio.allOff('t');
  }
  // Programme les clics du métronome (décompte + mesure) et renvoie l'heure (ms) du 1er temps.
  function scheduleClicks(s, countIn) {
    const ctx = PA.audio.ensure();
    const beatMs = 60000 / s.bpm;
    const lead = 0.15;
    const total = rhythmTotal(s);
    for (let k = 0; k < countIn + total; k++) {
      const at = ctx.currentTime + lead + (k * beatMs) / 1000;
      const inBar = k < countIn ? k : (k - countIn) % s.beatsPerBar;
      PA.audio.click(inBar === 0, at);
    }
    return performance.now() + lead * 1000 + countIn * beatMs;
  }
  function startRhythm() {
    const s = step();
    stopRhythm();
    PA.audio.ensure();
    const beatMs = 60000 / s.bpm;
    const t0 = scheduleClicks(s, 4);
    const tok = V.token, idx = V.i;
    V.rh = { state: 'count', t0, beatMs, taps: [], timers: [], res: null };
    setFeedback('Écoute le décompte : 1, 2, 3, 4…', '');
    $('#lRhythmGo').disabled = true;
    V.rh.timers.push(setTimeout(() => tok === V.token && idx === V.i && (V.rh.state = 'run'), t0 - performance.now()));
    V.rh.timers.push(setTimeout(() => tok === V.token && idx === V.i && evalRhythm(), t0 - performance.now() + (rhythmTotal(s) + 0.6) * beatMs));
    animRhythm();
  }
  function playRhythmExample(s) {
    stopRhythm();
    const beatMs = 60000 / s.bpm;
    const t0 = scheduleClicks(s, 4);
    V.rh = { state: 'demo', t0, beatMs, taps: [], timers: [], res: null };
    const tok = V.token;
    onsets(s).forEach((o) => {
      const x = s.pattern[o.i];
      V.rh.timers.push(setTimeout(() => tok === V.token && PA.audio.noteOn(72, 85, 't'), t0 - performance.now() + o.beat * beatMs));
      V.rh.timers.push(setTimeout(() => tok === V.token && PA.audio.noteOff(72, 't'), t0 - performance.now() + (o.beat + x.d * 0.9) * beatMs));
    });
    V.rh.timers.push(setTimeout(() => tok === V.token && V.rh && V.rh.state === 'demo' && ((V.rh.state = 'idle'), draw()), t0 - performance.now() + rhythmTotal(s) * beatMs + 200));
    animRhythm();
  }
  function animRhythm() {
    draw();
    if (V.rh && (V.rh.state === 'count' || V.rh.state === 'run' || V.rh.state === 'demo')) requestAnimationFrame(animRhythm);
  }
  function onRhythmTap() {
    const R0 = V.rh;
    if (!R0 || (R0.state !== 'count' && R0.state !== 'run')) return;
    const t = performance.now() - (PA.settings.get('latency') || 0);
    R0.taps.push({ beat: (t - R0.t0) / R0.beatMs });
  }
  function evalRhythm() {
    const s = step();
    const R0 = V.rh;
    R0.state = 'done';
    const exp = onsets(s).map((o) => Object.assign({ hit: null }, o));
    const tol = Math.max(0.22, 120 / R0.beatMs);
    const devs = [];
    let extra = 0;
    R0.taps.forEach((tp) => {
      let best = null;
      exp.forEach((e) => {
        if (e.hit == null && Math.abs(tp.beat - e.beat) <= tol && (!best || Math.abs(tp.beat - e.beat) < Math.abs(tp.beat - best.beat))) best = e;
      });
      if (best) {
        best.hit = tp.beat - best.beat;
        tp.ok = true;
        devs.push(best.hit * R0.beatMs);
      } else {
        tp.ok = false;
        if (tp.beat > -0.5) extra++;
      }
    });
    R0.exp = exp;
    const hits = exp.filter((e) => e.hit != null).length;
    const avg = devs.length ? Math.round(devs.reduce((a, b) => a + b, 0) / devs.length) : 0;
    const tend = Math.abs(avg) > 40 ? (avg > 0 ? ' · tu es un peu <b>en retard</b>' : ' · tu es un peu <b>en avance</b>') : '';
    $('#lRhythmGo').disabled = false;
    $('#lRhythmGo').textContent = '↻ Réessayer';
    if (hits === exp.length && extra === 0) {
      setFeedback('', '');
      success();
      if (tend) setFeedback($('#lFeedback').innerHTML + ' <span class="muted">' + tend.replace(' · ', '') + '</span>', 'ok');
    } else {
      const parts = [hits + ' / ' + exp.length + ' notes en place'];
      if (extra) parts.push(extra + ' frappe' + (extra > 1 ? 's' : '') + ' en trop');
      mistake(parts.join(' · ') + tend + '. Réécoute (🔊) puis réessaie !');
    }
    draw();
  }
  function drawRhythm(s) {
    const canvas = $('#lStaff');
    canvas.parentElement.hidden = false;
    const { ctx, w, h } = R.setupCanvas(canvas);
    ctx.clearRect(0, 0, w, h);
    const total = rhythmTotal(s);
    const x0 = 80, x1 = w - 24;
    const bw = (x1 - x0) / total;
    const y = Math.round(h * 0.56);
    const X = (beat) => x0 + beat * bw + Math.min(18, bw * 0.3);
    ctx.strokeStyle = '#8890a8';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(20, y);
    ctx.lineTo(x1, y);
    ctx.stroke();
    // Chiffrage 4/4.
    ctx.fillStyle = '#e6e8f0';
    ctx.font = 'bold 26px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(s.beatsPerBar), 45, y - 6);
    ctx.fillText('4', 45, y + 24);
    // Barres de mesure.
    for (let b = s.beatsPerBar; b <= total; b += s.beatsPerBar) {
      const bx = x0 + b * bw - 4;
      ctx.fillStyle = '#8890a8';
      ctx.fillRect(bx, y - 30, 2, 60);
      if (b === total) ctx.fillRect(bx + 4, y - 30, 4, 60);
    }
    // Comptage sous la ligne.
    const eighths = s.pattern.some((x) => x.d % 1 !== 0);
    ctx.font = '13px system-ui, sans-serif';
    for (let b = 0; b < total; b += 0.5) {
      if (b % 1 && !eighths) continue;
      ctx.fillStyle = b % 1 ? '#6b7290' : '#9097ad';
      ctx.fillText(b % 1 ? 'et' : String((Math.floor(b) % s.beatsPerBar) + 1), X(b), y + 52);
    }
    const R0 = V.rh || {};
    const exp = R0.exp;
    // Figures.
    let b = 0;
    const stemH = 40;
    const heads = [];
    s.pattern.forEach((x, i) => {
      const cx = X(b);
      let color = '#e6e8f0';
      if (exp && !x.rest) {
        const e = exp.find((k) => k.i === i);
        color = e && e.hit != null ? '#3ddc84' : '#ff5470';
      }
      ctx.fillStyle = ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      if (x.rest) drawRest(ctx, cx, y, x.d);
      else {
        ctx.save();
        ctx.translate(cx, y);
        ctx.rotate(-0.35);
        ctx.beginPath();
        ctx.ellipse(0, 0, 8, 5.5, 0, 0, Math.PI * 2);
        if (x.d >= 2) {
          ctx.lineWidth = 2.2;
          ctx.stroke();
        } else ctx.fill();
        ctx.restore();
        if (x.d < 4) {
          ctx.fillRect(cx + 6.5, y - stemH, 2, stemH);
        }
        if (x.d === 1.5 || x.d === 3) {
          ctx.beginPath();
          ctx.arc(cx + 15, y - 3, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
        heads.push({ x: cx, b, d: x.d, i, color });
      }
      b += x.d;
    });
    // Croches : ligature par paires dans le même temps, sinon crochet.
    for (let k = 0; k < heads.length; k++) {
      const hd = heads[k];
      if (hd.d !== 0.5) continue;
      const nx = heads[k + 1];
      if (nx && nx.d === 0.5 && Math.floor(nx.b) === Math.floor(hd.b) && nx.i === hd.i + 1) {
        ctx.fillStyle = hd.color;
        ctx.fillRect(hd.x + 6.5, y - stemH, nx.x - hd.x + 2, 6);
        k++;
      } else {
        ctx.strokeStyle = hd.color;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(hd.x + 7.5, y - stemH);
        ctx.bezierCurveTo(hd.x + 12, y - stemH + 8, hd.x + 20, y - stemH + 12, hd.x + 16, y - stemH + 24);
        ctx.stroke();
      }
    }
    // Frappes de l'élève.
    (R0.taps || []).forEach((tp) => {
      if (tp.beat < -0.3 || tp.beat > total + 0.5) return;
      const tx = X(tp.beat);
      ctx.fillStyle = tp.ok == null ? '#b18cff' : tp.ok ? '#3ddc84' : '#ff5470';
      ctx.beginPath();
      ctx.moveTo(tx - 6, y - stemH - 22);
      ctx.lineTo(tx + 6, y - stemH - 22);
      ctx.lineTo(tx, y - stemH - 12);
      ctx.fill();
    });
    // Tête de lecture / décompte.
    if (R0.state === 'count' || R0.state === 'run' || R0.state === 'demo') {
      const beat = (performance.now() - R0.t0) / R0.beatMs;
      if (beat < 0) {
        ctx.fillStyle = '#ffd166';
        ctx.font = 'bold 30px system-ui, sans-serif';
        ctx.fillText(String(Math.min(4, Math.floor(beat + 4) + 1)), w / 2, 36);
      } else if (beat <= total) {
        const px = X(beat);
        ctx.fillStyle = 'rgba(79,180,255,0.9)';
        ctx.fillRect(px - 1, y - 70, 2, 110);
      }
    }
  }
  function drawRest(ctx, x, y, d) {
    if (d === 2) {
      ctx.fillRect(x - 7, y - 7, 15, 7);
    } else if (d === 4) {
      ctx.fillRect(x - 7, y, 15, 7);
    } else if (d === 1) {
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x - 3, y - 20);
      ctx.lineTo(x + 4, y - 11);
      ctx.lineTo(x - 3, y - 3);
      ctx.lineTo(x + 4, y + 5);
      ctx.quadraticCurveTo(x - 6, y + 2, x - 1, y + 14);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(x - 3, y - 8, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x - 3, y - 6);
      ctx.quadraticCurveTo(x + 3, y - 6, x + 5, y - 10);
      ctx.lineTo(x - 1, y + 10);
      ctx.stroke();
    }
  }

  // Clic sur le clavier de la leçon.
  V.bindMouse = function () {
    const canvas = $('#lKeys');
    let down = null;
    canvas.addEventListener('pointerdown', (e) => {
      if (!V.layout) return;
      const r = canvas.getBoundingClientRect();
      const m = V.layout.hit(e.clientX - r.left, e.clientY - r.top, 4, r.height - 6);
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
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointerleave', up);
  };
})();
