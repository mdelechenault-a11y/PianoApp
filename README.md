# 🎹 Pianissimo

Application web pour apprendre le piano avec un clavier MIDI. Elle est pensée pour un **Korg B2** en USB, sous **Windows avec Chrome ou Edge**, et fonctionne aussi sur **tablette Android** avec Chrome.

## Lancer l'application

- **En ligne** (recommandé) : https://mdelechenault-a11y.github.io/PianoApp/ une fois GitHub Pages activé (Settings → Pages → *Deploy from a branch* → `main` / `/ (root)`).
  - L'appli s'**installe** comme une vraie application : bouton « ⤓ Installer » en haut, ou menu ⋮ de Chrome → « Installer l'application ».
  - Elle marche ensuite **hors connexion**.
- **En local** : ouvre `index.html` dans Chrome ou Edge. Selon le navigateur, le MIDI peut être refusé en local : utilise alors la version en ligne.

À la première ouverture, Chrome demande l'autorisation d'accéder aux **appareils MIDI** : accepte.

## Brancher le Korg B2

1. Relie le Korg au PC avec un câble USB (type B côté piano), puis allume-le.
   - Sur tablette, utilise un câble ou un adaptateur **USB-C (OTG) → USB-B**.
2. Windows le reconnaît en général sans pilote. Sinon, installe le pilote « KORG USB-MIDI Driver » depuis le site de Korg.
3. Le badge en haut à droite affiche « 🎹 KORG … » : c'est prêt.

Sans piano, on peut jouer avec le clavier de l'ordinateur (disposition AZERTY) :
- **Q S D F G H J K L M** pour les touches blanches ;
- **Z E T Y U O P** pour les noires ;
- **W / X** pour changer d'octave ;
- **Maj gauche** pour la pédale.

On peut aussi toucher ou cliquer le clavier à l'écran ; plusieurs doigts sont reconnus sur tablette.

## Fonctions

### 📚 Morceaux
- Import de fichiers **MIDI** (.mid) et de partitions **MusicXML** (.musicxml, .xml, .mxl compressé), par bouton ou glisser-déposer.
- Choix des pistes : main droite, main gauche, les deux (partage au Do central), accompagnement joué par l'appli, batterie, ou ignorée.
- **Bibliothèque en cartes, grille compacte ou liste**. Chaque carte montre un aperçu des premières notes du morceau.
  - Recherche instantanée sur le titre, le compositeur ou l'artiste, et le dossier, sans tenir compte des accents. Touche « / » pour y aller directement.
  - Filtres : provenance, niveau, compositeur, dossier, format (partition ou MIDI), avec le nombre de morceaux pour chaque choix.
  - Tri : niveau, titre, compositeur, durée, joués récemment, meilleur score, ajoutés récemment.
- **Catalogue gratuit en ligne** : plusieurs centaines de morceaux pour piano seul (The Mutopia Project : domaine public ou Creative Commons).
  - Ils apparaissent dans la recherche, à la suite de tes morceaux, ou via le filtre « 🌐 En ligne ».
  - Pour chacun : 🔊 écouter le début, ⬇ télécharger et jouer, ou ＋ ajouter à « Mes morceaux » (dossier « Catalogue »).
  - Le niveau est estimé à partir du fichier.
- **Doigtés et mains** :
  - les doigtés écrits sur une partition MusicXML sont gardés ; les autres sont calculés par l'appli. Les fichiers MIDI n'en contiennent jamais ;
  - les numéros de doigts (1 = pouce … 5 = auriculaire) s'affichent sur les notes qui tombent et sur la partition : en or quand ils viennent de la partition, en blanc quand ils sont calculés ;
  - le bouton « ✋ Mains » affiche deux **vraies mains en 3D** (modèle articulé à 25 articulations, éclairé, avec ombres), vues comme assis au piano. Chaque doigt est placé sur sa touche par cinématique inverse. Sur un appareil trop lent ou sans WebGL, l'appli repasse automatiquement au dessin 2D (réglable : Réglages → Rendu des mains) ;
  - les mains ont la taille réelle des touches : les doigts qui jouent sont enfoncés sur leur touche (halo de couleur), ceux qui vont jouer se placent déjà au-dessus de la leur, les autres restent au naturel ;
  - les mains suivent le morceau : la paume tourne vers l'épaule quand la main s'éloigne, le pouce passe sous la main dans les gammes, et quand les mains se croisent, celle qui croise passe par-dessus l'autre. La teinte de peau se règle dans les Réglages ;
  - le calcul (`js/fingering.js`) cherche le doigté le plus confortable sur tout le passage, inspiré du modèle de Parncutt : écarts entre doigts, passage du pouce, touches noires, déplacements de la main.
