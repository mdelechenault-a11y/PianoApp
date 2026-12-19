#!/usr/bin/env python3
"""Prépare les échantillons du piano acoustique (audio/piano/).

Source : Salamander Grand Piano V3 (Yamaha C5) d'Alexander Holm, licence CC BY 3.0,
dans la version découpée du projet Tone Piano (github.com/tambien/Piano).
On garde 3 nuances sur 16 (les nuances douces sont obtenues en filtrant la plus faible), une note sur trois (le reste est obtenu en transposant),
les bruits d'étouffoirs et de pédale ; chaque note est raccourcie à 8 s avec un
fondu, puis réencodée en MP3 pour alléger le téléchargement.
Nécessite ffmpeg.  Usage : python3 tools/build-piano.py
"""
import os, subprocess, sys, tempfile, urllib.request
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'audio', 'piano')
SRC = 'https://raw.githubusercontent.com/tambien/Piano/master/audio/'
LAYERS = [7, 11, 15]
NOTES = list(range(21, 109, 3))
NAMES = ['C', 'Cs', 'D', 'Ds', 'E', 'F', 'Fs', 'G', 'Gs', 'A', 'As', 'B']


def name(m):
    return NAMES[m % 12] + str(m // 12 - 1)


def job(src, dst, maxlen, fade, rate='112k'):
    path = os.path.join(OUT, dst)
    if os.path.exists(path):
        return
    with tempfile.NamedTemporaryFile(suffix='.mp3') as tmp:
        tmp.write(urllib.request.urlopen(SRC + src, timeout=60).read())
        tmp.flush()
        af = f'atrim=0:{maxlen},afade=t=out:st={maxlen - fade}:d={fade}' if maxlen else 'anull'
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', tmp.name, '-af', af, '-ac', '2', '-ar', '44100',
                        '-codec:a', 'libmp3lame', '-b:a', rate, path], check=True)


def main():
    os.makedirs(OUT, exist_ok=True)
    jobs = [(f'{name(m)}v{v}.mp3', f'{m}v{v}.mp3', 8, 2.5) for v in LAYERS for m in NOTES]
    jobs += [(f'rel{k}.mp3', f'rel{k}.mp3', 0, 0, '64k') for k in range(1, 89)]
    jobs += [(f'pedal{p}.mp3', f'pedal{p}.mp3', 3, 1, '64k') for p in ('D1', 'D2', 'U1', 'U2')]
    with ThreadPoolExecutor(6) as ex:
        for r in ex.map(lambda j: job(*j), jobs):
            pass
    total = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT))
    print(f'{len(os.listdir(OUT))} fichiers, {total / 1e6:.1f} Mo', file=sys.stderr)


if __name__ == '__main__':
    main()
