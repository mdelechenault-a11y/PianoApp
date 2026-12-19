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
  }
  app.show = show;

  // ---------- Bibliothèque ----------
  async function loadSongs() {
    const builtins = PA.builtinSongs();
    let stored = [];
    try {
      stored = await PA.store.list();
    } catch (e) {
      console.warn(e);
    }
    stored.forEach((s) => {
      try {
        s.parsed = PA.parseMidi(s.data);
      } catch (e) {
        s.error = e.message;
      }
    });
    app.songs = builtins.concat(stored.sort((a, b) => (b.added || 0) - (a.added || 0)));
  }
  function songObj(entry) {
    const song = PA.buildSong(entry.parsed, entry.hands, { id: entry.id, title: entry.title, composer: entry.composer, split: entry.split || S.get('split') });
    return song;
  }
  function renderLibrary() {
    const q = ($('#libSearch').value || '').toLowerCase();
    const card = (e) => {
      const p = PA.progress.get('song:' + e.id);
      const dur = e.parsed ? fmtTime(e.parsed.duration) : '';
      return `<div class="card song" data-id="${e.id}">
        <div class="song-main"><div class="song-title">${esc(e.title)}</div>
        <div class="muted small">${esc(e.composer || '')}${e.level ? ' · ' + e.level : ''}${dur ? ' · ' + dur : ''}${e.error ? ' · ⚠ ' + esc(e.error) : ''}</div></div>
        <div class="song-score">${p ? `<span title="Meilleur score">🏆 ${p.best} %</span>` : ''}</div>
        <div class="song-actions">
          <button class="btn primary" data-act="play" ${e.error ? 'disabled' : ''}>▶ Jouer</button>
          ${e.builtin ? '' : '<button class="btn" data-act="tracks" title="Choisir les mains">🎚 Pistes</button><button class="btn ghost" data-act="del" title="Supprimer">🗑</button>'}
        </div></div>`;
    };
    const match = (e) => !q || (e.title + ' ' + (e.composer || '')).toLowerCase().includes(q);
    const mine = app.songs.filter((s) => !s.builtin && match(s));
    const builtin = app.songs.filter((s) => s.builtin && match(s));
    $('#libMine').innerHTML = mine.length ? mine.map(card).join('') : `<p class="muted">Aucun morceau importé pour l’instant. Glisse un fichier <b>.mid</b> ici ou clique sur « Importer ».</p>`;
    $('#libBuiltin').innerHTML = builtin.map(card).join('');
    document.querySelectorAll('.card.song [data-act]').forEach((b) => {
      const id = b.closest('.card').dataset.id;
      b.onclick = () => {
        const act = b.dataset.act;
        if (act === 'play') playSong(id);
        else if (act === 'tracks') app.editTracks(id);
        else if (act === 'del') deleteSong(id);
      };
    });
  }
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
    renderLibrary();
  }

  async function importFiles(files) {
    let last = null;
    for (const f of files) {
      if (!/\.(mid|midi|kar)$/i.test(f.name)) {
        toast('« ' + f.name + ' » n’est pas un fichier MIDI (.mid)');
        continue;
      }
      try {
        const data = await f.arrayBuffer();
        const parsed = PA.parseMidi(data);
        if (!parsed.tracks.length) throw new Error('aucune note trouvée');
        const entry = {
          id: 'u-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
          title: (parsed.name && parsed.name.length > 2 && !/^(untitled|sans titre|track ?\d*)$/i.test(parsed.name) ? parsed.name : f.name.replace(/\.(mid|midi|kar)$/i, '')).replace(/[_]+/g, ' ').trim(),
          composer: '',
          data,
          added: Date.now(),
          hands: PA.guessHands(parsed),
        };
        await PA.store.put(entry);
        entry.parsed = parsed;
        app.songs.push(entry);
        last = entry;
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

  // ---------- Pistes / mains ----------
  const HANDS = [['R', 'Main droite'], ['L', 'Main gauche'], ['S', 'Les deux mains (partage au Do central)'], ['A', 'Accompagnement (joué par l’appli)'], ['N', 'Ignorer']];
  app.editTracks = function (id, isNew) {
    const e = app.songs.find((s) => s.id === id);
    if (!e || e.builtin) {
      toast('Les morceaux inclus ont déjà leurs mains réglées.');
      return;
    }
    const dlg = $('#tracksDlg');
    const p = e.parsed;
    $('#trTitle').value = e.title;
    $('#trComposer').value = e.composer || '';
    $('#trList').innerHTML = p.tracks.map((t) => {
      const lo = Math.min(...t.notes.map((n) => n.midi)), hi = Math.max(...t.notes.map((n) => n.midi));
      return `<div class="track-row"><div><b>${esc(t.name)}</b>${t.drums ? ' 🥁' : ''}<div class="muted small">${t.notes.length} notes · ${T.noteName(lo)} → ${T.noteName(hi)} · ${PA.gmName(t.program)}</div></div>
        <div class="row"><button class="btn ghost small" data-listen="${t.id}" title="Écouter le début">🔊</button><select data-track="${t.id}">${HANDS.map(([v, n]) => `<option value="${v}"${(e.hands[t.id] || 'N') === v ? ' selected' : ''}>${n}</option>`).join('')}</select></div></div>`;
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
      dlg.querySelectorAll('[data-track]').forEach((s) => (e.hands[s.dataset.track] = s.value));
      const toSave = Object.assign({}, e);
      delete toSave.parsed;
      await PA.store.put(toSave);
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
    $('#setSound').value = S.get('sound');
    $('#setVolume').value = Math.round(S.get('volume') * 100);
    $('#setNaming').value = S.get('naming');
    $('#setKeyLabels').value = S.get('keyLabels');
    $('#setRange').value = S.get('range');
    $('#setRH').value = S.get('rhColor');
    $('#setLH').value = S.get('lhColor');
    $('#setSampleState').textContent = { none: '', loading: 'Téléchargement…', ready: '✓ Chargé', error: '⚠ Échec du téléchargement : son de synthèse utilisé' }[PA.audio.sampleState];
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
      S.set('sound', e.target.value);
      if (e.target.value === 'sampled') {
        $('#setSampleState').textContent = 'Téléchargement…';
        const st = await PA.audio.loadSamples((p) => ($('#setSampleState').textContent = 'Téléchargement… ' + Math.round(p * 100) + ' %'));
        renderSettings();
        if (st === 'error') toast('Le piano échantillonné n’a pas pu être téléchargé (connexion ?). Son de synthèse utilisé.', 4000);
      }
    };
    $('#setVolume').oninput = (e) => PA.audio.setVolume(e.target.value / 100);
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
    $('#libSearch').oninput = renderLibrary;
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
