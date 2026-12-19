// Son : piano de synthèse ou échantillonné (Web Audio), sortie MIDI vers le Korg,
// choix de la sortie audio de l'ordinateur, métronome.
(function () {
  const PA = (window.PA = window.PA || {});
  const S = PA.settings;
  // Piano acoustique : Salamander Grand Piano V3 (Yamaha C5, A. Holm, CC BY 3.0), hébergé avec l'appli.
  const PIANO_BASE = 'audio/piano/';
  const LAYERS = [7, 11, 15]; // nuances Salamander gardées (sur 16)
  const LAYER_VEL = { 7: 52, 11: 86, 15: 118 }; // vélocité MIDI correspondant à chaque nuance
  const NOTES = [];
  for (let m = 21; m <= 108; m += 3) NOTES.push(m);
  const MAX_VOICES = 64;

  const A = (PA.audio = {
    ctx: null,
    master: null,
    voices: new Map(), // clé -> voix
    sampleState: 'none', // none | loading | ready | error
    progress: 0,
  });
  const piano = { layers: new Map(), rel: new Map(), pedal: {}, raw: new Map() };
  const useSamples = () => S.get('piano') !== 'synth';

  // Réponse impulsionnelle d'une salle : premières réflexions puis queue qui s'assombrit.
  function makeIR(ctx, seconds = 2.4) {
    const rate = ctx.sampleRate, len = Math.floor(rate * seconds);
    const ir = ctx.createBuffer(2, len, rate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / rate;
        // le filtre se referme avec le temps : les aigus s'éteignent plus vite (absorption de l'air)
        const k = 0.75 - 0.68 * Math.min(1, t / seconds);
        lp += k * ((Math.random() * 2 - 1) - lp);
        const env = t < 0.012 ? t / 0.012 : Math.exp(-(t - 0.012) * 3.1);
        d[i] = lp * env * 0.9;
      }
      // quelques réflexions précoces, différentes à gauche et à droite
      [0.011, 0.019, 0.027, 0.041, 0.053].forEach((t, j) => {
        const at = Math.floor((t + c * 0.0037 * (j % 2 ? 1 : -1)) * rate);
        if (at > 0 && at < len) d[at] += (0.55 - j * 0.08) * (c ? -1 : 1) * (j % 2 ? 1 : -1);
      });
    }
    return ir;
  }

  A.ensure = function () {
    if (!A.ctx) {
      const C = window.AudioContext || window.webkitAudioContext;
      A.ctx = new C({ latencyHint: 'interactive' });
      // limiteur doux : ne doit pas écraser les nuances
      const comp = A.ctx.createDynamicsCompressor();
      comp.threshold.value = -6;
      comp.knee.value = 8;
      comp.ratio.value = 3;
      comp.attack.value = 0.004;
      comp.release.value = 0.25;
      // et un vrai limiteur en bout de chaîne, pour ne jamais saturer
      const lim = A.ctx.createDynamicsCompressor();
      lim.threshold.value = -1.5;
      lim.knee.value = 0;
      lim.ratio.value = 20;
      lim.attack.value = 0.001;
      lim.release.value = 0.1;
      comp.connect(lim).connect(A.ctx.destination);
      A.master = A.ctx.createGain();
      A.master.gain.value = S.get('volume');
      A.master.connect(comp);
      A.reverb = A.ctx.createConvolver();
      A.reverb.buffer = makeIR(A.ctx);
      A.wet = A.ctx.createGain();
      A.wet.gain.value = S.get('reverb');
      A.master.connect(A.reverb).connect(A.wet).connect(comp);
      const sink = S.get('audioSink');
      if (sink) A.setSink(sink).catch(() => {});
      if (useSamples()) A.loadSamples();
    }
    if (A.ctx.state === 'suspended') A.ctx.resume();
    return A.ctx;
  };

  A.setVolume = (v) => {
    S.set('volume', v);
    if (A.master) A.master.gain.value = v;
  };

  A.setReverb = (v) => {
    S.set('reverb', v);
    if (A.wet) A.wet.gain.value = v;
  };

  A.canChooseSink = () => typeof (window.AudioContext && AudioContext.prototype.setSinkId) === 'function';
  A.setSink = async function (id) {
    S.set('audioSink', id || '');
    if (A.ctx && A.ctx.setSinkId) await A.ctx.setSinkId(id || '');
  };
  A.listSinks = async function (askPermission) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return [];
    if (askPermission) {
      try {
        const st = await navigator.mediaDevices.getUserMedia({ audio: true });
        st.getTracks().forEach((t) => t.stop());
      } catch (e) {
        /* refus : on garde des noms génériques */
      }
    }
    const devs = await navigator.mediaDevices.enumerateDevices();
    return devs.filter((d) => d.kind === 'audiooutput');
  };

  // ---------- Chargement des échantillons ----------
  // Ordre : nuance moyenne d'abord (on peut jouer tout de suite), puis forte, douce, bruits.
  function fileList() {
    const list = [];
    [11, 15, 7].forEach((v) => {
      // le médium d'abord
      [...NOTES].sort((a, b) => Math.abs(a - 62) - Math.abs(b - 62)).forEach((m) => list.push({ kind: 'note', v, m, url: `${m}v${v}.mp3` }));
    });
    for (let k = 1; k <= 88; k++) list.push({ kind: 'rel', m: k + 20, url: `rel${k}.mp3` });
    ['D1', 'D2', 'U1', 'U2'].forEach((p) => list.push({ kind: 'pedal', p, url: `pedal${p}.mp3` }));
    return list;
  }
  // Appareils modestes (tablette, téléphone) : son mono pour diviser la mémoire par deux.
  const light = () => (navigator.deviceMemory && navigator.deviceMemory < 8) || matchMedia('(pointer: coarse)').matches;
  let decodeCtx = null;
  function decoder() {
    // décodage à 32 kHz : inaudible pour un piano, et 27 % de mémoire en moins
    if (!decodeCtx) decodeCtx = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(2, 1, 32000);
    return decodeCtx;
  }
  async function decode(buf) {
    const b = await decoder().decodeAudioData(buf);
    if (!light() || b.numberOfChannels < 2) return b;
    const mono = decoder().createBuffer(1, b.length, b.sampleRate);
    const o = mono.getChannelData(0), l = b.getChannelData(0), r = b.getChannelData(1);
    for (let i = 0; i < o.length; i++) o[i] = (l[i] + r[i]) * 0.5;
    return mono;
  }
  const listeners = [];
  A.onSamples = (f) => listeners.push(f);
  A.loadSamples = async function (onProgress) {
    if (onProgress) listeners.push(onProgress);
    if (A.sampleState !== 'none' && A.sampleState !== 'error') return A.sampleState;
    // ouvert directement depuis le disque : le navigateur interdit de lire les fichiers à côté
    if (location.protocol === 'file:') return (A.sampleState = 'error');
    A.sampleState = 'loading';
    const list = fileList();
    let done = 0, failed = 0;
    const next = (() => {
      let i = 0;
      return () => list[i++];
    })();
    const worker = async () => {
      for (let f = next(); f; f = next()) {
        try {
          const r = await fetch(PIANO_BASE + f.url);
          if (!r.ok) throw new Error('HTTP ' + r.status);
          const b = await decode(await r.arrayBuffer());
          if (f.kind === 'note') {
            if (!piano.layers.has(f.v)) piano.layers.set(f.v, new Map());
            piano.layers.get(f.v).set(f.m, b);
            // la première nuance complète suffit pour jouer
            if (A.sampleState === 'loading' && piano.layers.get(11) && piano.layers.get(11).size === NOTES.length) A.sampleState = 'playable';
          } else if (f.kind === 'rel') piano.rel.set(f.m, b);
          else piano.pedal[f.p] = b;
        } catch (e) {
          failed++;
        }
        done++;
        A.progress = done / list.length;
        listeners.forEach((l) => l(A.progress, A.sampleState));
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    const mid = piano.layers.get(11);
    A.sampleState = mid && mid.size === NOTES.length ? 'ready' : 'error';
    if (failed) console.warn('Piano : ' + failed + ' échantillons non chargés');
    listeners.forEach((l) => l(1, A.sampleState));
    return A.sampleState;
  };
  // Le téléchargement commence dès l'ouverture de l'appli (il ne faut pas de geste de l'utilisateur pour décoder).
  A.preload = () => useSamples() && A.loadSamples();

  function freq(m) {
    return 440 * Math.pow(2, (m - 69) / 12);
  }
  const nearest = (map, midi) => {
    let best = null;
    map.forEach((_, sm) => {
      if (best === null || Math.abs(sm - midi) < Math.abs(best - midi)) best = sm;
    });
    return best;
  };

  // Limite de polyphonie : on libère la voix la plus ancienne.
  function steal() {
    if (A.voices.size < MAX_VOICES) return;
    let oldest = null, oid = null;
    A.voices.forEach((v, id) => {
      if (!oldest || v.t0 < oldest.t0) (oldest = v), (oid = id);
    });
    A.voices.delete(oid);
    A.voiceStop(oldest, 0.05);
  }

  // Note jouée avec les échantillons : mélange des deux nuances les plus proches.
  function sampledVoice(ctx, midi, vel, v, now) {
    // une nuance n'est utilisable que si un échantillon proche (à 2 demi-tons au plus) est chargé
    const loaded = LAYERS.filter((l) => piano.layers.has(l) && Math.abs(nearest(piano.layers.get(l), midi) - midi) <= 2);
    if (!loaded.length) return false;
    let lo = loaded[0], hi = loaded[0];
    loaded.forEach((l) => {
      if (LAYER_VEL[l] <= vel) lo = l;
    });
    hi = loaded.find((l) => LAYER_VEL[l] >= vel) || loaded[loaded.length - 1];
    const mixes = lo === hi ? [[lo, 1]] : (() => {
      const x = (vel - LAYER_VEL[lo]) / (LAYER_VEL[hi] - LAYER_VEL[lo]);
      return [[lo, Math.cos((x * Math.PI) / 2)], [hi, Math.sin((x * Math.PI) / 2)]];
    })();
    // en dessous de la nuance la plus douce : plus bas et plus sombre (marteau qui frappe moins fort)
    const ref = LAYER_VEL[loaded[0]];
    const soft = vel < ref ? vel / ref : 1;
    const gain = 0.55 * Math.pow(soft, 1.3) * (vel > ref ? Math.pow(vel / LAYER_VEL[mixes[mixes.length - 1][0]], 0.5) : 1);
    let out = v.g;
    if (soft < 1) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1200 + 9000 * Math.pow(soft, 1.5);
      lp.Q.value = 0.3;
      lp.connect(v.g);
      out = lp;
      v.nodes.push(lp);
    }
    mixes.forEach(([layer, w]) => {
      const map = piano.layers.get(layer), sm = nearest(map, midi);
      const src = ctx.createBufferSource();
      src.buffer = map.get(sm);
      src.playbackRate.value = Math.pow(2, (midi - sm) / 12);
      const g = ctx.createGain();
      g.gain.value = w;
      src.connect(g).connect(out);
      src.start(now);
      v.nodes.push(src, g);
      v.end = Math.max(v.end || 0, now + src.buffer.duration / src.playbackRate.value);
    });
    v.g.gain.setValueAtTime(gain, now);
    v.sampled = true;
    return true;
  }

  // Piano de synthèse (avant la fin du chargement, ou au choix) : partiels légèrement
  // inharmoniques qui s'éteignent d'autant plus vite qu'ils sont aigus, plus un bruit de marteau.
  function synthVoice(ctx, midi, vel, v, now) {
    const f = freq(midi), x = vel / 127;
    const amp = Math.pow(x, 1.5) * 0.2;
    const B = 0.00012 * Math.pow(2, (midi - 21) / 15);
    const tau1 = Math.max(0.5, Math.min(7, 3.8 * Math.pow(2, (52 - midi) / 20)));
    const n = Math.max(2, Math.min(12, Math.floor(9000 / f)));
    const bright = 0.35 + 0.65 * x;
    const mix = ctx.createGain();
    mix.connect(v.g);
    v.nodes.push(mix);
    for (let k = 1; k <= n; k++) {
      const fk = k * f * Math.sqrt(1 + B * k * k);
      if (fk > 16000) break;
      const a = (1 / Math.pow(k, 1.15)) * Math.exp(-(k - 1) * (1 - bright) * 0.55) * (k === 1 ? 1 : 0.9);
      const tk = tau1 / (1 + 0.45 * (k - 1));
      const o = ctx.createOscillator();
      o.frequency.value = fk;
      // deux ou trois cordes par note, très légèrement désaccordées : de légers battements
      o.detune.value = k === 1 ? 0 : (k % 2 ? 0.8 : -0.6);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, now);
      g.gain.linearRampToValueAtTime(a, now + 0.003);
      g.gain.setTargetAtTime(a * 0.45, now + 0.003, Math.min(0.25, tk * 0.12)); // son « immédiat »
      g.gain.setTargetAtTime(0, now + 0.15, tk); // son « rémanent »
      o.connect(g).connect(mix);
      o.start(now);
      v.nodes.push(o, g);
      if (k === 1) {
        const o2 = ctx.createOscillator();
        o2.frequency.value = fk;
        o2.detune.value = 1.1;
        o2.connect(g);
        o2.start(now);
        v.nodes.push(o2);
      }
    }
    // marteau : bruit bref filtré
    const nz = noise(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = Math.min(6000, f * 4 + 1200);
    bp.Q.value = 0.8;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.25 * x * x, now);
    ng.gain.exponentialRampToValueAtTime(0.0005, now + 0.03);
    nz.connect(bp).connect(ng).connect(v.g);
    nz.start(now);
    nz.stop(now + 0.05);
    v.g.gain.setValueAtTime(amp, now);
    v.end = now + tau1 * 5;
  }

  // Déclenche une note ; key permet de séparer les notes de l'utilisateur et de la démo.
  A.noteOn = function (midi, vel = 90, key = 'u') {
    const ctx = A.ensure();
    const id = key + midi;
    if (A.voices.has(id)) A.voiceStop(A.voices.get(id), 0.06);
    steal();
    const now = ctx.currentTime;
    const g = ctx.createGain();
    g.connect(A.master);
    const v = { g, nodes: [], sustained: false, held: true, midi, vel, t0: now };
    if (!(useSamples() && sampledVoice(ctx, midi, vel, v, now))) synthVoice(ctx, midi, vel, v, now);
    A.voices.set(id, v);
    return v;
  };

  // Les cordes les plus aiguës n'ont pas d'étouffoir : elles sonnent jusqu'au bout.
  const NO_DAMPER = 89;
  A.voiceStop = function (v, rel) {
    if (!v || v.stopped) return;
    v.stopped = true;
    const now = A.ctx.currentTime;
    // les étouffoirs arrêtent plus lentement les cordes graves
    const r = rel != null ? rel : v.midi >= NO_DAMPER && v.sampled ? 0.9 : 0.07 + 0.25 * Math.max(0, (72 - v.midi) / 51);
    v.g.gain.cancelScheduledValues(now);
    v.g.gain.setValueAtTime(v.g.gain.value, now);
    v.g.gain.setTargetAtTime(0, now, r);
    v.nodes.forEach((n) => n.stop && n.stop(now + r * 8));
    // bruit de l'étouffoir qui retombe
    if (rel == null && v.sampled && S.get('relNoise') && piano.rel.has(v.midi) && v.midi < NO_DAMPER) {
      const src = A.ctx.createBufferSource();
      src.buffer = piano.rel.get(v.midi);
      const g = A.ctx.createGain();
      // discret : bien en dessous de la note (l'enregistrement est surtout un choc grave)
      g.gain.value = 0.012 + 0.025 * (v.vel / 127);
      src.connect(g).connect(A.master);
      src.start(now);
    }
  };

  A.sustain = { u: false, d: false };
  A.noteOff = function (midi, key = 'u') {
    const id = key + midi;
    const v = A.voices.get(id);
    if (!v) return;
    v.held = false;
    if (A.sustain[key]) {
      v.sustained = true;
      return;
    }
    A.voices.delete(id);
    A.voiceStop(v);
  };
  function pedalNoise(down) {
    if (!A.ctx || !S.get('pedalNoise')) return;
    const b = piano.pedal[(down ? 'D' : 'U') + (1 + Math.floor(Math.random() * 2))];
    if (!b) return;
    const src = A.ctx.createBufferSource();
    src.buffer = b;
    const g = A.ctx.createGain();
    g.gain.value = 0.22;
    src.connect(g).connect(A.master);
    src.start();
  }
  A.setSustain = function (on, key = 'u') {
    if (A.sustain[key] !== on && key === 'u') pedalNoise(on);
    A.sustain[key] = on;
    if (!on)
      A.voices.forEach((v, id) => {
        if (id.startsWith(key) && !v.held) {
          A.voices.delete(id);
          A.voiceStop(v);
        }
      });
  };
  A.allOff = function (key) {
    A.voices.forEach((v, id) => {
      if (!key || id.startsWith(key)) {
        A.voices.delete(id);
        A.voiceStop(v, 0.05);
      }
    });
  };
  // Les voix qui se sont éteintes d'elles-mêmes libèrent leur place.
  setInterval(() => {
    if (!A.ctx) return;
    const now = A.ctx.currentTime;
    A.voices.forEach((v, id) => {
      if (v.end && now > v.end + 0.5) {
        A.voices.delete(id);
        A.voiceStop(v, 0.02);
      }
    });
  }, 2000);

  A.click = function (strong, at) {
    const ctx = A.ensure();
    const now = at != null ? Math.max(at, ctx.currentTime) : ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = strong ? 1760 : 1175;
    g.gain.setValueAtTime(strong ? 0.35 : 0.2, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
    o.connect(g).connect(A.master);
    o.start(now);
    o.stop(now + 0.08);
  };

  // Batterie de synthèse (notes General MIDI : 36 grosse caisse, 38 caisse claire, 42/46 charleston, 49 cymbale).
  let noiseBuf = null;
  function noise(ctx) {
    if (!noiseBuf) {
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    return src;
  }
  A.drum = function (note, vel = 90) {
    const ctx = A.ensure();
    const now = ctx.currentTime;
    const v = (vel / 127) * 0.5 * (S.get('drumVolume') != null ? S.get('drumVolume') : 1);
    const out = ctx.createGain();
    out.connect(A.master);
    if (note === 35 || note === 36) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(140, now);
      o.frequency.exponentialRampToValueAtTime(45, now + 0.12);
      out.gain.setValueAtTime(v * 1.6, now);
      out.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      o.connect(out);
      o.start(now);
      o.stop(now + 0.4);
    } else if (note === 38 || note === 40 || note === 37) {
      const n = noise(ctx);
      const bp = ctx.createBiquadFilter();
      bp.type = 'highpass';
      bp.frequency.value = 1200;
      n.connect(bp).connect(out);
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(220, now);
      const og = ctx.createGain();
      og.gain.setValueAtTime(v * 0.7, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      o.connect(og).connect(out);
      out.gain.setValueAtTime(v * (note === 37 ? 0.4 : 0.9), now);
      out.gain.exponentialRampToValueAtTime(0.001, now + (note === 37 ? 0.05 : 0.2));
      n.start(now);
      n.stop(now + 0.25);
      o.start(now);
      o.stop(now + 0.12);
    } else {
      const n = noise(ctx);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = note === 49 || note === 57 ? 5000 : 7000;
      n.connect(hp).connect(out);
      const len = note === 46 ? 0.25 : note === 49 || note === 57 ? 1.2 : 0.05;
      out.gain.setValueAtTime(v * (note === 49 ? 0.6 : 0.35), now);
      out.gain.exponentialRampToValueAtTime(0.001, now + len);
      n.start(now);
      n.stop(now + len + 0.05);
    }
  };

  // --- Routage du son de démonstration / accompagnement ---
  PA.sound = {
    demoOn(midi, vel = 80) {
      const out = S.get('demoOut');
      if (out === 'pc' || out === 'both') A.noteOn(midi, vel, 'd');
      if ((out === 'midi' || out === 'both') && PA.midi) PA.midi.send([0x90, midi, vel]);
    },
    demoOff(midi) {
      const out = S.get('demoOut');
      if (out === 'pc' || out === 'both') A.noteOff(midi, 'd');
      if ((out === 'midi' || out === 'both') && PA.midi) PA.midi.send([0x80, midi, 0]);
    },
    demoAllOff() {
      A.allOff('d');
      if (PA.midi) PA.midi.send([0xb0, 123, 0]);
    },
    // Joue un groupe de notes pendant une durée (aperçu d'accord, exemple de leçon).
    preview(midis, dur = 1.2, arpeggio = 0) {
      midis.forEach((m, i) => {
        setTimeout(() => this.demoOn(m, 85), i * arpeggio * 1000);
        setTimeout(() => this.demoOff(m), (i * arpeggio + dur) * 1000);
      });
    },
  };
})();
