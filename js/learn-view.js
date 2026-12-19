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

  function renderList() {
    const box = $('#lessonList');
    const chapters = {};
    PA.lessons.forEach((l) => (chapters[l.chapter] = chapters[l.chapter] || []).push(l));
    box.innerHTML = Object.entries(chapters)
      .map(([chName, ls]) => `<div class="chapter"><h3>${chName}</h3>${ls.map((l) => {
        const p = PA.progress.get('lesson:' + l.id);
        const stars = p ? '★'.repeat(p.stars || 0) + '☆'.repeat(3 - (p.stars || 0)) : '';
        return `<button class="lesson-item${V.lesson && V.lesson.id === l.id ? ' current' : ''}" data-id="${l.id}"><span>${l.title}</span><span class="stars">${stars}</span></button>`;
      }).join('')}</div>`)
      .join('');
    box.querySelectorAll('.lesson-item').forEach((b) => (b.onclick = () => openLesson(PA.lessons.find((l) => l.id === b.dataset.id))));
  }
  V.renderList = renderList;

  function showList() {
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
    V.steps = l.build(V.opts);
    V.i = 0;
    V.results = [];
    V.finished = false;
    $('#lSummary').hidden = true;
    $('#lStage').hidden = false;
    startStep();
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
    $('#lHint').hidden = s.mode === 'choice';
    const choices = $('#lChoices');
    if (s.mode === 'choice') {
      choices.hidden = false;
      choices.innerHTML = s.choices.map((c, k) => `<button class="btn choice" data-k="${k}">${c.label}</button>`).join('');
      choices.querySelectorAll('.choice').forEach((b) => (b.onclick = () => onChoice(b, s.choices[+b.dataset.k])));
      if (s.autoPlay) setTimeout(playExample, 300);
    } else {
      choices.hidden = true;
      choices.innerHTML = '';
    }
    draw();
  }

  function playExample() {
    const s = step();
    if (!s || !s.example) return;
    PA.audio.ensure();
    const ex = s.example;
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
    setTimeout(() => tok === V.token && idx === V.i && next(), s.mode === 'choice' ? 1300 : 900);
  }
  function pick(a) {
    return a[Math.floor(Math.random() * a.length)];
  }

  function next() {
    if (!V.lesson) return;
    if (!V.solved) V.results.push(false);
    V.i++;
    if (V.i >= V.steps.length) return finish();
    startStep();
  }

  function finish() {
    V.finished = true;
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
