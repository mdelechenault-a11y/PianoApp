// Fonctions « système » : installation (PWA), écran toujours allumé, plein écran,
// sauvegarde / restauration, calibrage du retard.
(function () {
  const PA = (window.PA = window.PA || {});
  const S = PA.settings;
  const SYS = (PA.system = {});

  // ---------- Service worker (hors connexion) ----------
  SYS.registerSW = function () {
    if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker
      .register('sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        // On vérifie s'il y a une nouvelle version à chaque retour sur l'appli.
        document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && reg.update().catch(() => {}));
      })
      .catch((e) => console.warn('SW', e));
    // Une nouvelle version vient d'être installée : on propose de recharger.
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || document.querySelector('#updateBar')) return;
      const bar = document.createElement('div');
      bar.id = 'updateBar';
      bar.innerHTML = '✨ Une nouvelle version de l’appli est prête. <button class="btn small primary">Recharger</button> <button class="btn small ghost" aria-label="Plus tard">✕</button>';
      bar.querySelector('.primary').onclick = () => location.reload();
      bar.querySelector('.ghost').onclick = () => bar.remove();
      document.body.appendChild(bar);
    });
  };

  // Proposition d'installation (Chrome / Android).
  let installEvent = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installEvent = e;
    const b = document.querySelector('#btnInstall');
    if (b) b.hidden = false;
  });
  SYS.install = async function () {
    if (!installEvent) return;
    installEvent.prompt();
    await installEvent.userChoice;
    installEvent = null;
    document.querySelector('#btnInstall').hidden = true;
  };

  // ---------- Écran toujours allumé ----------
  let lock = null;
  SYS.updateWakeLock = async function () {
    const want = S.get('wakeLock') && document.visibilityState === 'visible' && ['play', 'learn'].includes(document.body.dataset.view);
    try {
      if (want && !lock && navigator.wakeLock) {
        lock = await navigator.wakeLock.request('screen');
        lock.addEventListener('release', () => (lock = null));
      } else if (!want && lock) {
        await lock.release();
        lock = null;
      }
    } catch (e) {
      lock = null;
    }
  };
  document.addEventListener('visibilitychange', () => SYS.updateWakeLock());

  // ---------- Plein écran ----------
  SYS.toggleFullscreen = function () {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
  };

  // ---------- Sauvegarde / restauration ----------
  function toB64(buf) {
    const bytes = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function fromB64(b64) {
    const s = atob(b64);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out.buffer;
  }
  SYS.download = function (name, blob) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 1000);
  };
  SYS.exportBackup = async function () {
    const songs = await PA.store.list();
    const data = {
      app: 'pianissimo',
      version: 1,
      date: new Date().toISOString(),
      settings: S.all(),
      progress: PA.progress.all(),
      markers: PA.markers.all(),
      practice: PA.stats ? PA.stats.all() : {},
      library: PA.app.libPrefs ? PA.app.libPrefs() : {},
      favorites: PA.favorites.all(),
      songs: songs.map((s) => Object.assign({}, s, { data: s.data ? toB64(s.data) : null, kind: s.kind || 'midi' })),
    };
    const day = new Date().toISOString().slice(0, 10);
    SYS.download('pianissimo-sauvegarde-' + day + '.json', new Blob([JSON.stringify(data)], { type: 'application/json' }));
  };
  SYS.importBackup = async function (file) {
    const data = JSON.parse(await file.text());
    if (data.app !== 'pianissimo') throw new Error('ce fichier n’est pas une sauvegarde Pianissimo');
    for (const s of data.songs || []) {
      if (s.data) s.data = fromB64(s.data);
      await PA.store.put(s);
    }
    // On fusionne la progression en gardant les meilleurs scores.
    const prog = PA.progress.all();
    Object.entries(data.progress || {}).forEach(([k, v]) => {
      const o = prog[k];
      if (!o || (v.best || 0) > (o.best || 0) || (v.last || 0) > (o.last || 0)) prog[k] = Object.assign({}, o, v, { best: Math.max(v.best || 0, (o && o.best) || 0), stars: Math.max(v.stars || 0, (o && o.stars) || 0) });
    });
    PA.progress.replaceAll(prog);
    PA.markers.replaceAll(Object.assign({}, PA.markers.all(), data.markers || {}));
    if (data.practice && PA.stats) PA.stats.merge(data.practice);
    if (data.favorites) PA.favorites.merge(data.favorites);
    if (data.library && PA.app.setLibPrefs) PA.app.setLibPrefs(Object.assign({}, PA.app.libPrefs(), data.library));
    if (data.settings) {
      // Les périphériques (MIDI, sortie audio) sont propres à chaque appareil : on ne les écrase pas.
      const keep = { midiIn: S.get('midiIn'), midiOut: S.get('midiOut'), audioSink: S.get('audioSink') };
      S.replaceAll(Object.assign({}, data.settings, keep));
    }
    return (data.songs || []).length;
  };

  // ---------- Calibrage du retard ----------
  // L'appli joue 8 clics ; l'élève tape une touche sur chaque clic.
  // La médiane des écarts donne le retard total (sortie audio + entrée MIDI + réflexe).
  SYS.calibrate = function (onDone, onProgress) {
    const ctx = PA.audio.ensure();
    const interval = 0.6, n = 10, start = ctx.currentTime + 0.8;
    const t0perf = performance.now() + 800;
    const clicks = [];
    for (let i = 0; i < n; i++) {
      const at = start + i * interval;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = i < 2 ? 880 : 1320;
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.4, at + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.07);
      o.connect(g).connect(PA.audio.master);
      o.start(at);
      o.stop(at + 0.1);
      clicks.push(t0perf + i * interval * 1000);
    }
    const taps = [];
    const off = PA.input.on('noteon', () => {
      taps.push(performance.now());
      onProgress && onProgress(taps.length, n);
    });
    setTimeout(() => {
      off();
      // On associe chaque frappe au clic le plus proche (les 2 premiers clics servent à prendre le tempo).
      const deltas = [];
      taps.forEach((t) => {
        let best = null;
        clicks.slice(2).forEach((c) => {
          if (best == null || Math.abs(t - c) < Math.abs(t - best)) best = c;
        });
        if (best != null && Math.abs(t - best) < interval * 500) deltas.push(t - best);
      });
      if (deltas.length < 4) return onDone(null);
      deltas.sort((a, b) => a - b);
      const med = deltas[Math.floor(deltas.length / 2)];
      onDone(Math.max(0, Math.round(med)));
    }, 800 + n * interval * 1000 + 600);
  };
})();
