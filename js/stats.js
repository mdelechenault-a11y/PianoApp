// Suivi de la pratique : temps joué par jour, série de jours, historique des scores,
// objectif du jour et tableau de bord « Progrès ».
(function () {
  const PA = (window.PA = window.PA || {});
  const S = PA.settings;
  const KEY = 'pianissimo.stats.v1';
  let data = { days: {}, history: {} };
  try {
    data = Object.assign(data, JSON.parse(localStorage.getItem(KEY) || '{}'));
  } catch (e) {
    /* données illisibles : on repart de zéro */
  }
  const dayKey = (d = new Date()) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const today = () => (data.days[dayKey()] = data.days[dayKey()] || { sec: 0, notes: 0, lessons: 0, songs: 0 });
  let dirty = false;
  const save = () => {
    localStorage.setItem(KEY, JSON.stringify(data));
    dirty = false;
  };
  setInterval(() => dirty && save(), 10000);
  window.addEventListener('beforeunload', () => dirty && save());

  let lastNote = 0;
  const ST = (PA.stats = {
    all: () => data,
    merge(o) {
      Object.entries(o.days || {}).forEach(([k, v]) => {
        const d = data.days[k];
        data.days[k] = d ? { sec: Math.max(d.sec, v.sec), notes: Math.max(d.notes, v.notes), lessons: Math.max(d.lessons, v.lessons), songs: Math.max(d.songs, v.songs) } : v;
      });
      Object.entries(o.history || {}).forEach(([k, v]) => {
        if (!data.history[k] || data.history[k].length < v.length) data.history[k] = v;
      });
      save();
    },
    // Appelé à chaque image : on compte le temps si l'élève a joué une note dans les 20 dernières secondes.
    tick(dt) {
      if (document.visibilityState !== 'visible') return;
      const playing = PA.player && PA.player.playing && PA.player.practice !== 'listen';
      if (performance.now() - lastNote < 20000 || playing) {
        today().sec += dt;
        dirty = true;
        if (Math.floor(today().sec) % 30 === 0) updateBadge();
      }
    },
    songPlayed(id, score) {
      today().songs++;
      const h = (data.history[id] = data.history[id] || []);
      h.push({ d: dayKey(), s: score });
      if (h.length > 60) h.splice(0, h.length - 60);
      save();
    },
    lessonDone() {
      today().lessons++;
      save();
    },
    minutesToday: () => Math.floor(today().sec / 60),
    streak() {
      let n = 0;
      const d = new Date();
      // Aujourd'hui compte s'il y a déjà eu de la pratique, sinon on part d'hier.
      if (!(data.days[dayKey(d)] && data.days[dayKey(d)].sec >= 60)) d.setDate(d.getDate() - 1);
      for (;;) {
        const k = dayKey(d);
        if (data.days[k] && data.days[k].sec >= 60) n++;
        else break;
        d.setDate(d.getDate() - 1);
      }
      return n;
    },
  });
  PA.input.on('noteon', () => {
    lastNote = performance.now();
    today().notes++;
    dirty = true;
  });

  function updateBadge() {
    const b = document.querySelector('#goalBadge');
    if (!b) return;
    const goal = S.get('dailyGoal');
    const m = ST.minutesToday();
    const pct = Math.min(100, Math.round((m / goal) * 100));
    b.innerHTML = `<span class="ring" style="--p:${pct}"></span>${m}/${goal} min`;
    b.title = 'Objectif du jour : ' + goal + ' minutes de pratique' + (pct >= 100 ? ' — atteint ! 🎉' : '');
    b.classList.toggle('done', pct >= 100);
  }
  ST.updateBadge = updateBadge;

  // ---------- Tableau de bord ----------
  PA.dash = {};
  PA.dash.render = function () {
    updateBadge();
    const goal = S.get('dailyGoal');
    const m = ST.minutesToday();
    const streak = ST.streak();
    const days = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      days.push({ k: dayKey(d), label: d.toLocaleDateString('fr-FR', { weekday: 'short' }).slice(0, 2), v: data.days[dayKey(d)] || { sec: 0 } });
    }
    const totalMin = Math.round(Object.values(data.days).reduce((a, d) => a + d.sec, 0) / 60);
    const week = Math.round(days.slice(7).reduce((a, d) => a + d.v.sec, 0) / 60);
    // Leçons : prochaine leçon à travailler.
    const lessons = PA.lessons.filter((l) => !l.launch);
    const nextLesson = lessons.find((l) => {
      const p = PA.progress.get('lesson:' + l.id);
      return !p || (p.stars || 0) < 2;
    });
    const starsTotal = lessons.reduce((a, l) => a + ((PA.progress.get('lesson:' + l.id) || {}).stars || 0), 0);
    // Morceaux en cours : joués récemment, pas encore maîtrisés.
    const songs = (PA.app.songs || []).map((e) => ({ e, h: data.history[e.id] || [], p: PA.progress.get('song:' + e.id) })).filter((x) => x.h.length);
    songs.sort((a, b) => (b.h[b.h.length - 1].d > a.h[a.h.length - 1].d ? 1 : -1));
    const inProgress = songs.filter((x) => (x.p ? x.p.best : 0) < 90).slice(0, 5);
    const pct = Math.min(100, Math.round((m / goal) * 100));
    const box = document.querySelector('#dashBody');
    box.innerHTML = `
      <div class="dash-grid">
        <div class="card goal"><div class="big-ring" style="--p:${pct}"><div><b>${m}</b><small>/ ${goal} min</small></div></div>
          <div><h2>Objectif du jour</h2><p>${pct >= 100 ? '🎉 Objectif atteint, bravo !' : 'Encore <b>' + (goal - m) + ' min</b> pour atteindre ton objectif.'}</p>
          <label class="small">Objectif : <select id="goalSel">${[5, 10, 15, 20, 30, 45, 60].map((g) => `<option value="${g}"${g === goal ? ' selected' : ''}>${g} min</option>`).join('')}</select></label></div></div>
        <div class="card kpi"><b>🔥 ${streak}</b><span>jour${streak > 1 ? 's' : ''} d’affilée</span></div>
        <div class="card kpi"><b>${week} min</b><span>ces 7 derniers jours</span></div>
        <div class="card kpi"><b>${totalMin >= 60 ? Math.floor(totalMin / 60) + ' h ' + (totalMin % 60) : totalMin + ' min'}</b><span>au total</span></div>
        <div class="card kpi"><b>★ ${starsTotal}</b><span>sur ${lessons.length * 3} étoiles</span></div>
      </div>
      <div class="card"><h2>Temps de pratique (14 derniers jours)</h2><canvas id="dashChart" class="dash-chart"></canvas></div>
      <div class="dash-cols">
        <div class="card"><h2>🎯 Au programme aujourd’hui</h2><ul class="todo">
          ${nextLesson ? `<li><button class="btn small" data-lesson="${nextLesson.id}">🎓 ${nextLesson.chapter.replace(/^\d+\.\s*/, '')} · ${nextLesson.title}</button></li>` : '<li>Toutes les leçons ont au moins ★★ : bravo !</li>'}
          ${inProgress.length ? inProgress.slice(0, 2).map((x) => `<li><button class="btn small" data-song="${x.e.id}">🎼 ${escape(x.e.title)} <span class="muted">(meilleur : ${x.p ? x.p.best : 0} %)</span></button></li>`).join('') : '<li class="muted">Joue un morceau pour qu’il apparaisse ici.</li>'}
          <li><button class="btn small" data-lesson="read-t3">⏱ Un défi de lecture de notes</button></li>
        </ul></div>
        <div class="card"><h2>📈 Mes morceaux</h2>${songs.length ? `<table class="songs-table">${songs.slice(0, 12).map((x) => `<tr><td>${escape(x.e.title)}</td><td><canvas class="spark" data-id="${x.e.id}"></canvas></td><td class="num">${x.p ? x.p.best : 0} %</td></tr>`).join('')}</table>` : '<p class="muted">Pas encore de score enregistré.</p>'}</div>
      </div>`;
    box.querySelector('#goalSel').onchange = (e) => {
      S.set('dailyGoal', +e.target.value);
      PA.dash.render();
    };
    box.querySelectorAll('[data-lesson]').forEach((b) => (b.onclick = () => {
      PA.app.show('learn');
      PA.learn.openLesson(b.dataset.lesson === 'read-t3' ? 'challenge-t' : b.dataset.lesson);
    }));
    box.querySelectorAll('[data-song]').forEach((b) => (b.onclick = () => PA.app.playSong(b.dataset.song)));
    drawChart(days, goal);
    box.querySelectorAll('canvas.spark').forEach((c) => drawSpark(c, data.history[c.dataset.id] || []));
  };
  const escape = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function drawChart(days, goal) {
    const c = document.querySelector('#dashChart');
    const { ctx, w, h } = PA.render.setupCanvas(c);
    ctx.clearRect(0, 0, w, h);
    const max = Math.max(goal * 1.2, ...days.map((d) => d.v.sec / 60));
    const bw = w / days.length;
    const base = h - 20;
    const y = (min) => base - (min / max) * (base - 10);
    ctx.strokeStyle = 'rgba(255,209,102,0.6)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, y(goal));
    ctx.lineTo(w, y(goal));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255,209,102,0.8)';
    ctx.font = '11px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('objectif', w - 4, y(goal) - 4);
    days.forEach((d, i) => {
      const min = d.v.sec / 60;
      const x = i * bw + bw * 0.2;
      ctx.fillStyle = min >= goal ? '#3ddc84' : '#4fb4ff';
      PA.render.roundRect(ctx, x, y(min), bw * 0.6, base - y(min), 4);
      ctx.fill();
      ctx.fillStyle = '#9097ad';
      ctx.textAlign = 'center';
      ctx.fillText(d.label, x + bw * 0.3, h - 5);
      if (min >= 1) {
        ctx.fillStyle = '#e8eaf2';
        ctx.fillText(Math.round(min), x + bw * 0.3, y(min) - 4);
      }
    });
  }
  function drawSpark(c, hist) {
    const { ctx, w, h } = PA.render.setupCanvas(c);
    ctx.clearRect(0, 0, w, h);
    if (!hist.length) return;
    const pts = hist.slice(-20);
    ctx.strokeStyle = '#4fb4ff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    pts.forEach((p, i) => {
      const x = pts.length > 1 ? (i / (pts.length - 1)) * (w - 4) + 2 : w / 2;
      const yy = h - 3 - (p.s / 100) * (h - 6);
      i ? ctx.lineTo(x, yy) : ctx.moveTo(x, yy);
    });
    ctx.stroke();
  }
})();
