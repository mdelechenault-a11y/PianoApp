// Moteur de lecture : avance du temps, mode attente, boucle A-B (avec élan),
// accompagnement, batterie, mode « Accords », score, rythme et nuances.
(function () {
  const PA = (window.PA = window.PA || {});
  const T = () => PA.theory;

  class Player {
    constructor() {
      this.song = null;
      this.t = 0;
      this.playing = false;
      this.speed = 1;
      this.practice = 'R'; // listen | R | L | both | chords
      this.wait = true;
      this.loop = { on: false, a: 0, b: 0, pre: 0 };
      this.listeners = [];
      this.flash = new Map();
      this.groups = [];
      this.active = [];
      this.lastTiming = null; // { ms, at }
      this.lastDyn = null;
    }
    on(fn) {
      this.listeners.push(fn);
    }
    emit(ev, data) {
      this.listeners.forEach((f) => f(ev, data));
    }

    load(song) {
      this.stopSounds();
      this.song = song;
      this.playing = false;
      if (this.practice === 'chords' && !(song.grid && song.grid.length)) this.practice = 'R';
      this.rebuild();
      this.seek(this.startTime());
      this.emit('load');
    }
    startTime() {
      return this.song ? Math.max(-1.5, this.song.firstTime - 1.5) : 0;
    }
    // Note jouée par l'élève (et donc pas par l'appli) ?
    isPracticed(n) {
      if (n.hand === 'A' || n.hand === 'D') return false;
      if (this.practice === 'listen') return false;
      if (this.practice === 'chords') return false;
      if (this.practice === 'both') return true;
      return n.hand === this.practice;
    }
    // En mode Accords, l'appli joue la mélodie, l'élève les accords.
    isAutoPlayed(n) {
      if (this.practice === 'chords') return n.hand !== 'L';
      return !this.isPracticed(n);
    }
    rebuild() {
      const s = this.song;
      if (!s) return;
      this.groups = [];
      if (this.practice === 'chords') {
        (s.grid || []).forEach((c) => {
          this.groups.push({ time: c.time, chord: c, notes: [], pitches: new Set(c.pcs), hit: new Set(), done: false, pcMatch: true });
        });
      } else {
        let g = null;
        for (const n of s.notes) {
          if (!this.isPracticed(n)) continue;
          if (!g || n.time - g.time > 0.04) {
            g = { time: n.time, notes: [], pitches: new Set(), hit: new Set(), done: false };
            this.groups.push(g);
          }
          g.notes.push(n);
          g.pitches.add(n.midi);
        }
      }
      this.resetStats();
      this.seek(this.t);
    }
    resetStats() {
      this.stats = { correct: 0, wrong: 0, missed: 0, total: 0, streak: 0, bestStreak: 0, timing: [], dyn: [] };
      if (this.song) this.song.notes.forEach((n) => (n.hit = n.missed = false));
      (this.groups || []).forEach((g) => (g.missed = false));
    }
    setPractice(p) {
      this.practice = p;
      this.stopSounds();
      this.rebuild();
    }
    setWait(w) {
      this.wait = w;
      this.rebuild();
    }

    seek(t) {
      if (!this.song) return;
      this.stopSounds();
      this.t = t;
      const notes = this.song.notes;
      // Avec une boucle et un élan, on ignore tout ce qui précède le début de la boucle.
      const from = this.loop.on && t < this.loop.a ? this.loop.a - 0.001 : t - 0.001;
      this.ai = lowerBound(notes, from, (n) => n.time);
      this.gi = lowerBound(this.groups, from, (g) => g.time);
      this.groups.forEach((g, i) => {
        if (i >= this.gi) {
          g.done = false;
          g.missed = false;
          g.hit.clear();
        }
      });
      notes.forEach((n) => {
        if (n.time >= from) n.hit = n.missed = false;
      });
      this.beatIndex = lowerBound(this.song.beats || [], t, (b) => b.time);
      this.emit('seek');
    }
    // Début d'un passage : position avec élan d'une mesure.
    loopStart() {
      return this.loop.a - (this.loop.pre || 0);
    }

    play() {
      if (!this.song) return;
      PA.audio.ensure();
      if (this.t >= this.song.duration + 0.5) {
        this.seek(this.loop.on ? this.loopStart() : this.startTime());
        this.resetStats();
      }
      this.playing = true;
      this.emit('state');
    }
    pause() {
      this.playing = false;
      this.stopSounds();
      this.emit('state');
    }
    toggle() {
      this.playing ? this.pause() : this.play();
    }

    stopSounds() {
      (this.active || []).forEach((n) => (n.hand === 'D' ? null : PA.sound.demoOff(n.midi)));
      this.active = [];
      PA.sound.demoAllOff();
    }

    currentGroup() {
      return this.groups && this.groups[this.gi];
    }
    waiting() {
      const g = this.currentGroup();
      return this.playing && this.wait && g && !g.done && this.t >= g.time - 0.0005;
    }
    latency() {
      return ((PA.settings.get('latency') || 0) / 1000) * this.speed;
    }

    update(dt) {
      if (!this.song || !this.playing) return;
      const s = this.song;
      let nt = this.t + dt * this.speed;
      let clamped = false;
      if (this.wait) {
        const g = this.currentGroup();
        if (g && !g.done && nt >= g.time) {
          nt = Math.max(this.t, g.time);
          clamped = true;
        }
      } else {
        // Notes oubliées en mode temps réel.
        const lateLimit = nt - 0.3 * Math.max(1, this.speed) - this.latency();
        while (this.gi < this.groups.length && this.groups[this.gi].time < lateLimit) {
          const g = this.groups[this.gi];
          if (g.pcMatch) {
            if (g.hit.size < g.pitches.size) {
              g.missed = true;
              this.stats.missed++;
              this.stats.streak = 0;
            }
          } else
            g.notes.forEach((n) => {
              if (!n.hit && !n.missed) {
                n.missed = true;
                this.stats.missed++;
                this.stats.streak = 0;
              }
            });
          g.done = true;
          this.gi++;
        }
      }
      if (this.loop.on && this.loop.b > this.loop.a && nt >= this.loop.b) {
        const res = this.result();
        this.stopSounds();
        this.emit('loop', res);
        if (this.loop.on) this.seek(this.loopStart());
        return;
      }
      // Accompagnement, batterie et notes « écoutées ».
      const notes = s.notes;
      const limit = clamped ? nt - 0.002 : nt;
      while (this.ai < notes.length && notes[this.ai].time <= limit) {
        const n = notes[this.ai++];
        if (n.time < this.t - 0.05) continue;
        if (n.hand === 'D') {
          if (!PA.settings.get('drumsMuted')) PA.audio.drum(n.midi, n.vel);
          continue;
        }
        if (this.isAutoPlayed(n)) {
          PA.sound.demoOn(n.midi, Math.min(110, n.vel));
          n.end = n.time + n.dur;
          this.active.push(n);
        }
      }
      this.active = this.active.filter((n) => {
        if (nt >= n.end) {
          PA.sound.demoOff(n.midi);
          return false;
        }
        return true;
      });
      // Métronome (et décompte pendant l'élan d'une boucle).
      const beats = s.beats || [];
      while (this.beatIndex < beats.length && beats[this.beatIndex].time <= nt) {
        const b = beats[this.beatIndex++];
        if (b.time < this.t - 0.05) continue;
        const countIn = this.loop.on && this.loop.pre && b.time < this.loop.a - 0.01;
        if (PA.settings.get('metronome') || countIn) PA.audio.click(b.strong);
      }
      this.t = nt;
      if (this.t >= s.duration + 0.8) {
        this.playing = false;
        this.stopSounds();
        this.emit('end', this.result());
      }
    }

    result() {
      const st = this.stats;
      const total = st.correct + st.wrong + st.missed;
      const score = total ? Math.round((st.correct / total) * 100) : 0;
      const tm = st.timing;
      const avgAbs = tm.length ? Math.round(tm.reduce((a, b) => a + Math.abs(b), 0) / tm.length) : null;
      const avg = tm.length ? Math.round(tm.reduce((a, b) => a + b, 0) / tm.length) : null;
      const onTime = tm.length ? Math.round((tm.filter((d) => Math.abs(d) <= 70).length / tm.length) * 100) : null;
      const dv = st.dyn;
      const dynAvg = dv.length ? Math.round(dv.reduce((a, b) => a + b, 0) / dv.length) : null;
      return Object.assign({ score, total, avgAbs, avg, onTime, dynAvg }, st);
    }

    // Note jouée par l'utilisateur.
    userNote(midi, vel = 80) {
      if (!this.song || this.practice === 'listen') return;
      const st = this.stats;
      const pc = T().pc(midi);
      const now = performance.now();
      const good = (n) => {
        st.correct++;
        st.streak++;
        st.bestStreak = Math.max(st.bestStreak, st.streak);
        this.flash.set(midi, { ok: true, until: now + 250 });
        if (n && n.vel) {
          const d = vel - n.vel;
          st.dyn.push(d);
          this.lastDyn = { d, at: now };
        }
      };
      const bad = () => {
        if (!this.playing) return;
        st.wrong++;
        st.streak = 0;
        this.flash.set(midi, { ok: false, until: now + 350 });
        this.emit('wrong', midi);
      };
      const matches = (g) => (g.pcMatch ? g.pitches.has(pc) && !g.hit.has(pc) : g.pitches.has(midi) && !g.hit.has(midi));
      const mark = (g) => {
        g.hit.add(g.pcMatch ? pc : midi);
        if (!g.pcMatch) g.notes.forEach((n) => n.midi === midi && (n.hit = true));
      };
      if (this.wait) {
        for (let k = this.gi; k < Math.min(this.gi + 2, this.groups.length); k++) {
          const g = this.groups[k];
          if (g.time > this.t + 0.45) break;
          if (matches(g)) {
            if (k > this.gi && !this.groups[this.gi].done) break;
            mark(g);
            good(g.notes.find((n) => n.midi === midi));
            if (g.hit.size === g.pitches.size) {
              g.done = true;
              this.gi = k + 1;
              if (!this.playing) this.t = Math.max(this.t, g.time);
              this.emit('group');
            }
            return;
          }
        }
        // Une note de l'accord déjà jouée (doublure à l'octave) n'est pas une faute.
        const g = this.currentGroup();
        if (g && g.pcMatch && g.pitches.has(pc)) return;
        bad();
      } else {
        const tj = this.t - this.latency();
        const tol = 0.25 * Math.max(1, this.speed);
        let best = null, bestG = null;
        for (let k = Math.max(0, this.gi - 2); k < Math.min(this.gi + 4, this.groups.length); k++) {
          const g = this.groups[k];
          if (g.pcMatch) {
            if (matches(g) && Math.abs(g.time - tj) <= tol * 2 && (!bestG || Math.abs(g.time - tj) < Math.abs(bestG.time - tj))) bestG = g;
            continue;
          }
          for (const n of g.notes) {
            if (n.midi === midi && !n.hit && !n.missed && Math.abs(n.time - tj) <= tol) {
              if (!best || Math.abs(n.time - tj) < Math.abs(best.time - tj)) best = n;
            }
          }
        }
        if (bestG) {
          bestG.hit.add(pc);
          good(null);
          return;
        }
        if (best) {
          best.hit = true;
          const ms = Math.round(((tj - best.time) / this.speed) * 1000);
          st.timing.push(ms);
          best.timing = ms;
          this.lastTiming = { ms, at: now };
          good(best);
        } else {
          const g = this.groups[this.gi];
          if (g && g.pcMatch && g.pitches.has(pc)) return;
          bad();
        }
      }
    }

    // Notes qui sonnent à l'instant t (pour l'affichage des accords).
    soundingNotes(t = this.t) {
      if (!this.song) return [];
      const out = [];
      const notes = this.song.notes;
      const i0 = lowerBound(notes, t - 8, (n) => n.time);
      for (let i = i0; i < notes.length && notes[i].time <= t + 0.02; i++) {
        const n = notes[i];
        if (n.hand !== 'D' && n.time + n.dur > t) out.push(n);
      }
      return out;
    }

    barAt(t) {
      const bars = (this.song && this.song.bars) || [];
      let i = lowerBound(bars, t + 0.0001, (b) => b.time) - 1;
      return Math.max(0, i);
    }
  }

  function lowerBound(arr, v, key) {
    let lo = 0, hi = arr.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (key(arr[m]) < v) lo = m + 1;
      else hi = m;
    }
    return lo;
  }
  PA.lowerBound = lowerBound;
  PA.Player = Player;
})();
