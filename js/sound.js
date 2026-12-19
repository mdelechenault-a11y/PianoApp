// Son : piano de synthèse ou échantillonné (Web Audio), sortie MIDI vers le Korg,
// choix de la sortie audio de l'ordinateur, métronome.
(function () {
  const PA = (window.PA = window.PA || {});
  const S = PA.settings;
  const SAMPLE_BASE = 'https://tonejs.github.io/audio/salamander/';

  const A = (PA.audio = {
    ctx: null,
    master: null,
    voices: new Map(), // clé -> voix
    samples: null,
    sampleState: 'none', // none | loading | ready | error
    wave: null,
  });

  A.ensure = function () {
    if (!A.ctx) {
      const C = window.AudioContext || window.webkitAudioContext;
      A.ctx = new C({ latencyHint: 'interactive' });
      const comp = A.ctx.createDynamicsCompressor();
      comp.threshold.value = -12;
      comp.ratio.value = 4;
      A.master = A.ctx.createGain();
      A.master.gain.value = S.get('volume');
      comp.connect(A.ctx.destination);
      A.master.connect(comp);
      // Réverbération légère (réponse impulsionnelle générée : salle de taille moyenne).
      const len = Math.floor(A.ctx.sampleRate * 2.2);
      const ir = A.ctx.createBuffer(2, len, A.ctx.sampleRate);
      for (let c = 0; c < 2; c++) {
        const d = ir.getChannelData(c);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
      }
      A.reverb = A.ctx.createConvolver();
      A.reverb.buffer = ir;
      A.wet = A.ctx.createGain();
      A.wet.gain.value = S.get('reverb');
      A.master.connect(A.reverb).connect(A.wet).connect(comp);
      // Timbre de synthèse : harmoniques décroissantes, légèrement inharmoniques.
      const n = 16, real = new Float32Array(n), imag = new Float32Array(n);
      const amps = [0, 1, 0.55, 0.32, 0.18, 0.12, 0.07, 0.05, 0.03, 0.02, 0.015, 0.01, 0.008, 0.005, 0.003, 0.002];
      for (let i = 1; i < n; i++) imag[i] = amps[i];
      A.wave = A.ctx.createPeriodicWave(real, imag);
      const sink = S.get('audioSink');
      if (sink) A.setSink(sink).catch(() => {});
      if (S.get('sound') === 'sampled') A.loadSamples();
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

  A.loadSamples = async function (onProgress) {
    if (A.sampleState === 'ready' || A.sampleState === 'loading') return;
    A.ensure();
    A.sampleState = 'loading';
    const names = { 0: 'C', 3: 'Ds', 6: 'Fs', 9: 'A' };
    const list = [];
    for (let m = 21; m <= 108; m += 3) list.push(m);
    let done = 0;
    try {
      const bufs = await Promise.all(
        list.map(async (m) => {
          const url = SAMPLE_BASE + names[m % 12] + (Math.floor(m / 12) - 1) + '.mp3';
          const r = await fetch(url);
          if (!r.ok) throw new Error('HTTP ' + r.status);
          const buf = await A.ctx.decodeAudioData(await r.arrayBuffer());
          done++;
          onProgress && onProgress(done / list.length);
          return [m, buf];
        })
      );
      A.samples = new Map(bufs);
      A.sampleState = 'ready';
    } catch (e) {
      console.warn('Échantillons indisponibles', e);
      A.sampleState = 'error';
    }
    return A.sampleState;
  };

  function freq(m) {
    return 440 * Math.pow(2, (m - 69) / 12);
  }

  // Déclenche une note ; key permet de séparer les notes de l'utilisateur et de la démo.
  A.noteOn = function (midi, vel = 90, key = 'u') {
    const ctx = A.ensure();
    const id = key + midi;
    if (A.voices.has(id)) A.voiceStop(A.voices.get(id), 0.03);
    const now = ctx.currentTime;
    const g = ctx.createGain();
    const amp = Math.pow(vel / 127, 1.6) * 0.45;
    g.connect(A.master);
    const v = { g, nodes: [], sustained: false, held: true };
    if (S.get('sound') === 'sampled' && A.sampleState === 'ready') {
      let best = 21;
      A.samples.forEach((_, sm) => {
        if (Math.abs(sm - midi) < Math.abs(best - midi)) best = sm;
      });
      const src = ctx.createBufferSource();
      src.buffer = A.samples.get(best);
      src.playbackRate.value = Math.pow(2, (midi - best) / 12);
      src.connect(g);
      g.gain.setValueAtTime(amp * 1.6, now);
      src.start(now);
      v.nodes.push(src);
    } else {
      const f = freq(midi);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      const bright = 1 + (vel / 127) * 6;
      lp.frequency.setValueAtTime(Math.min(16000, f * bright * 2), now);
      lp.frequency.exponentialRampToValueAtTime(Math.min(12000, Math.max(f * 1.5, 300)), now + 1.2);
      lp.Q.value = 0.5;
      lp.connect(g);
      [0, 1.2].forEach((det) => {
        const o = ctx.createOscillator();
        o.setPeriodicWave(A.wave);
        o.frequency.value = f;
        o.detune.value = det;
        o.connect(lp);
        o.start(now);
        v.nodes.push(o);
      });
      // Petit « coup de marteau ».
      const tau = Math.max(0.25, Math.min(3.5, 1.6 * Math.pow(2, (60 - midi) / 18)));
      g.gain.setValueAtTime(0, now);
      g.gain.linearRampToValueAtTime(amp, now + 0.004);
      g.gain.setTargetAtTime(amp * 0.35, now + 0.004, 0.12);
      g.gain.setTargetAtTime(0, now + 0.25, tau);
      v.nodes.push(lp);
    }
    A.voices.set(id, v);
    return v;
  };

  A.voiceStop = function (v, rel = 0.12) {
    if (!v || v.stopped) return;
    v.stopped = true;
    const now = A.ctx.currentTime;
    v.g.gain.cancelScheduledValues(now);
    v.g.gain.setValueAtTime(v.g.gain.value, now);
    v.g.gain.setTargetAtTime(0, now, rel);
    v.nodes.forEach((n) => n.stop && n.stop(now + rel * 8));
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
  A.setSustain = function (on, key = 'u') {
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
