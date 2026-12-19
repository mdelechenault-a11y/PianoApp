#!/usr/bin/env python3
"""Construit le catalogue en ligne de l'appli (catalog/catalog.json + fichiers MIDI).

Source : The Mutopia Project (partitions du domaine public ou sous licence Creative
Commons, redistribution autorisée en citant la source). Le site n'autorise pas une
page web externe à télécharger ses fichiers (pas d'en-têtes CORS) : on en garde donc
une copie à côté de l'appli, mise à jour chaque semaine par GitHub (voir
.github/workflows/catalog.yml).

Usage : python3 tools/build-catalog.py [--max N] [--no-download]
"""
import html, io, json, os, re, sys, time, urllib.request, zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'catalog')
FILES = os.path.join(OUT, 'mutopia')
BASE = 'https://www.mutopiaproject.org/cgibin/'
LIST = BASE + ('make-table.cgi?startat={}&searchingfor=&Composer=&Instrument=Piano&Style=&collection=&id='
               '&solo=1&recent=&timelength=&timeunit=&lilyversion=&preview=')
UA = {'User-Agent': 'PianissimoCatalog/1.0 (piano learning app; weekly sync)'}
MAX_BYTES = 400_000  # on ignore les très gros fichiers


def get(url, tries=3):
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                return r.read()
        except Exception as e:  # noqa
            if i == tries - 1:
                raise
            time.sleep(2 + 3 * i)


def text(s):
    s = re.sub(r'<[^>]+>', '', s)
    return re.sub(r'\s+', ' ', html.unescape(s).replace('\xa0', ' ')).strip()


def parse_page(page):
    out = []
    for block in re.findall(r'<table class="table-bordered result-table">(.*?)</table>', page, re.S):
        cells = re.findall(r'<td[^>]*>(.*?)</td>', block, re.S)
        if len(cells) < 16:
            continue
        c = [text(x) for x in cells]
        links = re.findall(r'href="([^"]+)"', block)
        m = re.search(r'piece-info\.cgi\?id=(\d+)', block)
        mids = [l for l in links if l.endswith('.mid')]
        zips = [l for l in links if l.endswith('-mids.zip')]
        comp = re.match(r'by (.*?)(?: \((\d{3,4})?\D+(\d{3,4})?\))?$', c[1])
        out.append({
            'mid': int(m.group(1)) if m else None,
            'title': c[0],
            'composer': comp.group(1) if comp else c[1].replace('by ', ''),
            'years': (comp.group(2) or '') + ('–' + comp.group(3) if comp and comp.group(3) else '') if comp else '',
            'opus': c[2],
            'instrument': c[4].replace('for ', ''),
            'date': c[5],
            'style': c[6],
            'arranger': c[7],
            'edition': c[8],
            'license': c[9],
            'added': c[11],
            'midUrl': mids[0] if mids else None,
            'zipUrl': zips[0] if zips else None,
            'page': BASE + 'piece-info.cgi?id=' + m.group(1) if m else None,
        })
    return out


# ---------- analyse MIDI minimale (durée, notes, difficulté) ----------
def vlq(d, i):
    v = 0
    while True:
        b = d[i]; i += 1
        v = (v << 7) | (b & 0x7f)
        if b < 0x80:
            return v, i