- **Favoris** :
  - une étoile ☆ sur chaque morceau, dans les cartes, la liste ou l'écran de jeu (touche « f » sur une carte sélectionnée) ;
  - les favoris s'affichent en tête de la bibliothèque, et le filtre « ⭐ Favoris » ne montre qu'eux ;
  - un morceau du catalogue en ligne mis en favori le reste une fois téléchargé ;
  - les favoris sont inclus dans la sauvegarde.
- **Dossiers** (étiquettes) et **niveaux** pour classer ses morceaux.
- **24 morceaux inclus**, classés du plus facile au plus difficile :
  - 6 airs et pièces simples (Au clair de la lune, Ode à la joie, Menuet en Sol…) ;
  - 15 pièces classiques du **Mutopia Project** : Schumann, Bach, Burgmüller, Chopin (Préludes n° 4 et 7), Satie (Gymnopédie n° 1), Beethoven (Lettre à Élise, Sonate « Clair de lune »), Mozart (Rondo alla turca), Debussy (Première Arabesque, Clair de lune) ;
  - 3 partitions MusicXML (vraie partition affichée) : les Nocturnes op. 9 n° 1 et 2 de Chopin, et l'*Air* de Bach transcrit par Siloti.
- Les **reprises** des partitions MusicXML (barres de reprise, 1re et 2de fois) sont jouées dans l'ordre.

### 🎼 Jouer
- Notes qui tombent sur un clavier, une couleur par main, nom des notes.
- **Partition défilante** synchronisée.
  - Pour les fichiers MusicXML, c'est une **vraie partition gravée**, avec rythmes, liaisons, **doigtés** et **nuances**.
  - On peut cliquer dessus pour se déplacer.
- Modes **Écouter / Main droite / Main gauche / Deux mains / Accords**.
  - L'appli joue ce que tu ne travailles pas.
  - En mode Accords, tu joues la grille d'accords pendant que l'appli joue la mélodie.
- **Attendre mes notes**, **vitesse** de 10 % à 150 %, **boucle** (frise, mesures, boutons A/B).
- **Repères nommés** (couplet, refrain…) : aller au repère, ou boucler le passage.
- **Entraîneur** automatique.
  - Il découpe le morceau en passages de 4 mesures (ou suit tes repères).
  - Pour chaque passage : main droite, puis main gauche, puis les deux mains, de 60 % à 100 % de la vitesse.
  - Il ralentit tout seul si ça coince.
- **Retour sur le rythme** : en avance, en retard, ou pile à l'heure, avec l'écart moyen en fin de morceau.
- **Retour sur les nuances** : jouer plus fort ou plus doucement.
- **Version simplifiée** : mélodie seule, ou mélodie + basse.
- **Grille d'accords** du morceau, détectée automatiquement.
- **Enregistrement** de ta prise.
  - Réécoute seule, ou superposée à l'original.
  - Export en fichier MIDI, ou ajout à la bibliothèque.
- Accords en temps réel, métronome, zoom, score et meilleur score.
- Se déplacer dans le morceau : molette sur la chute de notes (vers le haut = plus loin) ou sur la partition, glisser au doigt ; Ctrl + molette ou pincement pour dézoomer et voir une plus grande partie du morceau ; un simple clic (ou tap) dans les notes met en pause ou relance la lecture.
- **Jeu libre** : joue ce que tu veux, l'appli montre les notes et reconnaît les accords.

### 🎓 Apprendre (sans fichier MIDI)
13 chapitres, une cinquantaine de leçons, avec des étoiles de progression :
1. **Découvrir le clavier**.
2. **Lire les notes en clé de sol**.
3. **Lire les notes en clé de fa**.
4. **Lire sur les deux portées**.
5. **Gammes**.
6. **Accords** et reconnaissance à l'oreille.
7. **Harmonie** : les accords d'une tonalité, les arpèges.
8. **Pop et variété** : les grandes grilles.
9. **Lire le rythme** : noires, blanches, rondes, silences, croches, noire pointée. Tu tapes le rythme après un décompte, et l'appli te dit si tu es en avance ou en retard.
10. **Défis chronométrés** : 60 secondes pour lire un maximum de notes ou d'accords, avec un record à battre.
11. **Oreille musicale** : intervalles (avec des chansons repères), dictée de mélodies, reconnaissance de grilles.
12. **Pop avancé** : sus2, sus4, add9 en situation ; accords « slash » (C/E, G/B, F/G) et basse qui descend.
13. **Accompagner et improviser**.
    - Générateur d'accompagnement pop avec batterie : 7 rythmes, dont ballade, croches pop, arpèges, piano rock façon années 70 et valse.
    - Improvisation guidée : l'appli joue la grille et surligne les notes de la gamme pentatonique ou blues.

### 📈 Progrès
- **Objectif du jour** (temps de pratique), visible en haut de l'écran.
- **Série de jours** d'affilée, temps de pratique sur 14 jours, temps total, étoiles.
- Historique des scores par morceau, et suggestions « au programme aujourd'hui ».

