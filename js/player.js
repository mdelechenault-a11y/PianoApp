// Moteur de lecture : avance du temps, mode attente, boucle A-B, accompagnement, score.
(function () {
  const PA = (window.PA = window.PA || {});

  class Player {
    constructor() {
      this.song = null;
      this.t = 0;
      this.playing = false;
      this.speed = 1;
      this.practice = 'R'; // listen | R | L | both
      this.wait = true;
      this.loop = { on: false, a: 0, b: 0 };
      this.listeners = [];
      this.flash = new Map(); // midi -> {color, until}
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
      this.rebuild();
      this.seek(this.startTime());
      this.emit('load');
    }
    startTime() {
      return this.song ? Math.max(-1.5, this.song.firstTime - 1.5) : 0;
    }
    isPracticed(n) {
      if (n.hand === 'A') return false;
      if (this.practice === 'listen') return false;
      if (this.practice === 'both') return true;
      return n.hand === this.practice;
    }
    // Regroupe les notes à jouer en « accords » (même instant).
    rebuild() {
      const s = this.song;
      if (!s) return;
      this.groups = [];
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
      this.resetStats();
      this.seek(this.t);
    }
    resetStats() {
      this.stats = { correct: 0, wrong: 0, missed: 0, total: 0, streak: 0, bestStreak: 0 };
      if (this.song) this.song.notes.forEach((n) => {
        n.hit = false;
        n.missed = false;
      });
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
      this.ai = lowerBound(notes, t, (n) => n.time);
      this.gi = lowerBound(this.groups || [], t - 0.001, (g) => g.time);
      (this.groups || []).forEach((g, i) => {
        if (i >= this.gi) {
          g.done = false;
          g.hit.clear();
        }
      });
      notes.forEach((n) => {
        if (n.time >= t - 0.001) {
          n.hit = false;
          n.missed = false;
        }
      });
      this.beatIndex = lowerBound(this.song.beats || [], t, (b) => b.time);
      this.emit('seek');
    }

    play() {
      if (!this.song) return;
      PA.audio.ensure();
      if (this.t >= this.song.duration + 0.5) {
        this.seek(this.loop.on ? this.loop.a : this.startTime());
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
      (this.active || []).forEach((n) => PA.sound.demoOff(n.midi));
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
        // Notes ratées en mode temps réel.
        while (this.gi < this.groups.length && this.groups[this.gi].time < nt - 0.3) {
          const g = this.groups[this.gi];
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
        this.seek(this.loop.a);
        this.emit('loop');
        return;
      }
      // Accompagnement et notes « écoutées ».
      const notes = s.notes;
      // En attente, l'accompagnement du même instant attend aussi.
      const limit = clamped ? nt - 0.002 : nt;
      while (this.ai < notes.length && notes[this.ai].time <= limit) {
        const n = notes[this.ai++];
        if (n.time < this.t - 0.05) continue;
        if (!this.isPracticed(n)) {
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
      // Métronome
      const beats = s.beats || [];
      while (this.beatIndex < beats.length && beats[this.beatIndex].time <= nt) {
        const b = beats[this.beatIndex++];
        if (PA.settings.get('metronome') && b.time >= this.t - 0.05) PA.audio.click(b.strong);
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
      return Object.assign({ score, total }, st);
    }

    // Note jouée par l'utilisateur.
    userNote(midi) {
      if (!this.song || this.practice === 'listen') return;
      const st = this.stats;
      const good = () => {
        st.correct++;
        st.streak++;
        st.bestStreak = Math.max(st.bestStreak, st.streak);
        this.flash.set(midi, { ok: true, until: performance.now() + 250 });
      };
      const bad = () => {
        if (!this.playing) return;
        st.wrong++;
        st.streak = 0;
        this.flash.set(midi, { ok: false, until: performance.now() + 350 });
        this.emit('wrong', midi);
      };
      if (this.wait) {
        // On accepte un léger temps d'avance, et le groupe suivant si on joue en avance.
        for (let k = this.gi; k < Math.min(this.gi + 2, this.groups.length); k++) {
          const g = this.groups[k];
          if (g.time > this.t + 0.45) break;
          if (g.pitches.has(midi) && !g.hit.has(midi)) {
            if (k > this.gi && !this.groups[this.gi].done) break;
            g.hit.add(midi);
            g.notes.forEach((n) => n.midi === midi && (n.hit = true));
            good();
            if (g.hit.size === g.pitches.size) {
              g.done = true;
              this.gi = k + 1;
              if (!this.playing) this.t = Math.max(this.t, g.time);
              this.emit('group');
            }
            return;
          }
        }
        bad();
      } else {
        const tol = 0.25 * Math.max(1, this.speed);
        let best = null;
        for (let k = Math.max(0, this.gi - 2); k < Math.min(this.gi + 4, this.groups.length); k++) {
          const g = this.groups[k];
          for (const n of g.notes) {
            if (n.midi === midi && !n.hit && !n.missed && Math.abs(n.time - this.t) <= tol) {
              if (!best || Math.abs(n.time - this.t) < Math.abs(best.time - this.t)) best = n;
            }
          }
        }
        if (best) {
          best.hit = true;
          good();
        } else bad();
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
        if (n.time + n.dur > t) out.push(n);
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
