// Morceaux intégrés (domaine public), décrits en notation texte simple.
// Format : « Note:durée » en noires (1 = noire, 0.5 = croche), « r » = silence,
// accords avec « + » (C3+G3:4). Les barres « | » sont seulement visuelles.
(function () {
  const PA = (window.PA = window.PA || {});
  const N = (s) => PA.theory.parseNote(s);

  function parseSeq(str) {
    const out = [];
    let beat = 0;
    str.split(/\s+/).filter((t) => t && t !== '|').forEach((tok) => {
      const [notes, d] = tok.split(':');
      const dur = parseFloat(d);
      if (notes !== 'r') notes.split('+').forEach((n) => out.push({ midi: N(n), beat, beats: dur }));
      beat += dur;
    });
    return out;
  }

  // Construit un objet au même format que PA.parseMidi.
  function make({ title, composer, bpm, num = 4, den = 4, pickup = 0, hands, level }) {
    const spq = 60 / bpm;
    const tracks = [];
    let total = 0;
    ['R', 'L'].forEach((h, i) => {
      if (!hands[h]) return;
      const evs = typeof hands[h] === 'string' ? parseSeq(hands[h]) : hands[h];
      const notes = evs.map((e) => ({ midi: e.midi, time: e.beat * spq, dur: Math.max(0.05, e.beats * spq * 0.95), vel: e.vel || 80 }));
      notes.forEach((n) => (total = Math.max(total, n.time + n.dur)));
      tracks.push({ id: i, name: h === 'R' ? 'Main droite' : 'Main gauche', channel: i, program: 0, drums: false, notes });
    });
    const barQ = (num * 4) / den;
    const bars = [], beats = [];
    const beatQ = 4 / den;
    if (pickup > 0) {
      bars.push({ time: 0, num, den, pickup: true });
    }
    for (let q = pickup; q * spq <= total + 0.01; q += barQ) {
      bars.push({ time: q * spq, num, den });
      for (let b = 0; b < num; b++) beats.push({ time: (q + b * beatQ) * spq, strong: b === 0 });
    }
    return { title, composer, level, parsed: { name: title, bpm, tracks, bars, beats, duration: total, keySig: null } };
  }

  // Grille de doubles-croches : [position, note, durée, main].
  function grid(events, bpm, sixteenth = 0.25) {
    const R = [], L = [];
    events.forEach(([pos, note, dur, hand]) => (hand === 'L' ? L : R).push({ midi: N(note), beat: pos * sixteenth, beats: dur * sixteenth }));
    return { R, L };
  }

  function furElise() {
    const ev = [];
    const phrase = (o, secondEnding) => {
      ['E5', 'D#5', 'E5', 'B4', 'D5', 'C5'].forEach((n, i) => ev.push([o + i, n, 1, 'R']));
      ev.push([o + 6, 'A4', 2, 'R']);
      ['A2', 'E3', 'A3'].forEach((n, i) => ev.push([o + 6 + i, n, 1, 'L']));
      ['C4', 'E4', 'A4'].forEach((n, i) => ev.push([o + 9 + i, n, 1, 'R']));
      ev.push([o + 12, 'B4', 2, 'R']);
      ['E2', 'E3', 'G#3'].forEach((n, i) => ev.push([o + 12 + i, n, 1, 'L']));
      ['E4', 'G#4', 'B4'].forEach((n, i) => ev.push([o + 15 + i, n, 1, 'R']));
      ev.push([o + 18, 'C5', 2, 'R']);
      ['A2', 'E3', 'A3'].forEach((n, i) => ev.push([o + 18 + i, n, 1, 'L']));
      ['E4', 'E5', 'D#5'].forEach((n, i) => ev.push([o + 21 + i, n, 1, 'R']));
      ['E5', 'D#5', 'E5', 'B4', 'D5', 'C5'].forEach((n, i) => ev.push([o + 24 + i, n, 1, 'R']));
      ev.push([o + 30, 'A4', 2, 'R']);
      ['A2', 'E3', 'A3'].forEach((n, i) => ev.push([o + 30 + i, n, 1, 'L']));
      ['C4', 'E4', 'A4'].forEach((n, i) => ev.push([o + 33 + i, n, 1, 'R']));
      ev.push([o + 36, 'B4', 2, 'R']);
      ['E2', 'E3', 'G#3'].forEach((n, i) => ev.push([o + 36 + i, n, 1, 'L']));
      ['E4', 'C5', 'B4'].forEach((n, i) => ev.push([o + 39 + i, n, 1, 'R']));
      if (!secondEnding) {
        ev.push([o + 42, 'A4', 2, 'R']);
        ['A2', 'E3', 'A3'].forEach((n, i) => ev.push([o + 42 + i, n, 1, 'L']));
        ev.push([o + 46, 'E5', 1, 'R'], [o + 47, 'D#5', 1, 'R']);
      } else {
        ev.push([o + 42, 'A4', 6, 'R']);
        ev.push([o + 42, 'A2', 6, 'L'], [o + 43, 'E3', 5, 'L'], [o + 44, 'A3', 4, 'L']);
      }
    };
    ev.push([0, 'E5', 1, 'R'], [1, 'D#5', 1, 'R']);
    phrase(2, false);
    phrase(50, true);
    const g = grid(ev, 66);
    return make({ title: 'Lettre à Élise (thème)', composer: 'L. van Beethoven', bpm: 66, num: 3, den: 8, pickup: 0.5, hands: g, level: 'Intermédiaire' });
  }

  function bachPrelude() {
    const bars = [
      'C4 E4 G4 C5 E5', 'C4 D4 A4 D5 F5', 'B3 D4 G4 D5 F5', 'C4 E4 G4 C5 E5', 'C4 E4 A4 E5 A5', 'C4 D4 F#4 A4 D5',
      'B3 D4 G4 D5 G5', 'B3 C4 E4 G4 C5', 'A3 C4 E4 G4 C5', 'D3 A3 D4 F#4 C5', 'G3 B3 D4 G4 B4', 'G3 Bb3 E4 G4 C#5',
      'F3 A3 D4 A4 D5', 'F3 Ab3 D4 F4 B4', 'E3 G3 C4 G4 C5', 'E3 F3 A3 C4 F4', 'D3 F3 A3 C4 F4', 'G2 D3 G3 B3 F4', 'C3 E3 G3 C4 E4',
    ];
    const ev = [];
    bars.forEach((b, bi) => {
      const [n1, n2, n3, n4, n5] = b.split(' ');
      for (let h = 0; h < 2; h++) {
        const o = bi * 16 + h * 8;
        ev.push([o, n1, 8, 'L'], [o + 1, n2, 7, 'L']);
        [n3, n4, n5, n3, n4, n5].forEach((n, i) => ev.push([o + 2 + i, n, 1, 'R']));
      }
    });
    const end = bars.length * 16;
    ev.push([end, 'C3', 16, 'L'], [end, 'G3', 16, 'L'], [end, 'C4', 16, 'R'], [end, 'E4', 16, 'R'], [end, 'G4', 16, 'R']);
    return make({ title: 'Prélude en Do majeur (BWV 846)', composer: 'J.-S. Bach', bpm: 66, hands: grid(ev, 66), level: 'Intermédiaire' });
  }

  const LIB = [
    () => make({
      title: 'Au clair de la lune', composer: 'Traditionnel', bpm: 90, level: 'Débutant',
      hands: {
        R: 'C4:1 C4:1 C4:1 D4:1 | E4:2 D4:2 | C4:1 E4:1 D4:1 D4:1 | C4:4 | C4:1 C4:1 C4:1 D4:1 | E4:2 D4:2 | C4:1 E4:1 D4:1 D4:1 | C4:4 | D4:1 D4:1 D4:1 D4:1 | A3:2 A3:2 | D4:1 C4:1 B3:1 A3:1 | G3:4 | C4:1 C4:1 C4:1 D4:1 | E4:2 D4:2 | C4:1 E4:1 D4:1 D4:1 | C4:4',
        L: 'C3:4 | C3:2 G2:2 | C3:2 G2:2 | C3:4 | C3:4 | C3:2 G2:2 | C3:2 G2:2 | C3:4 | D3:4 | F2:4 | G2:4 | G2:4 | C3:4 | C3:2 G2:2 | C3:2 G2:2 | C3:4',
      },
    }),
    () => make({
      title: 'Frère Jacques', composer: 'Traditionnel', bpm: 100, level: 'Débutant',
      hands: {
        R: 'C4:1 D4:1 E4:1 C4:1 | C4:1 D4:1 E4:1 C4:1 | E4:1 F4:1 G4:2 | E4:1 F4:1 G4:2 | G4:0.5 A4:0.5 G4:0.5 F4:0.5 E4:1 C4:1 | G4:0.5 A4:0.5 G4:0.5 F4:0.5 E4:1 C4:1 | C4:1 G3:1 C4:2 | C4:1 G3:1 C4:2',
        L: 'C3+G3:4 | C3+G3:4 | C3+G3:4 | C3+G3:4 | C3+G3:4 | C3+G3:4 | C3+G3:4 | C3+G3:4',
      },
    }),
    () => make({
      title: 'Ode à la joie', composer: 'L. van Beethoven', bpm: 100, level: 'Débutant',
      hands: {
        R: 'E4:1 E4:1 F4:1 G4:1 | G4:1 F4:1 E4:1 D4:1 | C4:1 C4:1 D4:1 E4:1 | E4:1.5 D4:0.5 D4:2 | E4:1 E4:1 F4:1 G4:1 | G4:1 F4:1 E4:1 D4:1 | C4:1 C4:1 D4:1 E4:1 | D4:1.5 C4:0.5 C4:2',
        L: 'C3:4 | G2:4 | C3:4 | G2:4 | C3:4 | G2:4 | C3:4 | G2:2 C3:2',
      },
    }),
    () => make({
      title: 'Menuet en Sol majeur', composer: 'C. Petzold (attribué à Bach)', bpm: 110, num: 3, den: 4, level: 'Débutant +',
      hands: {
        R: 'D5:1 G4:0.5 A4:0.5 B4:0.5 C5:0.5 | D5:1 G4:1 G4:1 | E5:1 C5:0.5 D5:0.5 E5:0.5 F#5:0.5 | G5:1 G4:1 G4:1 | C5:1 D5:0.5 C5:0.5 B4:0.5 A4:0.5 | B4:1 C5:0.5 B4:0.5 A4:0.5 G4:0.5 | F#4:1 G4:0.5 A4:0.5 B4:0.5 G4:0.5 | A4:3 | ' +
          'D5:1 G4:0.5 A4:0.5 B4:0.5 C5:0.5 | D5:1 G4:1 G4:1 | E5:1 C5:0.5 D5:0.5 E5:0.5 F#5:0.5 | G5:1 G4:1 G4:1 | C5:1 D5:0.5 C5:0.5 B4:0.5 A4:0.5 | B4:1 C5:0.5 B4:0.5 A4:0.5 G4:0.5 | A4:1 B4:0.5 A4:0.5 G4:0.5 F#4:0.5 | G4:3',
        L: 'G3+B3+D4:2 A3:1 | B3:3 | C4:3 | B3:3 | A3:3 | G3:3 | D4:1 B3:1 G3:1 | D4:1 D3:1 C4:1 | ' +
          'G3+B3+D4:2 A3:1 | B3:3 | C4:3 | B3:3 | A3:3 | G3:3 | C4:1 D4:1 D3:1 | G3:2 G2:1',
      },
    }),
    furElise,
    bachPrelude,
  ];

  PA.builtinSongs = function () {
    return LIB.map((f, i) => {
      const s = f();
      return {
        id: 'builtin-' + i,
        builtin: true,
        title: s.title,
        composer: s.composer,
        level: s.level,
        tags: [s.composer === 'Traditionnel' ? 'Comptines' : 'Classique'],
        parsed: s.parsed,
        hands: { 0: 'R', 1: 'L' },
      };
    });
  };
})();
