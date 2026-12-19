// Partition « gravée » pour les morceaux MusicXML, avec OpenSheetMusicDisplay
// (bibliothèque libre, licence BSD, chargée seulement quand on en a besoin).
// La partition est rendue sur une seule ligne qui défile, synchronisée avec la lecture.
(function () {
  const PA = (window.PA = window.PA || {});
  const SC = (PA.score = { active: false, loading: false, steps: [], song: null });
  let libPromise = null;

  function loadLib() {
    if (window.opensheetmusicdisplay) return Promise.resolve();
    if (!libPromise) {
      libPromise = new Promise((res, rej) => {
        const s = document.createElement('script');
        s.src = 'vendor/osmd/opensheetmusicdisplay.min.js';
        s.onload = res;
        s.onerror = () => {
          libPromise = null;
          rej(new Error('bibliothèque de partition introuvable'));
        };
        document.head.appendChild(s);
      });
    }
    return libPromise;
  }

  SC.wanted = (song) => !!(song && song.xml && PA.settings.get('engraved'));

  // Prépare la partition du morceau (asynchrone). Pendant le chargement, on garde la portée simple.
  SC.load = async function (song) {
    SC.active = false;
    SC.song = song;
    const wrap = document.querySelector('#pScore');
    wrap.hidden = true;
    wrap.innerHTML = '';
    if (!SC.wanted(song)) return;
    SC.loading = true;
    try {
      await loadLib();
      if (SC.song !== song) return;
      const host = document.createElement('div');
      host.className = 'score-host';
      wrap.appendChild(host);
      wrap.hidden = false;
      const osmd = new window.opensheetmusicdisplay.OpenSheetMusicDisplay(host, {
        autoResize: false,
        backend: 'svg',
        drawTitle: false,
        drawSubtitle: false,
        drawComposer: false,
        drawLyricist: false,
        drawCredits: false,
        drawPartNames: false,
        drawMeasureNumbers: true,
        renderSingleHorizontalStaffline: true,
        followCursor: false,
        drawingParameters: 'compacttight',
      });
      await osmd.load(song.xml);
      if (SC.song !== song) return;
      osmd.zoom = 0.75;
      osmd.render();
      // On adapte le zoom à la hauteur disponible.
      const svg = host.querySelector('svg');
      const avail = wrap.clientHeight - 6;
      if (svg && avail > 40) {
        const h = svg.getBoundingClientRect().height;
        if (h > 0) {
          osmd.zoom = Math.max(0.35, Math.min(1.1, (0.75 * avail) / h));
          osmd.render();
        }
      }
      // Positions du curseur : (temps en noires) -> abscisse.
      const steps = [];
      const cur = osmd.cursor;
      cur.show();
      cur.reset();
      let guard = 0, lastQ = -1;
      const it = () => cur.Iterator || cur.iterator;
      while (!it().EndReached && guard++ < 20000) {
        const q = it().currentTimeStamp.RealValue * 4;
        if (q < lastQ - 1e-6) break; // reprise : on s'arrête au premier passage
        const x = parseFloat(cur.cursorElement.style.left) + cur.cursorElement.width / 2;
        if (q > lastQ + 1e-6 && isFinite(x)) steps.push({ q, x });
        lastQ = q;
        cur.next();
      }
      cur.hide();
      if (steps.length < 2) throw new Error('curseur indisponible');
      const lastX = svg ? svg.getBoundingClientRect().width - 20 : steps[steps.length - 1].x + 60;
      steps.push({ q: song.tempos ? PA.timeToQ(song.tempos, song.duration) : steps[steps.length - 1].q + 4, x: lastX });
      SC.steps = steps;
      const head = document.createElement('div');
      head.className = 'score-head';
      wrap.appendChild(head);
      SC.head = head;
      SC.wrap = wrap;
      SC.osmd = osmd;
      SC.active = true;
      wrap.onclick = (e) => {
        const r = wrap.getBoundingClientRect();
        const x = e.clientX - r.left + wrap.scrollLeft;
        PA.player.seek(SC.xToTime(x));
      };
    } catch (e) {
      console.warn('Partition gravée indisponible :', e);
      wrap.hidden = true;
      SC.active = false;
      if (PA.app && PA.app.toast) PA.app.toast('Partition gravée indisponible (' + e.message + ') : portée simplifiée affichée.', 4000);
    } finally {
      SC.loading = false;
      if (PA.play && PA.play.relayout) PA.play.relayout();
    }
  };

  function interp(arr, key, val, out) {
    if (val <= arr[0][key]) return arr[0][out];
    for (let i = 1; i < arr.length; i++) {
      if (arr[i][key] >= val) {
        const a = arr[i - 1], b = arr[i];
        const f = (val - a[key]) / (b[key] - a[key] || 1);
        return a[out] + f * (b[out] - a[out]);
      }
    }
    return arr[arr.length - 1][out];
  }
  SC.xToTime = function (x) {
    const q = interp(SC.steps, 'x', x, 'q');
    const segs = SC.song.tempos;
    // Inverse de timeToQ.
    let s = segs[0];
    for (const g of segs) if (g.q <= q + 1e-9) s = g;
    return Math.max(0, s.t + ((q - s.q) * 60) / s.bpm);
  };

  // Appelé à chaque image : fait défiler la partition et place la tête de lecture.
  SC.update = function (t, waiting) {
    if (!SC.active) return;
    const q = PA.timeToQ(SC.song.tempos, t);
    const x = interp(SC.steps, 'q', q, 'x');
    const w = SC.wrap.clientWidth;
    SC.wrap.scrollLeft = Math.max(0, x - w * 0.3);
    SC.head.style.left = x + 'px';
    SC.head.classList.toggle('waiting', !!waiting);
  };
})();
