// Entrées : piano MIDI (Web MIDI), clavier de l'ordinateur, souris sur le clavier à l'écran.
// Tout passe par un bus unique PA.input.
(function () {
  const PA = (window.PA = window.PA || {});
  const S = PA.settings;

  const listeners = { noteon: [], noteoff: [], sustain: [], devices: [] };
  const I = (PA.input = {
    held: new Map(), // midi -> vélocité
    sustain: false,
    on(type, fn) {
      listeners[type].push(fn);
      return () => (listeners[type] = listeners[type].filter((f) => f !== fn));
    },
    emit(type, ...args) {
      listeners[type].forEach((f) => f(...args));
    },
    noteOn(midi, vel, source) {
      if (I.held.has(midi)) return;
      I.held.set(midi, vel);
      // Le Korg produit déjà son propre son ; l'écho sur l'ordinateur est optionnel.
      if (source !== 'midi' || S.get('echoUser')) PA.audio.noteOn(midi, vel, 'u');
      I.emit('noteon', midi, vel, source);
    },
    noteOff(midi, source) {
      if (!I.held.has(midi)) return;
      I.held.delete(midi);
      PA.audio.noteOff(midi, 'u');
      I.emit('noteoff', midi, source);
    },
    setSustain(on) {
      I.sustain = on;
      PA.audio.setSustain(on, 'u');
      I.emit('sustain', on);
    },
    heldNotes: () => [...I.held.keys()].sort((a, b) => a - b),
  });

  // --- Web MIDI ---
  const M = (PA.midi = {
    access: null,
    status: 'init', // init | unsupported | denied | ready
    send(bytes) {
      const out = M.output();
      if (out) {
        try {
          out.send(bytes);
        } catch (e) {
          /* port déconnecté */
        }
      }
    },
    inputs: () => (M.access ? [...M.access.inputs.values()] : []),
    outputs: () => (M.access ? [...M.access.outputs.values()] : []),
    output() {
      if (!M.access) return null;
      const id = S.get('midiOut');
      if (!id) return null;
      return M.access.outputs.get(id) || null;
    },
    connectedName() {
      const ins = M.inputs().filter((i) => i.state === 'connected');
      const sel = S.get('midiIn');
      const chosen = sel === 'all' ? ins : ins.filter((i) => i.id === sel);
      return chosen.map((i) => i.name).join(', ');
    },
  });

  function handleMessage(e) {
    const [st, a, b] = e.data;
    const type = st & 0xf0;
    if (type === 0x90 && b > 0) I.noteOn(a, b, 'midi');
    else if (type === 0x80 || (type === 0x90 && b === 0)) I.noteOff(a, 'midi');
    else if (type === 0xb0 && a === 64) I.setSustain(b >= 64);
  }

  function bindInputs() {
    const sel = S.get('midiIn');
    M.inputs().forEach((inp) => {
      inp.onmidimessage = sel === 'all' || sel === inp.id ? handleMessage : null;
    });
    // Choix automatique d'une sortie Korg si l'utilisateur n'a rien choisi.
    if (!S.get('midiOut')) {
      const korg = M.outputs().find((o) => /korg|b2/i.test(o.name));
      if (korg) S.set('midiOut', korg.id);
    }
    I.emit('devices');
  }

  M.init = async function () {
    if (!navigator.requestMIDIAccess) {
      M.status = 'unsupported';
      I.emit('devices');
      return;
    }
    try {
      M.access = await navigator.requestMIDIAccess({ sysex: false });
      M.status = 'ready';
      M.access.onstatechange = bindInputs;
      bindInputs();
    } catch (e) {
      M.status = 'denied';
      I.emit('devices');
    }
  };
  S.onChange((k) => {
    if (k === 'midiIn' || k === 'midiOut') bindInputs();
  });

  // --- Clavier de l'ordinateur (positions physiques, marche en AZERTY et QWERTY) ---
  // Rangée du milieu = touches blanches, rangée du haut = touches noires.
  const CODES = {
    KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5, KeyT: 6, KeyG: 7, KeyY: 8, KeyH: 9, KeyU: 10, KeyJ: 11,
    KeyK: 12, KeyO: 13, KeyL: 14, KeyP: 15, Semicolon: 16, Quote: 17, BracketRight: 18, Backslash: 19,
  };
  I.kbOctave = 60;
  I.kbEnabled = true;
  const kbDown = new Map();
  window.addEventListener('keydown', (e) => {
    if (!I.kbEnabled || e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement && document.activeElement.tagName)) return;
    if (e.code === 'KeyZ' || e.code === 'KeyX') {
      I.kbOctave = Math.max(24, Math.min(96, I.kbOctave + (e.code === 'KeyZ' ? -12 : 12)));
      I.emit('devices');
      return;
    }
    if (e.code === 'ShiftLeft') {
      I.setSustain(true);
      return;
    }
    if (!(e.code in CODES) || e.repeat) return;
    e.preventDefault();
    const m = I.kbOctave + CODES[e.code];
    kbDown.set(e.code, m);
    PA.audio.ensure();
    I.noteOn(m, 90, 'kb');
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'ShiftLeft') {
      I.setSustain(false);
      return;
    }
    const m = kbDown.get(e.code);
    if (m != null) {
      kbDown.delete(e.code);
      I.noteOff(m, 'kb');
    }
  });
  window.addEventListener('blur', () => {
    kbDown.forEach((m) => I.noteOff(m, 'kb'));
    kbDown.clear();
  });
})();
