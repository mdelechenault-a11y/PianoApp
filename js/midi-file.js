// Lecture des fichiers MIDI standard (.mid) : formats 0 et 1, carte des tempos, mesures.
(function () {
  const PA = (window.PA = window.PA || {});

  PA.parseMidi = function (arrayBuffer) {
    const data = new Uint8Array(arrayBuffer);
    let p = 0;
    const u8 = () => data[p++];
    const u16 = () => ((data[p++] << 8) | data[p++]) >>> 0;
    const u32 = () => ((data[p++] << 24) | (data[p++] << 16) | (data[p++] << 8) | data[p++]) >>> 0;
    const str = (n) => {
      let s = '';
      for (let i = 0; i < n; i++) s += String.fromCharCode(data[p++]);
      return s;
    };
    const vlq = () => {
      let v = 0, b;
      do {
        b = data[p++];
        v = (v << 7) | (b & 0x7f);
      } while (b & 0x80 && p < data.length);
      return v;
    };
    const text = (bytes) => {
      try {
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      } catch (e) {
        return new TextDecoder('latin1').decode(bytes);
      }
    };

    // Cherche l'en-tête (certains fichiers ont un en-tête RIFF).
    let start = -1;
    for (let i = 0; i < Math.min(data.length - 4, 2048); i++) {
      if (data[i] === 0x4d && data[i + 1] === 0x54 && data[i + 2] === 0x68 && data[i + 3] === 0x64) {
        start = i;
        break;
      }
    }
    if (start < 0) throw new Error('Ce fichier n’est pas un fichier MIDI valide.');
    p = start + 4;
    const hlen = u32();
    const format = u16();
    const ntrks = u16();
    const division = u16();
    p = start + 8 + hlen;
    let ppq = 480, smpte = null;
    if (division & 0x8000) {
      const fps = 256 - (division >> 8);
      smpte = fps * (division & 0xff); // ticks par seconde
    } else ppq = division;

    const rawTracks = [];
    for (let t = 0; t < ntrks && p < data.length - 8; t++) {
      const id = str(4);
      const len = u32();
      const end = Math.min(p + len, data.length);
      if (id !== 'MTrk') {
        p = end;
        t--;
        continue;
      }
      const events = [];
      let tick = 0, running = 0;
      while (p < end) {
        tick += vlq();
        let status = data[p];
        if (status < 0x80) status = running;
        else {
          p++;
          if (status < 0xf0) running = status;
        }
        if (status === 0xff) {
          const type = u8();
          const l = vlq();
          const bytes = data.subarray(p, p + l);
          p += l;
          if (type === 0x51 && l >= 3) events.push({ tick, kind: 'tempo', usPerQ: (bytes[0] << 16) | (bytes[1] << 8) | bytes[2] });
          else if (type === 0x58 && l >= 2) events.push({ tick, kind: 'timesig', num: bytes[0], den: Math.pow(2, bytes[1]) });
          else if (type === 0x59 && l >= 2) events.push({ tick, kind: 'keysig', sf: (bytes[0] << 24) >> 24, mi: bytes[1] });
          else if (type === 0x03) events.push({ tick, kind: 'name', text: text(bytes) });
          else if (type === 0x04) events.push({ tick, kind: 'instrument', text: text(bytes) });
          else if (type === 0x2f) break;
        } else if (status === 0xf0 || status === 0xf7) {
          p += vlq();
        } else {
          const type = status & 0xf0, ch = status & 0x0f;
          if (type === 0xc0 || type === 0xd0) {
            const a = u8();
            if (type === 0xc0) events.push({ tick, kind: 'program', ch, program: a });
          } else {
            const a = u8(), b = u8();
            if (type === 0x90 && b > 0) events.push({ tick, kind: 'on', ch, note: a, vel: b });
            else if (type === 0x80 || (type === 0x90 && b === 0)) events.push({ tick, kind: 'off', ch, note: a });
            else if (type === 0xb0 && a === 64) events.push({ tick, kind: 'sustain', ch, value: b });
          }
        }
      }
      p = end;
      rawTracks.push(events);
    }

    // Carte des tempos (tous les morceaux de piste confondus).
    const tempoEvents = [];
    rawTracks.forEach((evs) => evs.forEach((e) => e.kind === 'tempo' && tempoEvents.push(e)));
    tempoEvents.sort((a, b) => a.tick - b.tick);
    const segs = [{ tick: 0, time: 0, usPerQ: 500000 }];
    for (const e of tempoEvents) {
      const last = segs[segs.length - 1];
      const time = last.time + ((e.tick - last.tick) * last.usPerQ) / 1e6 / ppq;
      if (e.tick === last.tick) last.usPerQ = e.usPerQ;
      else segs.push({ tick: e.tick, time, usPerQ: e.usPerQ });
    }
    const tickToTime = (tick) => {
      if (smpte) return tick / smpte;
      let lo = 0, hi = segs.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (segs[mid].tick <= tick) lo = mid;
        else hi = mid - 1;
      }
      const s = segs[lo];
      return s.time + ((tick - s.tick) * s.usPerQ) / 1e6 / ppq;
    };

    let songName = '';
    let keySig = null;
    const timeSigs = [];
    const tracks = [];
    let maxTick = 0;
    rawTracks.forEach((evs, ti) => {
      let trackName = '';
      let instrument = '';
      const byCh = new Map();
      const open = new Map();
      const programs = {};
      for (const e of evs) {
        if (e.kind === 'name' && !trackName) trackName = e.text.trim();
        else if (e.kind === 'instrument') instrument = e.text.trim();
        else if (e.kind === 'timesig') timeSigs.push(e);
        else if (e.kind === 'keysig' && !keySig) keySig = { sf: e.sf, mi: e.mi };
        else if (e.kind === 'program') programs[e.ch] = e.program;
        else if (e.kind === 'on') {
          const key = e.ch * 128 + e.note;
          if (!open.has(key)) open.set(key, []);
          open.get(key).push(e);
        } else if (e.kind === 'off') {
          const key = e.ch * 128 + e.note;
          const st = open.get(key);
          if (st && st.length) {
            const on = st.shift();
            if (!byCh.has(e.ch)) byCh.set(e.ch, []);
            byCh.get(e.ch).push({ midi: e.note, tick: on.tick, endTick: Math.max(e.tick, on.tick + 1), vel: on.vel });
            maxTick = Math.max(maxTick, e.tick);
          }
        }
      }
      // Notes jamais relâchées : on les ferme à la fin de la piste.
      const lastTick = evs.length ? evs[evs.length - 1].tick : 0;
      open.forEach((st, key) => {
        st.forEach((on) => {
          const ch = Math.floor(key / 128);
          if (!byCh.has(ch)) byCh.set(ch, []);
          byCh.get(ch).push({ midi: on.note, tick: on.tick, endTick: Math.max(lastTick, on.tick + ppq), vel: on.vel });
        });
      });
      if (ti === 0 && trackName && format === 1) songName = trackName;
      byCh.forEach((notes, ch) => {
        notes.sort((a, b) => a.tick - b.tick || a.midi - b.midi);
        tracks.push({
          id: tracks.length,
          name: trackName || (byCh.size > 1 ? 'Canal ' + (ch + 1) : 'Piste ' + (ti + 1)),
          instrument,
          channel: ch,
          program: programs[ch] != null ? programs[ch] : 0,
          drums: ch === 9,
          notes: notes.map((n) => {
            const time = tickToTime(n.tick);
            return { midi: n.midi, tick: n.tick, time, dur: Math.max(0.03, tickToTime(n.endTick) - time), vel: n.vel };
          }),
        });
      });
      if (ti === 0 && format === 0 && trackName) songName = trackName;
    });

    // Mesures et temps.
    timeSigs.sort((a, b) => a.tick - b.tick);
    if (!timeSigs.length || timeSigs[0].tick > 0) timeSigs.unshift({ tick: 0, num: 4, den: 4 });
    const bars = [], beats = [];
    let tsIndex = 0, tick = 0;
    const endTick = maxTick + ppq;
    let guard = 0;
    while (tick <= endTick && guard++ < 20000) {
      while (tsIndex + 1 < timeSigs.length && timeSigs[tsIndex + 1].tick <= tick) tsIndex++;
      const ts = timeSigs[tsIndex];
      const beatTicks = (ppq * 4) / ts.den;
      const barTicks = beatTicks * ts.num;
      bars.push({ time: tickToTime(tick), num: ts.num, den: ts.den });
      for (let b = 0; b < ts.num; b++) beats.push({ time: tickToTime(tick + b * beatTicks), strong: b === 0 });
      tick += barTicks;
    }

    const duration = tracks.reduce((m, t) => t.notes.reduce((mm, n) => Math.max(mm, n.time + n.dur), m), 0);
    return {
      format,
      ppq,
      name: songName,
      keySig,
      bpm: Math.round(60000000 / segs[0].usPerQ),
      tracks: tracks.filter((t) => t.notes.length),
      bars,
      beats,
      duration,
    };
  };

  // Propose une répartition des pistes entre main droite / main gauche.
  PA.guessHands = function (parsed) {
    const tr = parsed.tracks.filter((t) => !t.drums);
    const map = {};
    parsed.tracks.forEach((t) => (map[t.id] = t.drums ? 'N' : 'N'));
    const pianoLike = tr.filter((t) => t.program <= 7 || /piano|right|left|droite|gauche|rh|lh|treble|bass/i.test(t.name));
    const pool = pianoLike.length ? pianoLike : tr;
    const avg = (t) => t.notes.reduce((s, n) => s + n.midi, 0) / t.notes.length;
    if (pool.length === 1) map[pool[0].id] = 'S';
    else if (pool.length >= 2) {
      const named = (re) => pool.find((t) => re.test(t.name));
      let r = named(/right|droite|\brh\b|treble|upper|haut/i);
      let l = named(/left|gauche|\blh\b|bass|lower|bas/i);
      if (!r || !l || r === l) {
        const sorted = [...pool].sort((a, b) => b.notes.length - a.notes.length).slice(0, 2);
        sorted.sort((a, b) => avg(b) - avg(a));
        [r, l] = sorted;
      }
      map[r.id] = 'R';
      map[l.id] = 'L';
      // Les autres pistes « piano » servent d'accompagnement automatique.
      pool.forEach((t) => {
        if (map[t.id] === 'N') map[t.id] = 'A';
      });
    }
    tr.forEach((t) => {
      if (map[t.id] === 'N' && !pool.includes(t)) map[t.id] = 'A';
    });
    return map;
  };

  // Construit le morceau jouable à partir des pistes et de l'affectation des mains.
  // R = main droite, L = main gauche, S = partage au Do central, A = accompagnement, N = ignorée.
  PA.buildSong = function (parsed, handMap, meta = {}) {
    const split = meta.split || 60;
    const notes = [];
    parsed.tracks.forEach((t) => {
      const h = handMap[t.id] || 'N';
      if (h === 'N') return;
      t.notes.forEach((n) => {
        let hand = h;
        if (t.drums && h !== 'N') hand = 'D';
        if (h === 'S') hand = n.midi >= split ? 'R' : 'L';
        const o = { midi: n.midi, time: n.time, dur: n.dur, vel: n.vel, hand, track: t.id };
        if (n.finger) o.finger = n.finger;
        if (n.staff) o.staff = n.staff;
        notes.push(o);
      });
    });
    notes.sort((a, b) => a.time - b.time || a.midi - b.midi);
    simplify(notes, meta.simplify);
    for (let i = notes.length - 1; i >= 0; i--) if (notes[i].drop) notes.splice(i, 1);
    notes.forEach((n, i) => (n.i = i));
    const playable = notes.filter((n) => n.hand !== 'A' && n.hand !== 'D');
    const lo = playable.length ? Math.min(...playable.map((n) => n.midi)) : 48;
    const hi = playable.length ? Math.max(...playable.map((n) => n.midi)) : 72;
    const flat = parsed.keySig ? parsed.keySig.sf < 0 : false;
    return {
      id: meta.id,
      kind: meta.kind || 'midi',
      simplify: meta.simplify || 'full',
      title: meta.title || parsed.name || 'Sans titre',
      composer: meta.composer || '',
      notes,
      bars: parsed.bars,
      beats: parsed.beats,
      duration: parsed.duration,
      bpm: parsed.bpm,
      tempos: parsed.tempos,
      qmap: parsed.qmap || null,
      flat,
      range: [lo, hi],
      firstTime: notes.length ? notes[0].time : 0,
      timeSig: parsed.bars && parsed.bars[1] ? [parsed.bars[1].num, parsed.bars[1].den] : [4, 4],
    };
  };

  // Versions simplifiées : mélodie seule (note la plus haute de la main droite),
  // ou mélodie + basse (note la plus basse de la main gauche).
  function simplify(notes, mode) {
    if (!mode || mode === 'full') return;
    const byHand = { R: [], L: [] };
    notes.forEach((n) => byHand[n.hand] && byHand[n.hand].push(n));
    const reduce = (list, keepHighest) => {
      let i = 0;
      while (i < list.length) {
        let j = i;
        while (j + 1 < list.length && list[j + 1].time - list[i].time < 0.05) j++;
        let keep = list[i];
        for (let k = i; k <= j; k++) if (keepHighest ? list[k].midi > keep.midi : list[k].midi < keep.midi) keep = list[k];
        for (let k = i; k <= j; k++) if (list[k] !== keep) list[k].drop = true;
        i = j + 1;
      }
    };
    reduce(byHand.R, true);
    if (mode === 'melody') byHand.L.forEach((n) => (n.hand = 'A'));
    else if (mode === 'melodyBass') reduce(byHand.L, false);
  }

  // Écrit un fichier MIDI (format 0) à partir d'événements { midi, on, off, vel } en secondes.
  PA.writeMidi = function (events, name = 'Pianissimo') {
    const ppq = 480, usPerQ = 500000; // 120 bpm : 1 s = 960 ticks
    const tps = (ppq * 1e6) / usPerQ;
    const evs = [];
    events.forEach((e) => {
      evs.push({ tick: Math.round(e.on * tps), data: [0x90, e.midi, Math.max(1, Math.min(127, e.vel || 80))] });
      evs.push({ tick: Math.round(e.off * tps), data: [0x80, e.midi, 0] });
    });
    evs.sort((a, b) => a.tick - b.tick || (a.data[0] === 0x80 ? -1 : 1));
    const bytes = [];
    const vlq = (n) => {
      const b = [n & 0x7f];
      while ((n >>= 7)) b.unshift((n & 0x7f) | 0x80);
      bytes.push(...b);
    };
    const nameBytes = Array.from(new TextEncoder().encode(name));
    vlq(0);
    bytes.push(0xff, 0x03, nameBytes.length, ...nameBytes);
    vlq(0);
    bytes.push(0xff, 0x51, 3, (usPerQ >> 16) & 255, (usPerQ >> 8) & 255, usPerQ & 255);
    let last = 0;
    evs.forEach((e) => {
      vlq(e.tick - last);
      last = e.tick;
      bytes.push(...e.data);
    });
    vlq(0);
    bytes.push(0xff, 0x2f, 0);
    const len = bytes.length;
    const head = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, ppq >> 8, ppq & 255, 0x4d, 0x54, 0x72, 0x6b, (len >> 24) & 255, (len >> 16) & 255, (len >> 8) & 255, len & 255];
    return new Uint8Array(head.concat(bytes)).buffer;
  };
})();
