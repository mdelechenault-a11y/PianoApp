// Réglages persistants (localStorage) et bibliothèque de morceaux importés (IndexedDB).
(function () {
  const PA = (window.PA = window.PA || {});
  const KEY = 'pianissimo.settings.v1';
  const DEFAULTS = {
    naming: 'fr', // fr | en | both
    keyLabels: 'c', // none | c | white | all
    midiIn: 'all',
    midiOut: '',
    demoOut: 'pc', // pc | midi | both | none
    echoUser: false, // rejouer mes notes sur l'ordinateur
    audioSink: '',
    piano: 'grand', // grand (piano acoustique échantillonné) | synth
    pedalNoise: true, // bruit de la pédale de sustain
    relNoise: false, // bruit des étouffoirs quand on relâche une touche
    ledMode: 'off', // ruban de LED : off | ble (Bluetooth) | usb
    ledCount: 176, // nombre de LED du ruban
    ledA0: 2, // LED au-dessus du La le plus grave
    ledC8: 174, // LED au-dessus du Do le plus aigu
    ledBright: 0.4,
    ledLead: 0.8, // s : les notes s'allument doucement avant d'être jouées
    ledOther: 0.3, // intensité des notes jouées par l'appli (main non travaillée)
    ledFeedback: true, // touches enfoncées : vert juste, rouge faux
    ledPreview: false, // aperçu du ruban au-dessus du clavier dessiné
    volume: 0.8,
    range: 'auto', // auto | 88 | 61
    noteLabels: true,
    staffNames: true,
    showStaff: true,
    showChords: true,
    zoom: 1,
    metronome: false,
    rhColor: '#4fb4ff',
    lhColor: '#ff9a4f',
    split: 60,
    reverb: 0.22,
    latency: 0, // ms : compensation du retard (casque Bluetooth, etc.)
    wakeLock: true,
    dailyGoal: 15, // minutes
    showGrid: true, // symboles d'accords à côté des notes qui tombent
    drumsMuted: false,
    libView: 'cards', // cards | grid | list
    libSort: 'level',
    showFingers: true, // numéros des doigts (doigtés)
    showHands: true, // mains dessinées sous le clavier
    handSkin: 'medium', // teinte de peau des mains dessinées
    handsRender: '3d', // mains en 3D réalistes ('3d') ou dessin simple ('2d')
    engraved: true, // partition gravée pour les fichiers MusicXML
  };
  let values = {};
  try {
    values = JSON.parse(localStorage.getItem(KEY) || '{}');
  } catch (e) {
    values = {};
  }
  const listeners = [];
  PA.settings = {
    get: (k) => (k in values ? values[k] : DEFAULTS[k]),
    set(k, v) {
      values[k] = v;
      localStorage.setItem(KEY, JSON.stringify(values));
      listeners.forEach((f) => f(k, v));
    },
    onChange: (f) => listeners.push(f),
  };

  // Progression (scores des morceaux et des leçons).
  const PKEY = 'pianissimo.progress.v1';
  let progress = {};
  try {
    progress = JSON.parse(localStorage.getItem(PKEY) || '{}');
  } catch (e) {
    progress = {};
  }
  PA.progress = {
    get: (id) => progress[id],
    record(id, data) {
      const old = progress[id] || {};
      const best = Math.max(old.best || 0, data.score || 0);
      progress[id] = Object.assign({}, old, data, { best, plays: (old.plays || 0) + 1, last: Date.now() });
      localStorage.setItem(PKEY, JSON.stringify(progress));
      return progress[id];
    },
    all: () => progress,
    replaceAll(p) {
      progress = p || {};
      localStorage.setItem(PKEY, JSON.stringify(progress));
    },
  };
  // Favoris : identifiants des morceaux mis en avant (étoile).
  const FKEY = 'pianissimo.favorites.v1';
  let favs;
  try {
    favs = new Set(JSON.parse(localStorage.getItem(FKEY) || '[]'));
  } catch (e) {
    favs = new Set();
  }
  const saveFavs = () => localStorage.setItem(FKEY, JSON.stringify([...favs]));
  PA.favorites = {
    has: (id) => favs.has(id),
    set(id, on) {
      if (on) favs.add(id);
      else favs.delete(id);
      saveFavs();
      return on;
    },
    toggle(id) {
      return this.set(id, !favs.has(id));
    },
    all: () => [...favs],
    merge(list) {
      (list || []).forEach((id) => favs.add(id));
      saveFavs();
    },
  };
  PA.settings.all = () => Object.assign({}, values);
  PA.settings.replaceAll = (v) => {
    values = v || {};
    localStorage.setItem(KEY, JSON.stringify(values));
  };

  // Repères nommés par morceau.
  const MKEY = 'pianissimo.markers.v1';
  let markers = {};
  try {
    markers = JSON.parse(localStorage.getItem(MKEY) || '{}');
  } catch (e) {
    markers = {};
  }
  PA.markers = {
    get: (songId) => (markers[songId] || []).slice().sort((a, b) => a.time - b.time),
    set(songId, list) {
      markers[songId] = list;
      localStorage.setItem(MKEY, JSON.stringify(markers));
    },
    all: () => markers,
    replaceAll(m) {
      markers = m || {};
      localStorage.setItem(MKEY, JSON.stringify(markers));
    },
  };

  // IndexedDB pour les fichiers MIDI importés.
  let dbp = null;
  function db() {
    if (!dbp)
      dbp = new Promise((res, rej) => {
        const r = indexedDB.open('pianissimo', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('songs', { keyPath: 'id' });
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
    return dbp;
  }
  async function tx(mode, fn) {
    const d = await db();
    return new Promise((res, rej) => {
      const t = d.transaction('songs', mode);
      const st = t.objectStore('songs');
      const out = fn(st);
      t.oncomplete = () => res(out && out.result !== undefined ? out.result : out);
      t.onerror = () => rej(t.error);
    });
  }
  PA.store = {
    list: () => tx('readonly', (s) => s.getAll()),
    put: (song) => tx('readwrite', (s) => s.put(song)),
    remove: (id) => tx('readwrite', (s) => s.delete(id)),
  };
})();
