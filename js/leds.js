// Ruban de LED au-dessus des touches : chaque touche s'allume au moment de la jouer, en suivant
// la chute de notes (doucement un peu avant, à fond au bon moment). Le ruban est piloté par une
// carte ESP32-S3, en Bluetooth (tablette ou PC) ou par le câble USB (USB MIDI).
// Programme de la carte, câblage et protocole : tools/led-strip/.
(function () {
  const PA = (window.PA = window.PA || {});
  const S = PA.settings;
  const $ = (s) => document.querySelector(s);

  const SVC = '60b5809c-3fd9-4d68-815f-16fe619a569c';
  const RX = '556b3184-02e3-4782-a4f7-12846e490f42';
  const TX = '69b9d063-a600-4995-9e03-f5a5f8eb50c5';
  const CMD = { FILL: 1, CLEAR: 2, BRIGHT: 3, SETUP: 4, HELLO: 5, TEST: 6 };
  const LEN = [1, 7, 1, 2, 3, 1, 1];
  const A0 = 21, C8 = 108;

  const L = (PA.leds = {
    state: 'off', // off | idle | connecting | on | lost | error
    msg: '',
    buf: new Uint8Array(0), // couleurs voulues (0..127), 3 octets par LED
    calibUntil: 0,
  });
  let link = null; // { kind, send(bytes) -> Promise, close() }
  let sent = null; // état connu du ruban
  let busy = false, bright = -1, count = 0;
  let bleDevice = null, retries = 0;

  // ---------- Position des touches ----------
  // Comme le clavier dessiné : centre de chaque touche en largeurs de touche blanche depuis le La grave.
  const BLACK = [0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0];
  const OFF = { 1: -0.12, 3: 0.12, 6: -0.15, 8: 0, 10: 0.15 };
  const U = [];
  for (let m = A0, wi = 0; m <= C8; m++) {
    const pc = m % 12;
    if (!BLACK[pc]) U[m] = wi++ + 0.5;
    else U[m] = wi + OFF[pc] * 0.62;
  }
  const isBlack = (m) => BLACK[m % 12] === 1;
  // LED (fractionnaire) au-dessus d'une position, d'après l'étalonnage (La grave et Do aigu)
  const ledAt = (u) => S.get('ledA0') + ((u - U[A0]) / (U[C8] - U[A0])) * (S.get('ledC8') - S.get('ledA0'));
  const perWhite = () => Math.abs(S.get('ledC8') - S.get('ledA0')) / (U[C8] - U[A0]);
  // Chaque LED appartient à la touche la plus proche (une LED n'éclaire jamais deux touches),
  // et seulement si elle est bien au-dessus de cette touche.
  let map = null, mapKey = '';
  function keyLeds(m) {
    if (m < A0 || m > C8) return null;
    const n = S.get('ledCount'), a = S.get('ledA0'), c = S.get('ledC8'), key = n + ':' + a + ':' + c;
    if (key !== mapKey) {
      mapKey = key;
      map = {};
      if (a !== c)
        for (let i = 0; i < n; i++) {
          const u = U[A0] + ((i - a) / (c - a)) * (U[C8] - U[A0]);
          let best = -1, bd = 1e9;
          for (let k = A0; k <= C8; k++) {
            const d = Math.abs(U[k] - u);
            if (d < bd) (bd = d), (best = k);
          }
          if (bd <= (isBlack(best) ? 0.31 : 0.5)) (map[best] = map[best] || []).push(i);
        }
    }
    let r = map[m];
    if (!r || !r.length) {
      // touche trop étroite pour avoir sa propre LED : la plus proche
      const i = Math.round(ledAt(U[m]));
      return i >= 0 && i < n ? [i, i] : null;
    }
    return [r[0], r[r.length - 1]];
  }
  L.keyLeds = keyLeds;

  const hex = (h) => {
    const n = parseInt(String(h).slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
  };
  const GREEN = hex('#3ddc84'), RED = hex('#ff5470'), USER = hex('#b18cff'), WHITE = [1, 1, 1];

  // ---------- Ce qu'il faut allumer ----------
  // touche -> [r, g, b] (0..1)
  function wanted(inPlay) {
    const keys = new Map();
    const put = (m, c, k) => {
      const o = keys.get(m) || [0, 0, 0];
      for (let j = 0; j < 3; j++) o[j] = Math.max(o[j], c[j] * k);
      keys.set(m, o);
    };
    const now = performance.now();
    if (now < L.calibUntil) {
      // étalonnage : La grave, chaque Do (le Do du milieu plus fort) et Do aigu
      put(A0, WHITE, 1);
      put(C8, WHITE, 1);
      for (let m = 24; m < C8; m += 12) put(m, WHITE, m === 60 ? 1 : 0.25);
      return keys;
    }
    const P = PA.player, s = P && P.song, due = new Set();
    if (inPlay && s && !s.jam) {
      const t = P.t, lead = S.get('ledLead'), other = S.get('ledOther');
      const notes = s.notes;
      for (let i = PA.lowerBound(notes, t - 8, (n) => n.time); i < notes.length && notes[i].time <= t + lead; i++) {
        const n = notes[i];
        if (n.hand === 'D' || n.hand === 'A') continue;
        const end = n.time + Math.max(n.dur, 0.08);
        if (end <= t) continue;
        // petite coupure à la fin des notes longues : une note répétée se voit
        if (n.dur > 0.2 && t > end - 0.05) continue;
        const practiced = P.practice === 'listen' || P.isPracticed(n);
        let k = n.time <= t + 0.01 ? 1 : lead > 0 ? 0.1 + 0.35 * (1 - (n.time - t) / lead) : 0;
        if (k <= 0) continue;
        if (!practiced) k *= other;
        else if (k === 1) due.add(n.midi);
        put(n.midi, hex(n.hand === 'L' ? S.get('lhColor') : S.get('rhColor')), k);
      }
    }
    // touches enfoncées : vert si attendues, rouge sinon ; hors morceau, couleur de jeu libre
    if (S.get('ledFeedback') && PA.input)
      PA.input.held.forEach((v, m) => {
        const practicing = inPlay && s && !s.jam && P.practice !== 'listen';
        keys.set(m, practicing ? (due.has(m) ? GREEN : RED).slice() : USER.slice());
      });
    return keys;
  }

  function buildFrame(inPlay) {
    const n = S.get('ledCount');
    if (L.buf.length !== n * 3) L.buf = new Uint8Array(n * 3);
    const buf = L.buf;
    buf.fill(0);
    wanted(inPlay).forEach((c, m) => {
      const r = keyLeds(m);
      if (!r) return;
      for (let i = Math.max(0, r[0]); i <= Math.min(n - 1, r[1]); i++)
        for (let j = 0; j < 3; j++) buf[i * 3 + j] = Math.round(c[j] * 127);
    });
    return buf;
  }

  // ---------- Envoi des différences ----------
  function diff(buf) {
    const out = [], n = buf.length / 3;
    let i = 0;
    const same = (a, b) => buf[a * 3] === buf[b * 3] && buf[a * 3 + 1] === buf[b * 3 + 1] && buf[a * 3 + 2] === buf[b * 3 + 2];
    const changed = (a) => buf[a * 3] !== sent[a * 3] || buf[a * 3 + 1] !== sent[a * 3 + 1] || buf[a * 3 + 2] !== sent[a * 3 + 2];
    while (i < n) {
      if (!changed(i)) {
        i++;
        continue;
      }
      let j = i + 1;
      while (j < n && j - i < 127 && changed(j) && same(i, j)) j++;
      out.push(CMD.FILL, i >> 7, i & 127, j - i, buf[i * 3], buf[i * 3 + 1], buf[i * 3 + 2]);
      i = j;
    }
    return out;
  }

  L.frame = function (inPlay) {
    const buf = buildFrame(inPlay);
    if (L.state !== 'on' || !link || busy) return;
    const cmds = [];
    const n = S.get('ledCount');
    if (count !== n) {
      cmds.push(CMD.SETUP, n >> 7, n & 127, CMD.CLEAR);
      count = n;
      sent = new Uint8Array(n * 3);
    }
    const b = Math.round(S.get('ledBright') * 127);
    if (b !== bright) {
      cmds.push(CMD.BRIGHT, b);
      bright = b;
    }
    cmds.push(...diff(buf));
    if (!cmds.length) return;
    const snap = buf.slice();
    busy = true;
    link
      .send(cmds)
      .then(() => (sent = snap))
      .catch((e) => {
        // état inconnu : on renverra tout
        sent = new Uint8Array(snap.length).fill(255);
        if (L.state === 'on') console.warn('Ruban LED :', e && e.message);
      })
      .finally(() => (busy = false));
  };

  // découpe une suite de commandes en paquets d'au plus max octets, sans couper une commande
  function packets(cmds, max) {
    const out = [];
    let cur = [];
    for (let i = 0; i < cmds.length; ) {
      const l = LEN[cmds[i]] || 1;
      if (cur.length + l > max && cur.length) {
        out.push(cur);
        cur = [];
      }
      cur.push(...cmds.slice(i, i + l));
      i += l;
    }
    if (cur.length) out.push(cur);
    return out;
  }

  // ---------- Bluetooth ----------
  async function openBle(dev) {
    setState('connecting', 'Connexion à ' + (dev.name || 'la carte') + '…');
    const srv = await dev.gatt.connect();
    const svc = await srv.getPrimaryService(SVC);
    const rx = await svc.getCharacteristic(RX);
    try {
      const tx = await svc.getCharacteristic(TX);
      await tx.startNotifications();
      tx.addEventListener('characteristicvaluechanged', (e) => onReply(new Uint8Array(e.target.value.buffer)));
    } catch (e) {
      /* réponses facultatives */
    }
    let max = 180;
    const write = (p) => (rx.writeValueWithoutResponse ? rx.writeValueWithoutResponse(p) : rx.writeValue(p));
    link = {
      kind: 'ble',
      async send(cmds) {
        for (const p of packets(cmds, max)) {
          try {
            await write(new Uint8Array(p));
          } catch (e) {
            if (max <= 20) throw e;
            // liaison qui n'accepte que de petits paquets
            max = 20;
            for (const q of packets(p, max)) await write(new Uint8Array(q));
          }
        }
      },
      close: () => dev.gatt.connected && dev.gatt.disconnect(),
    };
    retries = 0;
    started('Bluetooth : ' + (dev.name || 'ruban'));
  }
  function onBleLost() {
    if (S.get('ledMode') !== 'ble' || !bleDevice) return;
    link = null;
    setState('lost', 'Liaison perdue, nouvelle tentative…');
    if (retries++ < 15)
      setTimeout(() => {
        if (S.get('ledMode') === 'ble' && bleDevice && !link) openBle(bleDevice).catch(onBleLost);
      }, 2000);
    else setState('idle', 'Ruban hors de portée : touche « Connecter le ruban ».');
  }
  function useBle(dev) {
    if (bleDevice && bleDevice !== dev) bleDevice.removeEventListener('gattserverdisconnected', onBleLost);
    bleDevice = dev;
    dev.addEventListener('gattserverdisconnected', onBleLost);
    return openBle(dev);
  }
  // à l'ouverture de l'appli : la carte déjà choisie une fois, si le navigateur la connaît
  async function autoBle() {
    if (!navigator.bluetooth || !navigator.bluetooth.getDevices) return false;
    try {
      const devs = await navigator.bluetooth.getDevices();
      const dev = devs.find((d) => /pianissimo/i.test(d.name || ''));
      if (!dev) return false;
      await useBle(dev);
      return true;
    } catch (e) {
      return false;
    }
  }

  // ---------- USB (USB MIDI, messages SysEx) ----------
  let midiAccess = null;
  async function openUsb() {
    if (!navigator.requestMIDIAccess) throw new Error('Ce navigateur ne gère pas le MIDI : utilise Chrome.');
    setState('connecting', 'Recherche de la carte sur l’USB…');
    if (!midiAccess) {
      midiAccess = await navigator.requestMIDIAccess({ sysex: true });
      midiAccess.addEventListener('statechange', () => {
        if (S.get('ledMode') !== 'usb') return;
        const out = findUsb();
        if (!out && link && link.kind === 'usb') {
          link = null;
          setState('idle', 'Carte débranchée.');
        } else if (out && !link) openUsb().catch(fail);
      });
    }
    const out = findUsb();
    if (!out) {
      setState('idle', 'Carte « Pianissimo LED » non trouvée : branche-la en USB.');
      return;
    }
    const inp = [...midiAccess.inputs.values()].find((i) => /pianissimo/i.test(i.name));
    if (inp)
      inp.onmidimessage = (e) => {
        const d = e.data;
        if (d[0] === 0xf0 && d[1] === 0x7d && d[2] === 0x50) onReply(d.slice(3, d.length - 1));
      };
    link = {
      kind: 'usb',
      async send(cmds) {
        for (const p of packets(cmds, 480)) out.send([0xf0, 0x7d, 0x50, ...p, 0xf7]);
      },
      close() {},
    };
    started('USB : ' + out.name);
  }
  const findUsb = () => (midiAccess ? [...midiAccess.outputs.values()].find((o) => /pianissimo/i.test(o.name) && o.state === 'connected') : null);

  // ---------- Connexion ----------
  function started(name) {
    count = 0;
    bright = -1;
    sent = null;
    busy = false;
    L.name = name;
    setState('on', '✓ ' + name);
    link.send([CMD.HELLO]).catch(() => {});
  }
  function onReply(d) {
    if (d[0] === CMD.HELLO && d.length >= 4) {
      L.device = { version: d[1], leds: (d[2] << 7) | d[3] };
      setState('on', '✓ ' + L.name + ' (programme v' + d[1] + ')');
    }
  }
  function fail(e) {
    link = null;
    const m = e && e.name === 'NotFoundError' ? 'Aucune carte choisie.' : (e && e.message) || 'Échec de la connexion.';
    setState('error', m);
  }
  function setState(st, msg) {
    L.state = st;
    L.msg = msg || '';
    const el = $('#setLedState');
    if (el) el.textContent = L.msg;
    syncButtons();
  }
  // Doit être appelé depuis un clic (le navigateur l'exige pour le Bluetooth).
  L.connect = async function () {
    const mode = S.get('ledMode');
    try {
      if (link) link.close();
      link = null;
      if (mode === 'usb') return await openUsb();
      if (mode !== 'ble') return;
      if (!navigator.bluetooth) throw new Error('Ce navigateur ne gère pas le Bluetooth : utilise Chrome (Android ou Windows).');
      const dev = await navigator.bluetooth.requestDevice({ filters: [{ services: [SVC] }, { namePrefix: 'Pianissimo' }], optionalServices: [SVC] });
      await useBle(dev);
    } catch (e) {
      fail(e);
    }
  };
  L.disconnect = function () {
    const l = link;
    link = null;
    if (l) l.send([CMD.CLEAR]).finally(() => l.close());
    if (bleDevice) bleDevice.removeEventListener('gattserverdisconnected', onBleLost);
    bleDevice = null;
    setState(S.get('ledMode') === 'off' ? 'off' : 'idle', '');
  };
  L.test = () => link && link.send([CMD.TEST]).then(() => (sent = new Uint8Array(sent ? sent.length : 0).fill(255)));
  L.calibrate = () => (L.calibUntil = performance.now() + 5000);

  // ---------- Aperçu à l'écran (au-dessus du clavier) ----------
  L.drawPreview = function (ctx, KL, y) {
    if (!S.get('ledPreview') || S.get('ledMode') === 'off' || !L.buf.length) return;
    const n = L.buf.length / 3, a = S.get('ledA0'), c = S.get('ledC8');
    if (a === c) return;
    // position du clavier dessiné : largeurs de touche blanche depuis le La grave
    let w0 = 0;
    for (let m = A0; m < KL.whites[0]; m++) if (!isBlack(m)) w0++;
    const r = Math.max(1.5, Math.min(5, (KL.ww / perWhite()) * 0.38));
    ctx.save();
    for (let i = 0; i < n; i++) {
      const u = U[A0] + ((i - a) / (c - a)) * (U[C8] - U[A0]);
      const x = KL.x0 + (u - w0) * KL.ww;
      if (x < -r || x > KL.x0 + KL.width + r) continue;
      const R = L.buf[i * 3], G = L.buf[i * 3 + 1], B = L.buf[i * 3 + 2];
      const on = R || G || B;
      ctx.fillStyle = on ? `rgb(${R * 2},${G * 2},${B * 2})` : 'rgba(255,255,255,0.07)';
      if (on) {
        ctx.shadowColor = ctx.fillStyle;
        ctx.shadowBlur = r * 3;
      } else ctx.shadowBlur = 0;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  // ---------- Réglages ----------
  function syncButtons() {
    const mode = S.get('ledMode');
    const b = $('#pLedBtn');
    if (b) {
      b.hidden = mode === 'off';
      b.textContent = L.state === 'on' ? '💡 Ruban ✓' : '💡 Connecter le ruban';
      b.classList.toggle('active', L.state === 'on');
    }
    const c = $('#setLedConnect');
    if (c) {
      c.hidden = mode === 'off';
      c.textContent = L.state === 'on' ? 'Déconnecter' : 'Connecter le ruban';
    }
    const box = $('#setLedBox');
    if (box) box.hidden = mode === 'off';
  }
  function bindUI() {
    if (!$('#setLedMode')) return;
    const num = (id, key, min, max) => {
      const el = $(id);
      el.value = S.get(key);
      el.onchange = () => {
        S.set(key, Math.max(min, Math.min(max, Math.round(+el.value || 0))));
        el.value = S.get(key);
        L.calibrate();
      };
    };
    $('#setLedMode').value = S.get('ledMode');
    $('#setLedMode').onchange = (e) => {
      L.disconnect();
      S.set('ledMode', e.target.value);
      setState(e.target.value === 'off' ? 'off' : 'idle', e.target.value === 'ble' && !navigator.bluetooth ? 'Ce navigateur ne gère pas le Bluetooth : utilise Chrome.' : '');
    };
    $('#setLedConnect').onclick = () => (L.state === 'on' ? L.disconnect() : L.connect());
    const br = $('#setLedBright');
    br.value = Math.round(S.get('ledBright') * 100);
    br.oninput = () => S.set('ledBright', br.value / 100);
    const ld = $('#setLedLead');
    const ldv = () => ($('#setLedLeadVal').textContent = S.get('ledLead') ? S.get('ledLead').toFixed(1).replace('.', ',') + ' s' : 'non');
    ld.value = Math.round(S.get('ledLead') * 100);
    ld.oninput = () => {
      S.set('ledLead', ld.value / 100);
      ldv();
    };
    ldv();
    [['#setLedFeedback', 'ledFeedback'], ['#setLedPreview', 'ledPreview']].forEach(([id, key]) => {
      const el = $(id);
      el.checked = !!S.get(key);
      el.onchange = () => S.set(key, el.checked);
    });
    num('#setLedCount', 'ledCount', 10, 300);
    num('#setLedA0', 'ledA0', 0, 299);
    num('#setLedC8', 'ledC8', 0, 299);
    document.querySelectorAll('[data-led-step]').forEach((b) => {
      b.onclick = () => {
        const [id, d] = b.dataset.ledStep.split(':');
        const el = $(id);
        el.value = +el.value + +d;
        el.onchange();
      };
    });
    $('#setLedCalib').onclick = () => L.calibrate();
    $('#setLedTest').onclick = () => (link ? L.test() : setState(L.state, 'Connecte d’abord le ruban.'));
    const pb = $('#pLedBtn');
    if (pb) pb.onclick = () => (L.state === 'on' ? (S.set('ledPreview', !S.get('ledPreview')), ($('#setLedPreview').checked = S.get('ledPreview'))) : L.connect());
    setState(S.get('ledMode') === 'off' ? 'off' : 'idle', '');
    // reconnexion automatique quand c'est possible (sans geste de l'utilisateur)
    if (S.get('ledMode') === 'ble') autoBle();
    else if (S.get('ledMode') === 'usb') openUsb().catch(fail);
  }
  bindUI();
  // éteindre le ruban en quittant la page
  window.addEventListener('pagehide', () => link && link.send([CMD.CLEAR]).catch(() => {}));
})();
