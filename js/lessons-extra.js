// Leçons supplémentaires : rythme, défis chronométrés, oreille, pop avancé,
// accompagnement et improvisation (ces deux derniers ouvrent l'écran « Jouer »).
(function () {
  const PA = (window.PA = window.PA || {});
  const T = PA.theory;
  const H = PA.lessonHelpers;
  const { noteStep, seqStep, chordStep, choiceStep, range, draw, pick, shuffle, white, TONIC_OPT } = H;
  const L = PA.lessons;
  const ch = (chapter, list) => list.forEach((l) => L.push(Object.assign({ chapter }, l)));
  const pn = (pc) => T.pcName(pc, { short: true });

  // ===== 9. Lire le rythme =====
  // Une figure = { d: durée en temps, rest: silence ? }. On remplit des mesures de 4 temps avec des « cellules ».
  const N = (d) => ({ d });
  const Rr = (d) => ({ d, rest: true });
  const CELLS = {
    1: [[N(1)], [N(1)], [N(2)], [N(4)]],
    2: [[N(1)], [N(1)], [N(2)], [Rr(1)], [Rr(2)]],
    3: [[N(1)], [N(0.5), N(0.5)], [N(0.5), N(0.5)], [N(2)], [Rr(1)]],
    4: [[N(1)], [N(1.5), N(0.5)], [N(1.5), N(0.5)], [N(0.5), N(0.5)], [N(2)], [Rr(1)], [Rr(0.5), N(0.5)]],
  };
  function makeBar(level) {
    for (let g = 0; g < 50; g++) {
      const out = [];
      let left = 4;
      while (left > 0) {
        const opts = CELLS[level].filter((c) => c.reduce((a, x) => a + x.d, 0) <= left);
        const c = pick(opts);
        out.push(...c);
        left -= c.reduce((a, x) => a + x.d, 0);
      }
      // Une mesure doit commencer par une note, en contenir au moins deux, et pas trop de silences.
      const restBeats = out.filter((x) => x.rest).reduce((a, x) => a + x.d, 0);
      if (!out[0].rest && out.filter((x) => !x.rest).length >= 2 && restBeats <= (level === 2 ? 2 : 1)) return out;
    }
    return [N(1), N(1), N(1), N(1)];
  }
  function rhythmStep(level, bars, bpm) {
    let pattern = [];
    for (let b = 0; b < bars; b++) pattern = pattern.concat(makeBar(level));
    return { mode: 'rhythm', pattern, bpm, beatsPerBar: 4, prompt: 'Tape ce rythme sur n’importe quelle touche', sub: 'Clique sur « À toi » : 4 clics de décompte, puis joue en suivant le curseur.', example: { rhythm: true } };
  }
  const BPM_OPT = { id: 'bpm', label: 'Tempo', type: 'select', def: '70', values: [['50', '50 (lent)'], ['60', '60'], ['70', '70'], ['80', '80'], ['100', '100 (rapide)']] };
  const BARS_OPT = { id: 'bars', label: 'Longueur', type: 'select', def: '1', values: [['1', '1 mesure'], ['2', '2 mesures']] };
  ch('9. Lire le rythme', [
    {
      id: 'rhythm-1', title: 'Noires, blanches et rondes', options: [BPM_OPT, BARS_OPT],
      intro: `<p>Le rythme dit <b>quand</b> jouer et <b>combien de temps</b> tenir. On compte des <b>temps</b> réguliers, comme les tic-tac d'une horloge : « 1, 2, 3, 4 ».</p>
      <ul><li>La <b>noire</b> ♩ (rond plein + hampe) dure <b>1 temps</b>.</li><li>La <b>blanche</b> 𝅗𝅥 (rond vide + hampe) dure <b>2 temps</b>.</li><li>La <b>ronde</b> 𝅝 (rond vide, sans hampe) dure <b>4 temps</b>.</li></ul>
      <p>Le « 4/4 » au début signifie : <b>4 temps par mesure</b>. Tape une touche à chaque note, au bon moment. Les chiffres sous la ligne t'aident à compter.</p>`,
      build: (o) => Array.from({ length: 6 }, () => rhythmStep(1, +o.bars, +o.bpm)),
    },
    {
      id: 'rhythm-2', title: 'Les silences', options: [BPM_OPT, BARS_OPT],
      intro: `<p>Un <b>silence</b> se compte comme une note, mais on ne joue pas.</p><ul><li>Le <b>soupir</b> (petit zigzag) = silence d'<b>1 temps</b>.</li><li>La <b>demi-pause</b> (petit rectangle posé sur la ligne) = silence de <b>2 temps</b>.</li></ul><p>Continue de compter dans ta tête pendant les silences !</p>`,
      build: (o) => Array.from({ length: 6 }, () => rhythmStep(2, +o.bars, +o.bpm)),
    },
    {
      id: 'rhythm-3', title: 'Les croches', options: [BPM_OPT, BARS_OPT],
      intro: `<p>Deux <b>croches</b> (reliées par une barre) se partagent <b>1 temps</b> : chacune dure ½ temps.</p><p>Compte « <b>1 et 2 et 3 et 4 et</b> » : les croches tombent sur le chiffre <b>et</b> sur le « et ».</p>`,
      build: (o) => Array.from({ length: 6 }, () => rhythmStep(3, +o.bars, +o.bpm)),
    },
    {
      id: 'rhythm-4', title: 'Noire pointée et croche', options: [BPM_OPT, BARS_OPT],
      intro: `<p>Le <b>point</b> après une note la rallonge de moitié : une <b>noire pointée</b> dure 1 temps ½.</p><p>Elle est souvent suivie d'une croche : « <b>1 – – et 2</b> ». C'est le rythme de nombreuses chansons (<i>Au clair de la lune</i> : « au clair », <i>Joyeux anniversaire</i> : « joyeux an-»).</p>`,
      build: (o) => Array.from({ length: 6 }, () => rhythmStep(4, +o.bars, +o.bpm)),
    },
  ]);

  // ===== 10. Défis chronométrés =====
  function readingPool(pool, clef) {
    return () => draw(pool, 200).map((m) => noteStep(m, { staff: true, clef, prompt: 'Vite ! Quelle est cette note ?', hintNotes: [m] }));
  }
  const timedIntro = (what) => `<p>Joue le plus de ${what} possible en <b>60 secondes</b>. Le chrono démarre à ta <b>première note</b>.</p><p>Seules les réponses justes du premier coup comptent. Essaie de battre ton record chaque jour !</p>`;
  ch('10. Défis chronométrés', [
    { id: 'challenge-t', title: '⏱ Clé de sol (60 s)', timed: 60, starAt: [10, 20, 30], reading: true, range: [55, 84], intro: timedIntro('notes de la clé de sol'), build: readingPool(range(60, 79, white), 'T') },
    { id: 'challenge-b', title: '⏱ Clé de fa (60 s)', timed: 60, starAt: [10, 20, 30], reading: true, range: [36, 72], intro: timedIntro('notes de la clé de fa'), build: readingPool(range(41, 60, white), 'B') },
    { id: 'challenge-g', title: '⏱ Les deux portées (60 s)', timed: 60, starAt: [8, 16, 25], reading: true, range: [36, 84], intro: timedIntro('notes sur la double portée'), build: readingPool(range(43, 79, white), 'G') },
    {
      id: 'challenge-chords', title: '⏱ Accords majeurs et mineurs (60 s)', timed: 60, starAt: [5, 10, 16],
      intro: timedIntro('accords') + '<p>N’importe quel renversement est accepté.</p>',
      build: () => {
        const roots = [0, 2, 4, 5, 7, 9, 11, 1, 3, 6, 8, 10];
        let last = null;
        return Array.from({ length: 120 }, () => {
          let r, ty;
          do {
            r = pick(roots.slice(0, 7 + Math.floor(Math.random() * 6)));
            ty = pick(['maj', 'min']);
          } while (last === r + ty);
          last = r + ty;
          return chordStep(r, ty, { prompt: 'Joue <b>' + T.chordSymbol(r, ty) + '</b>' });
        });
      },
    },
  ]);

  // ===== 11. Oreille musicale =====
  const IV_SONGS = {
    1: '« Les Dents de la mer »', 2: '« Frère Jacques » (Frè-re)', 3: '« Greensleeves » (le début)', 4: '« Oh When the Saints » (Oh when)',
    5: '« La Marseillaise » (Al-lons)', 6: '« Maria » (West Side Story)', 7: '« Ah ! vous dirai-je, maman » (Ah vous)', 9: '« My Bonnie » (My Bon-)',
    10: 'le thème original de « Star Trek »', 12: '« Over the Rainbow » (Some-where)',
  };
  const IV_LEVELS = { easy: [4, 5, 7, 12], mid: [2, 3, 4, 5, 7, 9, 12], all: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] };
  const CAP = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  ch('11. Oreille musicale', [
    {
      id: 'ear-int', title: 'Reconnaître les intervalles',
      options: [{ id: 'level', label: 'Niveau', type: 'select', def: 'easy', values: [['easy', 'Facile (4 intervalles)'], ['mid', 'Moyen (7)'], ['all', 'Tous']] }, { id: 'dir', label: 'Sens', type: 'select', def: 'up', values: [['up', 'Montant'], ['down', 'Descendant'], ['harm', 'Ensemble (harmonique)']] }],
      intro: `<p>Un <b>intervalle</b> est la distance entre deux notes. Chaque intervalle a une couleur, qu'on retient grâce à un début de chanson connu.</p>`,
      extra: (o) => `<ul class="small">${IV_LEVELS[o.level].filter((i) => IV_SONGS[i]).map((i) => `<li><button class="chip" data-preview="60,${60 + i}"><small>${i} ½ t.</small>${T.INTERVALS[i].split(' (')[0]}</button> ${IV_SONGS[i]}</li>`).join('')}</ul>`,
      build: (o) => Array.from({ length: 12 }, () => {
        const iv = pick(IV_LEVELS[o.level]);
        const lo = 52 + Math.floor(Math.random() * 12);
        const notes = o.dir === 'down' ? [lo + iv, lo] : [lo, lo + iv];
        return choiceStep({
          prompt: 'Écoute : quel intervalle ?',
          choices: IV_LEVELS[o.level].map((k) => ({ label: CAP(T.INTERVALS[k].split(' (')[0]), ok: k === iv })),
          example: o.dir === 'harm' ? { notes, chord: true } : { notes, arpeggio: 0.7 },
          autoPlay: true,
          revealNotes: notes,
          reveal: 'C’était une ' + T.INTERVALS[iv] + (IV_SONGS[iv] ? ', comme ' + IV_SONGS[iv] : ''),
        });
      }),
    },
    {
      id: 'ear-dict', title: 'Dictée de mélodies',
      options: [{ id: 'len', label: 'Longueur', type: 'select', def: '3', values: [['3', '3 notes'], ['4', '4 notes'], ['5', '5 notes']] }, { id: 'notes', label: 'Notes', type: 'select', def: '5', values: [['3', 'Do Ré Mi'], ['5', 'Do à Sol'], ['8', 'Toute la gamme de Do']] }],
      intro: `<p>Écoute la petite mélodie, puis <b>rejoue-la</b>. Elle commence toujours sur le <b>Do central (Do3)</b>.</p><p>Chante-la dans ta tête avant de jouer. Demande un indice si tu bloques.</p>`,
      build: (o) => {
        const scale = [60, 62, 64, 65, 67, 69, 71, 72].slice(0, +o.notes);
        return Array.from({ length: 8 }, () => {
          const mel = [60];
          let i = 0;
          while (mel.length < +o.len) {
            i = Math.max(0, Math.min(scale.length - 1, i + pick([-2, -1, 1, 1, 2, 0, -1])));
            mel.push(scale[i]);
          }
          const st = seqStep(mel, { prompt: 'Écoute, puis rejoue la mélodie', sub: 'Elle commence sur Do3', staff: false, hintAlways: false, exampleSpeed: 0.55 });
          st.autoPlay = true;
          st.reveal = mel.map((m) => pn(T.pc(m))).join(' – ');
          return st;
        });
      },
    },
    {
      id: 'ear-prog', title: 'Reconnaître une grille d’accords',
      intro: `<p>Écoute l'enchaînement de 4 accords et retrouve la grille. Repère surtout <b>l'accord mineur</b> (le plus sombre) et sa place, et la <b>fin</b> : est-ce que ça « retombe » sur l'accord de départ ?</p>`,
      build: () => {
        const P = {
          axis: ['I – V – vi – IV', [[0, 'maj'], [7, 'maj'], [9, 'min'], [5, 'maj']]],
          sad: ['vi – IV – I – V', [[9, 'min'], [5, 'maj'], [0, 'maj'], [7, 'maj']]],
          fifties: ['I – vi – IV – V', [[0, 'maj'], [9, 'min'], [5, 'maj'], [7, 'maj']]],
          cadence: ['I – IV – V – I', [[0, 'maj'], [5, 'maj'], [7, 'maj'], [0, 'maj']]],
        };
        const keys = Object.keys(P);
        return Array.from({ length: 8 }, () => {
          const k = pick(keys);
          const tonic = pick([0, 2, 5, 7, 9]);
          let prev = null;
          const chords = P[k][1].map(([d, ty]) => (prev = T.closestVoicing((tonic + d) % 12, ty, prev, 55, 74)));
          const withBass = chords.map((c, i) => [36 + (((tonic + P[k][1][i][0]) % 12) + 12 - 0) % 12, ...c]);
          return choiceStep({
            prompt: 'Écoute : quelle grille ?',
            choices: keys.map((x) => ({ label: P[x][0], ok: x === k })),
            example: { chords: withBass, dur: 1.0 },
            autoPlay: true,
            reveal: P[k][1].map(([d, ty]) => T.chordSymbol((tonic + d) % 12, ty).split(' (')[0]).join(' – '),
          });
        });
      },
    },
  ]);

  // ===== 12. Pop avancé =====
  function slashStep(root, type, bassPc, prev, o = {}) {
    const v = T.closestVoicing(root, type, prev, 57, 76);
    const b = 36 + ((bassPc - 36) % 12 + 12) % 12;
    const st = chordStep(root, type, Object.assign({ bass: bassPc, voicing: [b, ...v] }, o));
    if (!st.pcs.includes(bassPc)) st.pcs = st.pcs.concat([bassPc]);
    return { st, v };
  }
  ch('12. Pop avancé : couleurs et basses', [
    {
      id: 'pop-sus-ctx', title: 'sus4, sus2, add9 en situation', options: [TONIC_OPT],
      intro: `<p>Les pianistes pop « colorent » un accord en remplaçant ou en ajoutant une note :</p><ul><li><b>sus4</b> : la tierce monte d'un demi-ton (ou d'un ton) vers la <b>quarte</b>, puis <b>redescend</b> : tension → détente.</li><li><b>sus2</b> : la tierce descend sur la <b>seconde</b> : son ouvert, aérien.</li><li><b>add9</b> : on <b>ajoute</b> la 9e (la 2de) à l'accord complet : très utilisé par Elton John, Coldplay…</li></ul>`,
      build: (o) => {
        const t = o.tonic;
        const out = [];
        const seqs = [
          [[0, 'maj'], [0, 'sus4'], [0, 'maj']],
          [[7, 'maj'], [7, 'sus4'], [7, 'maj']],
          [[5, 'maj'], [5, 'add9'], [5, 'maj']],
          [[0, 'maj'], [0, 'sus2'], [0, 'maj']],
          [[9, 'min'], [9, 'madd9'], [9, 'min']],
        ];
        seqs.forEach((sq) => {
          let prev = null;
          sq.forEach(([d, ty], i) => {
            const r = (t + d) % 12;
            const v = i === 0 ? T.chordNotes(r, ty, { base: 60 }) : T.closestVoicing(r, ty, prev, 57, 79);
            prev = v;
            const note = ty === 'sus4' ? 'la 3ce monte sur la 4te' : ty === 'sus2' ? 'la 3ce descend sur la 2de' : /add9/.test(ty) ? 'on ajoute la 9e (une 2de)' : i === 2 ? 'résolution : retour à l’accord' : 'accord de départ';
            out.push(chordStep(r, ty, { voicing: v, prompt: 'Joue <b>' + T.chordSymbol(r, ty) + '</b>', sub: note, hintAlways: i > 0 }));
          });
        });
        return out;
      },
    },
    {
      id: 'pop-slash', title: 'Accords « slash » : C/E, F/G…', options: [TONIC_OPT], range: [36, 84],
      intro: `<p>Un accord écrit <b>C/E</b> (« Do sur Mi ») veut dire : <b>accord de Do</b> à la main droite, mais avec <b>Mi à la basse</b> (main gauche). C'est un renversement, noté autrement.</p><p><b>F/G</b> est un cas à part : la basse Sol n'appartient pas à l'accord de Fa. Ça donne un son « suspendu », typique de la pop et du gospel, qui remplace avantageusement un accord de Sol.</p><p>Les accords slash servent surtout à faire <b>descendre la basse</b> pas à pas : C – G/B – Am – Am/G – F – C/E – Dm – G.</p>`,
      build: (o) => {
        const t = o.tonic;
        const seq = [[0, 'maj', 0], [7, 'maj', 11], [9, 'min', 9], [9, 'min', 7], [5, 'maj', 5], [0, 'maj', 4], [2, 'min', 2], [7, 'maj', 7], [5, 'maj', 7], [0, 'maj', 0]];
        let prev = null;
        return seq.map(([d, ty, b], i) => {
          const r = (t + d) % 12, bp = (t + b) % 12;
          const sym = T.chordSymbol(r, ty, bp !== r ? bp : null);
          const { st, v } = slashStep(r, ty, bp, prev, {
            prompt: 'Joue <b>' + sym + '</b>',
            sub: bp !== r ? 'Main gauche : <b>' + pn(bp) + '</b> à la basse · main droite : ' + T.chordSymbol(r, ty).split(' (')[0] : 'Main gauche : la fondamentale <b>' + pn(r) + '</b>',
            hintAlways: i < 3,
            reveal: i === 8 ? 'F/G : un accord de Fa sur une basse de Sol, prêt à revenir sur Do.' : '',
          });
          prev = v;
          return st;
        });
      },
    },
  ]);

  // ===== 13. Accompagner et improviser =====
  const PROG_OPT = { id: 'prog', label: 'Grille', type: 'select', def: 'axis', values: Object.keys(PA.PROGRESSIONS).map((k) => [k, PA.PROGRESSIONS[k].name]) };
  const PAT_OPT = { id: 'pattern', label: 'Rythme', type: 'select', def: 'pop8', values: Object.keys(PA.PATTERNS).map((k) => [k, PA.PATTERNS[k].name]) };
  const TEMPO_OPT = { id: 'bpm', label: 'Tempo', type: 'select', def: '80', values: [['60', '60'], ['70', '70'], ['80', '80'], ['90', '90'], ['100', '100'], ['120', '120']] };
  ch('13. Accompagner et improviser', [
    {
      id: 'acc-gen', title: 'Les rythmes d’accompagnement pop', options: [TONIC_OPT, PROG_OPT, PAT_OPT, TEMPO_OPT, { id: 'drums', label: 'Batterie', type: 'check', def: true }],
      intro: `<p>Connaître les accords ne suffit pas : il faut un <b>rythme</b> pour accompagner une chanson. Choisis une grille et un motif : l'appli fabrique un morceau d'entraînement, avec batterie, que tu joues dans l'écran <b>Jouer</b> (main par main, ralenti, en boucle…).</p>`,
      extra: (o) => `<p class="small"><b>${PA.PATTERNS[o.pattern].name}</b> : ${PA.PATTERNS[o.pattern].desc}</p>`,
      launch: (o) => PA.accompanimentSong({ tonic: o.tonic, prog: o.prog, pattern: o.pattern, bpm: +o.bpm, drums: o.drums, reps: o.prog === 'blues' ? 2 : 4 }),
      launchPractice: 'R',
      launchSpeed: 0.7,
    },
    {
      id: 'acc-rock', title: 'Piano rock façon années 70', options: [TONIC_OPT, PROG_OPT, TEMPO_OPT],
      intro: `<p>Le piano rock des années 70 (pense à Elton John, Billy Joel, Michel Polnareff) : <b>main gauche en octaves</b> qui pulse, <b>main droite en accords syncopés</b> (certains accords tombent juste avant le temps).</p><p>Commence main gauche seule à 60 %, puis main droite, puis les deux.</p>`,
      launch: (o) => PA.accompanimentSong({ tonic: o.tonic, prog: o.prog, pattern: 'rock', bpm: +o.bpm, drums: true, reps: 4 }),
      launchPractice: 'L',
      launchSpeed: 0.6,
    },
    {
      id: 'jam', title: 'Improviser sur une grille', options: [TONIC_OPT, PROG_OPT, { id: 'scale', label: 'Gamme', type: 'select', def: 'penta', values: [['penta', 'Pentatonique majeure (joyeuse)'], ['pentam', 'Pentatonique mineure (rock, blues)'], ['blues', 'Gamme blues']] }, PAT_OPT, TEMPO_OPT],
      intro: `<p>Improviser, c'est inventer une mélodie pendant que l'accompagnement tourne. Le secret : rester sur les <b>notes de la gamme</b>, surlignées sur le clavier. Avec la <b>pentatonique</b>, presque tout sonne juste !</p><ul><li>Commence avec 2 ou 3 notes, en rythme.</li><li>Répète tes petites idées, puis varie-les.</li><li>Termine tes phrases sur la <b>note de base</b> (marquée ●).</li></ul><p>Astuce : la grille <b>Blues 12 mesures</b> avec la <b>gamme blues</b> est un grand classique.</p>`,
      launch: (o) => PA.accompanimentSong({ tonic: o.tonic, prog: o.prog, pattern: o.pattern, bpm: +o.bpm, drums: true, reps: 8, jam: true, scale: o.scale }),
    },
  ]);
})();
