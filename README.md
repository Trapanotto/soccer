# Blutgrätsche

Elf gegen elf im Browser, mit einem käuflichen Schiedsrichter. Achtung: brutale Fouls und viel Blut.

**Direkt spielen:** https://trapanotto.github.io/soccer/ (Handy, Tablet oder Computer, rund 0,8 MB bis zum Anpfiff)

Lokal: `python3 serve.py`, dann http://localhost:8124 öffnen (anderer Port: `python3 serve.py 9000`).

## Steuerung

| | Bildschirm | Tastatur | Gamepad |
|---|---|---|---|
| Laufen, sprinten | links schieben, weit schieben | W A S D, Shift | Stick, RT |
| Pass, ohne Ball Tackling (halten: Gegner stellen) | Pass / Tackling | J | A |
| Schuss (halten lädt auf, hoch oder runter wählt die Ecke) | Schuss | K | B |
| Flanke | Flanke | L | Y |
| Spieler wechseln | Wechsel | Q | LB |
| Grätsche (ohne Ball) | Grätsche | Leertaste | X |
| Ellbogen, Kopfstoß | Ellbogen | F | RB |
| Sprungtritt | auf Ellbogen nach oben wischen | E | LT |
| Schiri bestechen, bedrohen | erscheint nach Fouls in seiner Nähe | B, R | Sticks drücken |
| Kamera, Ton, Pause | Pausenzeichen oben rechts | C, M, Esc | Back (Kamera), Start (Pause) |

Einflug, Zeitlupe und Wiederholung überspringt jede Aktionstaste. Im Hochformat geht der Angriff nach oben, im Querformat nach rechts; beim Drehen pausiert das Spiel.

## Was dich erwartet

- **Liga:** sechs Vereine, jeder stärker und brutaler als der vorige. Ein Sieg bringt das nächste Spiel, nach drei Niederlagen ist die Saison vorbei. Aufgeben zählt als Niederlage, im Rückstand die Seite neu zu laden auch. Der Stand liegt im Browser. Im Freundschaftsspiel sind Gegner, Brutalität und Wetter frei wählbar.
- **Rache:** Opfer und Mitspieler merken sich den Täter. „Gejagt“ neben dem Namen heißt: Die Gegner haben es auf dich abgesehen. Nach harten Fouls kommt es zur Rudelbildung, bei der du mitschlagen kannst.
- **Verletzungen:** Wer in der Liga k. o. geht, fehlt ein bis drei Spiele, kommt mit Narbe und Knieverband zurück und humpelt anfangs. Manche Karriere endet, dann rückt jemand aus der Jugend nach. Rot bedeutet ein Spiel Sperre.
- **Publikum:** Fouls an der eigenen Mannschaft machen den Block wütend. Dann fliegen Becher, Flaschen, Klopapier und Bengalos, und irgendwann stürmen Fans den Platz.
- **Schiedsrichter:** Er pfeift nur einen Teil der Fouls. Ein Umschlag hilft höchstens 80 Sekunden, Drohungen machen ihm Angst, und nach einem K. o. pfeift bis zur Halbzeit niemand mehr. Starke Vereine bestechen ihn auch.
- **Wetter:** Abend oder Nacht, trocken oder Regen. Auf nassem Rasen rollt der Ball weiter, Grätschen rutschen länger, und der Schlamm bleibt an den Trikots.

## Technik

Reine ES-Module und eigenes WebGL 2, ohne Build-Schritt und ohne Bibliotheken. Vier Grafikstufen von „Sparsam“ bis „Pracht“; das Spiel schätzt die passende und regelt dann erst die Auflösung, dann die Stufe nach. Scharfe Texturen kommen erst nach dem Menü und nur auf Geräten, die sie zeigen können.

- `src/main.js`, `src/camera.js`, `src/replay.js`: Ablauf, Kamera, Torwiederholung
- `src/sim/`: Regeln, KI, Fouls, Schiedsrichter, Fans, Liga
- `src/anim/`: Skelett, Bewegungen, Stoffpuppe
- `src/gfx/`: Zeichnen, Stadion, Publikum, Spieler, Blut, Wetter, Qualitätsregelung
- `src/ui/`, `src/audio/`: Oberfläche, Eingabe, Ton
- `assets/`: gepackte Modelle, Bewegungen und Texturen
- `docs/ARCHITEKTUR.md`: Schnittstellen und Datenformate

Adresszusätze: `?demo` lässt die KI gegen sich selbst spielen, `?gfx=0` bis `?gfx=3` legt die Grafikstufe fest.

## Prüfen, messen, backen

Braucht Node ab Version 22 und für die Browserläufe ein Chromium (aus dem Playwright-Ordner oder über `CHROMIUM=/pfad`).

    node test/regelwerk.mjs                 # Regeln und KI ohne Browser
    node test/figuren.mjs                   # Skelett und Bewegungen
    node test/spiel.mjs                     # ganzes Spiel mit Tasten und Fingern im Browser
    node tools/messen.mjs handy             # Ladezeit und Bildrate; auch desktop, gross, hoch, schwach

`node tools/bake/bake.mjs` erzeugt `assets/` aus den ursprünglichen Modellen neu. Diese liegen nicht mehr im Arbeitsstand, sondern in der Git-Geschichte der ersten Version; Einzelheiten stehen am Anfang des Skripts.

## Fremdmaterial

- Spielermodelle und Laufanimationen: Microsoft Rocketbox, MIT-Lizenz, Copyright (c) 2020 Microsoft (siehe `assets/LICENSE-rocketbox.txt`)
- Rasen: ambientCG Grass004, CC0
