// Import des partitions MusicXML (.musicxml, .xml) et MusicXML compressé (.mxl).
// Produit le même format que PA.parseMidi : pistes (une par portée), mesures, temps, tempo.
// On garde en plus les doigtés (n.finger), la portée (n.staff) et les nuances (vélocité).
(function () {
  const PA = (window.PA = window.PA || {});

  // ---------- Lecture d'un .mxl (archive zip) ----------
  async function inflate(bytes) {
    if (typeof DecompressionStream === 'undefined') throw new Error('ce navigateur ne sait pas ouvrir les .mxl : exporte en .musicxml non compressé');
    const ds = new DecompressionStream('deflate-raw');
    const out = new Response(new Blob([bytes]).stream().pipeThrough(ds));
    return new Uint8Array(await out.arrayBuffer());
  }
  async function unzip(buf) {
    const d = new Uint8Array(buf);
    const dv = new DataView(buf);
    // Fin du répertoire central.
    let eocd = -1;
    for (let i = d.length - 22; i >= Math.max(0, d.length - 65558); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new Error('archive .mxl illisible');
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const files = {};
    const dec = new TextDecoder();
    for (let k = 0; k < count; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true);
      const csize = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      const local = dv.getUint32(p + 42, true);
      const name = dec.decode(d.subarray(p + 46, p + 46 + nlen));
      files[name] = { method, csize, local };
      p += 46 + nlen + xlen + clen;
    }
    const read = async (name) => {
      const f = files[name];
      if (!f) return null;
      const lp = f.local;
      const start = lp + 30 + dv.getUint16(lp + 26, true) + dv.getUint16(lp + 28, true);
      const raw = d.subarray(start, start + f.csize);
      const bytes = f.method === 0 ? raw : await inflate(raw);
      return dec.decode(bytes);
    };
    return { names: Object.keys(files), read };
  }

  PA.readMusicXMLFile = async function (file) {
    if (/\.mxl$/i.test(file.name)) {
      const zip = await unzip(await file.arrayBuffer());
      let root = null;
      const container = await zip.read('META-INF/container.xml');
      if (container) {
        const m = container.match(/full-path="([^"]+)"/);
        if (m) root = m[1];
      }
      if (!root) root = zip.names.find((n) => !/^META-INF/.test(n) && /\.(musicxml|xml)$/i.test(n));
      const text = root && (await zip.read(root));
      if (!text) throw new Error('aucune partition trouvée dans le .mxl');
      return text;
    }
    return await file.text();
  };

  // ---------- Analyse ----------
  const STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const DYN = { pppp: 22, ppp: 30, pp: 42, p: 55, mp: 68, mf: 80, f: 95, ff: 108, fff: 118, ffff: 124, sf: 100, sfz: 100, sffz: 110, fz: 100, rf: 95, rfz: 100, fp: 95 };
  const kids = (el, name) => (el ? [...el.children].filter((c) => c.localName === name) : []);
  const kid = (el, name) => kids(el, name)[0] || null;
  const txt = (el, name) => {
    const k = kid(el, name);
    return k ? k.textContent.trim() : null;
  };
  const num = (el, name, def) => {
    const v = parseFloat(txt(el, name));
    return isFinite(v) ? v : def;
  };

  PA.parseMusicXML = function (text) {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    const err = doc.getElementsByTagName('parsererror')[0];
    if (err) throw new Error('fichier MusicXML mal formé');
    const score = doc.documentElement;
    if (score.localName === 'score-timewise') throw new Error('format « timewise » non pris en charge : réexporte la partition depuis MuseScore');
    if (score.localName !== 'score-partwise') throw new Error('ce fichier n’est pas une partition MusicXML');

    const work = kid(score, 'work');
    const name = (work && txt(work, 'work-title')) || txt(score, 'movement-title') || '';
    let composer = '';
    const ident = kid(score, 'identification');
    kids(ident, 'creator').forEach((c) => {
      if (!composer && (c.getAttribute('type') === 'composer' || !c.getAttribute('type'))) composer = c.textContent.trim();
    });
    const partInfo = {};
    kids(kid(score, 'part-list'), 'score-part').forEach((sp) => {
      const mi = kid(sp, 'midi-instrument');
      partInfo[sp.getAttribute('id')] = { name: txt(sp, 'part-name') || 'Partie', program: mi ? num(mi, 'midi-program', 1) - 1 : 0, drums: mi ? num(mi, 'midi-channel', 1) === 10 : false };
    });

    const tempos = []; // { q, bpm }  (q = position en noires)
    const measuresQ = []; // début de chaque mesure (noires), pris sur la 1re partie
    const measureInfo = []; // { num, den, pickup }
    let keySig = null;
    const tracks = [];
    const parts = kids(score, 'part');

    parts.forEach((part, pi) => {
      const info = partInfo[part.getAttribute('id')] || { name: 'Partie ' + (pi + 1), program: 0, drums: false };
      const byStaff = new Map();
      const staffNotes = (s) => {
        if (!byStaff.has(s)) byStaff.set(s, []);
        return byStaff.get(s);
      };
      let divisions = 1, q = 0, beats = 4, beatType = 4, staves = 1, vel = 80;
      let lastStart = 0;
      const openTies = new Map(); // "staff:midi" -> note
      kids(part, 'measure').forEach((m, mi) => {
        const mStart = q;
        let mMax = q;
        if (pi === 0) measuresQ[mi] = mStart;
        for (const el of m.children) {
          const tag = el.localName;
          if (tag === 'attributes') {
            divisions = num(el, 'divisions', divisions);
            const st = num(el, 'staves', null);
            if (st) staves = st;
            const time = kid(el, 'time');
            if (time) {
              beats = parseInt(txt(time, 'beats'), 10) || beats;
              beatType = parseInt(txt(time, 'beat-type'), 10) || beatType;
            }
            const key = kid(el, 'key');
            if (key && !keySig) keySig = { sf: num(key, 'fifths', 0), mi: txt(key, 'mode') === 'minor' ? 1 : 0 };
          } else if (tag === 'backup') {
            q -= num(el, 'duration', 0) / divisions;
          } else if (tag === 'forward') {
            q += num(el, 'duration', 0) / divisions;
            mMax = Math.max(mMax, q);
          } else if (tag === 'direction' || tag === 'sound') {
            const snd = tag === 'sound' ? el : kid(el, 'sound');
            const off = tag === 'direction' ? num(el, 'offset', 0) / divisions : 0;
            if (snd && snd.getAttribute('tempo') && pi === 0) tempos.push({ q: q + off, bpm: parseFloat(snd.getAttribute('tempo')) });
            if (snd && snd.getAttribute('dynamics')) vel = Math.max(15, Math.min(127, Math.round(parseFloat(snd.getAttribute('dynamics')) * 0.9)));
            if (tag === 'direction') {
              kids(el, 'direction-type').forEach((dt) => {
                const dyn = kid(dt, 'dynamics');
                if (dyn && dyn.children[0] && DYN[dyn.children[0].localName] && !(snd && snd.getAttribute('dynamics'))) vel = DYN[dyn.children[0].localName];
                const met = kid(dt, 'metronome');
                if (met && pi === 0 && !(snd && snd.getAttribute('tempo'))) {
                  const pm = num(met, 'per-minute', 0);
                  const unit = txt(met, 'beat-unit');
                  const mult = { whole: 4, half: 2, quarter: 1, eighth: 0.5, '16th': 0.25 }[unit] || 1;
                  const dotted = kid(met, 'beat-unit-dot') ? 1.5 : 1;
                  if (pm) tempos.push({ q: q + off, bpm: pm * mult * dotted });
                }
              });
            }
          } else if (tag === 'note') {
            if (kid(el, 'grace') || kid(el, 'cue')) continue;
            const isChord = !!kid(el, 'chord');
            const dur = num(el, 'duration', 0) / divisions;
            const start = isChord ? lastStart : q;
            if (!isChord) {
              lastStart = q;
              q += dur;
            }
            mMax = Math.max(mMax, start + dur);
            const pitch = kid(el, 'pitch');
            if (!pitch || kid(el, 'rest')) continue;
            const midi = (num(pitch, 'octave', 4) + 1) * 12 + STEP[txt(pitch, 'step')] + Math.round(num(pitch, 'alter', 0));
            const staff = num(el, 'staff', 1);
            const ties = kids(el, 'tie').map((t) => t.getAttribute('type'));
            const key = staff + ':' + midi;
            if (ties.includes('stop') && openTies.has(key)) {
              const prev = openTies.get(key);
              prev.qEnd = Math.max(prev.qEnd, start + dur);
              if (!ties.includes('start')) openTies.delete(key);
              continue;
            }
            const n = { midi, q: start, qEnd: start + dur, vel, staff };
            const notations = kid(el, 'notations');
            const tech = kid(notations, 'technical');
            const fing = tech && txt(tech, 'fingering');
            if (fing && /^[1-5]/.test(fing)) n.finger = parseInt(fing, 10);
            if (kid(kid(notations, 'articulations'), 'accent')) n.vel = Math.min(127, vel + 15);
            if (kid(kid(notations, 'articulations'), 'staccato')) n.qEnd = start + dur * 0.5;
            staffNotes(staves > 1 ? staff : 1).push(n);
            if (ties.includes('start')) openTies.set(key, n);
          }
        }
        q = Math.max(mMax, mStart);
        if (pi === 0) {
          const full = (beats * 4) / beatType;
          measureInfo[mi] = { num: beats, den: beatType, len: q - mStart, pickup: mi === 0 && (m.getAttribute('implicit') === 'yes' || q - mStart < full - 1e-6) };
          // Mesure trop courte au milieu du morceau (reprise incomplète) : on garde la longueur réelle.
        }
      });
      const multi = byStaff.size > 1;
      [...byStaff.keys()].sort().forEach((s) => {
        const notes = byStaff.get(s);
        if (!notes.length) return;
        notes.sort((a, b) => a.q - b.q || a.midi - b.midi);
        tracks.push({
          id: tracks.length,
          name: info.name + (multi ? (s === 1 ? ' – main droite' : s === 2 ? ' – main gauche' : ' – portée ' + s) : ''),
          program: info.program,
          drums: info.drums,
          staffNo: multi ? s : 0,
          qnotes: notes,
        });
      });
    });
    if (!measuresQ.length) throw new Error('partition vide');

    // Carte des tempos : noires -> secondes.
    tempos.sort((a, b) => a.q - b.q);
    if (!tempos.length || tempos[0].q > 0) tempos.unshift({ q: 0, bpm: tempos.length ? tempos[0].bpm : 100 });
    const segs = [];
    let t = 0;
    tempos.forEach((tp, i) => {
      if (i > 0) t += ((tp.q - segs[segs.length - 1].q) * 60) / segs[segs.length - 1].bpm;
      if (segs.length && Math.abs(segs[segs.length - 1].q - tp.q) < 1e-9) segs[segs.length - 1].bpm = tp.bpm;
      else segs.push({ q: tp.q, t, bpm: tp.bpm });
    });
    const qToTime = (qq) => {
      let s = segs[0];
      for (const x of segs) if (x.q <= qq + 1e-9) s = x;
      return s.t + ((qq - s.q) * 60) / s.bpm;
    };

    tracks.forEach((tr) => {
      tr.notes = tr.qnotes.map((n) => {
        const time = qToTime(n.q);
        const o = { midi: n.midi, time, dur: Math.max(0.05, qToTime(n.qEnd) - time - 0.01), vel: n.vel };
        if (n.finger) o.finger = n.finger;
        if (tr.staffNo) o.staff = n.staff === 1 ? 'T' : 'B';
        return o;
      });
      delete tr.qnotes;
    });

    const bars = [], beatsArr = [];
    const lastQ = measuresQ[measuresQ.length - 1] + ((measureInfo[measureInfo.length - 1] || {}).len || 4);
    measuresQ.forEach((mq, i) => {
      const mi = measureInfo[i] || { num: 4, den: 4, len: 4 };
      bars.push({ time: qToTime(mq), num: mi.num, den: mi.den, pickup: mi.pickup || undefined });
      const step = 4 / mi.den;
      const end = i + 1 < measuresQ.length ? measuresQ[i + 1] : lastQ;
      // Levée : les temps sont comptés depuis la fin de la mesure.
      const first = mi.pickup ? end - Math.floor((end - mq) / step + 1e-6) * step : mq;
      for (let b = first, k = 0; b < end - 1e-6; b += step, k++) beatsArr.push({ time: qToTime(b), strong: !mi.pickup && k === 0 });
    });
    bars.push({ time: qToTime(lastQ), num: 4, den: 4 });
    const duration = tracks.reduce((mx, tr) => tr.notes.reduce((m2, n) => Math.max(m2, n.time + n.dur), mx), qToTime(lastQ));
    return {
      format: 'musicxml',
      name,
      composer,
      keySig,
      bpm: Math.round(segs[0].bpm),
      tempos: segs,
      measuresQ,
      tracks: tracks.filter((tr) => tr.notes.length),
      bars,
      beats: beatsArr,
      duration,
    };
  };

  // Temps (s) -> position en noires, pour synchroniser la partition gravée.
  PA.timeToQ = function (segs, t) {
    let s = segs[0];
    for (const x of segs) if (x.t <= t + 1e-9) s = x;
    return s.q + ((t - s.t) * s.bpm) / 60;
  };
})();
