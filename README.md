# 🎹 Pianissimo

Application web pour apprendre le piano avec un clavier MIDI (pensée pour un **Korg B2** en USB, sous **Windows + Chrome/Edge**).

## Lancer l'application

- **En local** : ouvre `index.html` dans Chrome ou Edge (double-clic, ou glisser le fichier dans le navigateur). Rien à installer.
- **En ligne** (recommandé pour le MIDI et pour une tablette) : publie ce dossier avec GitHub Pages ; l'appli est alors accessible depuis une adresse `https://…`.

À la première ouverture, Chrome demande l'autorisation d'accéder aux **appareils MIDI** : accepte.

## Brancher le Korg B2

1. Relie le Korg au PC avec un câble USB (type B côté piano), puis allume-le.
2. Windows le reconnaît en général sans pilote. Si ce n'est pas le cas, installe le pilote « KORG USB-MIDI Driver » depuis le site de Korg.
3. Le badge en haut à droite affiche « 🎹 KORG … » : c'est prêt.

Sans piano, on peut jouer avec le clavier de l'ordinateur : **Q S D F G H J K L M** pour les touches blanches, **Z E T Y U O P** pour les noires, **W / X** pour changer d'octave, **Maj gauche** pour la pédale. Un clic sur le clavier à l'écran marche aussi.

## Fonctions

### 📚 Morceaux
- Import de fichiers **MIDI** (.mid) par bouton ou glisser-déposer, conservés dans le navigateur.
- Choix des pistes : main droite, main gauche, les deux (partage au Do central), accompagnement joué par l'appli, ou ignorée.
- 6 morceaux du domaine public inclus : Au clair de la lune, Frère Jacques, Ode à la joie, Menuet en Sol, Lettre à Élise (thème), Prélude en Do de Bach.

### 🎼 Jouer
- Notes qui tombent sur un clavier, avec une couleur par main et le nom des notes.
- **Partition défilante** (clé de sol et clé de fa) synchronisée, avec le nom des notes en option.
- Modes **Écouter / Main droite / Main gauche / Deux mains** : l'appli joue la main que tu ne travailles pas.
- **Attendre mes notes** : le morceau s'arrête tant que la bonne note n'est pas jouée.
- **Vitesse** de 10 % à 150 %.
- **Boucle** : glisse sur la frise du morceau, choisis les mesures, ou utilise les boutons A et B.
- **Accords** affichés en temps réel : ceux du morceau et ceux que tu joues.
- Métronome, zoom, score (précision, série) et meilleur score par morceau.
- **Jeu libre** : joue ce que tu veux, l'appli montre les notes et reconnaît les accords.

### 🎓 Apprendre (sans fichier MIDI)
8 chapitres, une trentaine de leçons, avec des étoiles de progression :
1. **Découvrir le clavier** : les Do, les notes blanches, les dièses et bémols, les tons et demi-tons.
2. **Lire les notes en clé de sol**, avec des niveaux progressifs et des altérations.
3. **Lire les notes en clé de fa**.
4. **Lire sur les deux portées**, et déchiffrer de petites mélodies.
5. **Gammes** : majeures et mineures, avec les doigtés et un explorateur (pentatoniques, blues).
6. **Accords** : majeurs, mineurs, renversements, diminués et augmentés, septièmes, sus et add9, et reconnaissance à l'oreille.
7. **Harmonie** : les 7 accords d'une tonalité (degrés I à vii°) et les arpèges.
8. **Pop et variété** : I–V–vi–IV, vi–IV–I–V, doo-wop, canon de Pachelbel, ii–V–I, basse à la main gauche, blues en 12 mesures.

### ⚙️ Réglages
- Entrée MIDI (le piano) et sortie MIDI (pour faire jouer le Korg).
- **Où sortent les sons de l'appli** : sur l'ordinateur, sur le piano, les deux, ou muet.
- Choix de la **sortie audio** du PC (casque, haut-parleurs…), et option pour faire aussi sonner le PC quand tu joues sur le piano.
- Son de piano : synthèse, ou piano échantillonné (téléchargé à la demande).
- Noms des notes : Do Ré Mi, C D E, ou les deux. Le Do central s'appelle Do3, comme en France.

## Organisation du code

Pur HTML, CSS et JavaScript, sans dépendance ni compilation.

| Fichier | Rôle |
|---|---|
| `js/theory.js` | Noms des notes, gammes, accords, détection d'accords, degrés |
| `js/midi-file.js` | Lecture des fichiers MIDI, tempos, mesures, répartition des mains |
| `js/songs.js` | Morceaux intégrés (notation texte) |
| `js/sound.js` | Son (synthèse ou échantillons), sortie audio, métronome, routage vers le Korg |
| `js/input.js` | Web MIDI (entrée et sortie), clavier de l'ordinateur |
| `js/render.js` | Dessin du clavier et de la portée |
| `js/player.js` | Moteur de lecture : attente, boucle, accompagnement, score |
| `js/play-view.js` | Écran « Jouer » |
| `js/lessons.js` | Contenu du parcours d'apprentissage |
| `js/learn-view.js` | Moteur des exercices |
| `js/app.js` | Navigation, bibliothèque, import, réglages |

## Idées pour la suite
- Vraie partition gravée (rythmes, liaisons) à partir de fichiers MusicXML.
- Doigtés dans les morceaux, statistiques de progression dans le temps.
- Exercices de rythme, dictées musicales, improvisation guidée sur les grilles.
