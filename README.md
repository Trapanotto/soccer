# Blutgrätsche

11 gegen 11 im Browser, ohne Schiedsrichter. Achtung: brutale Fouls und viel Blut.

**Direkt spielen:** https://trapanotto.github.io/soccer/ (Computer mit Tastatur oder Gamepad, lädt rund 45 MB)

Lokal starten:

    python3 serve.py

Dann http://localhost:8124 öffnen (anderer Port: `python3 serve.py 9000`). Tastatur oder Gamepad.

| Taste | mit Ball | ohne Ball |
|---|---|---|
| W A S D, Shift | laufen, sprinten | laufen, sprinten |
| J | Pass (weißer Ring zeigt das Ziel) | Tackling, gehalten: Gegner stellen und im richtigen Moment abnehmen |
| K halten | Schuss, Richtung hoch/runter wählt die Ecke, der Kreis im Tor zeigt das Ziel | |
| L | Flanke | |
| Leertaste | | Grätsche |
| F / E | Ellbogen, Kopfstoß / Sprungtritt | dasselbe |
| Q | | Spieler wechseln (blasser Ring zeigt den nächsten) |
| C, M, Esc | Kamera, Ton, Pause | |

**Liga:** sechs Vereine, jeder stärker und brutaler als der vorige. Ein Sieg bringt das nächste Spiel, nach drei Niederlagen ist die Saison vorbei. Wer k. o. geht, fehlt im nächsten Spiel und wird von der Bank ersetzt. Der Stand liegt im Browser (localStorage). Im Freundschaftsspiel sind Gegner und Brutalität frei wählbar.

**Wetter:** jeder Verein empfängt dich bei seinem eigenen Wetter, im Freundschaftsspiel wählst du Abend oder Nacht, trocken oder Regen. Auf nassem Rasen rollt der Ball weiter, Grätschen rutschen länger, und der Schlamm bleibt an den Trikots.

`http://localhost:8124/?demo` lässt die KI gegen sich selbst spielen. `tests.js` enthält Messläufe für die Spielbalance.

- `src/rig.js`, `src/clips.js`: Skelett-Solver und selbst gebaute Animationen (Grätsche, Ellbogen, Parade ...)
- `src/ragdoll.js`, `src/blood.js`: Stürze, Blut, Wunden auf den Spielertexturen
- `src/weather.js`: Tageszeit, Regen, Aufschläge
- `src/replay.js`: Torwiederholung aus zwei Kameras
- `src/league.js`: Vereine, Trikots, Saison
- `src/match.js`: Regeln, KI, Ballkontrolle, Fouls
- `src/stadium.js`: Stadion, Rasen, Licht, Publikum

## Fremdmaterial
- Spielermodelle und Laufanimationen: Microsoft Rocketbox, MIT-Lizenz, Copyright (c) 2020 Microsoft (siehe `assets/LICENSE-rocketbox.txt`)
- three.js, MIT-Lizenz (`vendor/three/LICENSE`)
- Rasen: ambientCG Grass004, CC0. Himmel: Poly Haven stadium_01, CC0
