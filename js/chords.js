// Grilles d'accords : détection dans un morceau, générateur d'accompagnement pop (motifs + batterie).
(function () {
  const PA = (window.PA = window.PA || {});
  const T = PA.theory;

  // ---------- Détection de la grille d'accords d'un morceau ----------
  const CANDIDATES = ['maj', 'min', '7', 'maj7', 'm7', 'dim', 'sus4', 'm7b5', 'aug'];
  const SIMPLE = { maj: 'maj', min: 'min', '7': 'maj', maj7: 'maj', m7: 'min', dim: 'dim', sus4: 'sus4', m7b5: 'dim', aug: 'aug' };

  PA.detectGrid = function (song, opts = {}) {
    const notes = song.notes.filter((n) => n.hand !== 'D');
    if (!notes.length) return [];
    const bars = song.bars.filter((b) => !b.pickup);
    // Fenêtre : demi-mesure en 4/4 (2 temps), mesure entière en 3/4 et 6/8.
    const wins = [];
    bars.forEach((b, i) => {
      const end = bars[i + 1] ? bars[i + 1].time : song.duration;
      if (b.num % 2 === 0 && b.num >= 4) {
        const mid = b.time + (end - b.time) / 2;
        wins.push([b.time, mid, i, 0], [mid, end, i, 1]);
      } else wins.push([b.time, end, i, 0]);
    });
    if (bars.length && bars[0].time > 0.05) wins.unshift([0, bars[0].time, -1, 0]);
    // Tonalité probable (gamme majeure qui contient le plus de notes) : sert d'a priori.
    const hist = new Array(12).fill(0);
    notes.forEach((n) => (hist[T.pc(n.midi)] += n.dur));
    let key = 0, keyScore = -1;
    for (let t = 0; t < 12; t++) {
      const sc = [0, 2, 4, 5, 7, 9, 11].reduce((a, x) => a + hist[(t + x) % 12], 0) + hist[t] * 0.3;
      if (sc > keyScore) {
        keyScore = sc;
        key = t;
      }
    }
    const DIA = new Set([[0, 'maj'], [2, 'min'], [4, 'min'], [5, 'maj'], [7, 'maj'], [7, '7'], [9, 'min'], [11, 'dim'], [2, 'm7'], [9, 'm7'], [0, 'maj7'], [5, 'maj7'], [4, 'maj'], [11, 'm7b5']].map(([d, ty]) => ((key + d) % 12) + ty));
    let prev = null;
    const raw = wins.map(([a, b, bar, half]) => {
      const w = new Array(12).fill(0);
      let lowest = null, total = 0;
      for (const n of notes) {
        if (n.time >= b) break;
        const ov = Math.min(b, n.time + n.dur) - Math.max(a, n.time);
        if (ov <= 0) continue;
        // Les notes qui commencent dans la fenêtre comptent davantage ; l'accompagnement
        // (main gauche) définit l'harmonie plus que la mélodie, pleine de notes de passage.
        let wt = ov * (n.time >= a - 0.02 ? 1.3 : 0.8);
        if (n.hand === 'L' || n.hand === 'A') wt *= 1.5;
        w[T.pc(n.midi)] += wt;
        total += wt;
        if (!lowest || n.midi < lowest.midi) lowest = n;
      }
      if (total < 0.05) return { a, b, bar, half, chord: null };
      let best = null;
      for (let root = 0; root < 12; root++) {
        for (const id of CANDIDATES) {
          const iv = T.chordType(id).iv;
          // Septièmes : seulement si la 7e est vraiment présente.
          if (iv.length === 4 && w[(root + iv[3]) % 12] < total * 0.12) continue;
          const tones = new Set(iv.map((x) => (root + x) % 12));
          let inS = 0, outS = 0;
          for (let pc = 0; pc < 12; pc++) (tones.has(pc) ? (inS += w[pc]) : (outS += w[pc]));
          let score = inS - outS * 0.9;
          // La tierce (ou la quarte d'un sus4) caractérise l'accord ; la quinte compte moins.
          if (w[(root + iv[1]) % 12] < total * 0.04) score -= total * 0.25;
          if (w[(root + iv[2]) % 12] < total * 0.04) score -= total * 0.08;
          // La basse est un indice fort : c'est presque toujours la fondamentale.
          if (lowest && T.pc(lowest.midi) === root) score += total * 0.4;
          else if (lowest && !tones.has(T.pc(lowest.midi))) score -= total * 0.15;
          if (w[root] < total * 0.05) score -= total * 0.3;
          if (iv.length === 4) score -= total * 0.04;
          if (id === 'aug' || id === 'm7b5' || id === 'dim') score -= total * 0.1;
          if (id === 'sus4') score -= total * 0.25;
          score += DIA.has(root + id) ? total * 0.15 : -total * 0.05;
          // Préférence pour garder l'accord précédent (stabilité).
          if (prev && prev.root === root && prev.type === id) score += total * 0.15;
          if (!best || score > best.score) best = { root, type: id, score };
        }
      }
      prev = best;
      return { a, b, bar, half, chord: best };
    });
    // Fusion des fenêtres consécutives identiques ; une fenêtre vide prolonge l'accord précédent.
    const grid = [];
    raw.forEach((r) => {
      const c = r.chord;
      const last = grid[grid.length - 1];
      if (!c) {
        if (last) last.end = r.b;
        return;
      }
      let type = c.type;
      if (opts.simple !== false) type = SIMPLE[type] || type;
      if (last && last.root === c.root && last.type === type) {
        last.end = r.b;
        return;
      }
      grid.push({ time: r.a, end: r.b, root: c.root, type, bar: r.bar });
    });
    grid.forEach((g) => {
      g.pcs = T.chordType(g.type).iv.map((x) => (g.root + x) % 12);
      g.symbol = T.chordSymbol(g.root, g.type);
      g.short = T.chordSymbol(g.root, g.type).split(' (')[0];
    });
    return grid;
  };

  // Positions conseillées (renversements proches) + basse, pour l'affichage en mode Accords.
  PA.gridNotes = function (grid) {
    let prev = null;
    const out = [];
    grid.forEach((g, i) => {
      const v = T.closestVoicing(g.root, g.type, prev, 55, 76);
      prev = v;
      const dur = Math.max(0.1, g.end - g.time - 0.03);
      v.forEach((m) => out.push({ midi: m, time: g.time, dur, hand: 'C', chordIdx: i }));
      out.push({ midi: 36 + ((g.root - 36) % 12 + 12) % 12, time: g.time, dur, hand: 'C', bass: true, chordIdx: i });
    });
    return out;
  };

  // ---------- Générateur d'accompagnement ----------
  // Chaque motif reçoit la position de main droite v (3 notes) et la basse r, et renvoie
  // des événements [temps, note, durée, main, vélocité] pour une mesure.
  PA.PATTERNS = {
    block: { name: 'Accords plaqués', beats: 4, drums: 'pop', desc: 'Main droite : l’accord tenu toute la mesure. Main gauche : la basse.', f: (v, r) => [...v.map((m) => [0, m, 4, 'R', 75]), [0, r, 4, 'L', 80]] },
    ballad: { name: 'Ballade', beats: 4, drums: 'ballad', desc: 'Main droite : l’accord sur chaque temps, doucement. Main gauche : basse puis quinte.', f: (v, r) => [...[0, 1, 2, 3].flatMap((b) => v.map((m) => [b, m, 1, 'R', b ? 55 : 70])), [0, r, 2, 'L', 80], [2, r + 7, 2, 'L', 70]] },
    pop8: { name: 'Pop en croches', beats: 4, drums: 'pop', desc: 'Main droite : l’accord en croches régulières (accent sur les temps). Main gauche : la basse sur les temps 1 et 3.', f: (v, r) => [...[0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5].flatMap((b) => v.map((m) => [b, m, 0.5, 'R', b % 1 ? 55 : 75])), [0, r, 2, 'L', 85], [2, r, 2, 'L', 80]] },
    arp: { name: 'Arpège', beats: 4, drums: 'ballad', desc: 'Main droite : les notes de l’accord une par une (1-3-5-8-5-3-1-3). Main gauche : la basse tenue.', f: (v, r) => { const a = [v[0], v[1], v[2], v[0] + 12]; return [...[0, 1, 2, 3, 2, 1, 0, 1].map((k, i) => [i * 0.5, a[k], 0.5, 'R', i % 2 ? 60 : 72]), [0, r, 4, 'L', 80]]; } },
    rock: { name: 'Piano rock (style Elton John)', beats: 4, drums: 'rock', desc: 'Main gauche en octaves rythmées, main droite en accords syncopés : le son du piano rock des années 70.', f: (v, r) => [...[[0, 1], [1.5, 1], [2.5, 0.5], [3, 1]].flatMap(([b, d]) => v.map((m) => [b, m, d, 'R', b === 0 ? 85 : 72])), ...[[0, 1.5], [1.5, 0.5], [2, 1.5], [3.5, 0.5]].flatMap(([b, d]) => [[b, r, d, 'L', 85], [b, r + 12, d, 'L', 75]])] },
    octaves: { name: 'Basse en octaves', beats: 4, drums: 'pop', desc: 'Main gauche : la basse en octaves sur chaque temps. Main droite : l’accord sur les temps 1 et 3.', f: (v, r) => [...[0, 2].flatMap((b) => v.map((m) => [b, m, 2, 'R', 72])), ...[0, 1, 2, 3].flatMap((b) => [[b, r, 1, 'L', b ? 70 : 85], [b, r + 12, 1, 'L', 65]])] },
    waltz: { name: 'Valse (3 temps)', beats: 3, drums: 'waltz', desc: 'Main gauche : la basse sur le 1er temps. Main droite : l’accord sur les temps 2 et 3 (« boum – tchac – tchac »).', f: (v, r) => [[0, r, 1, 'L', 85], ...[1, 2].flatMap((b) => v.map((m) => [b, m, 1, 'R', 62]))] },
  };
  const DRUMS = {
    pop: (b) => [[0, 36], [2, 36], [1, 38], [3, 38], ...[0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5].map((x) => [x, 42])],
    ballad: () => [[0, 36], [2.5, 36], [1, 37], [3, 37], ...[0, 1, 2, 3].map((x) => [x, 42])],
    rock: () => [[0, 36], [1.5, 36], [2, 36], [1, 38], [3, 38], ...[0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5].map((x) => [x, 42])],
    waltz: () => [[0, 36], [1, 42], [2, 42]],
  };

  PA.PROGRESSIONS = {
    axis: { name: 'I – V – vi – IV (Let It Be…)', chords: [[0, 'maj'], [7, 'maj'], [9, 'min'], [5, 'maj']] },
    sad: { name: 'vi – IV – I – V (ballade)', chords: [[9, 'min'], [5, 'maj'], [0, 'maj'], [7, 'maj']] },
    fifties: { name: 'I – vi – IV – V (années 50)', chords: [[0, 'maj'], [9, 'min'], [5, 'maj'], [7, 'maj']] },
    canon: { name: 'Canon de Pachelbel', chords: [[0, 'maj'], [7, 'maj'], [9, 'min'], [4, 'min'], [5, 'maj'], [0, 'maj'], [5, 'maj'], [7, 'maj']] },
    twofive: { name: 'ii – V – I – I (jazz, variété)', chords: [[2, 'm7'], [7, '7'], [0, 'maj7'], [0, 'maj7']] },
    blues: { name: 'Blues 12 mesures', chords: [[0, '7'], [0, '7'], [0, '7'], [0, '7'], [5, '7'], [5, '7'], [0, '7'], [0, '7'], [7, '7'], [5, '7'], [0, '7'], [7, '7']] },
    sus: { name: 'I – Isus4 – IV – V (couleurs pop)', chords: [[0, 'maj'], [0, 'sus4'], [5, 'add9'], [7, 'sus4'], [7, 'maj']] },
    slash: { name: 'I – V/7 – vi – IV/1 (basse qui descend)', chords: [[0, 'maj'], [7, 'maj', 11], [9, 'min'], [5, 'maj', 0], [2, 'min', 5], [0, 'maj', 7], [5, 'maj'], [7, 'maj']] },
    minor: { name: 'i – VI – III – VII (pop mineure)', chords: [[9, 'min'], [5, 'maj'], [0, 'maj'], [7, 'maj']] },
  };

  // Construit un morceau (même format que PA.parseMidi) à partir d'une grille et d'un motif.
  PA.makeAccompaniment = function ({ tonic = 0, prog = 'axis', pattern = 'pop8', bpm = 90, reps = 4, drums = true, title }) {
    const P = PA.PATTERNS[pattern];
    const G = PA.PROGRESSIONS[prog];
    const spb = 60 / bpm;
    const barBeats = P.beats;
    const R = [], L = [], D = [];
    let prev = null, bar = 0;
    const gridChords = [];
    for (let rep = 0; rep < reps; rep++) {
      for (const [deg, type, bassDeg] of G.chords) {
        const root = (tonic + deg) % 12;
        const v = T.closestVoicing(root, type, prev, 57, 76);
        prev = v;
        const bassPc = bassDeg != null ? (tonic + bassDeg) % 12 : root;
        const r = 36 + ((bassPc - 36) % 12 + 12) % 12;
        const t0 = bar * barBeats;
        P.f(v, r).forEach(([b, m, d, h, vel]) => (h === 'L' ? L : R).push({ midi: m, beat: t0 + b, beats: d, vel }));
        if (drums && P.drums) {
          DRUMS[P.drums]().forEach(([b, m]) => D.push({ midi: m, beat: t0 + b, beats: 0.25, vel: m === 42 ? 60 : 95 }));
          if (bar === 0) D.push({ midi: 49, beat: 0, beats: 1, vel: 90 });
        }
        gridChords.push({ time: t0 * spb, end: (t0 + barBeats) * spb, root, type, bass: bassPc });
        bar++;
      }
    }
    const end = bar * barBeats;
    // Accord final.
    const fv = T.closestVoicing(tonic, G.chords[0][1] === 'min' ? 'min' : 'maj', prev, 57, 76);
    fv.forEach((m) => R.push({ midi: m, beat: end, beats: barBeats, vel: 70 }));
    L.push({ midi: 36 + ((tonic - 36) % 12 + 12) % 12, beat: end, beats: barBeats, vel: 80 });
    if (drums) D.push({ midi: 49, beat: end, beats: 1, vel: 90 }, { midi: 36, beat: end, beats: 1, vel: 90 });
    const toNotes = (list) => list.map((e) => ({ midi: e.midi, time: e.beat * spb, dur: Math.max(0.05, e.beats * spb * 0.92), vel: e.vel || 80 }));
    const tracks = [
      { id: 0, name: 'Main droite', channel: 0, program: 0, drums: false, notes: toNotes(R) },
      { id: 1, name: 'Main gauche', channel: 1, program: 0, drums: false, notes: toNotes(L) },
    ];
    if (D.length) tracks.push({ id: 2, name: 'Batterie', channel: 9, program: 0, drums: true, notes: toNotes(D) });
    const bars = [], beats = [];
    for (let b = 0; b <= bar; b++) {
      bars.push({ time: b * barBeats * spb, num: barBeats, den: 4 });
      for (let k = 0; k < barBeats; k++) beats.push({ time: (b * barBeats + k) * spb, strong: k === 0 });
    }
    const parsed = { name: title, bpm, tracks, bars, beats, duration: (end + barBeats) * spb, keySig: null };
    return { parsed, hands: { 0: 'R', 1: 'L', 2: 'D' }, gridChords };
  };

  // Morceau prêt à jouer (pour le parcours et l'impro).
  PA.accompanimentSong = function (o) {
    const tonicName = T.pcName(o.tonic || 0, { short: true });
    const title = o.title || PA.PATTERNS[o.pattern].name + ' – ' + PA.PROGRESSIONS[o.prog].name.split(' (')[0] + ' en ' + tonicName;
    const acc = PA.makeAccompaniment(Object.assign({}, o, { title }));
    const song = PA.buildSong(acc.parsed, acc.hands, { id: 'gen:' + [o.tonic, o.prog, o.pattern, o.jam ? 'jam' : ''].join('-'), title, composer: o.jam ? 'Improvisation' : 'Accompagnement' });
    song.grid = acc.gridChords.map((g) => Object.assign(g, { pcs: T.chordType(g.type).iv.map((x) => (g.root + x) % 12), symbol: T.chordSymbol(g.root, g.type, g.bass !== g.root ? g.bass : null), short: T.chordSymbol(g.root, g.type, g.bass !== g.root ? g.bass : null).split(' (')[0] }));
    song.gridNotes = PA.gridNotes(song.grid);
    song.generated = true;
    if (o.jam) {
      song.jam = true;
      const sc = PA.theory.SCALES[o.scale || 'penta'];
      // Gamme mineure sur une grille majeure : on part du relatif mineur (sauf pour le blues, joué sur la tonique).
      const tpc = (o.scale === 'pentam' || o.scale === 'blues' || o.scale === 'minor') && o.prog !== 'blues' ? (o.tonic + 9) % 12 : o.tonic;
      song.highlightPcs = new Set(sc.iv.map((x) => (tpc + x) % 12));
      song.highlightRoot = tpc;
      song.scaleName = T.pcName(tpc, { short: true }) + ' ' + sc.of;
    }
    return song;
  };
})();
