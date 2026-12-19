// Application : navigation, bibliothèque, import MIDI, pistes, réglages.
(function () {
  const PA = (window.PA = window.PA || {});
  const T = PA.theory, S = PA.settings;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmtTime = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

  const app = (PA.app = { songs: [] });

  function toast(msg, ms = 2600) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast.h);
    toast.h = setTimeout(() => (t.hidden = true), ms);
  }
  app.toast = toast;

  function show(view) {
    document.body.dataset.view = view;
    document.querySelectorAll('nav [data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    if (view !== 'play' && PA.player.playing) PA.player.pause();
    if (view === 'learn') PA.learn.draw();
    if (view === 'settings') renderSettings();
    if (view === 'library') renderLibrary();
    else PA.libView.stopPreview();
    if (view === 'dash') PA.dash.render();
    if (view !== 'learn' && PA.learn.leave) PA.learn.leave();
    PA.system.updateWakeLock();
  }
  app.show = show;

  // ---------- Bibliothèque ----------
  // ---------- Morceaux classiques inclus (js/library.js) ----------
  // Tes réglages (mains, niveau, dossiers…) sur ces morceaux sont gardés à part.
  const LIBKEY = 'pianissimo.library.v1';
  const libPrefs = () => {
    try {
      return JSON.parse(localStorage.getItem(LIBKEY) || '{}');
    } catch (e) {
      return {};
    }
  };
  app.libPrefs = libPrefs;
  app.setLibPrefs = (p) => localStorage.setItem(LIBKEY, JSON.stringify(p || {}));
  const fromB64 = (b64) => {
    const s = atob(b64);
    const u = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    return u.buffer;
  };
  async function loadLibrary() {
    const prefs = libPrefs();
    const out = [];
    for (const m of PA.LIBRARY || []) {
      const e = { id: m.id, title: m.title, composer: m.composer, level: m.level, builtin: true, library: true, kind: m.kind, source: m.source, license: m.license, url: m.url, tags: ['Classique'] };
      try {
        if (m.kind === 'musicxml') {
          const text = await PA.readMusicXMLBuffer(m.file, fromB64(m.data));
          e.data = new TextEncoder().encode(text).buffer;
        } else e.data = fromB64(m.data);
        e.parsed = parseEntry(e);
        e.hands = PA.guessHands(e.parsed);
      } catch (err) {
        e.error = err.message;
      }
      Object.assign(e, prefs[m.id] || {});
      out.push(e);
    }
    return out;
  }

  async function loadSongs() {
    let builtins = PA.builtinSongs();
    try {
      builtins = builtins.concat(await loadLibrary());
    } catch (e) {
      console.warn(e);
    }
    const order = ['Débutant', 'Débutant +', 'Intermédiaire', 'Avancé'];
    const rank = (x) => (order.indexOf(x) < 0 ? 99 : order.indexOf(x));
    builtins.sort((a, b) => rank(a.level) - rank(b.level));
    let stored = [];
    try {
      stored = await PA.store.list();
    } catch (e) {
      console.warn(e);
    }
    stored.forEach((s) => {
      try {
        s.parsed = parseEntry(s);
      } catch (e) {
        s.error = e.message;
      }
    });
    app.songs = builtins.concat(stored.sort((a, b) => (b.added || 0) - (a.added || 0)));
  }
  const xmlText = (e) => (typeof e.data === 'string' ? e.data : new TextDecoder().decode(e.data));
  function parseEntry(e) {
    if (e.kind === 'musicxml') return PA.parseMusicXML(xmlText(e));
    return PA.parseMidi(e.data);
  }
  function songObj(entry) {
    const song = PA.buildSong(entry.parsed, entry.hands, { id: entry.id, title: entry.title, composer: entry.composer, split: entry.split || S.get('split'), simplify: entry.simplify, kind: entry.kind });
    if (entry.kind === 'musicxml' && (!entry.simplify || entry.simplify === 'full')) song.xml = xmlText(entry);
    if (entry.builtin) song.builtin = true;
    return song;
  }
  app.songObj = songObj;
  async function saveEntry(e) {
    if (e.library) {
      const p = libPrefs();
      p[e.id] = { hands: e.hands, level: e.level, tags: e.tags, title: e.title, composer: e.composer, simplify: e.simplify };
      app.setLibPrefs(p);
      return;
    }
    if (e.builtin) return;
    const toSave = Object.assign({}, e);
    delete toSave.parsed;
    delete toSave.error;
    await PA.store.put(toSave);
  }
  // Recharge le morceau en cours (ex. version simplifiée), en gardant la position.
  app.reloadSong = async function (id, opts = {}) {
    const e = app.songs.find((s) => s.id === id);
    if (!e) return;
    if (opts.simplify) e.simplify = opts.simplify;
    await saveEntry(e);
    const t = PA.player.t;
    PA.play.loadSong(songObj(e));
    PA.player.seek(Math.min(t, PA.player.song.duration));
    toast({ full: 'Version complète', melody: 'Version simplifiée : mélodie seule', melodyBass: 'Version simplifiée : mélodie + basse' }[e.simplify || 'full']);
  };

  // Bibliothèque : voir library-view.js (recherche, filtres, cartes / grille / liste).
  const tagsOf = (e) => e.tags || [];
  const renderLibrary = () => PA.libView.render();
  app.deleteSong = (id) => deleteSong(id);
  app.playSong = playSong;
  function playSong(id) {
    const e = app.songs.find((s) => s.id === id);
    if (!e) return;
    PA.audio.ensure();
    PA.play.loadSong(songObj(e));
    show('play');
  }
  async function deleteSong(id) {
    const e = app.songs.find((s) => s.id === id);
    if (!e || !confirm('Supprimer « ' + e.title + ' » de ta bibliothèque ?')) return;
    await PA.store.remove(id);
    app.songs = app.songs.filter((s) => s.id !== id);
    PA.favorites.set(id, false);
    renderLibrary();
  }

  // Ajoute un morceau à « Mes morceaux » à partir de son contenu (fichier importé ou catalogue en ligne).
  app.addSong = async function (o) {
    const isXml = o.kind === 'musicxml';
    let data = o.data, parsed;
    if (isXml) {
      const text = typeof data === 'string' ? data : await PA.readMusicXMLBuffer(o.name || 'x.musicxml', data);
      data = new TextEncoder().encode(text).buffer;
      parsed = PA.parseMusicXML(text);
    } else parsed = PA.parseMidi(data);
    if (!parsed.tracks.length) throw new Error('aucune note trouvée');
    const fromName = (o.name || '').replace(/\.(mid|midi|kar|musicxml|xml|mxl)$/i, '');
    const entry = {
      id: 'u-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
      title: (o.title || (parsed.name && parsed.name.length > 2 && !/^(untitled|sans titre|track ?\d*)$/i.test(parsed.name) ? parsed.name : fromName)).replace(/[_]+/g, ' ').trim(),
      composer: o.composer || parsed.composer || '',
      data,
      kind: isXml ? 'musicxml' : 'midi',
      added: Date.now(),
      hands: PA.guessHands(parsed),
      tags: o.tags || [],
    };
    ['level', 'source', 'license', 'url', 'catalogId'].forEach((k) => o[k] && (entry[k] = o[k]));
    await PA.store.put(entry);
    entry.parsed = parsed;
    app.songs.push(entry);
    return entry;
  };

  async function importFiles(files) {
    let last = null;
    for (const f of files) {
      const isXml = /\.(musicxml|xml|mxl)$/i.test(f.name);
      if (!isXml && !/\.(mid|midi|kar)$/i.test(f.name)) {
        toast('« ' + f.name + ' » n’est ni un fichier MIDI (.mid) ni une partition MusicXML (.musicxml, .mxl)');
        continue;
      }
      try {
        last = await app.addSong({ name: f.name, data: await f.arrayBuffer(), kind: isXml ? 'musicxml' : 'midi', tags: PA.libView.state.tag ? [PA.libView.state.tag] : [] });
      } catch (e) {
        toast('Impossible de lire « ' + f.name + ' » : ' + e.message, 4000);
      }
    }
    renderLibrary();
    if (last) {
      toast('Morceau importé : ' + last.title);
      app.editTracks(last.id, true);
    }
  }
  app.toast = toast;

  // ---------- Pistes / mains ----------
  const HANDS = [['R', 'Main droite'], ['L', 'Main gauche'], ['S', 'Les deux mains (partage au Do central)'], ['A', 'Accompagnement (joué par l’appli)'], ['N', 'Ignorer']];
  const DRUM_HANDS = [['D', 'Batterie (jouée par l’appli)'], ['N', 'Ignorer']];
  app.editTracks = function (id, isNew) {
    const e = app.songs.find((s) => s.id === id);
    if (!e || (e.builtin && !e.library)) {
      toast('Les morceaux inclus ont déjà leurs mains réglées.');
      return;
    }
    const dlg = $('#tracksDlg');
    const p = e.parsed;
    $('#trTitle').value = e.title;
    $('#trComposer').value = e.composer || '';
    $('#trLevel').value = e.level || '';
    $('#trTags').value = tagsOf(e).join(', ');
    $('#trList').innerHTML = p.tracks.map((t) => {
      const lo = Math.min(...t.notes.map((n) => n.midi)), hi = Math.max(...t.notes.map((n) => n.midi));
      return `<div class="track-row"><div><b>${esc(t.name)}</b>${t.drums ? ' 🥁' : ''}<div class="muted small">${t.notes.length} notes · ${T.noteName(lo)} → ${T.noteName(hi)} · ${PA.gmName(t.program)}</div></div>
        <div class="row"><button class="btn ghost small" data-listen="${t.id}" title="Écouter le début">🔊</button><select data-track="${t.id}">${(t.drums ? DRUM_HANDS : HANDS).map(([v, n]) => `<option value="${v}"${(e.hands[t.id] || 'N') === v || (t.drums && v === 'D' && e.hands[t.id] && e.hands[t.id] !== 'N') ? ' selected' : ''}>${n}</option>`).join('')}</select></div></div>`;
    }).join('');
    $('#trList').querySelectorAll('[data-listen]').forEach((b) => {
      b.onclick = () => {
        const t = p.tracks.find((x) => x.id === +b.dataset.listen);
        PA.audio.ensure();
        const t0 = t.notes[0].time;
        t.notes.filter((n) => n.time - t0 < 6).forEach((n) => {
          setTimeout(() => PA.sound.demoOn(n.midi, n.vel), (n.time - t0) * 1000);
          setTimeout(() => PA.sound.demoOff(n.midi), (n.time - t0 + Math.min(n.dur, 2)) * 1000);
        });
      };
    });
    $('#trNew').hidden = !isNew;
    $('#trSave').onclick = async () => {
      e.title = $('#trTitle').value.trim() || e.title;
      e.composer = $('#trComposer').value.trim();
      e.level = $('#trLevel').value;
      e.tags = [...new Set($('#trTags').value.split(',').map((x) => x.trim()).filter(Boolean))];
      dlg.querySelectorAll('[data-track]').forEach((s) => (e.hands[s.dataset.track] = s.value));
      await saveEntry(e);
      dlg.close();
      renderLibrary();
      if (PA.player.song && PA.player.song.id === e.id) PA.play.loadSong(songObj(e));
      else if (isNew) playSong(e.id);
    };
    $('#trCancel').onclick = () => dlg.close();
    dlg.showModal();
  };

  // ---------- Réglages ----------
  async function renderSettings() {
    const M = PA.midi;
    const st = $('#setMidiStatus');
    if (M.status === 'unsupported') st.innerHTML = '⚠ Ce navigateur ne gère pas le MIDI. Utilise <b>Chrome</b> ou <b>Edge</b> sur ton PC.';
    else if (M.status === 'denied') st.innerHTML = '⚠ Accès MIDI refusé. Clique sur le cadenas à gauche de l’adresse, autorise « Appareils MIDI », puis recharge la page. Si le problème persiste en ouvrant le fichier directement, utilise la version en ligne (adresse https).';
    else if (!M.inputs().length) st.innerHTML = 'Aucun piano détecté. Branche ton Korg en USB et allume-le : il apparaîtra automatiquement.';
    else st.innerHTML = '✓ Détecté : <b>' + esc(M.inputs().map((i) => i.name).join(', ')) + '</b>';
    const inSel = $('#setMidiIn');
    inSel.innerHTML = `<option value="all">Toutes les entrées</option>` + M.inputs().map((i) => `<option value="${esc(i.id)}">${esc(i.name)}</option>`).join('');
    inSel.value = S.get('midiIn');
    const outSel = $('#setMidiOut');
    outSel.innerHTML = `<option value="">Aucune</option>` + M.outputs().map((o) => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join('');
    outSel.value = S.get('midiOut') || '';
    document.querySelectorAll('input[name=demoOut]').forEach((r) => (r.checked = r.value === S.get('demoOut')));
    $('#setEcho').checked = S.get('echoUser');
    $('#setSound').value = S.get('piano');
    $('#setPedalNoise').checked = S.get('pedalNoise');
    $('#setRelNoise').checked = S.get('relNoise');
    $('#setVolume').value = Math.round(S.get('volume') * 100);
    $('#setReverb').value = Math.round(S.get('reverb') * 100);
    $('#setLatency').value = S.get('latency');
    $('#setLatencyVal').textContent = S.get('latency') + ' ms';
    $('#setWakeLock').checked = S.get('wakeLock');
    $('#setNaming').value = S.get('naming');
    $('#setKeyLabels').value = S.get('keyLabels');
    $('#setRange').value = S.get('range');
    $('#setRH').value = S.get('rhColor');
    $('#setLH').value = S.get('lhColor');
    $('#setSkin').value = S.get('handSkin');
    $('#setHandsRender').value = S.get('handsRender');
    sampleStateText();
    await renderSinks(false);
  }
  async function renderSinks(ask) {
    const sel = $('#setSink');
    if (!PA.audio.canChooseSink()) {
      sel.innerHTML = '<option>Sortie par défaut (choix non pris en charge par ce navigateur)</option>';
      sel.disabled = true;
      return;
    }
    const sinks = await PA.audio.listSinks(ask);
    sel.disabled = false;
    sel.innerHTML = `<option value="">Sortie par défaut de Windows</option>` + sinks.filter((d) => d.deviceId !== 'default' && d.deviceId !== 'communications').map((d, i) => `<option value="${esc(d.deviceId)}">${esc(d.label || 'Sortie audio ' + (i + 1))}</option>`).join('');
    sel.value = S.get('audioSink') || '';
  }

  function sampleStateText() {
    const A = PA.audio;
    const t = S.get('piano') === 'synth' ? '' : { none: '', loading: 'Téléchargement… ' + Math.round(A.progress * 100) + ' %', playable: 'Utilisable, fin du téléchargement… ' + Math.round(A.progress * 100) + ' %', ready: '✓ Chargé', error: '⚠ Échec du téléchargement : son de synthèse utilisé' }[A.sampleState];
    $('#setSampleState').textContent = t || '';
  }
  function bindSettings() {
    $('#setMidiIn').onchange = (e) => S.set('midiIn', e.target.value);
    $('#setMidiOut').onchange = (e) => S.set('midiOut', e.target.value);
    $('#setMidiRetry').onclick = async () => {
      await PA.midi.init();
      renderSettings();
    };
    document.querySelectorAll('input[name=demoOut]').forEach((r) => (r.onchange = () => r.checked && S.set('demoOut', r.value)));
    $('#setEcho').onchange = (e) => S.set('echoUser', e.target.checked);
    $('#setSound').onchange = async (e) => {
      S.set('piano', e.target.value);
      if (e.target.value === 'grand') {
        const st = await PA.audio.loadSamples();
        if (st === 'error') toast('Le piano acoustique n’a pas pu être téléchargé (connexion ?). Son de synthèse utilisé en attendant.', 4000);
      }
      sampleStateText();
    };
    $('#setPedalNoise').onchange = (e) => S.set('pedalNoise', e.target.checked);
    $('#setRelNoise').onchange = (e) => S.set('relNoise', e.target.checked);
    // petite phrase pour juger du son : nuances différentes, grave et aigu, pédale
    $('#setSoundTest').onclick = () => {
      PA.audio.ensure();
      const A = PA.audio;
      const seq = [[0, [48, 55, 64], 45], [0.9, [53, 57, 65, 72], 70], [1.8, [55, 59, 67, 74], 95], [2.7, [48, 55, 64, 72, 76], 115], [4.2, [84], 60], [4.5, [88], 55], [4.8, [91], 50]];
      A.setSustain(true, 'd');
      seq.forEach(([t, notes, v]) => setTimeout(() => notes.forEach((m, i) => A.noteOn(m, v - i * 3, 'd')), t * 1000));
      setTimeout(() => {
        A.setSustain(false, 'd');
        A.allOff('d');
      }, 7000);
      seq.forEach(([t, notes]) => setTimeout(() => notes.forEach((m) => A.noteOff(m, 'd')), (t + 0.8) * 1000));
    };
    PA.audio.onSamples(() => document.body.dataset.view === 'settings' && sampleStateText());
    $('#setVolume').oninput = (e) => PA.audio.setVolume(e.target.value / 100);
    $('#setReverb').oninput = (e) => {
      S.set('reverb', e.target.value / 100);
      PA.audio.setReverb(e.target.value / 100);
    };
    $('#setLatency').oninput = (e) => {
      S.set('latency', +e.target.value);
      $('#setLatencyVal').textContent = e.target.value + ' ms';
    };
    $('#setCalibrate').onclick = () => {
      const st = $('#setCalState');
      st.textContent = 'Écoute : 2 bips graves pour prendre le tempo, puis tape une touche du piano sur chaque bip aigu…';
      $('#setCalibrate').disabled = true;
      PA.system.calibrate(
        (ms) => {
          $('#setCalibrate').disabled = false;
          if (ms == null) {
            st.textContent = 'Pas assez de frappes détectées : réessaie en tapant sur chaque bip.';
            return;
          }
          const v = Math.min(250, Math.round(ms / 5) * 5);
          S.set('latency', v);
          renderSettings();
          st.textContent = '✓ Retard mesuré : ' + ms + ' ms. Compensation réglée à ' + v + ' ms.';
        },
        (k, n) => (st.textContent = 'Frappes : ' + k + ' / ' + n)
      );
    };
    $('#setWakeLock').onchange = (e) => {
      S.set('wakeLock', e.target.checked);
      PA.system.updateWakeLock();
    };
    $('#setFull').onclick = () => PA.system.toggleFullscreen();
    $('#setExport').onclick = async () => {
      try {
        await PA.system.exportBackup();
        toast('Sauvegarde exportée (dossier Téléchargements).');
      } catch (err) {
        toast('Échec de l’export : ' + err.message, 4000);
      }
    };
    $('#setImport').onclick = () => $('#setImportFile').click();
    $('#setImportFile').onchange = async (e) => {
      const f = e.target.files[0];
      e.target.value = '';
      if (!f) return;
      try {
        const n = await PA.system.importBackup(f);
        await loadSongs();
        renderSettings();
        PA.learn.renderList();
        PA.stats.updateBadge();
        toast('Sauvegarde importée : ' + n + ' morceau' + (n > 1 ? 'x' : '') + ', progression fusionnée.', 4000);
      } catch (err) {
        toast('Impossible d’importer : ' + err.message, 4000);
      }
    };
    $('#setSink').onchange = async (e) => {
      PA.audio.ensure();
      try {
        await PA.audio.setSink(e.target.value);
        toast('Sortie audio changée');
      } catch (err) {
        toast('Impossible d’utiliser cette sortie : ' + err.message);
      }
    };
    $('#setSinkNames').onclick = () => renderSinks(true);
    $('#setTestPc').onclick = () => {
      PA.audio.ensure();
      [60, 64, 67, 72].forEach((m, i) => {
        setTimeout(() => PA.audio.noteOn(m, 90, 't'), i * 180);
        setTimeout(() => PA.audio.noteOff(m, 't'), i * 180 + 900);
      });
    };
    $('#setTestMidi').onclick = () => {
      if (!PA.midi.output()) return toast('Choisis d’abord une sortie MIDI (ton Korg).');
      [60, 64, 67, 72].forEach((m, i) => {
        setTimeout(() => PA.midi.send([0x90, m, 90]), i * 180);
        setTimeout(() => PA.midi.send([0x80, m, 0]), i * 180 + 900);
      });
    };
    $('#setNaming').onchange = (e) => {
      S.set('naming', e.target.value);
      PA.learn.renderList();
    };
    $('#setKeyLabels').onchange = (e) => S.set('keyLabels', e.target.value);
    $('#setRange').onchange = (e) => S.set('range', e.target.value);
    $('#setRH').onchange = (e) => S.set('rhColor', e.target.value);
    $('#setLH').onchange = (e) => S.set('lhColor', e.target.value);
    $('#setSkin').onchange = (e) => S.set('handSkin', e.target.value);
    $('#setHandsRender').onchange = (e) => S.set('handsRender', e.target.value);
    $('#setReset').onclick = () => {
      if (confirm('Effacer tous tes scores et ta progression ?')) {
        localStorage.removeItem('pianissimo.progress.v1');
        location.reload();
      }
    };
  }

  function updateDeviceBadge() {
    const b = $('#deviceBadge');
    const M = PA.midi;
    const name = M.status === 'ready' ? M.connectedName() : '';
    if (name) {
      b.className = 'badge on';
      b.textContent = '🎹 ' + name;
    } else {
      b.className = 'badge off';
      b.textContent = M.status === 'unsupported' ? '⚠ MIDI non disponible' : '⌨ Clavier de l’ordinateur (Do' + T.octaveFr(PA.input.kbOctave) + ')';
    }
    b.title = 'Sans piano : touches Q S D F G H J K L M (blanches) et Z E T Y U O P (noires) en AZERTY. W / X : changer d’octave.';
    if (document.body.dataset.view === 'settings') renderSettings();
  }

  // ---------- Démarrage ----------
  app.start = async function () {
    document.querySelectorAll('nav [data-view]').forEach((b) => (b.onclick = () => {
      if (b.dataset.view === 'play' && !PA.player.song) PA.play.freePlay();
      show(b.dataset.view);
    }));
    $('#homeFree').onclick = () => {
      PA.play.freePlay();
      show('play');
    };
    $('#homeLearn').onclick = () => show('learn');
    $('#libImport').onclick = () => $('#libFile').click();
    $('#libFile').onchange = (e) => {
      importFiles([...e.target.files]);
      e.target.value = '';
    };
    PA.libView.init();
    // Glisser-déposer partout dans la fenêtre.
    window.addEventListener('dragover', (e) => {
      e.preventDefault();
      document.body.classList.add('dragging');
    });
    window.addEventListener('dragleave', (e) => {
      if (!e.relatedTarget) document.body.classList.remove('dragging');
    });
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      document.body.classList.remove('dragging');
      if (e.dataTransfer.files.length) {
        show('library');
        importFiles([...e.dataTransfer.files]);
      }
    });
    // Le son ne démarre qu'après une interaction (règle des navigateurs).
    window.addEventListener('pointerdown', () => PA.audio.ensure(), { once: true });
    window.addEventListener('keydown', () => PA.audio.ensure(), { once: true });

    PA.system.registerSW();
    // le piano se télécharge en arrière-plan dès l'ouverture
    setTimeout(() => PA.audio.preload(), 600);
    $('#btnInstall').onclick = () => PA.system.install();
    $('#btnFull').onclick = () => PA.system.toggleFullscreen();
    $('#goalBadge').onclick = () => show('dash');
    PA.stats.updateBadge();
    setInterval(PA.stats.updateBadge, 30000);
    bindSettings();
    PA.input.on('devices', updateDeviceBadge);
    await PA.midi.init();
    updateDeviceBadge();
    PA.play.init();
    PA.learn.init();
    PA.learn.bindMouse();
    await loadSongs();
    renderLibrary();
    show('library');
  };

  // Noms des familles d'instruments General MIDI.
  const GM = ['Piano', 'Percussions chromatiques', 'Orgue', 'Guitare', 'Basse', 'Cordes', 'Ensemble', 'Cuivres', 'Anches', 'Flûtes', 'Synthé (lead)', 'Synthé (pad)', 'Effets', 'Ethnique', 'Percussions', 'Effets sonores'];
  PA.gmName = (p) => GM[Math.floor((p || 0) / 8)] || 'Instrument';

  window.addEventListener('DOMContentLoaded', () => app.start());
})();
