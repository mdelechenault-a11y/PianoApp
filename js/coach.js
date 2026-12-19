// Entraîneur automatique et enregistrement des prises.
(function () {
  const PA = (window.PA = window.PA || {});

  // ================= Entraîneur =================
  // Le morceau est découpé en passages (repères ou blocs de 4 mesures). Pour chaque passage :
  // main droite (attente puis 60 %), main gauche (idem), deux mains (attente, puis 60 → 100 %).
  // On passe à l'étape suivante dès 90 % de réussite ; en cas d'échecs répétés, on ralentit.
  const C = (PA.coach = { active: false });

  function sections(song) {
    const bars = song.bars.filter((b) => !b.pickup);
    const marks = PA.markers.get(song.id);
    const res = [];
    const hasNotes = (a, b) => song.notes.some((n) => n.hand !== 'A' && n.hand !== 'D' && n.time >= a - 0.01 && n.time < b - 0.01);
    if (marks.length >= 2) {
      const pts = marks.map((m) => m.time).concat([song.duration]);
      for (let i = 0; i < pts.length - 1; i++) if (hasNotes(pts[i], pts[i + 1])) res.push({ a: pts[i], b: pts[i + 1], name: marks[i].name });
    } else {
      const first = Math.max(0, bars.findIndex((b, i) => hasNotes(b.time, bars[i + 1] ? bars[i + 1].time : song.duration)));
      for (let i = first; i < bars.length; i += 4) {
        const a = i === first && song.firstTime < bars[i].time ? song.firstTime : bars[i].time;
        const b = bars[i + 4] ? bars[i + 4].time : song.duration;
        if (hasNotes(a, b)) res.push({ a, b, name: 'mesures ' + (i + 1) + '–' + Math.min(i + 4, bars.length) });
      }
    }
    return res;
  }
  function stagesFor(song, sec) {
    const has = (h) => song.notes.some((n) => n.hand === h && n.time >= sec.a - 0.01 && n.time < sec.b);
    const st = [];
    ['R', 'L'].forEach((h) => {
      if (!has(h)) return;
      st.push({ hand: h, wait: true, speed: 0.6 }, { hand: h, wait: false, speed: 0.6 });
    });
    if (has('R') && has('L')) {
      st.push({ hand: 'both', wait: true, speed: 0.6 });
      [0.6, 0.75, 0.9, 1].forEach((sp) => st.push({ hand: 'both', wait: false, speed: sp }));
    } else {
      const h = has('R') ? 'R' : 'L';
      [0.75, 0.9, 1].forEach((sp) => st.push({ hand: h, wait: false, speed: sp }));
    }
    return st;
  }
  const HAND = { R: 'Main droite', L: 'Main gauche', both: 'Deux mains' };

  C.start = function () {
    const p = PA.player, s = p.song;
    if (!s) return;
    C.song = s;
    C.secs = sections(s);
    if (!C.secs.length) return PA.app.toast('Rien à travailler dans ce morceau.');
    const saved = PA.progress.get('coach:' + s.id);
    C.si = saved && saved.si < C.secs.length ? saved.si : 0;
    C.sti = saved && saved.si === C.si ? saved.sti || 0 : 0;
    C.fails = 0;
    C.active = true;
    C.passes = 0;
    applyStage();
    p.play();
  };
  C.stop = function () {
    C.active = false;
    const p = PA.player;
    p.loop = { on: false, a: 0, b: 0, pre: 0 };
    p.pause();
    render();
    PA.play.sync();
  };
  C.restart = function () {
    PA.progress.record('coach:' + C.song.id, { si: 0, sti: 0, score: 0 });
    C.si = C.sti = 0;
    applyStage();
  };
  function stage() {
    return stagesFor(C.song, C.secs[C.si])[C.sti];
  }
  function applyStage() {
    const p = PA.player, sec = C.secs[C.si], st = stage();
    const bars = C.song.bars;
    const bi = p.barAt(sec.a);
    const barLen = bars[bi + 1] ? bars[bi + 1].time - bars[bi].time : 2;
    p.loop = { on: true, a: sec.a, b: sec.b, pre: Math.min(barLen, 4) };
    p.practice = st.hand;
    p.wait = st.wait;
    p.speed = Math.max(0.3, st.speed - (C.slow || 0));
    p.rebuild();
    p.seek(p.loopStart());
    p.resetStats();
    PA.play.setSpeedUI(Math.round(p.speed * 100));
    PA.play.sync();
    render();
  }
  // Appelé à chaque fin de passage.
  C.onLoop = function (res) {
    if (!C.active) return;
    const st = stage();
    const total = res.correct + res.wrong + res.missed;
    const score = res.score;
    C.passes++;
    const need = st.wait ? 85 : 90;
    let msg;
    if (total && score >= need) {
      C.fails = 0;
      C.slow = 0;
      C.sti++;
      const stList = stagesFor(C.song, C.secs[C.si]);
      if (C.sti >= stList.length) {
        C.sti = 0;
        C.si++;
        if (C.si >= C.secs.length) {
          PA.progress.record('coach:' + C.song.id, { si: 0, sti: 0, score: 100, done: true });
          C.stop();
          PA.app.toast('🎉 Bravo ! Tu as travaillé tout le morceau. Essaie-le maintenant en entier à 100 %.', 6000);
          return;
        }
        msg = '✅ Passage maîtrisé ! On passe au suivant.';
      } else msg = '✅ ' + score + ' % : étape suivante !';
    } else {
      C.fails++;
      msg = score + ' % : on recommence' + (C.fails >= 2 && !st.wait ? ', un peu plus lentement.' : '.');
      if (C.fails >= 2 && !st.wait) {
        C.slow = Math.min(0.3, (C.slow || 0) + 0.1);
        C.fails = 0;
      }
    }
    PA.progress.record('coach:' + C.song.id, { si: C.si, sti: C.sti, score: 0 });
    C.msg = msg;
    applyStage();
  };

  function render() {
    const box = document.querySelector('#pCoach');
    if (!box) return;
    if (!C.active) {
      box.hidden = true;
      return;
    }
    const st = stage(), sec = C.secs[C.si];
    const list = stagesFor(C.song, sec);
    box.hidden = false;
    box.innerHTML = `<div class="row space"><b>🧑‍🏫 Entraîneur</b><span class="row"><button class="btn small ghost" id="coachRestart" title="Reprendre au début">↺</button><button class="btn small ghost" id="coachStop">✕</button></span></div>
      <div>Passage ${C.si + 1}/${C.secs.length} <span class="muted">(${sec.name})</span></div>
      <div><b>${HAND[st.hand]}</b> · ${st.wait ? 'en attendant tes notes' : 'en rythme à ' + Math.round(PA.player.speed * 100) + ' %'}</div>
      <div class="coach-steps">${list.map((x, i) => `<span class="${i < C.sti ? 'done' : i === C.sti ? 'cur' : ''}"></span>`).join('')}</div>
      <div class="small muted">${C.msg || 'Objectif : ' + (st.wait ? 85 : 90) + ' % de notes justes sur le passage.'}</div>`;
    box.querySelector('#coachStop').onclick = C.stop;
    box.querySelector('#coachRestart').onclick = C.restart;
  }
  C.render = render;

  // ================= Enregistrement =================
  const REC = (PA.recorder = { recording: false, take: null, timers: [] });
  const open = new Map();
  REC.toggle = function () {
    REC.recording ? REC.stop() : REC.start();
  };
  REC.start = function () {
    REC.stopPlayback();
    REC.recording = true;
    REC.t0 = performance.now();
    REC.events = [];
    open.clear();
    const p = PA.player;
    REC.meta = { songId: p.song && p.song.id, songT: p.t, speed: p.speed, title: p.song ? p.song.title : 'Jeu libre' };
    REC.offOn = PA.input.on('noteon', (m, v) => {
      if (!REC.recording) return;
      const e = { midi: m, vel: v, on: (performance.now() - REC.t0) / 1000, off: null };
      open.set(m, e);
      REC.events.push(e);
    });
    REC.offOff = PA.input.on('noteoff', (m) => {
      const e = open.get(m);
      if (e) {
        e.off = (performance.now() - REC.t0) / 1000;
        open.delete(m);
      }
    });
    PA.play.sync();
  };
  REC.stop = function () {
    if (!REC.recording) return;
    REC.recording = false;
    REC.offOn && REC.offOn();
    REC.offOff && REC.offOff();
    const end = (performance.now() - REC.t0) / 1000;
    REC.events.forEach((e) => e.off == null && (e.off = end));
    if (REC.events.length) {
      // On retire le silence du début.
      const first = REC.events[0].on;
      const lead = Math.max(0, first - 0.3);
      REC.events.forEach((e) => {
        e.on -= lead;
        e.off -= lead;
      });
      REC.meta.songT += lead * REC.meta.speed;
      REC.take = { events: REC.events, meta: REC.meta, duration: end - lead };
      PA.app.toast('Prise enregistrée : ' + REC.events.length + ' notes. Réécoute-la avec ▶.');
    } else PA.app.toast('Aucune note enregistrée.');
    PA.play.sync();
  };
  REC.play = function (withOriginal) {
    const take = REC.take;
    if (!take) return;
    REC.stopPlayback();
    PA.audio.ensure();
    REC.playing = true;
    const p = PA.player;
    if (withOriginal && p.song && p.song.id === take.meta.songId) {
      REC.prevPractice = p.practice;
      p.loop.on = false;
      p.practice = 'listen';
      p.rebuild();
      p.speed = take.meta.speed;
      p.seek(take.meta.songT);
      p.play();
    }
    take.events.forEach((e) => {
      REC.timers.push(setTimeout(() => PA.audio.noteOn(e.midi, e.vel, 'r'), e.on * 1000));
      REC.timers.push(setTimeout(() => PA.audio.noteOff(e.midi, 'r'), e.off * 1000));
    });
    REC.timers.push(setTimeout(REC.stopPlayback, (take.duration + 1) * 1000));
    PA.play.sync();
  };
  REC.stopPlayback = function () {
    REC.timers.forEach(clearTimeout);
    REC.timers = [];
    PA.audio.allOff('r');
    if (REC.playing && REC.prevPractice) {
      const p = PA.player;
      p.pause();
      p.setPractice(REC.prevPractice);
      REC.prevPractice = null;
    }
    REC.playing = false;
    PA.play && PA.play.sync && PA.play.sync();
  };
  REC.export = function () {
    if (!REC.take) return;
    const buf = PA.writeMidi(REC.take.events, REC.take.meta.title + ' – ma prise');
    PA.system.download((REC.take.meta.title + ' - ma prise.mid').replace(/[\\/:*?"<>|]/g, '_'), new Blob([buf], { type: 'audio/midi' }));
  };
  REC.saveToLibrary = async function () {
    if (!REC.take) return;
    const buf = PA.writeMidi(REC.take.events, REC.take.meta.title + ' – ma prise');
    const parsed = PA.parseMidi(buf);
    const entry = { id: 'u-' + Date.now(), title: REC.take.meta.title + ' – ma prise du ' + new Date().toLocaleDateString('fr-FR'), composer: 'Moi', data: buf, added: Date.now(), hands: { 0: 'S' }, tags: ['Mes prises'] };
    await PA.store.put(entry);
    entry.parsed = parsed;
    PA.app.songs.push(entry);
    PA.app.toast('Prise ajoutée à « Mes morceaux ».');
  };
})();
