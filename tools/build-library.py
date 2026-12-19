#!/usr/bin/env python3
"""Regénère js/library.js à partir du dossier library/ (fichiers + library.json).

Les morceaux sont intégrés en base64 dans un script classique, pour que l'appli
fonctionne aussi en ouvrant index.html directement (file://), sans serveur.
Usage : python3 tools/build-library.py
"""
import base64, json, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
meta = json.load(open(os.path.join(ROOT, 'library', 'library.json'), encoding='utf-8'))
for m in meta:
    with open(os.path.join(ROOT, 'library', m['file']), 'rb') as f:
        m['data'] = base64.b64encode(f.read()).decode('ascii')
    m['kind'] = 'musicxml' if m['file'].endswith(('.mxl', '.musicxml', '.xml')) else 'midi'
out = ('// Fichier généré par tools/build-library.py : ne pas modifier à la main.\n'
       '// Morceaux classiques libres inclus dans l\'appli (sources et licences : library/library.json).\n'
       'window.PA = window.PA || {};\nPA.LIBRARY = ' + json.dumps(meta, ensure_ascii=False, indent=0) + ';\n')
open(os.path.join(ROOT, 'js', 'library.js'), 'w', encoding='utf-8').write(out)
print(len(meta), 'morceaux,', len(out) // 1024, 'Ko')
