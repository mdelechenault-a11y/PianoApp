// Bibliothèque : recherche, filtres, tri et trois affichages (cartes, grille, liste).
(function () {
  const PA = (window.PA = window.PA || {});
  const S = PA.settings;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmtTime = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

  const LEVELS = ['Débutant', 'Débutant +', 'Intermédiaire', 'Avancé'];
  const levelRank = (l) => (LEVELS.indexOf(l) < 0 ? 99 : LEVELS.indexOf(l));
  const SORTS = [
    ['level', 'Niveau (facile → difficile)'],
    ['title', 'Titre (A → Z)'],
    ['composer', 'Compositeur / artiste'],
    ['duration', 'Durée (court → long)'],
    ['played', 'Joués récemment'],
    ['best', 'Meilleur score'],
    ['added', 'Ajoutés récemment'],
  ];
  const VIEWS = [
    ['cards', 'Cartes', '<svg viewBox="0 0 20 20"><rect x="2" y="2" width="7" height="9" rx="1.5"/><rect x="11" y="2" width="7" height="9" rx="1.5"/><rect x="2" y="13" width="7" height="5" rx="1.5"/><rect x="11" y="13" width="7" height="5" rx="1.5"/></svg>'],
    ['grid', 'Grille compacte', '<svg viewBox="0 0 20 20"><rect x="2" y="2" width="4.5" height="4.5" rx="1"/><rect x="7.75" y="2" width="4.5" height="4.5" rx="1"/><rect x="13.5" y="2" width="4.5" height="4.5" rx="1"/><rect x="2" y="7.75" width="4.5" height="4.5" rx="1"/><rect x="7.75" y="7.75" width="4.5" height="4.5" rx="1"/><rect x="13.5" y="7.75" width="4.5" height="4.5" rx="1"/><rect x="2" y="13.5" width="4.5" height="4.5" rx="1"/><rect x="7.75" y="13.5" width="4.5" height="4.5" rx="1"/><rect x="13.5" y="13.5" width="4.5" height="4.5" rx="1"/></svg>'],
    ['list', 'Liste', '<svg viewBox="0 0 20 20"><rect x="2" y="3" width="3" height="3" rx="1"/><rect x="7" y="3.5" width="11" height="2" rx="1"/><rect x="2" y="8.5" width="3" height="3" rx="1"/><rect x="7" y="9" width="11" height="2" rx="1"/><rect x="2" y="14" width="3" height="3" rx="1"/><rect x="7" y="14.5" width="11" height="2" rx="1"/></svg>'],
  ];

  // État des filtres (le temps de la session) ; affichage et tri sont mémorisés.
  const state = { q: '', src: '', level: '', composer: '', tag: '', kind: '' };

  // Recherche sans accents ni majuscules, caractère par caractère (pour surligner).
  const normChar = (c) => (c.normalize('NFD').replace(/[\u0300-\u036f]/g, '') || ' ')[0].toLowerCase();
  const norm = (s) => [...String(s || '')].map(normChar).join('');
  const terms = () => norm(state.q).split(/\s+/).filter(Boolean);
  function highlight(text, ts) {
    const chars = [...String(text || '')];
    if (!ts.length) return esc(text || '');
    const n = chars.map(normChar).join('');
    const on = new Array(chars.length).fill(false);
    ts.forEach((t) => {
      for (let i = n.indexOf(t); i >= 0; i = n.indexOf(t, i + 1)) for (let k = i; k < i + t.length; k++) on[k] = true;
    });
    let out = '', open = false;
    chars.forEach((c, i) => {
      if (on[i] !== open) {
        out += on[i] ? '<mark>' : '</mark>';
        open = on[i];
      }
      out += esc(c);
    });
    return out + (open ? '</mark>' : '');
  }

  // « L. van Beethoven » et « Beethoven » sont le même compositeur.
  const cleanComposer = (c) => String(c || '').replace(/\(.*?\)/g, '').trim();
  const composerKey = (c) => {
    const w = cleanComposer(c).split(/\s+/).filter(Boolean);
    return norm(w.length ? w[w.length - 1] : '');
  };
  const surname = (c) => {
    const w = cleanComposer(c).split(/\s+/).filter(Boolean);
    return w.length ? w[w.length - 1] : '';
  };
  const hash = (s) => {
    let h = 2166136261;
    for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return h >>> 0;
  };
  const hueOf = (e) => (composerKey(e.composer) ? hash(composerKey(e.composer)) % 360 : hash(e.title) % 360);

  const tagsOf = (e) => e.tags || [];
  // Favoris : un morceau du catalogue déjà téléchargé est repéré par son morceau local.
  const favId = (e) => (e.online && owned(e) ? owned(e).id : e.id);
  const isFav = (e) => PA.favorites.has(favId(e)) || (e.online && PA.favorites.has(e.id));
  const favBtn = (e) => {
    const on = isFav(e);
    return `<button class="fav-btn${on ? ' on' : ''}" data-act="fav" title="${on ? 'Retirer des favoris' : 'Ajouter aux favoris'}" aria-pressed="${on}">${on ? '★' : '☆'}</button>`;
  };
  function toggleFav(e) {
    const on = !isFav(e);
    PA.favorites.set(e.id, false);
    PA.favorites.set(favId(e), on);
    PA.app.toast(on ? '⭐ Ajouté aux favoris : ' + e.title : 'Retiré des favoris : ' + e.title, 1800);
    render();
  }
  const isScore = (e) => e.kind === 'musicxml';
  const prog = (e) => PA.progress.get('song:' + e.id);
  const duration = (e) => (e.parsed ? e.parsed.duration : e.dur || 0);

  function haystack(e) {
    if (e.online) return e._hay || (e._hay = norm([e.title, e.composer, e.cat.years, e.cat.opus, e.cat.style, tagsOf(e).join(' '), e.level, 'midi en ligne catalogue', e.source].join(' ')));
    return norm([e.title, e.composer, tagsOf(e).join(' '), e.level, isScore(e) ? 'partition musicxml' : 'midi', e.source, e.builtin ? 'inclus' : 'mes morceaux importe'].join(' '));
  }
  // facette ignorée = celle dont on calcule les compteurs
  function matches(e, skip) {
    const ts = terms();
    if (ts.length) {
      const h = haystack(e);
      if (!ts.every((t) => h.includes(t))) return false;
    }
    if (skip !== 'src' && state.src) {
      if (state.src === 'fav') {
        if (!isFav(e)) return false;
      } else if (!e.online && (state.src === 'mine') === !!e.builtin) return false;
    }
    if (skip !== 'level' && state.level && e.level !== state.level) return false;
    if (skip !== 'composer' && state.composer && composerKey(e.composer) !== state.composer) return false;
    if (skip !== 'tag' && state.tag && !tagsOf(e).includes(state.tag)) return false;
    if (skip !== 'kind' && state.kind && (state.kind === 'score') !== isScore(e)) return false;
    return true;
  }

  function sortSongs(list) {
    const by = S.get('libSort');
    const t = (a, b) => a.title.localeCompare(b.title, 'fr', { sensitivity: 'base' });
    const cmp = {
      level: (a, b) => levelRank(a.level) - levelRank(b.level),
      title: t,
      composer: (a, b) => surname(a.composer).localeCompare(surname(b.composer), 'fr', { sensitivity: 'base' }) || t(a, b),
      duration: (a, b) => duration(a) - duration(b),
      played: (a, b) => ((prog(b) || {}).last || 0) - ((prog(a) || {}).last || 0),
      best: (a, b) => ((prog(b) || {}).best || -1) - ((prog(a) || {}).best || -1),
      added: (a, b) => (b.added || 0) - (a.added || 0),
    }[by] || (() => 0);
    // tri stable : à égalité on garde l'ordre d'origine
    return list.map((e, i) => [e, i]).sort((x, y) => cmp(x[0], y[0]) || x[1] - y[1]).map((x) => x[0]);
  }

  // ---------- Illustration : un aperçu des premières notes du morceau ----------
  const covers = new Map();
  function cover(e) {
    const key = e.id + '|' + JSON.stringify(e.hands || {}) + S.get('rhColor') + S.get('lhColor');
    if (covers.has(e.id) && covers.get(e.id).key === key) return covers.get(e.id).svg;
    const W = 300, H = 180;
    const notes = [];
    if (e.parsed) {
      e.parsed.tracks.forEach((tr) => {
        const h = (e.hands || {})[tr.id] || 'N';
        if (tr.drums || h === 'N' || h === 'D') return;
        tr.notes.forEach((n) => notes.push({ m: n.midi, t: n.time, d: n.dur, h }));
      });
    }
    let body = '';
    if (notes.length) {
      notes.sort((a, b) => a.t - b.t);
      const t0 = notes[0].t, span = Math.min(9, Math.max(3, duration(e) - t0));
      const win = notes.filter((n) => n.t < t0 + span).slice(0, 220);
      let lo = Math.min(...win.map((n) => n.m)), hi = Math.max(...win.map((n) => n.m));
      while (hi - lo < 18) (lo--, hi++);
      lo -= 2;
      hi += 2;
      const top = 22, bottom = H - 44, row = (bottom - top) / (hi - lo + 1);
      const y = (m) => bottom - (m - lo + 1) * row;
      // rangées des touches noires, comme un rouleau de piano
      for (let m = lo; m <= hi; m++) if ([1, 3, 6, 8, 10].includes(((m % 12) + 12) % 12)) body += `<rect x="0" y="${y(m).toFixed(1)}" width="${W}" height="${row.toFixed(1)}" fill="#000" opacity=".16"/>`;
      const split = e.split || S.get('split');
      const color = (n) => (n.h === 'R' || (n.h === 'S' && n.m >= split) ? S.get('rhColor') : n.h === 'L' || n.h === 'S' ? S.get('lhColor') : '#ffffff');
      win.forEach((n) => {
        const x = ((n.t - t0) / span) * (W - 16) + 8;
        const w = Math.max(4, Math.min((n.d / span) * (W - 16), W - x) - 1.5);
        const op = n.h === 'A' ? 0.28 : 0.9;
        body += `<rect x="${x.toFixed(1)}" y="${(y(n.m) + 0.4).toFixed(1)}" width="${w.toFixed(1)}" height="${Math.max(2.2, row - 0.8).toFixed(1)}" rx="${Math.min(2.5, row / 2).toFixed(1)}" fill="${color(n)}" opacity="${op}"/>`;
      });
    }
    const svg = `<svg class="roll" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${body}</svg>`;
    covers.set(e.id, { key, svg });
    return svg;
  }

  function levelBadge(l) {
    if (!l) return '';
    const r = levelRank(l);
    if (r > 3) return `<span class="lvl">${esc(l)}</span>`;
    return `<span class="lvl lv${r}" title="Niveau : ${esc(l)}"><i>${'●'.repeat(r + 1)}<b>${'●'.repeat(3 - r)}</b></i>${esc(l)}</span>`;
  }
  function sourceLink(e) {
    if (!e.source) return '';
    return `<span class="src" title="${esc(e.license || '')}">source : ${e.url ? `<a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(e.source)}</a>` : esc(e.source)}</span>`;
  }
  const canEdit = (e) => !(e.builtin && !e.library);
  const tools = (e) =>
    (canEdit(e) ? '<button class="btn ghost small" data-act="tracks" title="Mains, niveau, dossiers…">🎚</button>' : '') +
    (e.builtin ? '' : '<button class="btn ghost small" data-act="del" title="Supprimer">🗑</button>');

  function cardHTML(e, ts) {
    const p = prog(e);
    const dur = e.parsed ? fmtTime(duration(e)) : '';
    return `<article class="card song" data-id="${e.id}" tabindex="0" style="--h:${hueOf(e)}" aria-label="${esc(e.title)}">
      <div class="cover">${cover(e)}
        <span class="cover-name">${esc(surname(e.composer) || e.title)}</span>
        <div class="cover-badges">${p ? `<span class="chip gold" title="Meilleur score">🏆 ${p.best} %</span>` : ''}${isScore(e) ? '<span class="chip" title="Vraie partition (MusicXML)">🎼</span>' : ''}</div>
        ${favBtn(e)}<div class="card-tools">${tools(e)}</div>
        <button class="play-fab" data-act="play" title="Jouer" ${e.error ? 'disabled' : ''}>▶</button>
      </div>
      <div class="s-body">
        <div class="song-title">${highlight(e.title, ts)}</div>
        <div class="s-artist">${highlight(e.composer || 'Compositeur inconnu', ts)}</div>
        <div class="s-meta">${levelBadge(e.level)}${dur ? `<span class="dur">⏱ ${dur}</span>` : ''}</div>
        ${e.error ? `<div class="s-err">⚠ ${esc(e.error)}</div>` : ''}
        <div class="s-foot">${tagsOf(e).length ? `<div class="tags">${tagsOf(e).map((t) => `<span class="tag">${highlight(t, ts)}</span>`).join('')}</div>` : '<span></span>'}${sourceLink(e)}</div>
      </div>
    </article>`;
  }
  function rowHTML(e, ts) {
    const p = prog(e);
    return `<article class="card song row-song" data-id="${e.id}" tabindex="0" style="--h:${hueOf(e)}">
      <div class="c-fav">${favBtn(e)}</div><div class="thumb">${cover(e)}</div>
      <div class="c-title"><div class="song-title">${highlight(e.title, ts)}</div><div class="sub">${highlight(e.composer || '', ts)}${levelBadge(e.level)}${p ? `<span class="c-best">🏆 ${p.best} %</span>` : ''}</div>${tagsOf(e).length ? `<div class="tags">${tagsOf(e).map((t) => `<span class="tag">${highlight(t, ts)}</span>`).join('')}</div>` : ''}${e.error ? `<div class="s-err">⚠ ${esc(e.error)}</div>` : ''}</div>
      <div class="c-artist">${highlight(e.composer || '—', ts)}</div>
      <div class="c-level">${levelBadge(e.level)}</div>
      <div class="c-dur">${e.parsed ? fmtTime(duration(e)) : ''}${isScore(e) ? ' <span title="Vraie partition">🎼</span>' : ''}</div>
      <div class="c-best">${p ? `🏆 ${p.best} %` : ''}</div>
      <div class="c-act">${tools(e)}<button class="btn primary small" data-act="play" ${e.error ? 'disabled' : ''}>▶ Jouer</button></div>
    </article>`;
  }
  const listHead = (online) => {
    const by = S.get('libSort');
    const h = (k, label, cls) => `<button class="lh ${cls}${by === k ? ' on' : ''}" data-sort="${k}">${label}${by === k ? ' ▾' : ''}</button>`;
    return `<div class="list-head"><span></span><span></span>${h('title', 'Titre', 'c-title')}${h('composer', 'Compositeur / artiste', 'c-artist')}${h('level', 'Niveau', 'c-level')}${h('duration', 'Durée', 'c-dur')}${online ? '<span class="lh c-best">Licence</span>' : h('best', 'Score', 'c-best')}<span class="c-act"></span></div>`;
  };


  // ---------- Catalogue gratuit en ligne ----------
  // Copie du catalogue « piano seul » de Mutopia, tenue à jour chaque semaine sur le site de
  // l'appli (Mutopia ne permet pas à une page web de télécharger ses fichiers directement).
  const STYLES = { 'Popular / Dance': 'Populaire / danse', Baroque: 'Baroque', Classical: 'Classique', Romantic: 'Romantique', Modern: 'Moderne', Renaissance: 'Renaissance', Medieval: 'Médiéval', Popular: 'Populaire', Folk: 'Traditionnel', Hymn: 'Cantique', Technique: 'Études / technique', Jazz: 'Jazz', Ragtime: 'Ragtime', March: 'Marche', Dance: 'Danse', Song: 'Chanson' };
  const shortLicense = (l) => (/public domain/i.test(l) ? 'Domaine public' : String(l || '').replace(/Creative Commons Attribution-ShareAlike/i, 'CC BY-SA').replace(/Creative Commons Attribution/i, 'CC BY'));
  const cat = { items: null, loading: null, error: '', updated: '' };
  function loadCatalog() {
    if (cat.items || cat.loading) return cat.loading;
    cat.error = '';
    if (location.protocol === 'file:') {
      cat.error = 'Le catalogue en ligne n’est disponible que depuis l’adresse web de l’appli.';
      return null;
    }
    cat.loading = fetch('catalog/catalog.json')
      .then((r) => {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then((d) => {
        cat.updated = d.updated;
        cat.items = d.items.map((it) => ({
          id: 'cat:' + it.id, online: true, cat: it, title: it.title, composer: it.composer, level: it.level,
          tags: [STYLES[it.style] || it.style].filter(Boolean), kind: 'midi', dur: it.dur,
          added: Date.parse(String(it.added || '').replace(/\//g, '-')) || 0, source: it.source, license: it.license, url: it.page,
        }));
        cat.loading = null;
        render();
      })
      .catch(() => {
        cat.error = 'Catalogue en ligne indisponible : vérifie ta connexion Internet.';
        cat.loading = null;
        render();
      });
    return cat.loading;
  }
  const owned = (e) => PA.app.songs.find((s) => s.catalogId === e.cat.id);
  const busy = new Set();

  // Illustration d'un morceau du catalogue : une portée et quelques notes (on n'a pas encore le fichier).
  function staffCover(e) {
    let h = hash(e.cat.id), body = '';
    const rnd = () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0) % 1000) / 1000;
    for (let i = 0; i < 5; i++) body += `<line x1="0" x2="300" y1="${64 + i * 12}" y2="${64 + i * 12}" stroke="#fff" stroke-opacity=".22" stroke-width="1.2"/>`;
    let x = 22, step = 0;
    while (x < 290) {
      step = Math.max(-5, Math.min(5, step + Math.round(rnd() * 4 - 2)));
      const y = 88 - step * 6;
      body += `<ellipse cx="${x}" cy="${y}" rx="5.6" ry="4.2" transform="rotate(-20 ${x} ${y})" fill="#fff" fill-opacity=".7"/><line x1="${x + 5}" x2="${x + 5}" y1="${y}" y2="${y - 26}" stroke="#fff" stroke-opacity=".55" stroke-width="1.3"/>`;
      x += 18 + rnd() * 22;
    }
    return `<svg class="roll" viewBox="0 0 300 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${body}</svg>`;
  }
  function onlineCard(e, ts) {
    const own = owned(e), wait = busy.has(e.id);
    const who = esc(e.composer) + (e.cat.years ? ` <span class="yrs">(${esc(e.cat.years)})</span>` : '');
    return `<article class="card song online" data-cat="${esc(e.id)}" tabindex="0" style="--h:${hueOf(e)}" aria-label="${esc(e.title)}">
      <div class="cover">${staffCover(e)}
        <span class="cover-name">${esc(surname(e.composer) || e.title)}</span>
        <div class="cover-badges"><span class="chip" title="Catalogue gratuit en ligne">🌐 ${esc(e.source.replace(' Project', ''))}</span>${own ? '<span class="chip okc">✓ ajouté</span>' : ''}</div>
        ${favBtn(e)}<div class="card-tools"><button class="btn ghost small" data-act="listen" title="Écouter le début">${preview && preview.id === e.id ? '⏹' : '🔊'}</button>${own ? '' : '<button class="btn ghost small" data-act="add" title="Ajouter à mes morceaux sans jouer">＋</button>'}</div>
        <button class="play-fab${wait ? ' wait' : ''}" data-act="get" title="${own ? 'Jouer' : 'Télécharger et jouer'}">${wait ? '…' : own ? '▶' : '⬇'}</button>
      </div>
      <div class="s-body">
        <div class="song-title">${highlight(e.title, ts)}</div>
        <div class="s-artist">${highlight(e.composer, ts)}${e.cat.years ? ` <span class="yrs">(${esc(e.cat.years)})</span>` : ''}</div>
        <div class="s-meta"><span title="Niveau estimé d’après le fichier">${levelBadge(e.level)}</span><span class="dur">⏱ ${fmtTime(e.dur)}</span></div>
        <div class="s-foot"><div class="tags">${tagsOf(e).map((t) => `<span class="tag">${highlight(t, ts)}</span>`).join('')}</div><span class="src" title="${esc(e.license)}"><a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(shortLicense(e.license))}</a></span></div>
      </div>
    </article>`;
  }
  function onlineRow(e, ts) {
    const own = owned(e), wait = busy.has(e.id);
    return `<article class="card song row-song online" data-cat="${esc(e.id)}" tabindex="0" style="--h:${hueOf(e)}">
      <div class="c-fav">${favBtn(e)}</div><div class="thumb">${staffCover(e)}</div>
      <div class="c-title"><div class="song-title">${highlight(e.title, ts)}</div><div class="sub">${highlight(e.composer, ts)}${levelBadge(e.level)}</div><div class="tags">${tagsOf(e).map((t) => `<span class="tag">${highlight(t, ts)}</span>`).join('')}${own ? '<span class="tag okc">✓ ajouté</span>' : ''}</div></div>
      <div class="c-artist">${highlight(e.composer, ts)}</div>
      <div class="c-level"><span title="Niveau estimé">${levelBadge(e.level)}</span></div>
      <div class="c-dur">${fmtTime(e.dur)}</div>
      <div class="c-best"><a class="src" href="${esc(e.url)}" target="_blank" rel="noopener" title="${esc(e.license)}">${esc(shortLicense(e.license))}</a></div>
      <div class="c-act"><button class="btn ghost small" data-act="listen" title="Écouter le début">${preview && preview.id === e.id ? '⏹' : '🔊'}</button><button class="btn primary small" data-act="get" ${wait ? 'disabled' : ''}>${wait ? '…' : own ? '▶ Jouer' : '⬇ Jouer'}</button></div>
    </article>`;
  }
  // Section « En ligne » : résultats de la recherche, ou tout le catalogue en mode « En ligne ».
  function renderOnline(view, ts) {
    const sec = $('#secOnline'), box = $('#libOnline');
    const onlineMode = state.src === 'online';
    box.className = 'songs v-' + view;
    const searching = ts.length > 0 && !state.src;
    const meta = cat.updated ? `<span class="muted small">Mutopia Project · mis à jour le ${new Date(cat.updated).toLocaleDateString('fr-FR')}</span>` : '';
    $('#onlineMeta').innerHTML = meta;
    if (!onlineMode && !searching) {
      // invitation à explorer le catalogue
      sec.hidden = !!state.src || activeCount() > 0;
      $('#cntOnline').textContent = '';
      box.className = '';
      box.innerHTML = `<div class="online-promo"><div><b>Des centaines de morceaux classiques gratuits</b><p class="muted small">Bach, Mozart, Beethoven, Chopin, Schumann, Satie, Joplin… Cherche un titre ou un compositeur : l’appli le télécharge pour toi en un clic.</p></div><button class="btn primary" id="libExplore">🌐 Explorer le catalogue</button></div>`;
      $('#libExplore').onclick = () => {
        state.src = 'online';
        state.tag = state.kind = '';
        render();
      };
      return 0;
    }
    sec.hidden = false;
    if (!cat.items) {
      $('#cntOnline').textContent = '';
      box.className = '';
      box.innerHTML = cat.error ? `<p class="muted">${esc(cat.error)}</p>` : '<p class="muted">⏳ Chargement du catalogue en ligne…</p>';
      return 0;
    }
    const found = sortSongs(cat.items.filter((e) => matches(e)));
    $('#cntOnline').textContent = found.length;
    if (!found.length) {
      sec.hidden = !onlineMode;
      box.className = '';
      box.innerHTML = '<p class="muted">Aucun morceau du catalogue ne correspond.</p>';
      return 0;
    }
    const limit = onlineMode ? state.limit || 48 : 8;
    const item = view === 'list' ? onlineRow : onlineCard;
    let more = '';
    if (found.length > limit) {
      more = onlineMode
        ? `<button class="btn more-btn" id="onlineMore">Afficher plus (${found.length - limit} autres)</button>`
        : `<button class="btn more-btn" id="onlineAll">Voir les ${found.length} résultats en ligne →</button>`;
    }
    box.innerHTML = (view === 'list' ? listHead(true) : '') + found.slice(0, limit).map((e) => item(e, ts)).join('') + more;
    const m = $('#onlineMore');
    if (m) m.onclick = () => ((state.limit = limit + 96), render());
    const a = $('#onlineAll');
    if (a) a.onclick = () => ((state.src = 'online'), (state.tag = state.kind = ''), render());
    bindOnline(box);
    return found.length;
  }
  function bindOnline(root) {
    root.querySelectorAll('.card.song[data-cat]').forEach((el) => {
      const e = cat.items.find((x) => x.id === el.dataset.cat);
      el.onclick = (ev) => {
        if (ev.target.closest('a')) return;
        const b = ev.target.closest('[data-act]');
        const act = b ? b.dataset.act : 'get';
        if (act === 'listen') listen(e);
        else if (act === 'fav') toggleFav(e);
        else addOnline(e, act === 'get');
      };
      el.onkeydown = (ev) => {
        if ((ev.key === 'Enter' || ev.key === ' ') && ev.target === el) {
          ev.preventDefault();
          el.click();
        } else if (ev.key === 'f' && ev.target === el) toggleFav(e);
      };
    });
  }
  async function fetchItem(e) {
    const r = await fetch('catalog/' + e.cat.file);
    if (!r.ok) throw new Error('téléchargement impossible (HTTP ' + r.status + ')');
    return r.arrayBuffer();
  }
  async function addOnline(e, play) {
    const own = owned(e);
    if (own) return play && PA.app.playSong(own.id);
    if (busy.has(e.id)) return;
    busy.add(e.id);
    render();
    try {
      const it = e.cat;
      const entry = await PA.app.addSong({
        data: await fetchItem(e), kind: 'midi', name: it.file, title: it.title, composer: it.composer, level: it.level,
        tags: ['Catalogue'].concat(tagsOf(e)), source: it.source, license: it.license, url: it.page, catalogId: it.id,
      });
      if (PA.favorites.has(e.id)) {
        PA.favorites.set(e.id, false);
        PA.favorites.set(entry.id, true);
      }
      PA.app.toast(play ? 'Téléchargé : ' + entry.title : 'Ajouté à « Mes morceaux » : ' + entry.title);
      if (play) {
        stopPreview();
        PA.app.playSong(entry.id);
      }
    } catch (err) {
      PA.app.toast('Impossible de récupérer ce morceau : ' + err.message, 4000);
    } finally {
      busy.delete(e.id);
      if (document.body.dataset.view === 'library') render();
    }
  }
  // Écoute des premières secondes, sans rien ajouter.
  let preview = null;
  function stopPreview() {
    if (!preview) return;
    preview.timers.forEach(clearTimeout);
    preview.notes.forEach((m) => PA.sound.demoOff(m));
    preview = null;
  }
  async function listen(e) {
    const same = preview && preview.id === e.id;
    stopPreview();
    if (same) return render();
    PA.audio.ensure();
    try {
      const parsed = PA.parseMidi(await fetchItem(e));
      const hands = PA.guessHands(parsed);
      const notes = [];
      parsed.tracks.forEach((t) => !t.drums && (hands[t.id] || 'N') !== 'N' && notes.push(...t.notes));
      notes.sort((a, b) => a.time - b.time);
      const t0 = notes.length ? notes[0].time : 0, LEN = 20;
      const p = (preview = { id: e.id, timers: [], notes: new Set() });
      notes.filter((n) => n.time - t0 < LEN).forEach((n) => {
        p.timers.push(setTimeout(() => (PA.sound.demoOn(n.midi, n.vel), p.notes.add(n.midi)), (n.time - t0) * 1000));
        p.timers.push(setTimeout(() => (PA.sound.demoOff(n.midi), p.notes.delete(n.midi)), (n.time - t0 + Math.min(n.dur, LEN - (n.time - t0))) * 1000));
      });
      p.timers.push(setTimeout(() => preview === p && (stopPreview(), render()), LEN * 1000 + 300));
    } catch (err) {
      PA.app.toast('Écoute impossible : ' + err.message, 3500);
    }
    render();
  }

  // ---------- Barre de filtres ----------
  function facet(name, values) {
    const counts = new Map();
    pool().filter((e) => matches(e, name)).forEach((e) => values(e).forEach((v) => counts.set(v, (counts.get(v) || 0) + 1)));
    return counts;
  }
  function chips(name, options, allLabel = 'Tous') {
    const cur = state[name];
    return `<button class="pill${!cur ? ' on' : ''}" data-f="${name}" data-v=""${name === 'tag' ? ' data-tag=""' : ''}>${allLabel}</button>` +
      options.map(([v, label, n]) => `<button class="pill${cur === v ? ' on' : ''}${!n && cur !== v ? ' empty' : ''}" data-f="${name}" data-v="${esc(v)}"${name === 'tag' ? ` data-tag="${esc(v)}"` : ''}>${label}<span class="n">${n || 0}</span></button>`).join('');
  }
  const onlineFavs = () => (cat.items || []).filter((e) => !owned(e) && PA.favorites.has(e.id));
  const pool = () => (state.src === 'online' ? cat.items || [] : state.src === 'fav' ? PA.app.songs.concat(onlineFavs()) : PA.app.songs);
  function renderFilters() {
    const songs = pool();
    // on oublie un filtre devenu sans objet (dossier supprimé…)
    if (state.tag && !songs.some((e) => tagsOf(e).includes(state.tag))) state.tag = '';
    if (state.composer && !songs.some((e) => composerKey(e.composer) === state.composer)) state.composer = '';

    const src = new Map();
    PA.app.songs.filter((e) => matches(e, 'src')).forEach((e) => src.set(e.builtin ? 'builtin' : 'mine', (src.get(e.builtin ? 'builtin' : 'mine') || 0) + 1));
    if (cat.items) src.set('online', cat.items.filter((e) => matches(e, 'src')).length);
    src.set('fav', PA.app.songs.concat(onlineFavs()).filter((e) => isFav(e) && matches(e, 'src')).length);
    const lv = facet('level', (e) => (e.level ? [e.level] : []));
    const tg = facet('tag', tagsOf);
    const kd = facet('kind', (e) => [isScore(e) ? 'score' : 'midi']);
    const cp = facet('composer', (e) => (composerKey(e.composer) ? [composerKey(e.composer)] : []));

    const levels = LEVELS.filter((l) => songs.some((e) => e.level === l)).concat([...new Set(songs.map((e) => e.level).filter((l) => l && levelRank(l) > 3))]);
    const tags = [...new Set(songs.flatMap(tagsOf))].sort((a, b) => a.localeCompare(b, 'fr'));
    // nom affiché d'un compositeur : la forme la plus complète
    const names = new Map();
    songs.forEach((e) => {
      const k = composerKey(e.composer), c = cleanComposer(e.composer);
      if (k && (!names.has(k) || c.length > names.get(k).length)) names.set(k, c);
    });
    const comps = [...names].sort((a, b) => surname(a[1]).localeCompare(surname(b[1]), 'fr'));

    const group = (label, html) => `<div class="fgroup"><span class="flabel">${label}</span><div class="fopts">${html}</div></div>`;
    let html = group('Morceaux', chips('src', [['fav', '⭐ Favoris', src.get('fav')], ['mine', 'Mes morceaux', src.get('mine')], ['builtin', 'Inclus', src.get('builtin')], ['online', '🌐 En ligne', cat.items ? src.get('online') : '…']]));
    if (levels.length) html += group('Niveau', chips('level', levels.map((l) => [l, levelBadge(l), lv.get(l)])));
    html += group('Compositeur', `<select id="libComposer" class="fsel${state.composer ? ' on' : ''}"><option value="">Tous (${comps.length})</option>${comps.map(([k, n]) => `<option value="${esc(k)}"${state.composer === k ? ' selected' : ''}>${esc(n)} (${cp.get(k) || 0})</option>`).join('')}</select>`);
    if (tags.length) html += group(state.src === 'online' ? 'Époque / genre' : 'Dossier', chips('tag', tags.map((t) => [t, (state.src === 'online' ? '' : '📁 ') + esc(t), tg.get(t)])));
    if (state.src !== 'online') html += group('Format', chips('kind', [['score', '🎼 Partition', kd.get('score')], ['midi', '🎹 MIDI', kd.get('midi')]]));
    const box = $('#libFilters');
    box.innerHTML = html;
    box.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => {
      const f = b.dataset.f;
      state[f] = state[f] === b.dataset.v ? '' : b.dataset.v;
      // les dossiers d'ici ne sont pas les genres du catalogue (et inversement)
      if (f === 'src') (state.tag = ''), (state.kind = ''), (state.limit = 0);
      render();
    }));
    $('#libComposer').onchange = (ev) => {
      state.composer = ev.target.value;
      render();
    };
  }
  const activeCount = () => ['src', 'level', 'composer', 'tag', 'kind'].filter((k) => state[k]).length + (state.q.trim() ? 1 : 0);
  function clearAll() {
    Object.keys(state).forEach((k) => (state[k] = ''));
    state.limit = 0;
    $('#libSearch').value = '';
    render();
  }

  // ---------- Rendu ----------
  function render() {
    if (!PA.app || !PA.app.songs) return;
    state.q = $('#libSearch').value || '';
    const view = S.get('libView');
    const ts = terms();
    renderFilters();
    $('#libSort').value = S.get('libSort');
    document.querySelectorAll('#libViewSel button').forEach((b) => b.classList.toggle('on', b.dataset.v === view));

    const onlineMode = state.src === 'online', favMode = state.src === 'fav';
    // des favoris pris dans le catalogue : il faut le catalogue pour les afficher
    if (onlineMode || ts.length || PA.favorites.all().some((id) => id.startsWith('cat:'))) loadCatalog();
    const all = onlineMode ? [] : sortSongs(PA.app.songs.filter((e) => matches(e)));
    const mine = all.filter((e) => !e.builtin), builtin = all.filter((e) => e.builtin);
    const anyMine = PA.app.songs.some((e) => !e.builtin);
    const filtering = activeCount() > 0;
    const item = view === 'list' ? rowHTML : cardHTML;
    const wrap = (list, extra = '') => (view === 'list' && list.length ? listHead() : '') + list.map((e) => item(e, ts)).join('') + extra;
    const importTile = `<button class="import-tile" id="libImportTile"><span class="plus">＋</span><b>Importer un morceau</b><span class="muted small">Glisse un fichier .mid, .musicxml ou .mxl ici, ou clique.</span></button>`;

    ['#libMine', '#libBuiltin'].forEach((s) => ($(s).className = 'songs v-' + view));
    const secMine = $('#secMine'), secBuiltin = $('#secBuiltin');
    secMine.hidden = onlineMode || favMode || state.src === 'builtin' || (filtering && !mine.length);
    secBuiltin.hidden = onlineMode || favMode || state.src === 'mine' || !builtin.length;
    // ⭐ Favoris : en tête, pour les retrouver tout de suite
    const favs = onlineMode ? [] : sortSongs(PA.app.songs.concat(onlineFavs()).filter((e) => isFav(e) && matches(e)));
    const secFav = $('#secFav'), favBox = $('#libFav');
    favBox.className = 'songs v-' + view;
    secFav.hidden = !(favMode || (!state.src && favs.length));
    $('#cntFav').textContent = favs.length || '';
    favBox.innerHTML = favs.length
      ? (view === 'list' ? listHead() : '') + favs.map((e) => (e.online ? (view === 'list' ? onlineRow : onlineCard) : item)(e, ts)).join('')
      : '<p class="muted">Aucun favori pour l’instant : clique sur l’étoile ☆ d’un morceau pour le retrouver ici.</p>';
    if (cat.items) bindOnline(favBox);
    const nOnline = renderOnline(view, ts);
    $('#libMine').innerHTML = mine.length ? wrap(mine, !filtering && view !== 'list' ? importTile : '') : anyMine ? '' : view === 'list' ? '<p class="muted">Aucun morceau importé pour l’instant. Glisse un fichier <b>.mid</b> ou <b>.musicxml</b> ici ou clique sur « Importer ».</p>' : importTile;
    $('#libBuiltin').innerHTML = wrap(builtin);
    $('#cntMine').textContent = mine.length ? mine.length : '';
    $('#cntBuiltin').textContent = builtin.length;

    const n = favMode ? favs.length : all.length, act = activeCount();
    const plural = (k) => `<b>${k}</b> morceau${k > 1 ? 'x' : ''}`;
    $('#libSummary').innerHTML = act
      ? `<span>${onlineMode ? `${plural(nOnline)} dans le catalogue en ligne` : favMode ? `${plural(n)} en favoris` : `${plural(n)} sur ${PA.app.songs.length}${nOnline ? ` · ${nOnline} en ligne` : ''}`}${state.q.trim() ? ` pour « ${esc(state.q.trim())} »` : ''}</span><button class="btn ghost small" id="libClear">✕ Effacer ${act > 1 ? 'les ' + act + ' filtres' : 'le filtre'}</button>`
      : `<span class="muted">${PA.app.songs.length} morceaux</span>`;
    const none = !n && !nOnline && filtering && !(onlineMode && !cat.items && !cat.error) && !(ts.length && cat.loading);
    $('#libEmpty').hidden = !none;
    if (none) $('#libEmpty').innerHTML = `<div class="big">🎹</div><p>Aucun morceau ne correspond${state.q.trim() ? ` à « ${esc(state.q.trim())} »` : ''}.</p><button class="btn" id="libClear2">Effacer les filtres</button>`;
    [$('#libClear'), $('#libClear2')].forEach((b) => b && (b.onclick = clearAll));
    const tile = $('#libImportTile');
    if (tile) tile.onclick = () => $('#libFile').click();

    document.querySelectorAll('#view-library .card.song[data-id]').forEach((el) => {
      const id = el.dataset.id;
      el.onclick = (ev) => {
        if (ev.target.closest('a')) return;
        const b = ev.target.closest('[data-act]');
        const act = b ? b.dataset.act : 'play';
        if (b && b.disabled) return;
        if (act === 'play') {
          if (!PA.app.songs.find((s) => s.id === id).error) PA.app.playSong(id);
        } else if (act === 'tracks') PA.app.editTracks(id);
        else if (act === 'del') PA.app.deleteSong(id);
        else if (act === 'fav') toggleFav(PA.app.songs.find((s) => s.id === id));
      };
      el.onkeydown = (ev) => {
        if ((ev.key === 'Enter' || ev.key === ' ') && ev.target === el) {
          ev.preventDefault();
          el.click();
        } else if (ev.key === 'f' && ev.target === el) toggleFav(PA.app.songs.find((s) => s.id === id));
      };
    });
    document.querySelectorAll('#view-library [data-sort]').forEach((b) => (b.onclick = () => {
      S.set('libSort', b.dataset.sort);
      render();
    }));
  }

  function init() {
    $('#libSort').innerHTML = SORTS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
    $('#libSort').onchange = (e) => {
      S.set('libSort', e.target.value);
      render();
    };
    $('#libViewSel').innerHTML = VIEWS.map(([v, l, ico]) => `<button data-v="${v}" title="${l}" aria-label="${l}">${ico}<span>${l.split(' ')[0]}</span></button>`).join('');
    $('#libViewSel').querySelectorAll('button').forEach((b) => (b.onclick = () => {
      S.set('libView', b.dataset.v);
      render();
    }));
    const search = $('#libSearch');
    search.oninput = render;
    search.onkeydown = (e) => {
      if (e.key === 'Escape') {
        search.value = '';
        render();
      }
    };
    // « / » pour aller directement à la recherche
    window.addEventListener('keydown', (e) => {
      if (e.key !== '/' || document.body.dataset.view !== 'library' || /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName)) return;
      e.preventDefault();
      search.focus();
      search.select();
    });
    // la couleur des mains change l'illustration
    S.onChange((k) => (k === 'rhColor' || k === 'lhColor') && covers.clear());
  }

  PA.libView = { init, render, state, clear: clearAll, stopPreview, loadCatalog, toggleFav };
})();
