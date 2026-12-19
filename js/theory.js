// Théorie musicale : noms des notes, gammes, accords, détection d'accords.
(function () {
  const PA = (window.PA = window.PA || {});

  const FR_SHARP = ['Do', 'Do♯', 'Ré', 'Ré♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si'];
  const FR_FLAT = ['Do', 'Ré♭', 'Ré', 'Mi♭', 'Mi', 'Fa', 'Sol♭', 'Sol', 'La♭', 'La', 'Si♭', 'Si'];
  const EN_SHARP = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
  const EN_FLAT = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
  const LETTERS_FR = ['Do', 'Ré', 'Mi', 'Fa', 'Sol', 'La', 'Si'];
  const LETTERS_EN = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
  const NATURAL_PC = [0, 2, 4, 5, 7, 9, 11];
  const ACC = { '-2': '𝄫', '-1': '♭', '0': '', '1': '♯', '2': '𝄪' };
  // Nom préféré pour une fondamentale d'accord (usage courant en pop / variété).
  const PREFER_FLAT_ROOT = [false, false, false, true, false, false, false, false, true, false, true, false];
  const BLACK = [false, true, false, true, false, false, true, false, true, false, true, false];

  const T = (PA.theory = {});
  T.isBlack = (midi) => BLACK[((midi % 12) + 12) % 12];
  T.pc = (midi) => ((midi % 12) + 12) % 12;

  function naming() {
    return (PA.settings && PA.settings.get('naming')) || 'fr';
  }

  // Nom d'une classe de hauteur (0-11) selon les réglages (fr / en / both).
  T.pcName = function (pc, opts = {}) {
    pc = T.pc(pc);
    const flat = opts.flat != null ? opts.flat : PREFER_FLAT_ROOT[pc];
    const fr = (flat ? FR_FLAT : FR_SHARP)[pc];
    const en = (flat ? EN_FLAT : EN_SHARP)[pc];
    const mode = opts.naming || naming();
    if (mode === 'en') return en;
    if (mode === 'both' && !opts.short) return fr + ' (' + en + ')';
    return fr;
  };

  // Octave : convention française (Do central = Do3) ou anglo-saxonne (C4).
  T.octaveFr = (midi) => Math.floor(midi / 12) - 2;
  T.octaveEn = (midi) => Math.floor(midi / 12) - 1;

  T.noteName = function (midi, opts = {}) {
    const pc = T.pc(midi);
    const flat = opts.flat != null ? opts.flat : false;
    const fr = (flat ? FR_FLAT : FR_SHARP)[pc] + T.octaveFr(midi);
    const en = (flat ? EN_FLAT : EN_SHARP)[pc] + T.octaveEn(midi);
    const mode = opts.naming || naming();
    if (mode === 'en') return en;
    if (mode === 'both') return fr + ' · ' + en;
    return fr;
  };

  // Nom d'une note épelée {letter, acc} (ex. Si♭ et non La♯ en Fa majeur).
  T.spelledName = function (sp, opts = {}) {
    const mode = opts.naming || naming();
    const fr = LETTERS_FR[sp.letter] + ACC[sp.acc];
    const en = LETTERS_EN[sp.letter] + ACC[sp.acc];
    if (mode === 'en') return en;
    if (mode === 'both' && !opts.short) return fr + ' (' + en + ')';
    return fr;
  };

  // Position diatonique d'une note MIDI pour la portée.
  // Renvoie { step, acc } où step = octave*7 + lettre (Do central = 28).
  const SHARP_SPELL = [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [3, 0], [3, 1], [4, 0], [4, 1], [5, 0], [5, 1], [6, 0]];
  const FLAT_SPELL = [[0, 0], [1, -1], [1, 0], [2, -1], [2, 0], [3, 0], [4, -1], [4, 0], [5, -1], [5, 0], [6, -1], [6, 0]];
  T.staffPos = function (midi, flat) {
    const pc = T.pc(midi);
    const [letter, acc] = (flat ? FLAT_SPELL : SHARP_SPELL)[pc];
    const oct = Math.floor(midi / 12) - 1;
    return { step: oct * 7 + letter, acc, letter };
  };
  // Même chose mais depuis une épellation imposée.
  T.staffPosSpelled = function (midi, sp) {
    let oct = Math.floor((midi - sp.acc) / 12) - 1;
    return { step: oct * 7 + sp.letter, acc: sp.acc, letter: sp.letter };
  };

  T.INTERVALS = ['unisson', 'seconde mineure (½ ton)', 'seconde majeure (1 ton)', 'tierce mineure', 'tierce majeure',
    'quarte juste', 'triton', 'quinte juste', 'sixte mineure', 'sixte majeure', 'septième mineure', 'septième majeure', 'octave'];

  T.SCALES = {
    major: { fr: 'Majeure', of: 'majeur', iv: [0, 2, 4, 5, 7, 9, 11], desc: 'Ton – Ton – ½ – Ton – Ton – Ton – ½. Joyeuse, lumineuse : la base de presque toute la pop.' },
    minor: { fr: 'Mineure naturelle', of: 'mineur (naturelle)', iv: [0, 2, 3, 5, 7, 8, 10], desc: 'Ton – ½ – Ton – Ton – ½ – Ton – Ton. Plus sombre, mélancolique. Même notes que la majeure située une tierce mineure au-dessus (La mineur = Do majeur).' },
    harmonic: { fr: 'Mineure harmonique', of: 'mineur harmonique', iv: [0, 2, 3, 5, 7, 8, 11], desc: 'Comme la mineure naturelle, mais avec la 7e note relevée d’un ½ ton : sonorité « orientale », très utilisée en classique.' },
    melodic: { fr: 'Mineure mélodique', of: 'mineur mélodique', iv: [0, 2, 3, 5, 7, 9, 11], desc: 'Mineure avec 6e et 7e relevées (en montant). Fréquente en jazz et en classique.' },
    penta: { fr: 'Pentatonique majeure', of: 'majeur (pentatonique)', iv: [0, 2, 4, 7, 9], desc: '5 notes, impossible de sonner faux : idéale pour improviser sur des accords majeurs.' },
    pentam: { fr: 'Pentatonique mineure', of: 'mineur (pentatonique)', iv: [0, 3, 5, 7, 10], desc: '5 notes, la gamme du rock et du blues.' },
    blues: { fr: 'Blues', of: '(gamme blues)', iv: [0, 3, 5, 6, 7, 10], desc: 'Pentatonique mineure + la « blue note » (quarte augmentée).' },
  };

  // Tonalités proposées, avec l'épellation de la tonique.
  T.TONICS = [
    { pc: 0, letter: 0, acc: 0 }, { pc: 1, letter: 1, acc: -1 }, { pc: 2, letter: 1, acc: 0 }, { pc: 3, letter: 2, acc: -1 },
    { pc: 4, letter: 2, acc: 0 }, { pc: 5, letter: 3, acc: 0 }, { pc: 6, letter: 3, acc: 1 }, { pc: 7, letter: 4, acc: 0 },
    { pc: 8, letter: 5, acc: -1 }, { pc: 9, letter: 5, acc: 0 }, { pc: 10, letter: 6, acc: -1 }, { pc: 11, letter: 6, acc: 0 },
  ];
  // Pour les tonalités mineures, certaines toniques s'écrivent plutôt en dièses.
  T.MINOR_TONICS = T.TONICS.map((t) => (t.pc === 1 ? { pc: 1, letter: 0, acc: 1 } : t.pc === 8 ? { pc: 8, letter: 4, acc: 1 } : t.pc === 3 ? { pc: 3, letter: 2, acc: -1 } : t));

  // Épelle les notes d'une gamme heptatonique (une lettre par degré).
  T.spellScale = function (tonic, scaleId) {
    const iv = T.SCALES[scaleId].iv;
    if (iv.length !== 7) {
      const flat = tonic.acc < 0 || [5].includes(tonic.pc);
      return iv.map((i) => {
        const pc = (tonic.pc + i) % 12;
        const [letter, acc] = (flat ? FLAT_SPELL : SHARP_SPELL)[pc];
        return { pc, letter, acc };
      });
    }
    return iv.map((i, k) => {
      const pc = (tonic.pc + i) % 12;
      const letter = (tonic.letter + k) % 7;
      let acc = pc - NATURAL_PC[letter];
      if (acc > 6) acc -= 12;
      if (acc < -6) acc += 12;
      return { pc, letter, acc };
    });
  };

  T.CHORDS = [
    { id: 'maj', iv: [0, 4, 7], suf: '', fr: 'majeur' },
    { id: 'min', iv: [0, 3, 7], suf: 'm', fr: 'mineur' },
    { id: 'dim', iv: [0, 3, 6], suf: 'dim', fr: 'diminué' },
    { id: 'aug', iv: [0, 4, 8], suf: 'aug', fr: 'augmenté' },
    { id: 'sus4', iv: [0, 5, 7], suf: 'sus4', fr: 'quarte suspendue' },
    { id: 'sus2', iv: [0, 2, 7], suf: 'sus2', fr: 'seconde suspendue' },
    { id: '7', iv: [0, 4, 7, 10], suf: '7', fr: 'septième (dominante)' },
    { id: 'maj7', iv: [0, 4, 7, 11], suf: 'maj7', fr: 'septième majeure' },
    { id: 'm7', iv: [0, 3, 7, 10], suf: 'm7', fr: 'mineur septième' },
    { id: 'm7b5', iv: [0, 3, 6, 10], suf: 'm7♭5', fr: 'demi-diminué' },
    { id: 'dim7', iv: [0, 3, 6, 9], suf: 'dim7', fr: 'septième diminuée' },
    { id: 'mmaj7', iv: [0, 3, 7, 11], suf: 'm(maj7)', fr: 'mineur septième majeure' },
    { id: '7sus4', iv: [0, 5, 7, 10], suf: '7sus4', fr: 'septième quarte suspendue' },
    { id: '6', iv: [0, 4, 7, 9], suf: '6', fr: 'sixte' },
    { id: 'm6', iv: [0, 3, 7, 9], suf: 'm6', fr: 'mineur sixte' },
    { id: 'add9', iv: [0, 2, 4, 7], suf: 'add9', fr: 'add9' },
    { id: 'madd9', iv: [0, 2, 3, 7], suf: 'm(add9)', fr: 'mineur add9' },
    { id: '9', iv: [0, 2, 4, 7, 10], suf: '9', fr: 'neuvième' },
    { id: 'maj9', iv: [0, 2, 4, 7, 11], suf: 'maj9', fr: 'neuvième majeure' },
    { id: 'm9', iv: [0, 2, 3, 7, 10], suf: 'm9', fr: 'mineur neuvième' },
    // Formes sans quinte, très courantes au piano.
    { id: '7', iv: [0, 4, 10], suf: '7', fr: 'septième (sans quinte)', omit: true },
    { id: 'maj7', iv: [0, 4, 11], suf: 'maj7', fr: 'septième majeure (sans quinte)', omit: true },
    { id: 'm7', iv: [0, 3, 10], suf: 'm7', fr: 'mineur septième (sans quinte)', omit: true },
    { id: '5', iv: [0, 7], suf: '5', fr: 'quinte à vide (power chord)' },
  ];
  T.chordType = (id) => T.CHORDS.find((c) => c.id === id && !c.omit);

  const INVERSIONS = ['état fondamental', '1er renversement', '2e renversement', '3e renversement', '4e renversement'];
  T.INVERSIONS = INVERSIONS;

  // Symbole d'accord : « Am », « Do m », etc.
  T.chordSymbol = function (rootPc, typeId, bassPc) {
    const t = T.CHORDS.find((c) => c.id === typeId);
    const mode = naming();
    const rootEn = T.pcName(rootPc, { naming: 'en' });
    const rootFr = T.pcName(rootPc, { naming: 'fr' });
    let en = rootEn + t.suf;
    let fr = rootFr + (t.suf ? (t.suf === 'm' ? 'm' : ' ' + t.suf) : '');
    if (bassPc != null && bassPc !== rootPc) {
      en += '/' + T.pcName(bassPc, { naming: 'en' });
      fr += '/' + T.pcName(bassPc, { naming: 'fr' });
    }
    if (mode === 'en') return en;
    // En français on donne aussi le symbole anglais, universel en pop et dans les partitions.
    return fr + ' (' + en + ')';
  };
  T.chordLongName = function (rootPc, typeId) {
    const t = T.CHORDS.find((c) => c.id === typeId);
    return T.pcName(rootPc, { short: true }) + ' ' + t.fr;
  };

  // Notes MIDI d'un accord dans une position donnée.
  T.chordNotes = function (rootPc, typeId, opts = {}) {
    const t = T.chordType(typeId);
    const base = opts.base != null ? opts.base : 60;
    let root = base + ((rootPc - base) % 12 + 12) % 12;
    let notes = t.iv.map((i) => root + i);
    const inv = opts.inversion || 0;
    for (let k = 0; k < inv; k++) {
      const n = notes.shift();
      notes.push(n + 12);
    }
    if (opts.inversion && notes[0] >= base + 12) notes = notes.map((n) => n - 12);
    return notes;
  };

  // Choisit le renversement le plus proche d'une position précédente (conduite des voix).
  T.closestVoicing = function (rootPc, typeId, prev, lo = 55, hi = 79) {
    const t = T.chordType(typeId);
    const candidates = [];
    for (let base = lo - 12; base <= hi; base++) {
      if (T.pc(base) !== rootPc) continue;
      for (let inv = 0; inv < t.iv.length; inv++) {
        let notes = t.iv.map((i) => base + i);
        for (let k = 0; k < inv; k++) notes.push(notes.shift() + 12);
        notes.sort((a, b) => a - b);
        if (notes[0] < lo || notes[notes.length - 1] > hi) continue;
        candidates.push({ notes, inv });
      }
    }
    if (!candidates.length) return T.chordNotes(rootPc, typeId);
    if (!prev || !prev.length) {
      const center = (lo + hi) / 2;
      candidates.sort((a, b) => Math.abs(avg(a.notes) - center) - Math.abs(avg(b.notes) - center));
      return candidates[0].notes;
    }
    const cost = (c) => {
      let s = 0;
      for (const n of c.notes) s += Math.min(...prev.map((p) => Math.abs(p - n)));
      return s;
    };
    candidates.sort((a, b) => cost(a) - cost(b));
    return candidates[0].notes;
  };
  function avg(a) {
    return a.reduce((x, y) => x + y, 0) / a.length;
  }

  // Détecte l'accord formé par un ensemble de notes MIDI.
  T.detectChord = function (midis) {
    if (!midis || midis.length < 2) return null;
    const sorted = [...midis].sort((a, b) => a - b);
    const bassPc = T.pc(sorted[0]);
    const pcs = [...new Set(sorted.map(T.pc))];
    if (pcs.length === 1) return { kind: 'octave', name: 'Octave' };
    if (pcs.length === 2 && sorted.length === 2) {
      const semis = sorted[1] - sorted[0];
      const iv = semis % 12 === 0 && semis > 0 ? 12 : semis % 12;
      const isPower = iv === 7;
      if (!isPower) return { kind: 'interval', name: T.INTERVALS[iv] + (semis > 12 ? ' (+ octave)' : ''), semis };
    }
    let best = null;
    for (const root of pcs) {
      const ivs = pcs.map((p) => (p - root + 12) % 12).sort((a, b) => a - b);
      T.CHORDS.forEach((c, order) => {
        if (c.iv.length !== ivs.length) return;
        if (!c.iv.every((v, i) => v === ivs[i])) return;
        let score = order;
        if (root !== bassPc) score += 100;
        if (c.omit) score += 50;
        if (!best || score < best.score) best = { root, type: c, score };
      });
    }
    if (!best) {
      if (pcs.length === 2) {
        const semis = (pcs[1] - pcs[0] + 12) % 12;
        return { kind: 'interval', name: T.INTERVALS[Math.min(semis, 12 - semis) === semis ? semis : 12 - semis] };
      }
      return { kind: 'unknown', name: '?' };
    }
    const bassIv = (bassPc - best.root + 12) % 12;
    const inv = best.type.iv.indexOf(bassIv);
    return {
      kind: 'chord',
      root: best.root,
      type: best.type.id,
      bass: bassPc,
      inversion: inv,
      symbol: T.chordSymbol(best.root, best.type.id, bassPc),
      name: T.pcName(best.root, { short: true }) + ' ' + best.type.fr,
      inversionName: INVERSIONS[inv] || '',
    };
  };

  // Accords construits sur chaque degré d'une gamme à 7 notes.
  const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
  T.diatonicChords = function (tonic, scaleId, sevenths) {
    const spelled = T.spellScale(tonic, scaleId);
    const iv = T.SCALES[scaleId].iv;
    if (iv.length !== 7) return [];
    return spelled.map((sp, i) => {
      const pcs = [0, 2, 4].concat(sevenths ? [6] : []).map((k) => spelled[(i + k) % 7].pc);
      const rel = pcs.map((p) => (p - sp.pc + 12) % 12).sort((a, b) => a - b);
      const type = T.CHORDS.find((c) => !c.omit && c.iv.length === rel.length && c.iv.every((v, j) => v === rel[j]));
      const typeId = type ? type.id : 'maj';
      let roman = ROMAN[i];
      if (['min', 'dim', 'm7', 'm7b5', 'dim7'].includes(typeId)) roman = roman.toLowerCase();
      if (typeId === 'dim') roman += '°';
      if (typeId === 'm7b5') roman += 'ø7';
      else if (typeId === 'aug') roman += '+';
      else if (sevenths) roman += typeId === 'maj7' ? 'maj7' : '7';
      return { degree: i, roman, root: sp.pc, rootSpelled: sp, type: typeId, pcs };
    });
  };

  // Doigtés usuels (main droite / main gauche) pour quelques gammes.
  T.FINGERINGS = {
    'major-0': { R: [1, 2, 3, 1, 2, 3, 4, 5], L: [5, 4, 3, 2, 1, 3, 2, 1] },
    'major-7': { R: [1, 2, 3, 1, 2, 3, 4, 5], L: [5, 4, 3, 2, 1, 3, 2, 1] },
    'major-2': { R: [1, 2, 3, 1, 2, 3, 4, 5], L: [5, 4, 3, 2, 1, 3, 2, 1] },
    'major-9': { R: [1, 2, 3, 1, 2, 3, 4, 5], L: [5, 4, 3, 2, 1, 3, 2, 1] },
    'major-4': { R: [1, 2, 3, 1, 2, 3, 4, 5], L: [5, 4, 3, 2, 1, 3, 2, 1] },
    'major-5': { R: [1, 2, 3, 4, 1, 2, 3, 4], L: [5, 4, 3, 2, 1, 3, 2, 1] },
    'minor-9': { R: [1, 2, 3, 1, 2, 3, 4, 5], L: [5, 4, 3, 2, 1, 3, 2, 1] },
    'minor-4': { R: [1, 2, 3, 1, 2, 3, 4, 5], L: [5, 4, 3, 2, 1, 3, 2, 1] },
    'minor-2': { R: [1, 2, 3, 1, 2, 3, 4, 5], L: [5, 4, 3, 2, 1, 3, 2, 1] },
  };

  // Parse « C#4 », « Eb3 », « A2 » (convention anglo-saxonne, C4 = 60).
  T.parseNote = function (s) {
    const m = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(s);
    if (!m) throw new Error('Note invalide : ' + s);
    const pc = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1].toUpperCase()];
    const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
    return (parseInt(m[3], 10) + 1) * 12 + pc + acc;
  };
})();