def read_notes(data):
    if data[:4] != b'MThd':
        raise ValueError('pas un fichier MIDI')
    ntrk, div = int.from_bytes(data[10:12], 'big'), int.from_bytes(data[12:14], 'big')
    if div & 0x8000:
        raise ValueError('division SMPTE')
    pos, tempos, notes = 14, [(0, 500000)], []
    for _ in range(ntrk):
        if data[pos:pos + 4] != b'MTrk':
            break
        ln = int.from_bytes(data[pos + 4:pos + 8], 'big')
        i, end, tick, run = pos + 8, pos + 8 + ln, 0, 0
        on = {}
        while i < end:
            dt, i = vlq(data, i); tick += dt
            st = data[i]
            if st & 0x80:
                i += 1
                if st < 0xf0:
                    run = st
            else:
                st = run
            if st == 0xff:
                t = data[i]; l, i = vlq(data, i + 1)
                if t == 0x51:
                    tempos.append((tick, int.from_bytes(data[i:i + 3], 'big')))
                i += l
            elif st in (0xf0, 0xf7):
                l, i = vlq(data, i); i += l
            else:
                hi = st & 0xf0
                if hi in (0xc0, 0xd0):
                    i += 1
                else:
                    a, b = data[i], data[i + 1]; i += 2
                    ch = st & 0x0f
                    if hi == 0x90 and b > 0 and ch != 9:
                        on.setdefault((ch, a), []).append(tick)
                    elif hi in (0x80, 0x90) and on.get((st & 0x0f, a)):
                        s = on[(st & 0x0f, a)].pop(0)
                        notes.append((s, tick, a))
        pos = end
    tempos.sort()

    def sec(t):
        s, last_t, us = 0.0, 0, 500000
        for tt, u in tempos:
            if tt >= t:
                break
            s += (tt - last_t) * us / div / 1e6
            last_t, us = tt, u
        return s + (t - last_t) * us / div / 1e6
    if not notes:
        raise ValueError('aucune note')
    secs = {t: sec(t) for t in sorted(set(n[0] for n in notes) | set(n[1] for n in notes))}
    return [(secs[a], secs[b], k) for a, b, k in notes]


def features(data):
    notes = sorted(read_notes(data))
    dur = max(n[1] for n in notes)
    onsets = sorted(set(round(n[0], 2) for n in notes))
    play = max(1.0, onsets[-1] - onsets[0])
    # densité locale : attaques dans des fenêtres de 2 s, 90e centile
    import bisect
    dens = sorted(bisect.bisect_left(onsets, t + 2) - bisect.bisect_left(onsets, t) for t in onsets)
    p90 = dens[int(len(dens) * 0.9)] / 2
    rate = len(onsets) / play
    poly = len(notes) / len(onsets)
    # écart entre la note la plus grave et la plus aiguë jouées ensemble (mains écartées / accords)
    by = {}
    for a, b, k in notes:
        by.setdefault(round(a, 2), []).append(k)
    chord = sorted(len(v) for v in by.values())
    big = sum(1 for v in by.values() if len(v) >= 3) / len(by)
    span = max(n[2] for n in notes) - min(n[2] for n in notes)
    return {'dur': dur, 'rate': rate, 'p90': p90, 'poly': poly, 'big': big, 'span': span, 'n': len(notes)}


def analyse(data):
    f = features(data)
    # estimation grossière, calée sur les morceaux inclus : la longueur compte beaucoup
    # (un débutant joue des pièces courtes), puis l'étendue et les traits rapides.
    import math
    score = math.log2(max(f['n'], 2)) + f['span'] / 20 + f['p90'] * 0.25 + f['big'] * 0.8
    level = 'Débutant' if score < 11.3 else 'Débutant +' if score < 13 else 'Intermédiaire' if score < 14.9 else 'Avancé'
    return {'dur': round(f['dur']), 'notes': f['n'], 'level': level, 'diff': round(score, 2)}