### ⚙️ Réglages
- Entrée MIDI (le piano) et sortie MIDI (pour faire jouer le Korg).
- **Où sortent les sons de l'appli** : ordinateur, piano, les deux, ou muet.
- **Sortie audio** du PC : casque, haut-parleurs…
- Son de piano : synthèse, ou piano échantillonné. Le piano échantillonné est gardé pour le **hors connexion**.
- Réverbération.
- **Compensation de latence** avec un **calibrage** : tu tapes en rythme sur des bips.
- Écran toujours allumé pendant le jeu, plein écran.
- **Sauvegarde / restauration** dans un fichier, pour passer du PC à la tablette. Les scores sont fusionnés.

## Organisation du code

Pur HTML, CSS et JavaScript, sans compilation. Seule dépendance : [OpenSheetMusicDisplay](https://opensheetmusicdisplay.org/) (licence BSD-3), copiée dans `vendor/osmd/`. Elle est chargée seulement pour afficher une partition MusicXML.

| Fichier | Rôle |
|---|---|
| `js/theory.js` | Noms des notes, gammes, accords, détection d'accords, degrés |
| `js/midi-file.js` | Lecture et écriture de fichiers MIDI, mains, versions simplifiées |
| `js/musicxml.js` | Lecture des partitions MusicXML et .mxl (doigtés, nuances, liaisons) |
| `js/score.js` | Partition gravée (OpenSheetMusicDisplay) synchronisée |
| `js/songs.js` | Morceaux intégrés |
| `js/sound.js` | Son, réverbération, batterie, métronome, routage vers le Korg |
| `js/input.js` | Web MIDI (entrée et sortie), clavier de l'ordinateur |
| `js/system.js` | Installation, hors connexion, écran allumé, plein écran, sauvegarde, calibrage |
| `js/stats.js` | Temps de pratique, série, objectif du jour, écran Progrès |
| `js/render.js` | Dessin du clavier et de la portée |
| `js/player.js` | Moteur de lecture : attente, boucle, rythme, nuances, score |
| `js/chords.js` | Grille d'accords d'un morceau, générateur d'accompagnement et de batterie |
| `js/coach.js` | Entraîneur automatique et enregistrement des prises |
| `js/play-view.js` | Écran « Jouer » |
| `js/lessons.js`, `js/lessons-extra.js` | Contenu du parcours d'apprentissage |
| `js/learn-view.js` | Moteur des exercices (notes, accords, choix, rythme, chrono) |
| `js/app.js` | Navigation, import, réglages |
| `js/fingering.js` | Doigtés automatiques |
| `js/hands.js` | Pose des mains (où va chaque doigt, croisements) et dessin 2D de secours |
| `js/hands3d.js` | Mains 3D et main dessinée : modèle, poses anatomiques, rendu three.js ou 2D |
| `js/leds.js` | Ruban de LED au-dessus des touches : Bluetooth ou USB MIDI, étalonnage, aperçu |
| `vendor/three/` | three.js (licence MIT), avec le chargeur glTF |
| `vendor/hands/` | Modèles de mains articulées WebXR Input Profiles (licence MIT) |
| `js/library-view.js` | Bibliothèque : cartes / grille / liste, recherche, filtres, tri, catalogue en ligne |
| `tools/build-catalog.py` | Construit le catalogue en ligne (`catalog/`) |
| `tools/build-piano.py` | Prépare les échantillons du piano (`audio/piano/`) |
| `sw.js`, `manifest.webmanifest` | Application installable et hors connexion |

Quand tu modifies un fichier, change `VERSION` dans `sw.js` pour que les appareils récupèrent la nouvelle version.

## Catalogue en ligne : comment il marche

Mutopia n'autorise pas une page web externe à télécharger ses fichiers : le navigateur bloque ces requêtes (pas d'en-têtes CORS). L'appli utilise donc une copie, rangée à côté d'elle dans `catalog/` :
- `catalog/catalog.json` : titre, compositeur, époque, licence, lien d'origine, durée, niveau estimé ;
- `catalog/mutopia/*.mid` : les fichiers.

`tools/build-catalog.py` construit ce catalogue. Le workflow GitHub `.github/workflows/catalog.yml` le relance chaque lundi et à la demande (onglet *Actions* → *Catalogue en ligne* → *Run workflow*). Il n'enregistre et ne republie le site que si quelque chose a changé.

Les fichiers du catalogue gardent leur licence d'origine (domaine public, CC BY, CC BY-SA), indiquée sur chaque carte avec un lien vers la page Mutopia du morceau.

## Son du piano

