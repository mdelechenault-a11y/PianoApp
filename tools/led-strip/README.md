# Ruban de LED pour Pianissimo

Une lumière s'allume au-dessus de chaque touche au moment de la jouer, en suivant la chute de notes :
- doucement un peu avant, pour préparer la main ;
- à fond au bon moment, de la couleur de la main ;
- en vert si tu joues juste, en rouge sinon (réglable).

Le ruban est piloté par une petite carte **ESP32-S3** :
- **en Bluetooth**, depuis la tablette Android ou le PC (Chrome). Le port USB de la tablette reste libre pour le piano ;
- ou **par le câble USB**, depuis le PC : la carte se présente alors comme un appareil MIDI, sans pilote à installer.

## 1. Matériel

| Élément | Exemple | Prix approx. |
|---|---|---|
| Carte | ESP32-S3-DevKitC-1 (N8R8 ou N16R8), avec ses deux prises USB-C | 10–15 € |
| Ruban | WS2812B, **144 LED/m**, 5 V, 2 m (il en faut environ 1,25 m pour 88 touches) | 15–25 € |
| Alimentation du ruban | 5 V, 4 A, avec adaptateur jack femelle vers bornier à vis | 10–15 € |
| Adaptateur de niveau | 74AHCT125 (boîtier DIP 14 broches) | 1–2 € |
| Petites pièces | résistance 330 Ω, condensateur 1000 µF (6,3 V ou plus), fils Dupont, petite plaque d'essai | 5 € |
| Pose | profilé aluminium avec diffuseur, pour ruban de 10–12 mm | 10–20 € |
| Alimentation de la carte | un chargeur USB de téléphone et un câble USB-C | — |

Sur le Korg B2, 88 touches occupent environ 1,23 m. À 144 LED/m, cela fait environ 176 LED, soit en moyenne deux par demi-ton. Chaque touche blanche a 2 ou 3 lumières, chaque noire 1 ou 2.

## 2. Câblage

```
 Alimentation 5 V 4 A                         Ruban WS2812B (début du ruban : flèche qui part d'ici)
   + 5 V ───────────────┬──────────────────────► 5 V (rouge)
                        │   ┌──┐ 1000 µF
                        ├───┤+ ├───┐
                        │   └──┘   │
   GND ─────────────┬───┼──────────┴───────────► GND (blanc ou noir)
                    │   │
                    │   │   74AHCT125
                    │   └──► broche 14 (VCC)
                    ├──────► broche 7 (GND)
                    ├──────► broche 1 (1OE)
                    │        broche 2 (1A) ◄──────── GPIO 4 de la carte
                    │        broche 3 (1Y) ──[330 Ω]──► DIN (vert) du ruban
                    │
                    └──────► GND de la carte ESP32-S3
```

- **La masse est commune** : le GND de l'alimentation, du ruban, du 74AHCT125 et de la carte sont reliés ensemble. Sans masse commune, le ruban affiche n'importe quoi.
- **La carte est alimentée par son câble USB** (chargeur de téléphone, PC ou hub). Ne relie **pas** le 5 V de l'alimentation à la broche 5 V de la carte : avec le câble USB branché en même temps, les deux alimentations se battraient.
- **Le condensateur** se met tout près de l'entrée du ruban, la patte « − » côté GND.
- **L'adaptateur 74AHCT125** remonte le signal de la carte (3,3 V) au niveau du ruban (5 V). Certains rubans marchent sans lui, mais pas tous, et pas toujours.
- **Le ruban** se pose à l'arrière des touches (sur le Korg B2, sur le dessus du boîtier, juste derrière le clavier), de préférence avec le début du ruban côté grave. Posé dans l'autre sens, ça marche aussi : il suffit d'échanger deux valeurs à l'étalonnage.
- **Brancher** l'alimentation du ruban avant (ou en même temps que) la carte.

## 3. Mettre le programme sur la carte

Le programme est dans [`pianissimo-leds/pianissimo-leds.ino`](pianissimo-leds/pianissimo-leds.ino). Il a été vérifié en compilation avec la version 3.3 du logiciel ESP32 d'Espressif pour Arduino.