def main():
    args = sys.argv[1:]
    maxn = int(args[args.index('--max') + 1]) if '--max' in args else 10 ** 9
    download = '--no-download' not in args
    os.makedirs(FILES, exist_ok=True)
    pieces, start = [], 0
    while len(pieces) < maxn:
        page = get(LIST.format(start)).decode('utf-8', 'replace')
        got = parse_page(page)
        if not got:
            break
        pieces += got
        print(f'liste : {len(pieces)} morceaux', file=sys.stderr)
        if 'startat=%d&' % (start + 10) not in page:
            break
        start += 10
        time.sleep(0.4)
    # piano seul uniquement (pas « Voix et piano », « Piano à 4 mains »…)
    pieces = [p for p in pieces if re.fullmatch(r'piano( solo)?|pianoforte|harpsichord or piano|piano or harpsichord', p['instrument'].strip().lower())]
    print(f'{len(pieces)} morceaux pour piano seul', file=sys.stderr)

    old = {}
    cat_path = os.path.join(OUT, 'catalog.json')
    if os.path.exists(cat_path):
        for e in json.load(open(cat_path, encoding='utf-8')).get('items', []):
            old[e['id']] = e
    items, keep = [], set()
    for k, p in enumerate(pieces[:maxn]):
        files = []
        if p['midUrl']:
            files = [(p['midUrl'], '')]
        elif p['zipUrl']:
            files = [('zip', p['zipUrl'])]
        if not files or not p['mid']:
            continue
        sources = []
        try:
            if files[0][0] == 'zip':
                base = f"mutopia-{p['mid']}"
                prev = [e for e in old.values() if e['id'].startswith(base + '-')]
                if prev and all(e.get('added') == p['added'] and os.path.exists(os.path.join(OUT, e['file'])) for e in prev):
                    sources = None
                else:
                    z = zipfile.ZipFile(io.BytesIO(get(files[0][1])))
                    names = sorted(n for n in z.namelist() if n.lower().endswith('.mid'))
                    sources = [(n, z.read(n)) for n in names]
            else:
                sources = [(os.path.basename(p['midUrl']), None)]
        except Exception as e:  # noqa
            print('  ⚠', p['title'], e, file=sys.stderr)
            continue
        if sources is None:  # zip déjà traité : on garde les anciennes entrées
            for e in old.values():
                if e['id'].startswith(f"mutopia-{p['mid']}-"):
                    items.append(e); keep.add(os.path.basename(e['file']))
            continue
        multi = len(sources) > 1
        for j, (name, data) in enumerate(sources):
            eid = f"mutopia-{p['mid']}" + (f'-{j + 1}' if multi else '')
            fname = eid + '.mid'
            path = os.path.join(FILES, fname)
            if eid in old and os.path.exists(path) and old[eid].get('added') == p['added']:
                items.append(old[eid]); keep.add(fname)
                continue
            if not download:
                continue
            try:
                if data is None:
                    data = get(p['midUrl'])
                    time.sleep(0.3)
                if len(data) > MAX_BYTES:
                    continue
                info = analyse(data)
            except Exception as e:  # noqa
                print('  ⚠', p['title'], name, e, file=sys.stderr)
                continue
            with open(path, 'wb') as f:
                f.write(data)
            keep.add(fname)
            items.append({
                'id': eid,
                'title': p['title'] + (f' ({j + 1}/{len(sources)})' if multi else ''),
                'composer': p['composer'], 'years': p['years'], 'opus': p['opus'], 'style': p['style'],
                'arranger': p['arranger'], 'license': p['license'], 'added': p['added'],
                'source': 'Mutopia Project', 'page': p['page'], 'origin': p['midUrl'] or p['zipUrl'],
                'file': 'mutopia/' + fname, 'size': len(data), **info,
            })
        if k % 25 == 0:
            print(f'fichiers : {k}/{len(pieces)}', file=sys.stderr)
    # nettoyage des fichiers disparus du catalogue
    for f in os.listdir(FILES):
        if f not in keep:
            os.remove(os.path.join(FILES, f))
    items.sort(key=lambda e: (e['composer'].split()[-1].lower(), e['title'].lower()))
    # la date ne change que si le contenu change (pas de mise à jour hebdomadaire pour rien)
    updated = time.strftime('%Y-%m-%d')
    if os.path.exists(cat_path):
        prev = json.load(open(cat_path, encoding='utf-8'))
        if prev.get('items') == items:
            updated = prev.get('updated', updated)
    json.dump({'updated': updated, 'count': len(items),
               'sources': [{'name': 'The Mutopia Project', 'url': 'https://www.mutopiaproject.org/',
                            'note': 'Partitions du domaine public ou sous licence Creative Commons.'}],
               'items': items}, open(cat_path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print(f'catalogue : {len(items)} morceaux, {sum(e["size"] for e in items) // 1024} Ko', file=sys.stderr)


if __name__ == '__main__':
    main()
