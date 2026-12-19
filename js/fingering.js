// Doigtés automatiques (1 = pouce … 5 = auriculaire), main par main.
// Les fichiers MIDI ne contiennent pas de doigtés : on les calcule. Une partition MusicXML
// peut en donner certains : ils sont gardés tels quels et servent de point d'appui.
//
// Méthode : programmation dynamique (Viterbi) sur la suite des « événements » de chaque
// main (note seule ou accord). Le coût d'un doigté s'inspire du modèle de Parncutt et al.
// (1997) : écarts confortables entre deux doigts, passage du pouce, pouce et 5e doigt sur
// les touches noires, même doigt sur deux touches voisines, déplacement de la main.
(function () {
  const PA = (window.PA = window.PA || {});

  // Écarts (en demi-tons, du doigt le plus petit vers le plus grand, main droite) :
  // [mini praticable, mini confortable, mini détendu, maxi détendu, maxi confortable, maxi praticable]
  const SPAN = {
    12: [-5, -3, 1, 5, 8, 10], 13: [-4, -2, 3, 7, 10, 12], 14: [-3, -1, 5, 9, 12, 14], 15: [-1, 1, 7, 10, 13, 15],
    23: [1, 1, 1, 2, 3, 5], 24: [1, 1, 3, 4, 5, 7], 25: [2, 2, 5, 6, 8, 10],
    34: [1, 1, 1, 2, 2, 4], 35: [1, 1, 3, 4, 5, 7], 45: [1, 1, 1, 2, 3, 5],
  };
  const BLACK = [0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0];
  const isBlack = (m) => BLACK[((m % 12) + 12) % 12] === 1;
  // Position physique d'une touche, en largeurs de touche blanche.
  const KX = [0, 0.55, 1, 1.45, 2, 3, 3.5, 4, 4.5, 5, 5.5, 6];
  const kx = (m) => Math.floor(m / 12) * 7 + KX[((m % 12) + 12) % 12];
  PA.keyX = kx;

  // Coût de l'écart entre deux doigts a < b posés sur p (doigt a) et q (doigt b).
  function spanCost(a, b, p, q, hand, chord) {
    const d = hand === 'R' ? q - p : p - q; // distance « dans le sens de la main »
    const t = SPAN[a * 10 + b];
    let c = 0;
    if (d < t[0]) c += 10 * (t[0] - d) + 6;
    else if (d > t[5]) c += 10 * (d - t[5]) + 6;
    if (d < t[1]) c += 2 * (t[1] - d);
    else if (d > t[4]) c += 2 * (d - t[4]);
    const k = a === 1 ? 1 : 2; // un écart entre deux doigts longs fatigue plus
    if (d < t[2]) c += (chord ? 0.5 : 1) * k * (t[2] - d);
    else if (d > t[3]) c += (chord ? 0.5 : 1) * k * (d - t[3]);
    return c;
  }

  // Coût propre d'une position (accord ou note seule).
  function stateCost(notes, fingers, hand) {
    let c = 0;
    // accord de 3 notes ou plus couvrant une quinte : pouce et 5e doigt aux extrémités, en général
    if (notes.length >= 3) {
      const span = notes[notes.length - 1].midi - notes[0].midi;
      const outer = [fingers[0], fingers[fingers.length - 1]].sort().join('');
      if (span >= 7 && outer !== '15') c += 0.9;
    }
    for (let i = 0; i < notes.length; i++) {
      const f = fingers[i], m = notes[i].midi;
      if (f === 1 && isBlack(m)) c += 0.8; // pouce sur une touche noire
      if (f === 5 && isBlack(m)) c += 0.5;
      if (f === 4) c += 0.25; // l'annulaire est le doigt le moins indépendant
      if (notes[i].finger && notes[i].finger !== f) c += 60; // doigté écrit sur la partition
      for (let j = i + 1; j < notes.length; j++) {
        const a = Math.min(f, fingers[j]), b = Math.max(f, fingers[j]);
        const pa = f < fingers[j] ? m : notes[j].midi, pb = f < fingers[j] ? notes[j].midi : m;
        c += spanCost(a, b, pa, pb, hand, true);
      }
      // dans un accord, des doigts voisins sur des notes proches et des doigts écartés sur des notes éloignées
      if (i > 0) {
        const a = Math.min(f, fingers[i - 1]), b = Math.max(f, fingers[i - 1]);
        const d = Math.abs(m - notes[i - 1].midi), t = SPAN[a * 10 + b];
        c += 0.3 * Math.abs(d - (t[2] + t[3]) / 2);
      }
    }
    return c;
  }

  // « Ancre » de la main : où tomberait le pouce si les doigts étaient posés sur des touches voisines.
  function anchor(notes, fingers, hand) {
    let s = 0;
    for (let i = 0; i < notes.length; i++) s += kx(notes[i].midi) + (hand === 'R' ? -(fingers[i] - 1) : fingers[i] - 1);
    return s / notes.length;
  }

  // Coût du passage d'une position à la suivante.
  function moveCost(A, B, hand, gap) {
    // détente : avec du temps entre deux événements, la main peut se replacer
    const relax = gap > 1.2 ? 0.25 : gap > 0.6 ? 0.55 : 1;
    if (A.notes.length === 1 && B.notes.length === 1) {
      const f = A.fingers[0], g = B.fingers[0], p = A.notes[0].midi, q = B.notes[0].midi;
      if (f === g) {
        if (p === q) return 0;
        return relax * (4 + Math.abs(p - q) * 0.6); // même doigt sur deux notes différentes
      }
      const a = Math.min(f, g), b = Math.max(f, g);
      let c = spanCost(a, b, f < g ? p : q, f < g ? q : p, hand, false);
      // passage du pouce / croisement : seulement avec le pouce, et de préférence sur des touches blanches
      const up = hand === 'R' ? q > p : q < p;
      const crossing = (g < f && up) || (g > f && !up && p !== q);
      if (crossing) {
        if (f !== 1 && g !== 1) c += 12; // un doigt long qui en enjambe un autre
        else if ((g === 1 && isBlack(q)) || (f === 1 && isBlack(p))) c += 2;
        else c += 0.6;
      }
      // trois-quatre et quatre-cinq enchaînés sont malcommodes
      if ((a === 3 && b === 4) || (a === 4 && b === 5)) c += 0.4;
      return relax * c;
    }
    // accords : coût du déplacement de la main, plus les doigts gardés sur des notes différentes
    let c = Math.abs(anchor(A.notes, A.fingers, hand) - anchor(B.notes, B.fingers, hand)) * 0.5;
    const shared = new Map();
    A.notes.forEach((n, i) => shared.set(A.fingers[i], n.midi));
    B.notes.forEach((n, i) => {
      const p = shared.get(B.fingers[i]);
      if (p != null && p !== n.midi && gap < 0.25) c += 1.5;
    });
    return relax * c;
  }

  // Tous les doigtés possibles d'un accord de k notes (doigts dans l'ordre des hauteurs).
  const combos = {};
  function fingerSets(k, hand) {
    const key = k + hand;
    if (combos[key]) return combos[key];
    const out = [];
    const rec = (start, acc) => {
      if (acc.length === k) return out.push(hand === 'R' ? acc.slice() : acc.slice().reverse());
      for (let f = start; f <= 5; f++) rec(f + 1, acc.concat(f));
    };
    rec(1, []);
    return (combos[key] = out);
  }

  // Regroupe les notes d'une main en événements (attaques quasi simultanées).
  function events(notes) {
    const ev = [];
    notes.forEach((n) => {
      const last = ev[ev.length - 1];
      if (last && n.time - last.time < 0.035 && last.notes.length < 5) last.notes.push(n);
      else ev.push({ time: n.time, notes: [n] });
    });
    ev.forEach((e) => e.notes.sort((a, b) => a.midi - b.midi));
    return ev;
  }

  function solveHand(notes, hand) {
    const ev = events(notes);
    if (!ev.length) return;
    // on traite par morceaux (silences de plus de 2 s) pour garder un calcul léger
    let start = 0;
    for (let i = 1; i <= ev.length; i++) {
      if (i === ev.length || ev[i].time - ev[i - 1].time > 2) {
        viterbi(ev.slice(start, i), hand);
        start = i;
      }
    }
  }

  function viterbi(ev, hand) {
    const layers = ev.map((e) => {
      const notes = e.notes.length > 5 ? e.notes.slice(0, 5) : e.notes;
      return fingerSets(notes.length, hand).map((fingers) => ({ notes, fingers, own: stateCost(notes, fingers, hand) }));
    });
    let cost = layers[0].map((s) => s.own);
    const back = [];
    for (let i = 1; i < layers.length; i++) {
      const gap = ev[i].time - ev[i - 1].time;
      const cur = layers[i], prev = layers[i - 1];
      const nc = new Array(cur.length), bk = new Array(cur.length);
      for (let j = 0; j < cur.length; j++) {
        let best = Infinity, arg = 0;
        for (let k = 0; k < prev.length; k++) {
          const c = cost[k] + moveCost(prev[k], cur[j], hand, gap);
          if (c < best) (best = c), (arg = k);
        }
        nc[j] = best + cur[j].own;
        bk[j] = arg;
      }
      back.push(bk);
      cost = nc;
    }
    let j = cost.indexOf(Math.min(...cost));
    for (let i = layers.length - 1; i >= 0; i--) {
      const s = layers[i][j];
      s.notes.forEach((n, k) => {
        if (!n.finger) {
          n.finger = s.fingers[k];
          n.fingerAuto = true;
        }
      });
      if (i > 0) j = back[i - 1][j];
    }
  }

  // Complète les doigtés d'un morceau (n.finger ; n.fingerAuto = estimé par l'appli).
  PA.fingering = {
    assign(song) {
      if (!song || !song.notes || song.fingered) return song;
      ['R', 'L'].forEach((h) => solveHand(song.notes.filter((n) => n.hand === h), h));
      song.fingered = true;
      return song;
    },
    // pour les tests
    _solve: (notes, hand) => solveHand(notes, hand),
  };
})();
