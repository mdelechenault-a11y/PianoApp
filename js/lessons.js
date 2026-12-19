// Parcours d'apprentissage sans fichier MIDI : clavier, lecture de notes, gammes, accords, harmonie, pop.
(function () {
  const PA = (window.PA = window.PA || {});
  const T = PA.theory;
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const shuffle = (a) => {
    a = [...a];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const range = (lo, hi, f = () => true) => {
    const o = [];
    for (let m = lo; m <= hi; m++) if (f(m)) o.push(m);
    return o;
  };
  const white = (m) => !T.isBlack(m);
  const nn = (m, o) => T.noteName(m, o);
  const pn = (pc, o) => T.pcName(pc, o);
  // Tire des notes au hasard en évitant deux fois la même à la suite.
  function draw(pool, n) {
    const out = [];
    let last = null;
    for (let i = 0; i < n; i++) {
      let m;
      let g = 0;
      do m = pick(pool);
      while (m === last && pool.length > 1 && g++ < 20);
      out.push(m);
      last = m;
    }
    return out;
  }
  const tonicOf = (pc, minor) => (minor ? T.MINOR_TONICS : T.TONICS).find((t) => t.pc === pc);

  // ---------- Constructeurs d'étapes ----------
  function noteStep(m, o = {}) {
    return {
      mode: 'seq',
      targets: [{ midi: o.anyOctave ? null : m, pc: T.pc(m) }],
      prompt: o.prompt || 'Joue cette note',
      sub: o.sub || '',
      staff: o.staff ? [{ midi: m, spelled: o.spelled }] : null,
      clef: o.clef,
      hint: o.hintNotes || [m],
      hintAlways: !!o.hintAlways,
      reveal: o.reveal || 'C’était ' + (o.spelled ? T.spelledName(o.spelled) + T.octaveFr(m) : nn(m, { flat: o.flat })),
      labels: o.labels,
    };
  }
  function seqStep(midis, o = {}) {
    return {
      mode: 'seq',
      targets: midis.map((m) => ({ midi: o.anyOctave ? null : m, pc: T.pc(m) })),
      prompt: o.prompt,
      sub: o.sub || '',
      staff: o.staff === false ? null : midis.map((m, i) => ({ midi: m, spelled: o.spelled && o.spelled[i] })),
      clef: o.clef,
      hint: midis,
      hintAlways: o.hintAlways !== false,
      marks: o.marks,
      reveal: o.reveal || '',
      example: o.example !== false ? { notes: midis, arpeggio: o.exampleSpeed || 0.35 } : null,
      labels: o.labels,
    };
  }
  function chordStep(root, type, o = {}) {
    const t = T.chordType(type);
    const pcs = t.iv.map((i) => (root + i) % 12);
    const bass = o.bass != null ? o.bass : null;
    const voicing = o.voicing || T.chordNotes(root, type, { inversion: o.inv || 0, base: o.base || 60 });
    const sym = T.chordSymbol(root, type, bass);
    let names = voicing.map((m) => pn(T.pc(m), { short: true })).join(' – ');
    return {
      mode: 'chord',
      pcs,
      bass,
      prompt: o.prompt || 'Joue l’accord <b>' + sym + '</b>',
      sub: o.sub != null ? o.sub : T.chordLongName(root, type) + (o.inv ? ' — ' + T.INVERSIONS[o.inv] : ''),
      staff: o.staff ? voicing.map((m) => ({ midi: m })) : null,
      clef: o.clef,
      hint: voicing,
      hintAlways: !!o.hintAlways,
      reveal: o.reveal || 'Notes : ' + names,
      example: { notes: voicing, chord: true },
      labels: o.labels,
    };
  }
  function choiceStep(o) {
    return Object.assign({ mode: 'choice' }, o);
  }

  // ---------- Options (tonalité, gamme…) ----------
  const TONIC_OPT = { id: 'tonic', label: 'Tonalité', type: 'tonic', def: 0 };

  const L = [];
  const ch = (chapter, list) => list.forEach((l) => L.push(Object.assign({ chapter }, l)));

  // ===== 1. Découvrir le clavier =====
  ch('1. Découvrir le clavier', [
    {
      id: 'kb-do', title: 'Trouver les Do',
      intro: `<p>Le clavier répète le même motif de <b>12 touches</b> (7 blanches, 5 noires). Les touches noires sont groupées par <b>2</b> et par <b>3</b> : c'est ton repère.</p>
      <p><b>Le Do est la touche blanche juste à gauche du groupe de 2 touches noires.</b></p>
      <p>Le Do au milieu de ton Korg s'appelle le <b>Do central</b> : <b>Do3</b> en France (on dit <b>C4</b> en anglais). Chaque octave plus haut, le numéro augmente.</p>`,
      build: () => [
        noteStep(60, { anyOctave: true, prompt: 'Joue un Do', sub: 'n’importe lequel', hintNotes: range(36, 96, (m) => T.pc(m) === 0), hintAlways: true }),
        noteStep(60, { prompt: 'Joue le Do central', sub: 'Do3 (C4)', hintAlways: true }),
        noteStep(72, { prompt: 'Joue le Do juste au-dessus', sub: 'Do4 (C5), une octave plus haut' }),
        noteStep(48, { prompt: 'Joue le Do une octave sous le Do central', sub: 'Do2 (C3)' }),
        noteStep(84, { prompt: 'Joue le Do deux octaves au-dessus du Do central', sub: 'Do5 (C6)' }),
        noteStep(36, { prompt: 'Joue le Do deux octaves sous le Do central', sub: 'Do1 (C2)' }),
      ],
    },
    {
      id: 'kb-cde', title: 'Do, Ré, Mi',
      intro: `<p>Autour du groupe de <b>2 touches noires</b> : <b>Do</b> (à gauche), <b>Ré</b> (au milieu), <b>Mi</b> (à droite).</p><p>Joue la note demandée, dans n'importe quelle octave.</p>`,
      build: () => draw([0, 2, 4], 8).map((pc, i) => noteStep(60 + pc, { anyOctave: true, prompt: 'Joue un <b>' + pn(pc) + '</b>', hintAlways: i < 3, hintNotes: range(36, 96, (m) => T.pc(m) === pc) })),
    },
    {
      id: 'kb-fgab', title: 'Fa, Sol, La, Si',
      intro: `<p>Autour du groupe de <b>3 touches noires</b> : <b>Fa</b> (à gauche), <b>Sol</b>, <b>La</b>, puis <b>Si</b> (à droite). Juste après le Si revient le Do.</p>`,
      build: () => draw([5, 7, 9, 11], 10).map((pc, i) => noteStep(60 + pc, { anyOctave: true, prompt: 'Joue un <b>' + pn(pc) + '</b>', hintAlways: i < 4, hintNotes: range(36, 96, (m) => T.pc(m) === pc) })),
    },
    {
      id: 'kb-white', title: 'Toutes les touches blanches',
      intro: `<p>Les 7 notes : <b>Do Ré Mi Fa Sol La Si</b>. En anglais : C D E F G A B (le La = A).</p><p>Sans aide cette fois ! Le bouton 💡 montre la réponse si tu bloques.</p>`,
      build: () => draw([0, 2, 4, 5, 7, 9, 11], 12).map((pc) => noteStep(60 + pc, { anyOctave: true, prompt: 'Joue un <b>' + pn(pc) + '</b>', hintNotes: range(36, 96, (m) => T.pc(m) === pc) })),
    },
    {
      id: 'kb-black', title: 'Touches noires : dièses et bémols',
      intro: `<p>Une touche noire porte <b>deux noms</b> :</p><ul><li><b>♯ dièse</b> = un demi-ton <b>au-dessus</b> (Do♯ = la noire à droite du Do)</li><li><b>♭ bémol</b> = un demi-ton <b>en dessous</b> (Ré♭ = la noire à gauche du Ré)</li></ul><p>Do♯ et Ré♭ sont donc la <b>même touche</b>.</p>`,
      build: () => draw([1, 3, 6, 8, 10], 10).map((pc, i) => {
        const flat = Math.random() < 0.5;
        return noteStep(60 + pc, { anyOctave: true, flat, prompt: 'Joue un <b>' + pn(pc, { flat }) + '</b>', sub: 'autre nom : ' + pn(pc, { flat: !flat }), hintAlways: i < 2, hintNotes: range(36, 96, (m) => T.pc(m) === pc) });
      }),
    },
    {
      id: 'kb-tones', title: 'Tons et demi-tons',
      intro: `<p>Le <b>demi-ton</b> est la plus petite distance : d'une touche à la touche voisine (noire ou blanche).</p><p>Un <b>ton</b> = 2 demi-tons.</p><p>Attention : entre <b>Mi et Fa</b>, et entre <b>Si et Do</b>, il n'y a pas de touche noire : ce sont des demi-tons.</p><p>C'est la base pour construire les gammes et les accords.</p>`,
      build: () => {
        const out = [];
        for (let i = 0; i < 8; i++) {
          const ref = pick(range(60, 71, white));
          const iv = pick([1, 2, -1, -2]);
          const tgt = ref + iv;
          const what = (Math.abs(iv) === 1 ? 'un demi-ton' : 'un ton') + (iv > 0 ? ' au-dessus' : ' en dessous');
          const s = noteStep(tgt, { prompt: 'Joue la note <b>' + what + '</b> de ' + nn(ref), flat: iv < 0, hintNotes: [ref, tgt] });
          s.marks = new Map([[ref, '●']]);
          out.push(s);
        }
        return out;
      },
    },
  ]);

  // ===== 2-4. Lecture de notes =====
  function readingLesson(id, title, pool, clef, intro, opts = {}) {
    return {
      id, title, intro, range: opts.range,
      build: () => draw(pool, opts.count || 12).map((m) => {
        let spelled = null;
        if (T.isBlack(m)) {
          const flat = Math.random() < 0.5;
          const sp = T.staffPos(m, flat);
          spelled = { letter: sp.letter, acc: sp.acc };
        }
        return noteStep(m, { staff: true, spelled, clef, prompt: 'Quelle est cette note ? <span class="muted">Joue-la sur le piano</span>', hintNotes: [m] });
      }),
      reading: true,
    };
  }
  ch('2. Lire les notes : clé de sol', [
    readingLesson('read-t1', 'Do3 à Sol3', range(60, 67, white), 'T', `<p>La <b>clé de sol</b> 𝄞 sert pour la <b>main droite</b> (les notes aiguës). Elle s'enroule autour de la 2e ligne : c'est le <b>Sol</b>.</p><p>Le <b>Do central (Do3)</b> est sous la portée, sur une petite ligne ajoutée. Ensuite chaque note monte d'un cran : ligne, interligne, ligne… Do (ligne ajoutée), Ré (sous la 1re ligne), Mi (1re ligne), Fa (1er interligne), Sol (2e ligne).</p>`, { range: [55, 84] }),
    readingLesson('read-t2', 'Do3 à Do4', range(60, 72, white), 'T', `<p>On continue : La (2e interligne), Si (3e ligne), Do4 (3e interligne).</p><p><b>Astuce</b> : les notes <b>dans les interlignes</b>, de bas en haut, forment le mot <b>« FA-LA-DO-MI »</b>.</p>`, { range: [55, 84] }),
    readingLesson('read-t3', 'Toute la portée', range(57, 81, white), 'T', `<p>Les <b>lignes</b> de la clé de sol, de bas en haut : <b>Mi, Sol, Si, Ré, Fa</b>. Les interlignes : <b>Fa, La, Do, Mi</b>.</p><p>Au-dessus et en dessous, on ajoute des lignes supplémentaires.</p>`, { range: [55, 84], count: 15 }),
    readingLesson('read-t4', 'Avec dièses et bémols', range(60, 79), 'T', `<p>Le <b>♯</b> devant une note la monte d'un demi-ton ; le <b>♭</b> la descend d'un demi-ton.</p><p>Repère d'abord la note sans altération, puis décale-toi d'une touche.</p>`, { range: [55, 84], count: 15 }),
  ]);
  ch('3. Lire les notes : clé de fa', [
    readingLesson('read-b1', 'Fa2 à Do3', range(53, 60, white), 'B', `<p>La <b>clé de fa</b> 𝄢 sert pour la <b>main gauche</b> (les notes graves). Ses deux points entourent la 4e ligne : c'est le <b>Fa</b> (Fa2).</p><p>Le Do central (Do3) est cette fois <b>au-dessus</b> de la portée, sur une ligne ajoutée.</p>`, { range: [36, 72] }),
    readingLesson('read-b2', 'Do2 à Do3', range(48, 60, white), 'B', `<p>Les <b>lignes</b> de la clé de fa, de bas en haut : <b>Sol, Si, Ré, Fa, La</b>. Les interlignes : <b>La, Do, Mi, Sol</b>.</p><p>Le Do2 est dans le 2e interligne.</p>`, { range: [36, 72] }),
    readingLesson('read-b3', 'Toute la portée', range(40, 62, white), 'B', `<p>Toute la clé de fa, avec quelques lignes supplémentaires. Prends ton temps : la précision compte plus que la vitesse.</p>`, { range: [36, 72], count: 15 }),
  ]);
  ch('4. Lire sur les deux portées', [
    readingLesson('read-g1', 'Clé de sol et clé de fa', range(43, 79, white), 'G', `<p>Au piano, on lit sur une <b>double portée</b> : la clé de sol en haut (main droite), la clé de fa en bas (main gauche). Le Do central est entre les deux.</p>`, { range: [36, 84], count: 15 }),
    {
      id: 'read-melody', title: 'Petites mélodies à déchiffrer', range: [55, 84],
      intro: `<p>Voici de courtes mélodies de 5 notes. Lis-les et joue-les <b>dans l'ordre</b>, de gauche à droite.</p><p>Elles avancent surtout par notes voisines, comme dans les vraies mélodies.</p>`,
      build: () => {
        const whites = range(60, 77, white);
        const out = [];
        for (let k = 0; k < 6; k++) {
          let i = Math.floor(Math.random() * 6) + 2;
          const mel = [];
          for (let j = 0; j < 5; j++) {
            mel.push(whites[i]);
            i = Math.max(0, Math.min(whites.length - 1, i + pick([-2, -1, -1, 1, 1, 2, 0])));
          }
          out.push(seqStep(mel, { prompt: 'Déchiffre cette mélodie', clef: 'T', hintAlways: false, example: true }));
        }
        return out;
      },
    },
  ]);

  // ===== 5. Gammes =====
  function scaleNotes(tonicPc, scaleId, base = 60, octaves = 1) {
    const iv = T.SCALES[scaleId].iv;
    const root = base + ((tonicPc - base) % 12 + 12) % 12;
    const up = [];
    for (let o = 0; o < octaves; o++) iv.forEach((i) => up.push(root + o * 12 + i));
    up.push(root + octaves * 12);
    return up;
  }
  function scaleSteps(tonicPc, scaleId, opts = {}) {
    const minor = scaleId !== 'major' && scaleId !== 'penta';
    const tonic = tonicOf(tonicPc, minor);
    const spelled = T.spellScale(tonic, scaleId);
    const up = scaleNotes(tonicPc, scaleId, opts.base || 60);
    const sp = up.map((m, i) => spelled[i % spelled.length]);
    const fing = T.FINGERINGS[scaleId + '-' + tonicPc];
    const name = 'Gamme de ' + T.spelledName(tonic) + ' ' + T.SCALES[scaleId].of;
    const steps = [];
    const marks = fing ? new Map(up.map((m, i) => [m, fing.R[i]])) : null;
    steps.push(seqStep(up, { prompt: name + ' : <b>en montant</b>', sub: fing ? 'Main droite – doigté indiqué sur les touches (1 = pouce)' : 'Main droite', spelled: sp, marks, labels: 'scale' }));
    const down = [...up].reverse();
    steps.push(seqStep(down, { prompt: name + ' : <b>en descendant</b>', sub: 'Main droite', spelled: [...sp].reverse(), marks, labels: 'scale' }));
    if (opts.left) {
      const lup = up.map((m) => m - 12);
      const lmarks = fing ? new Map(lup.map((m, i) => [m, fing.L[i]])) : null;
      steps.push(seqStep(lup, { prompt: name + ' : <b>main gauche</b>, en montant', sub: fing ? 'Doigté main gauche indiqué (1 = pouce)' : '', spelled: sp, marks: lmarks, clef: 'B', labels: 'scale' }));
    }
    if (opts.noHintLast) steps.push(seqStep(up, { prompt: name + ' : <b>de mémoire</b>', sub: 'sans aide cette fois', spelled: sp, hintAlways: false, labels: 'none' }));
    return steps;
  }
  function scaleExtra(o) {
    const scaleId = o.scale || 'major';
    const minor = scaleId !== 'major' && scaleId !== 'penta';
    const tonic = tonicOf(o.tonic, minor);
    const sp = T.spellScale(tonic, scaleId);
    const iv = T.SCALES[scaleId].iv;
    const steps = iv.map((v, i) => (i ? v - iv[i - 1] : null)).slice(1).concat([12 - iv[iv.length - 1]]);
    const fmt = (s) => (s === 1 ? '½' : s === 2 ? '1' : s === 3 ? '1½' : s);
    const root = 60 + tonic.pc;
    return `<div class="scale-table"><div class="row">${sp.map((s, i) => `<button class="chip" data-preview="${root + iv[i]}"><small>${i + 1}</small>${T.spelledName(s, { short: true })}</button>`).join('')}</div>
      <div class="row muted small">Écarts (en tons) : ${steps.map(fmt).join(' – ')}</div><p class="small">${T.SCALES[scaleId].desc}</p></div>`;
  }
  ch('5. Les gammes', [
    {
      id: 'scale-c', title: 'La gamme de Do majeur',
      intro: `<p>Une <b>gamme</b> est une suite de notes qui sonnent bien ensemble. La gamme de <b>Do majeur</b> utilise uniquement les touches blanches : Do Ré Mi Fa Sol La Si Do.</p>
      <p>Toutes les gammes majeures suivent la même formule d'écarts : <b>1 – 1 – ½ – 1 – 1 – 1 – ½</b> (en tons).</p>
      <p><b>Doigté main droite</b> : 1-2-3 (Do Ré Mi), puis on passe le <b>pouce</b> sous la main pour le Fa, et 1-2-3-4-5.</p>`,
      build: () => scaleSteps(0, 'major', { left: true, noHintLast: true }),
    },
    {
      id: 'scale-major', title: 'Les gammes majeures', options: [TONIC_OPT],
      intro: `<p>Applique la formule <b>1 – 1 – ½ – 1 – 1 – 1 – ½</b> à partir de n'importe quelle note : tu obtiens sa gamme majeure. Des touches noires apparaissent.</p><p>Commence par Sol, Ré, Fa : elles n'ont qu'une ou deux altérations.</p>`,
      extra: (o) => scaleExtra({ tonic: o.tonic, scale: 'major' }),
      build: (o) => scaleSteps(o.tonic, 'major', { left: true, noHintLast: true }),
    },
    {
      id: 'scale-minor', title: 'Les gammes mineures', options: [Object.assign({}, TONIC_OPT, { def: 9 }), { id: 'scale', label: 'Type', type: 'select', def: 'minor', values: [['minor', 'Mineure naturelle'], ['harmonic', 'Mineure harmonique'], ['melodic', 'Mineure mélodique']] }],
      intro: `<p>La gamme <b>mineure naturelle</b> a une couleur plus triste. Formule : <b>1 – ½ – 1 – 1 – ½ – 1 – 1</b>.</p><p><b>La mineur</b> utilise les mêmes touches blanches que Do majeur : on dit que c'est sa <b>relative mineure</b>.</p><p>La <b>mineure harmonique</b> relève la 7e note : on l'entend beaucoup chez Mozart, Beethoven ou Chopin.</p>`,
      extra: (o) => scaleExtra(o),
      build: (o) => scaleSteps(o.tonic, o.scale, { left: true, noHintLast: true }),
    },
    {
      id: 'scale-explore', title: 'Explorateur de gammes', options: [TONIC_OPT, { id: 'scale', label: 'Gamme', type: 'select', def: 'pentam', values: Object.keys(T.SCALES).map((k) => [k, T.SCALES[k].fr]) }],
      intro: `<p>Choisis une tonalité et une gamme : l'appli te les montre sur le clavier et sur la portée. Clique sur une note pour l'entendre.</p><p>Les <b>pentatoniques</b> et la gamme <b>blues</b> sont parfaites pour improviser en pop et en rock.</p>`,
      extra: (o) => scaleExtra(o),
      build: (o) => scaleSteps(o.tonic, o.scale, {}),
    },
  ]);

  // ===== 6. Accords =====
  const allRoots = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  ch('6. Les accords', [
    {
      id: 'chord-major', title: 'L’accord majeur',
      intro: `<p>Un <b>accord</b> = plusieurs notes jouées ensemble. L'accord de base, la <b>triade</b>, a 3 notes.</p>
      <p><b>Accord majeur</b> = la note de base (la <b>fondamentale</b>) + <b>4 demi-tons</b> (tierce majeure) + <b>3 demi-tons</b> (tierce mineure).</p>
      <p>Exemple : <b>Do majeur (C)</b> = Do – Mi – Sol. Ce sont les notes 1, 3 et 5 de la gamme de Do majeur.</p>
      <p>Doigté main droite : <b>1 – 3 – 5</b> (pouce, majeur, auriculaire).</p>`,
      build: () => [
        chordStep(0, 'maj', { hintAlways: true, staff: true }), chordStep(5, 'maj', { hintAlways: true, staff: true }), chordStep(7, 'maj', { hintAlways: true, staff: true }),
        chordStep(2, 'maj', { staff: true }), chordStep(9, 'maj', { staff: true }), chordStep(4, 'maj', { staff: true }),
        ...shuffle([0, 5, 7, 2, 9, 4]).map((r) => chordStep(r, 'maj', {})),
      ],
    },
    {
      id: 'chord-minor', title: 'L’accord mineur',
      intro: `<p><b>Accord mineur</b> = fondamentale + <b>3 demi-tons</b> + <b>4 demi-tons</b>. C'est l'inverse du majeur !</p>
      <p>Exemple : <b>La mineur (Am)</b> = La – Do – Mi.</p>
      <p>Astuce : pour passer de Do majeur à Do mineur, <b>descends la note du milieu</b> d'un demi-ton (Mi → Mi♭).</p>`,
      build: () => [
        chordStep(9, 'min', { hintAlways: true, staff: true }), chordStep(2, 'min', { hintAlways: true, staff: true }), chordStep(4, 'min', { hintAlways: true, staff: true }),
        chordStep(0, 'min', { staff: true }), chordStep(7, 'min', { staff: true }), chordStep(5, 'min', { staff: true }),
        ...shuffle([9, 2, 4, 0, 7, 5]).map((r) => chordStep(r, 'min', {})),
      ],
    },
    {
      id: 'chord-mixed', title: 'Majeur ou mineur ?',
      intro: `<p>Les deux familles mélangées, sans aide. Rappel : <b>« C »</b> = majeur, <b>« Cm »</b> = mineur.</p><p>Majeur : +4 puis +3. Mineur : +3 puis +4.</p>`,
      build: () => Array.from({ length: 12 }, () => chordStep(pick(allRoots), pick(['maj', 'min']), {})),
    },
    {
      id: 'chord-12maj', title: 'Les 12 accords majeurs',
      intro: `<p>Les 12 accords majeurs, avec les touches noires. Trois familles de formes :</p><ul><li>tout blanc : C, F, G</li><li>noire au milieu : D, E, A</li><li>les autres : D♭, E♭, F♯, A♭, B♭, B</li></ul>`,
      build: () => shuffle(allRoots).map((r) => chordStep(r, 'maj', {})),
    },
    {
      id: 'chord-12min', title: 'Les 12 accords mineurs',
      intro: `<p>Les 12 accords mineurs. Pense « majeur, puis je baisse la note du milieu ».</p>`,
      build: () => shuffle(allRoots).map((r) => chordStep(r, 'min', {})),
    },
    {
      id: 'chord-inv', title: 'Les renversements',
      intro: `<p>On peut jouer les mêmes notes d'un accord dans un autre ordre : c'est un <b>renversement</b>. Le nom ne change pas, seule la note <b>la plus grave</b> (la <b>basse</b>) change.</p>
      <ul><li><b>État fondamental</b> : Do – Mi – Sol</li><li><b>1er renversement</b> : Mi – Sol – Do (on note C/E, « Do sur Mi »)</li><li><b>2e renversement</b> : Sol – Do – Mi (C/G)</li></ul>
      <p>En pop, les renversements permettent d'enchaîner les accords <b>sans déplacer la main</b>.</p>`,
      build: () => Array.from({ length: 10 }, (_, i) => {
        const r = pick([0, 2, 4, 5, 7, 9]);
        const ty = pick(['maj', 'min']);
        const inv = (i % 3) || pick([0, 1, 2]);
        const t = T.chordType(ty);
        const bass = (r + t.iv[inv]) % 12;
        return chordStep(r, ty, { inv, bass, hintAlways: i < 3, staff: true, sub: T.chordLongName(r, ty) + ' — ' + T.INVERSIONS[inv] + ' (' + pn(bass, { short: true }) + ' à la basse)' });
      }),
    },
    {
      id: 'chord-dimaug', title: 'Diminués et augmentés',
      intro: `<p><b>Diminué</b> (dim, °) = +3 +3 : deux tierces mineures. Sonorité tendue, instable. Ex. Si dim = Si – Ré – Fa.</p><p><b>Augmenté</b> (aug, +) = +4 +4 : deux tierces majeures. Sonorité mystérieuse. Ex. Do aug = Do – Mi – Sol♯.</p>`,
      build: () => [chordStep(11, 'dim', { hintAlways: true, staff: true }), chordStep(0, 'aug', { hintAlways: true, staff: true }), ...Array.from({ length: 8 }, () => chordStep(pick(allRoots), pick(['dim', 'aug']), {}))],
    },
    {
      id: 'chord-7', title: 'Les accords de septième',
      intro: `<p>On ajoute une 4e note, la <b>septième</b>, au-dessus de la triade :</p>
      <ul><li><b>C7</b> (septième de dominante) = Do Mi Sol <b>Si♭</b> : la tension du blues et la couleur des accords V</li><li><b>Cmaj7</b> (septième majeure) = Do Mi Sol <b>Si</b> : doux, jazzy, très « variété »</li><li><b>Cm7</b> (mineur septième) = Do Mi♭ Sol <b>Si♭</b> : soul, funk</li></ul>`,
      build: () => [chordStep(0, '7', { hintAlways: true, staff: true }), chordStep(0, 'maj7', { hintAlways: true, staff: true }), chordStep(0, 'm7', { hintAlways: true, staff: true }),
        ...Array.from({ length: 9 }, () => chordStep(pick([0, 2, 4, 5, 7, 9]), pick(['7', 'maj7', 'm7']), {}))],
    },
    {
      id: 'chord-sus', title: 'Couleurs pop : sus2, sus4, add9',
      intro: `<p>Ces accords sont partout en pop :</p><ul><li><b>sus4</b> : la tierce est remplacée par la quarte (Do Fa Sol), souvent suivie de l'accord normal</li><li><b>sus2</b> : la tierce est remplacée par la seconde (Do Ré Sol)</li><li><b>add9</b> : on ajoute la 9e (le Ré) à l'accord majeur : Do Ré Mi Sol</li></ul>`,
      build: () => [chordStep(0, 'sus4', { hintAlways: true }), chordStep(0, 'sus2', { hintAlways: true }), chordStep(0, 'add9', { hintAlways: true }),
        ...Array.from({ length: 7 }, () => chordStep(pick([0, 2, 5, 7, 9]), pick(['sus4', 'sus2', 'add9']), {}))],
    },
    {
      id: 'ear-majmin', title: 'Oreille : majeur ou mineur ?',
      intro: `<p>Écoute l'accord (bouton 🔊) et devine sa couleur.</p><p><b>Majeur</b> = lumineux, joyeux. <b>Mineur</b> = sombre, mélancolique.</p><p>Tu peux réécouter autant de fois que tu veux.</p>`,
      build: () => Array.from({ length: 10 }, () => {
        const r = pick(allRoots), ty = pick(['maj', 'min']);
        const notes = T.chordNotes(r, ty, { base: 55 });
        return choiceStep({ prompt: 'Écoute : majeur ou mineur ?', choices: [{ label: 'Majeur', ok: ty === 'maj' }, { label: 'Mineur', ok: ty === 'min' }], example: { notes, chord: true }, autoPlay: true, revealNotes: notes, reveal: 'C’était ' + T.chordSymbol(r, ty) + ' — ' + T.chordLongName(r, ty) });
      }),
    },
    {
      id: 'ear-4', title: 'Oreille : majeur, mineur, diminué, augmenté',
      intro: `<p>Quatre couleurs à reconnaître. Le <b>diminué</b> est serré et tendu, l'<b>augmenté</b> flotte, sans repos.</p>`,
      build: () => Array.from({ length: 12 }, () => {
        const r = pick(allRoots), ty = pick(['maj', 'min', 'dim', 'aug']);
        const notes = T.chordNotes(r, ty, { base: 55 });
        return choiceStep({ prompt: 'Écoute : quel type d’accord ?', choices: ['maj', 'min', 'dim', 'aug'].map((k) => ({ label: T.chordType(k).fr, ok: k === ty })), example: { notes, chord: true }, autoPlay: true, revealNotes: notes, reveal: 'C’était ' + T.chordSymbol(r, ty) });
      }),
    },
  ]);

  // ===== 7. Harmonie =====
  function degreeTable(o) {
    const minor = o.scale && o.scale !== 'major';
    const tonic = tonicOf(o.tonic, minor);
    const chords = T.diatonicChords(tonic, o.scale || 'major', !!o.sevenths);
    let prev = null;
    return `<div class="degree-table">${chords.map((c) => {
      const v = T.closestVoicing(c.root, c.type, prev, 55, 76);
      prev = v;
      return `<button class="chip deg" data-preview="${v.join(',')}"><small>${c.roman}</small>${T.chordSymbol(c.root, c.type)}</button>`;
    }).join('')}</div><p class="small muted">Clique sur un accord pour l'entendre et le voir.</p>`;
  }
  ch('7. Harmonie : les accords d’une tonalité', [
    {
      id: 'harm-c', title: 'Les 7 accords de Do majeur',
      intro: `<p>Si tu construis une triade sur <b>chaque note</b> de la gamme de Do majeur (en n'utilisant que les touches blanches), tu obtiens les 7 accords « de la famille » :</p>
      <p class="big-roman">I C – ii Dm – iii Em – IV F – V G – vi Am – vii° Bdim</p>
      <p>On les numérote en <b>chiffres romains</b> : majuscule = majeur, minuscule = mineur. Cette formule <b>maj – min – min – maj – maj – min – dim</b> est la même dans <b>toutes</b> les tonalités majeures.</p>
      <p>Les plus importants : <b>I, IV, V</b> (les accords « piliers ») et <b>vi</b> (le relatif mineur).</p>`,
      extra: () => degreeTable({ tonic: 0, scale: 'major' }),
      build: () => T.diatonicChords(T.TONICS[0], 'major').map((c) => chordStep(c.root, c.type, { prompt: 'Degré <b>' + c.roman + '</b> : joue ' + T.chordSymbol(c.root, c.type), hintAlways: true, staff: true })),
    },
    {
      id: 'harm-key', title: 'Les accords d’une tonalité', options: [TONIC_OPT, { id: 'scale', label: 'Mode', type: 'select', def: 'major', values: [['major', 'Majeur'], ['minor', 'Mineur naturel'], ['harmonic', 'Mineur harmonique']] }, { id: 'sevenths', label: 'Avec septièmes', type: 'check', def: false }],
      intro: `<p>Choisis une tonalité : voici ses 7 accords. En <b>mineur</b>, la formule devient <b>min – dim – maj – min – min – maj – maj</b> (i ii° III iv v VI VII).</p><p>En mineur harmonique, le V devient <b>majeur</b> : c'est lui qui donne envie de revenir à la tonique.</p>`,
      extra: (o) => degreeTable(o),
      build: (o) => {
        const tonic = tonicOf(o.tonic, o.scale !== 'major');
        let prev = null;
        return T.diatonicChords(tonic, o.scale, o.sevenths).map((c) => {
          const v = T.closestVoicing(c.root, c.type, prev, 55, 76);
          prev = v;
          return chordStep(c.root, c.type, { voicing: v, prompt: 'Degré <b>' + c.roman + '</b> : joue ' + T.chordSymbol(c.root, c.type), staff: true });
        });
      },
    },
    {
      id: 'harm-arp', title: 'Les arpèges', options: [TONIC_OPT],
      intro: `<p>Un <b>arpège</b> = les notes d'un accord jouées <b>une par une</b>. C'est la base des accompagnements (et du Prélude de Bach !).</p><p>Joue 1 – 3 – 5 – 8 (l'octave) pour les accords I, IV, V et vi de la tonalité.</p>`,
      build: (o) => {
        const chords = T.diatonicChords(T.TONICS[o.tonic], 'major');
        return [0, 3, 4, 5].flatMap((d) => {
          const c = chords[d];
          const v = T.chordNotes(c.root, c.type, { base: 57 });
          const notes = [...v, v[0] + 12];
          return [seqStep(notes, { prompt: 'Arpège de <b>' + T.chordSymbol(c.root, c.type) + '</b> (degré ' + c.roman + ') en montant', marks: new Map(notes.map((m, i) => [m, [1, 2, 3, 5][i]])) }), seqStep([...notes].reverse(), { prompt: 'Arpège de <b>' + T.chordSymbol(c.root, c.type) + '</b> en descendant', hintAlways: false })];
        });
      },
    },
  ]);

  // ===== 8. Pop & variété =====
  const PROGS = {
    axis: { name: 'I – V – vi – IV', deg: [0, 4, 5, 3], desc: 'La grille la plus utilisée de la pop : <i>Let It Be</i> (Beatles), <i>No Woman No Cry</i> (Bob Marley), <i>Someone Like You</i> (Adele)… et des centaines d’autres.' },
    sad: { name: 'vi – IV – I – V', deg: [5, 3, 0, 4], desc: 'La même grille démarrée sur l’accord mineur : plus mélancolique, très utilisée dans les ballades.' },
    fifties: { name: 'I – vi – IV – V', deg: [0, 5, 3, 4], desc: 'La grille « doo-wop » des années 50 (<i>Stand By Me</i>, <i>Earth Angel</i>).' },
    canon: { name: 'Canon de Pachelbel', deg: [0, 4, 5, 2, 3, 0, 3, 4], desc: 'I – V – vi – iii – IV – I – IV – V : la grille du Canon de Pachelbel, reprise par d’innombrables chansons.' },
    twofive: { name: 'ii – V – I', deg: [1, 4, 0], desc: 'L’enchaînement roi du jazz et de la variété : tension (V) puis résolution (I). Essaie-le avec les septièmes.' },
    sevens: { name: 'ii7 – V7 – Imaj7', deg: [1, 4, 0], sevenths: true, desc: 'La version jazz, avec les accords de septième : Dm7 – G7 – Cmaj7 en Do.' },
  };
  function progSteps(tonicPc, key, opts = {}) {
    const P = PROGS[key];
    const chords = T.diatonicChords(T.TONICS[tonicPc], 'major', !!P.sevenths);
    let prev = null;
    const out = [];
    for (let rep = 0; rep < (opts.reps || 2); rep++) {
      P.deg.forEach((d, i) => {
        const c = chords[d];
        const v = T.closestVoicing(c.root, c.type, prev, 57, 76);
        prev = v;
        const inv = T.chordType(c.type).iv.indexOf((T.pc(v[0]) - c.root + 12) % 12);
        if (opts.bass) {
          const b = 36 + ((c.root - 36) % 12 + 12) % 12;
          out.push(chordStep(c.root, c.type, { bass: c.root, voicing: [b, ...v], prompt: '<b>' + c.roman + '</b> : basse <b>' + pn(c.root, { short: true }) + '</b> à gauche + <b>' + T.chordSymbol(c.root, c.type) + '</b> à droite', sub: 'Main gauche : la fondamentale dans le grave', hintAlways: rep === 0, reveal: '' }));
        } else {
          out.push(chordStep(c.root, c.type, { voicing: v, prompt: '<b>' + c.roman + '</b> : ' + T.chordSymbol(c.root, c.type), sub: (inv > 0 ? T.INVERSIONS[inv] + ' – ' : '') + 'position la plus proche de l’accord précédent', hintAlways: rep === 0 }));
        }
      });
    }
    return out;
  }
  const progOpt = { id: 'prog', label: 'Grille', type: 'select', def: 'axis', values: Object.keys(PROGS).map((k) => [k, PROGS[k].name]) };
  ch('8. Pop & variété : les grilles d’accords', [
    {
      id: 'pop-axis', title: 'I – V – vi – IV, la grille magique', options: [TONIC_OPT],
      intro: `<p>${PROGS.axis.desc}</p><p>En Do : <b>C – G – Am – F</b>. L'appli te propose les <b>renversements les plus proches</b> pour que ta main bouge le moins possible : c'est comme ça que jouent les pianistes pop.</p>`,
      build: (o) => progSteps(o.tonic, 'axis'),
    },
    {
      id: 'pop-prog', title: 'Les grandes grilles', options: [TONIC_OPT, progOpt],
      intro: `<p>Choisis une grille et une tonalité. Une fois à l'aise, essaie de la jouer en rythme (4 temps par accord) en chantant par-dessus !</p>`,
      extra: (o) => `<p class="small">${PROGS[o.prog].desc}</p>`,
      build: (o) => progSteps(o.tonic, o.prog),
    },
    {
      id: 'pop-bass', title: 'Main gauche à la basse', options: [TONIC_OPT, progOpt], range: [36, 84],
      intro: `<p>L'accompagnement pop le plus simple : la <b>main gauche joue la fondamentale</b> dans le grave (une seule note), la <b>main droite joue l'accord</b>.</p><p>L'appli vérifie que ta note la plus grave est bien la fondamentale.</p>`,
      build: (o) => progSteps(o.tonic, o.prog, { bass: true }),
    },
    {
      id: 'pop-blues', title: 'Le blues en 12 mesures', options: [TONIC_OPT],
      intro: `<p>La grille du blues, du rock'n'roll et de nombreux standards : 12 mesures avec les accords <b>I7, IV7 et V7</b>.</p><p class="big-roman">I7 I7 I7 I7 – IV7 IV7 I7 I7 – V7 IV7 I7 V7</p>`,
      build: (o) => {
        const r = o.tonic;
        const deg = [0, 0, 0, 0, 5, 5, 0, 0, 7, 5, 0, 7];
        const rn = { 0: 'I7', 5: 'IV7', 7: 'V7' };
        let prev = null;
        return deg.map((d, i) => {
          const root = (r + d) % 12;
          const v = T.closestVoicing(root, '7', prev, 55, 76);
          prev = v;
          return chordStep(root, '7', { voicing: v, prompt: 'Mesure ' + (i + 1) + ' – <b>' + rn[d] + '</b> : ' + T.chordSymbol(root, '7'), hintAlways: i < 4 });
        });
      },
    },
  ]);

  PA.lessons = L;
  PA.lessonHelpers = { scaleNotes, noteStep, seqStep, chordStep, choiceStep, range, draw, pick, shuffle, white, TONIC_OPT, PROGS, tonicOf };
})();