1. **Logiciel** : installer [Arduino IDE 2](https://www.arduino.cc/en/software).
2. **Prise en charge des cartes ESP32** :
   - menu *Fichier → Préférences*, champ « URL de gestionnaire de cartes supplémentaires » :
     `https://espressif.github.io/arduino-esp32/package_esp32_index.json`
   - menu *Outils → Carte → Gestionnaire de cartes* : chercher **esp32** (par Espressif Systems), installer la version 3.x.
3. **Bibliothèque des LED** : menu *Outils → Gérer les bibliothèques*, chercher **Adafruit NeoPixel**, installer.
4. **Récupérer le programme** : sur la page GitHub du projet, *Code → Download ZIP*, puis ouvrir le dossier `tools/led-strip/pianissimo-leds`, et dedans le fichier `pianissimo-leds.ino`.
5. **Choisir la carte**, menu *Outils* :
   - *Carte* : **ESP32S3 Dev Module** ;
   - *USB Mode* : **USB-OTG (TinyUSB)**. C'est nécessaire pour la liaison par câble USB. Le Bluetooth marche dans tous les cas.
6. **Téléverser** :
   - brancher la carte au PC par sa prise marquée **COM** (ou UART) ;
   - choisir le port dans *Outils → Port* ;
   - cliquer sur *Téléverser* (la flèche).
   
   Si le téléversement échoue : maintenir le bouton **BOOT**, appuyer brièvement sur **RESET**, relâcher BOOT, puis recommencer.
7. **Vérifier** : au démarrage, un arc-en-ciel parcourt le ruban. Le câblage et l'alimentation sont bons.

Réglages modifiables en haut du programme si besoin :
- `LED_PIN` : broche du signal ;
- `MAX_MA` : courant maximal accordé au ruban, à garder sous ce que peut fournir l'alimentation ;
- `MAX_LEDS` : nombre maximal de LED gérées.

Le nombre de LED et la luminosité se règlent ensuite depuis l'appli.

## 4. Dans l'appli

1. **Choisir la liaison** : *Réglages → Ruban de LED*, liaison **Bluetooth**. Utiliser **Chrome** : sur Android, il demande l'autorisation d'accéder aux « appareils à proximité ».
2. **Connecter** : toucher **Connecter le ruban**, puis choisir **Pianissimo LED** dans la liste. Le début du ruban clignote en vert quand c'est connecté.
3. **Étalonner** :
   - ouvrir *Étalonnage* ;
   - le La le plus grave, chaque Do et le Do le plus aigu s'allument en blanc (le Do du milieu plus fort) ;
   - régler avec − et + la LED du La grave et celle du Do aigu, jusqu'à ce que chaque lumière soit bien en face de sa touche.
4. **Ajuster** la luminosité et l'avance des notes.
5. **Jouer** : dans *Jouer*, le bouton **💡** reconnecte le ruban si besoin, par exemple après avoir rechargé la page. Une fois connecté, il affiche ou cache l'aperçu du ruban à l'écran.

Par câble USB (PC, ou tablette avec un hub USB-C) :
- choisir la liaison **Câble USB** et brancher la carte par sa prise marquée **USB** ;
- Chrome demande l'autorisation d'échanger des messages MIDI « exclusifs ».

## 5. Protocole (pour les curieux)

Une suite de commandes, tous les octets inférieurs à 0x80 :
- en Bluetooth, elles sont écrites dans la caractéristique `556b3184-02e3-4782-a4f7-12846e490f42` du service `60b5809c-3fd9-4d68-815f-16fe619a569c` ;
- en USB, elles sont dans un message SysEx `F0 7D 50 … F7`.

| Octets | Effet |
|---|---|
| `01 sH sL n r g b` | allume `n` LED (1 à 127) à partir de la LED `sH×128+sL`, couleur `r g b` (0 à 127) |
| `02` | tout éteindre |
| `03 l` | luminosité générale (0 à 127) |
| `04 nH nL` | nombre de LED du ruban (gardé en mémoire) |
| `05` | « bonjour » : la carte répond `05 version nH nL` (notification Bluetooth ou SysEx) |
| `06` | test : balayage arc-en-ciel |

L'appli n'envoie que ce qui change d'une image à l'autre. La carte limite le courant total à `MAX_MA` en baissant toutes les lumières si besoin.