Le son par défaut est un vrai piano à queue enregistré : le **Salamander Grand Piano V3** (Yamaha C5) d'Alexander Holm, licence CC BY 3.0. Ce sont les fichiers découpés du projet [Tone Piano](https://github.com/tambien/Piano).

Les fichiers sont dans `audio/piano/` (environ 10 Mo), préparés par `tools/build-piano.py` :
- 3 nuances enregistrées sur 16, une note sur trois (les autres sont obtenues par transposition) ;
- les bruits d'étouffoirs et de pédale.

Ils se téléchargent en arrière-plan dès l'ouverture de l'appli, puis restent en cache pour marcher hors ligne. En attendant, un piano de synthèse prend le relais.

Comment le son est rendu :
- les deux nuances les plus proches de la force de frappe sont mélangées ;
- sous la nuance la plus douce, le son est assourdi, comme un marteau qui frappe moins fort ;
- les étouffoirs arrêtent plus lentement les cordes graves, et les cordes les plus aiguës n'en ont pas ;
- le bruit des étouffoirs qui retombent (touche relâchée) est coupé par défaut, car il donnait un bruit sourd devant chaque note en jeu lié ; on peut le remettre, discret, dans les réglages ;
- sur tablette, le son passe en mono pour économiser la mémoire ;
- la réverbération de salle est générée par l'appli.

## Morceaux inclus : sources et licences

Les fichiers sont dans `library/`, avec leurs métadonnées dans `library/library.json` (titre, niveau, source, licence, adresse d'origine). Après un ajout, lance `python3 tools/build-library.py` pour regénérer `js/library.js`.

- **Mutopia Project** (https://www.mutopiaproject.org) : fichiers MIDI du domaine public, sauf trois sous licence **Creative Commons BY-SA 2.5** :
  - Schumann, *Mélodie* et *Le gai laboureur* : saisie de Philippe Hézaine ;
  - Beethoven, Sonate « Clair de lune » : saisie de Stewart Holmes.
- **MuseScore** (partitions de la communauté) : les deux Nocturnes de Chopin et l'*Air* de Bach-Siloti. Les œuvres sont du domaine public ; les fichiers ne précisent pas de licence.

## Ruban de LED

Un ruban de LED posé derrière les touches peut s'allumer au-dessus de chaque note à jouer, en suivant la chute de notes (couleur de la main, un peu à l'avance, vert ou rouge selon ce qu'on joue). Il est piloté par une carte ESP32-S3, en Bluetooth (tablette ou PC) ou par câble USB. Matériel, câblage, programme de la carte et protocole : [`tools/led-strip/`](tools/led-strip/README.md). Réglages : *Réglages → Ruban de LED*.

## Mains en 3D

Les mains 3D utilisent les modèles de mains articulées du projet [WebXR Input Profiles](https://github.com/immersive-web/webxr-input-profiles) (paquet `@webxr-input-profiles/assets`, licence MIT, © Amazon), affichés avec [three.js](https://threejs.org) (licence MIT). Les deux fichiers sont dans `vendor/` ; `three-hands.min.js` est three.js avec son chargeur glTF et l'environnement d'éclairage, regroupés en un seul fichier avec esbuild.

Comment elles sont posées :
- la pose de chaque main (où va chaque doigt, quelle main passe dessus quand elles se croisent) est calculée par `js/hands.js` ;
- `js/hands3d.js` place la main au-dessus des touches et plie chaque doigt avec les seuls mouvements d'une vraie main :
  - jointure : flexion et un peu d'écartement, dans des limites par doigt ;
  - deux autres articulations : simples charnières, la dernière liée à celle du milieu ;
  - pouce : pivote à sa base dans un cône limité, puis plie à deux charnières ;
  - aucune torsion ; les doigts libres ne se croisent pas ;
  - la main cherche elle-même sa place (décalage, rotation, inclinaison) : les doigts qui jouent atteignent leurs touches dans une pose confortable (doigts arrondis, pouce légèrement plié, jamais tendu à plat), sans à-coups d'une image à l'autre ;
- le modèle d'origine est assez grossier : il est lissé au chargement (subdivision de Loop), avec des ongles, un avant-bras, des plis de peau et une manche de la couleur de la main ;
- la caméra regarde le clavier presque de dessus, comme le pianiste qui regarde ses mains, tout en restant alignée sur le clavier dessiné.

Rendus proposés dans les réglages :
- **3D réaliste** : rendu three.js (WebGL) ;
- **Main dessinée** : contour propre, semi-transparent, tracé sur le même squelette anatomique (pas besoin de WebGL) ;
- **Dessin simple** : l'ancien dessin 2D, sans chargement.

Les mains 3D se chargent à la première utilisation (environ 900 Ko, ensuite en cache hors ligne). En attendant, c'est le dessin simple qui s'affiche ; si l'appareil n'a pas WebGL ou est trop lent pour la 3D, c'est la main dessinée.
