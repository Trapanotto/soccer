# Architektur (Neuaufbau)

Ziel: minimale Oberfläche, kurzer Start, flüssig auf Handys und schwachen Geräten, prächtig auf starken.
Kein Build-Schritt, keine Laufzeit-Abhängigkeit: ES-Module und eigenes WebGL2. Deutsche Texte, deutsche Kommentare.

## Budgets
| | Grenze |
|---|---|
| Übertragung bis spielbar (gzip) | 1,0 MB, Ziel 0,7 MB |
| nachgeladene HD-Texturen (nur Stufe 2 und 3) | 2,5 MB |
| Regelwerk + Skelette je Bild (M4) | 1,5 ms |
| Zeichenaufrufe Stufe 0 / 3 | 40 / 120 |
| Speicher-Neuanlagen im Spielbild | praktisch keine (keine `new`, keine Closures, keine Arrays in heißen Schleifen) |

## Module
- `src/core/math.js` V3, Quat, M4, Zufall mit Startwert, Feldmaße `F`
- `src/core/ground.js` Wetter `WX`, Blut- und Schlammkarte (`soak`, `mudAt`)
- `src/core/assets.js` lädt und entpackt `assets/*` (`loadCore`, `parseCore`, `loadTextures`)
- `src/anim/` Skelett, Clips, Ragdoll
- `src/sim/` Regelwerk ohne DOM und ohne WebGL, läuft unter Node (`player, match, ai, fouls, trouble, ball, league`)
- `src/gfx/` Grafik, liest das Regelwerk nur
- `src/ui/` Oberfläche, Eingabe; `src/audio/` Ton
- `src/main.js`, `src/camera.js`, `src/replay.js` Ablauf

Abhängigkeiten zeigen nur nach unten: main -> ui/gfx/audio -> sim -> anim -> core. `sim` importiert nie `gfx`, `ui`, `audio`.

## Koordinaten
Meter, y oben. Feldlänge entlang x (Tore bei x = ±52,5), Breite entlang z. Figuren blicken bei yaw = 0 nach +z, yaw = atan2(x, z). Team 0 (Nutzer) greift nach +x an. Die Hauptkamera steht bei +z und blickt nach -z.

## Figur (`Player`, src/sim/player.js)
Schnittstelle wie in Version 1 (Commit fe82a6b, src/player.js), aber ohne three.js:
- `pos, vel, want: V3`, `yaw`, `state 'play'|'rag'|'out'`, `act`, `gone`, `up`, `free`, `move(dt)`, `anim(dt, ball, near)`, `do(name, data)`, `fall`, `getUp`, `jolt`, `capsules()`, `rag`, `bonePos(name, out)` (Name ohne `Bip01_`).
- `visible: boolean` ersetzt `root.visible`. `scale: [x, y, z]`.
- `skin: Float32Array(BONES * 12)` drei Zeilen je Knochen (3x4, Weltkoordinaten in Metern mal inverse Bindung). Gültig nach `anim`.
- `av` beschreibt nur das Aussehen, die Grafik legt dazu an, was sie braucht:
  `{ body: 0|1, head: 0|1|2, tone: 0..4, kit, number, name, look: {boots, hair, beard, tattoo, captain, tape}, scars, bandage: ''|'l'|'r', sweat: 0..1, mud: [beine, ruecken, front] }`
  `kit` wie in Version 1 (`shirt, alt, trim, shorts, socks, ink, shortInk, pattern: ''|'stripes'|'pin'|'hoop'|'sash', sleeve, long, glove, civil, jacket, sponsor, crest`).

Festgelegt beim Bau (Modul `figuren`):
- Einmal vor der ersten Figur: `initRig(core)` aus `src/anim/rig.js` (`core` = Ergebnis von `parseCore` bzw. `await loadCore()`). Knochennamen überall ohne `Bip01_`, 31 Knochen (`BONES`): 0..20 Körper, 21..30 Gesicht.
- `new Player(info, team, av)` (kein `scene`), `info` wie in Version 1. `p.scale = [1, 1, 1]`, `p.visible = true`. `p.fwd` und `p.pos` sind `V3`.
- `anim(dt, ball, near)`: `ball` ist ein `V3` oder `null`; near 0 = Grundbewegung, 1 = dazu Blick, Schultern, Gesicht, 2 = dazu Fuß-IK.
- Halbe Rate für ferne Figuren: in einem Bild `anim(dtSumme, ball, 0)`, im nächsten nur `glide()` (schiebt `skin` mit `pos` weiter, praktisch kostenlos). Zustand `rag` immer voll rechnen.
- Aufzeichnung: `p.record(F32, versatz)` und `p.replay(F32, a, b, k)` mit `POSE` Zahlen je Bild (`import { POSE } from src/sim/player.js`); `replay` setzt auch `skin` und `visible`, ohne den Spielzustand außer `pos` anzufassen.
- `p.rag`: `p[i], v[i]` (`V3`), `obs`, `guard`, `dead`, `onHit`, `faceUp`, `headDir`, `still`, `t`, `impulse(i, v, k)` wie in Version 1.
- `av.sweat` und `av.mud` sind einfache Werte (Zahl, Feld), kein `.value`.

## Umgebung des Regelwerks
`new Match(env, cfg, club, season)`, `env = { ball, sound, hud, fx, stage }`. Unter Node ist jedes davon ein Platzhalter, der alles schluckt.
- `fx`: `burst(pos, dir, n, speed)`, `paint(av, region, size, drops, at)`, `pool(x, z, r)`, `scuff(x, z, yaw, len)`, `dirt(pos, dir, n, speed, mud)`, `mud(av, region, k)`, `spray(pos, dir, n, color, life)`; Regionen `face torso hips larm rarm lthigh rthigh lshin rshin`; `at` = [x, y, z] in cm im Bindungsraum
- `stage`: `excite` (Zahl, Stimmung), `goalFor(teamId)`, `nets[0|1].push(pos, vel)`
- `hud`: `feed(text, hot)`, `big(titel, zeile, sekunden)`, `score(match)`
- `sound`: wie Version 1 (`at(pos).thud(v)` usw.)
Geworfenes und Karten sind reine Daten: `match.tr.items: [{ kind: 'cup'|'bottle'|'roll'|'flare'|'bill', on, x, y, z, a, b }]`, `match.tr.card: { visible, color, pos, yaw }`.

## `assets/core.bin`
Entsteht mit `node tools/bake/bake.mjs [geo] [tex]` aus Commit fe82a6b. Auf der Platte vorgefiltert (Differenzen, Bytes nach Stellen getrennt), damit gzip greift; gelesen wird sie nur über `src/core/assets.js`. `parseCore(ArrayBuffer)` liefert:
```
{ bones: [31 Namen], parent: Int8Array (-1 = Wurzel), bindQ, bindP: Float32Array (cm, Modellraum), inv: Float32Array(31 * 12),
  rig: { toes, skin: { body: [2 x rgb], head: [3 x rgb] } },     // mittlere Hautfarben, linear
  clips: { name: { dur, n, stride, only: [Knochen] | null, bones, posBones, q: Int16Array (n * bones * 4, / 32767), p: Int16Array (n * posBones * 3, 1/100 cm) } },
  meshes: { body0, body1, head0, head1, head2, hair1, dazu je _l: { verts, indices, vtx: Uint8Array, idx: Uint16Array, uv? } } }
```
Eckpunkt, 24 Byte: Int16x4 Position (1/100 cm, Bindungsraum, w = 0) · Int8x4 Normale · Uint16x2 UV (0..65535 = 0..1) · Uint8x4 Knochen · Uint8x4 Gewicht (Summe 255). Index Uint16. Vorderseite gegen den Uhrzeigersinn, `hair1` beidseitig zeichnen (Alpha-Test 0,4).
Hautmatrix: `welt = skin[k] * vec4(pos_cm, 1)`, drei Zeilen je Knochen; `pos_cm = aPos * 0.01` bei nicht normiertem Int16.
`mesh.uv[region]` (nur volle Netze): `Float32Array`, fortlaufend `u, v, x, y, z`; Köpfe haben nur `face`. Beide Körper und alle Köpfe teilen ein Skelett, jede Kombination passt.
`_l` hat ein Drittel der Dreiecke: gut ab etwa 15 m, für Schatten und Stufe 0. Bei Nahaufnahmen immer das volle Netz.
Feste Posen ohne Spieler (Zuschauer, Bank): `poseClip(pose, core.clips.sit, 0); pose.setRoot([1, 1, 1]); pose.finish(ort, makeFace())`, danach `pose.skin` oder `poseMesh(mesh, pose.skin)` für fertige Punkte. Haltungen: `fanClap fanUp fanScarf sit crouch ready idle`.

## Texturen
`assets/lo/*.webp` (Start) und `assets/hi/*.webp` (Nachladen, gleiche Namen). Bilder liegen mit v = 0 am unteren Bildrand (`loadTextures` liefert sie fertig gespiegelt, also ohne `UNPACK_FLIP_Y` hochladen; WebGL ignoriert das bei `ImageBitmap` ohnehin).
`body0 body1` Farbe der Haut, Stoff als Graustufe · `body0_m body1_m` Maske (R Kit-Region, G Haut) · `body0_n body1_n` · `head0..2`, `head0_n..2_n` · `hair1` mit Alpha · `grass`, `grass_n`

### Körper: Farbe und Maske
`bodyN` enthält Haut in natürlicher Farbe und Stoff als neutrale Helligkeit (alter Druck entfernt). Färben: `farbe = texel.rgb * 1.6 * kitfarbe` in sRGB-Werten; mit linearen Werten ist der Faktor `pow(1.6, 2.2) = 2.81`.
`bodyN_m` ist verlustfrei, NEAREST, keine Mipmaps: R = `id * 16 + 8`, also `id = int(r * 255.) >> 4`; G = 255 auf Haut; B frei. Nummern nie linear filtern. Für glatte Kanten die Färbung für die vier Nachbartexel ausrechnen und mischen, oder das Trikot einmal in eine eigene Textur mit Mipmaps zeichnen (empfohlen, auch wegen Nummer und Name).

| id | Region | Kit-Farbe | id | Region | Kit-Farbe |
|---|---|---|---|---|---|
| 0 | Rest | unverändert | 8 | Stutzenstreifen | `sleeve` |
| 1 | Trikot | `shirt`, Muster `alt` | 9 | Schuh | Schuhfarbe |
| 2 | Ärmel und Joch | `sleeve` oder `shirt` | 10 | Haut Bein | Hautton |
| 3 | Zierrat Trikot | `trim` | 11 | Haut Arm | Hautton, `long`: `sleeve` |
| 4 | Hose | `shorts` | 12 | Handgelenk | Hautton, `long`: `trim` |
| 5 | Zierrat Hose | `trim` | 13 | Hand | Hautton, `long`: Handschuh |
| 6 | Stutzen | `socks` | 14 | Rest Bein | unverändert |
| 7 | Stutzenbund | `trim` | 15 | Rest Arm | unverändert |

- Hautton: `texel * TONES[tone] * K`, `K = clamp(pow(skin.head[h] / skin.body[b], 1 / 2.2), .3, 1.7)`. `TONES = [[1, 1, 1], [.9, .84, .78], [.7, .58, .5], [.57, .45, .38], [1.05, .98, .93]]`. Am Kopf nur `TONES`. Alles in sRGB-Werten.
- `long` (Torwart) auf Haut: `kitfarbe * (.62 + .62 * hell)`, `hell = dot(texel, vec3(.3, .59, .11))`. Handschuh: `glove2`, wo `mod(X * 1.3 + Y, 46.) < 9. || Y > 668.`, sonst `glove`.
- `civil`: ids 4 bis 8, 10 und 14 in `shorts`; mit `jacket` auch 11, 12 und 15 in `jacket` (Hände 13 bleiben Haut); Schuhe dunkel `(26, 24, 24)`; je mal `.8 + .3 * hell`.

### Lage auf dem Körper
700er Raster, Ursprung links oben: `X = u * 700, Y = (1 - v) * 700`.

| Was | Ort |
|---|---|
| Rückennummer | Mitte (350, 196), um 180° gedreht, Schrift 118 hoch, Breite mal 0,86 |
| Name | gleicher Ursprung und Drehung, von dort 78 nach oben (auf der Textur Y = 274), Schrift 25, höchstens 170 breit |
| Brustnummer | (350, 482), Schrift 34 |
| Sponsor | (350, 442), Schrift 23 kursiv, höchstens 106 breit, Rand 5 in `shirt` |
| Wappen | Mitte (388, 402), Schild 22 breit, 26 hoch, `trim` mit Rand `#e9e4d2` |
| Hosennummer | (112, 106), Schrift 30, `shortInk` |
| Kapitänsbinde | Rechteck (214, 216) 25 x 214, `#ffd21a`; „C“ um 90° gedreht bei (226, 262), (226, 322), (226, 382) |
| Handgelenk-Tape | (12, 564) und (512, 564), je 176 x 17 |
| Tätowierung | Arm (18, 424) oder (515, 424), je 168 x 148, multiplizierend |
| Knieverband | im Bindungsraum: Oberschenkel und Wade mit 45 < y < 56 cm |

Muster (nur id 1, X von 350 aus): `stripes` `mod(floor((X - 338) / 24), 2) != 0` · `pin` alle 30 eine Linie von 2,6 · `hoop` 470 < Y < 520 · `sash` `abs(X - 350 + (Y - 480) * .8) < 26 && Y > 340`.

### Kopf
Keine eigene Maske, alles folgt aus der Farbe `t` (sRGB, `hell` wie oben) und dem Ort:
- Haar (Glanz, nass): `clamp((.3 - hell) / .12, 0., 1.)`, der Rest ist Haut.
- Haarfarbe: Stärke `h = clamp((.34 - hell) / .1, 0., 1.)`, aber 0 bei Y > 330, bei `(t.r - t.b) / t.r > .75` und im Augenfeld 285 < X < 415, 178 < Y < 330. Ziel `HAIR * g`, `g = min(1., .1 + hell * 2.9)`, weicher Rand, Ohr ausgenommen, bei schwarz `hell * 1.1`. `HAIR`: schwarz (70, 64, 62), blond (226, 186, 130), rot (205, 92, 38), grau (190, 188, 184).
- Bart: `q = (X - 350) / 128`, erlaubt bei `q * q + pow((Y - 262) / 104, 2.) < 1.` und Y > (|q| > .82 ? 215 : 262 + (1 - |q|) * 18), dazu Oberlippe |X - 350| < 40, 252 < Y < 271; nie im Mund `length(vec2((X - 350) / 36, (Y - 282) / 11)) < 1.`
- `hair1`: Deckkraft nie unter 24/255 (Farbe bleibt am Rand erhalten), Schnitt bei 0,4. Blond: Farbe mal (5, 3, 1,3), rot: mal (3,4, 1,2, 0,5), linear.

## Grafikstufen
| Stufe | für | Inhalt |
|---|---|---|
| 0 | sehr schwach, Software | direkt auf die Leinwand, Kreisschatten, wenige gezeichnete Zuschauer, 0,5 bis 1,0 Auflösung |
| 1 | normale Handys | kleine Schattenkarte, mehr Publikum |
| 2 | gute Handys, Laptops | HDR, 4x MSAA (Handy 2x), Bloom, weiche Schatten, HD-Texturen, Gras in Nahaufnahmen |
| 3 | starke Rechner | 4x MSAA, große Schatten, Lichtkegel, volles Publikum, dichtes Gras, Spiegelungen, Tiefenschärfe, Umgebungsverdeckung (halbe Auflösung) |

Die Startstufe wird geschätzt, danach regelt `quality.js`: zuerst Bildziel über 60, dann Auflösung, dann Stufe. Der Takt kommt aus den Zeitstempeln der letzten Bilder. Wirkt weniger Auflösung nicht (30er-Deckel, Prozessor), kommt sie zurück und das Ziel wird 30. Nach 30 ruhigen Sekunden wird eine Stufe mehr probiert (Handys höchstens 2, Apple-Handys beginnen mit 1); scheitert das, verdoppelt sich die Wartezeit.

`renderer = new Renderer(canvas, core, textures, tier)`, `renderer.setMatch(match)`, `renderer.weather({night, wet, fans: [c1, c2]})`, `renderer.frame({ match, camera, dt, time, dof, hurt, slow, markers })`, `renderer.resize()`, `renderer.setTier(n)`, `renderer.fx`, `renderer.stage`.
`camera = { pos: V3, at: V3, fov: Grad, roll }`.

## Prüfen
`node test/*.mjs` (Regelwerk ohne Browser), `tools/cdp.mjs` (Browser: `gpu: 'metal'` echt, `'swiftshader'` als Schwachgerät).

## Oberfläche, Eingabe, Ton (Ergänzung)
- `ui = new Ui({ league, squad })` (Modul `sim/league.js`, Namen der eigenen elf); `ui.hud`, `ui.settings`, `ui.screen`, `ui.show(bild, daten)`, `ui.progress(0..1, text)`, `ui.error(text)`, `ui.on(ereignis, fn)`, `ui.set(schlüssel, wert)` (prüft, speichert, meldet `setting`).
- Ereignisse: `start(mode)` mit `'liga'|'frei'` (auch „Nächstes Spiel“ und „Revanche“), `resume`, `quit` (Rückfrage ist schon erledigt), `setting(schlüssel, wert)`. Wechsel der Bilder macht der Ablauf mit `show`, nur Start, Freundschaft und Mehr wechselt die Oberfläche selbst.
- Daten für `pause`, `halbzeit`, `ende`: `{ match, league: bool, begun: bool, litres, book?, note?, title? }`; `book` ist die Antwort von `league.book()`.
- `hud` zusätzlich: `reset()`, `feed(text, wichtig, sekunden)`, `drop(text)` nimmt genau diese Zeile weg, `cine(text | null, nah)` für Einflug, Zeitlupe und Wiederholung (blendet Stand und Griffe aus; mit `nah` rückt das große Wort klein an den oberen Rand und die Zeile schweigt). Ein Tipp überspringt (meldet `pass`); ein Finger, der links liegen bleibt, wird stattdessen schon zum Stick.
- `input.read(camYaw)` jedes Bild aufrufen, auch im Menü (Gamepad). Liefert immer dasselbe Objekt. `input.setContext({ own, theirs, refNear, foulNear, canBribe })`, `input.device` `'touch'|'keys'|'pad'`. `pause` kommt nur als Kante, Weiter per Taste behandelt der Ablauf.
- Daten für `start`: `{ note? }`, eine Zeile statt der Vereinsbeschreibung.
- Intern: `document`-Ereignisse `bg-screen` und `bg-nav`, `body[data-screen|data-input|data-cine]`.
- `sound` zusätzlich: `excite(0..1)` für die Stimmung, darf jedes Bild gerufen werden.

## Bühne (Ergänzung)
- `src/gfx/scene.js` (`SceneRenderer`) zeichnet die Kulisse und legt die Schnittstelle der Zusatzmodule fest (im Kopf der Datei beschrieben). `renderer.js` hängt nur Figuren, Ball, Effekte, Kleinteile und Markierungen ein.
- Zusatzmodule dürfen `prepare(tier)` haben: Programme der neuen Stufe vorab anfordern. Umgeschaltet wird erst, wenn alle fertig sind; in `setTier` nichts übersetzen, was dort nicht angefordert wurde.
- Dazu `warm(tier)`: Liste `[Programm, Zustand, VAO, Indextyp, Ziel?]` aller Zeichenarten. Der erste Aufruf jeder Art kostet 30 bis 350 ms, deshalb zeichnet `scene.js` sie vorher unsichtbar, eine je zweitem Bild; ein Stufenwechsel wartet darauf. Neue Effekte dort eintragen.
- `glx.pump()` übersetzt in der Reihenfolge `FIRST` (Rasen und Figuren zuerst).
- Bilder werden nach dem Hochladen mit `close()` freigegeben; nach einem Grafikverlust lädt `scene.js` sie neu. Trikots sind auf Handys 512 statt 1024 Bildpunkte groß.
- Zusätzlich am Renderer: `setTextures(texturen)` (scharfe Fassung nachladen), `setQuality('auto' | 0..3)`, `ready`, `stats { gpu, cpu, calls, tris }`, `stage { excite, goalFor(team), nets[0 | 1].push(pos, vel) }`.
- Viele kleine Vierecke immer über `glx.quadIndex()` und `glx.drawQuads(first, n)` zeichnen, nie als winzige Instanzen: beim Software-Rendern kostet das ein Vielfaches.
- Ohne Fließkomma-Zeichenziele gilt höchstens Stufe 1.
- Weitere Dateien: `arena.js` Maße, `ads.js` Banden, `mesh.js` Netzbau, `figure.js` Zuschauerfigur, `net.js` Tornetze.

## Regelwerk (Ergänzung)
- Dateien: `match.js` (Aufbau, Phasen, Takt, Ruhebälle), dazu als Mixins in `Match.prototype`: `possession, passing, control, ai, fouls`. `trouble.js` (Fehden, Rudel) mit den Mixins `referee.js` und `stands.js` (Würfe, Platzsturm). `squads.js` Trikots und Aufstellung, `common.js` kleine Helfer.
- Je Takt: `match.update(dt, inp)`, danach `anim` für alle in `match.cast`. Schritte bis 1/30 s sind geprüft; der Ball rechnet intern feiner.
- `env.ball = new Ball()` aus `sim/ball.js`; `ball.quat` ist die sichtbare Drehung. Unter Node liefert `silentEnv()` (`sim/silent.js`) eine stumme Umgebung mit echtem Ball.
- Ablauf: bei `state === 'break'` ist die Halbzeit oder das Spiel (`half === 2` oder `koWin`) vorbei; weiter mit `match.secondHalf()`. `match.result` 1, 0, -1 aus Sicht von Team 0. `match.report(names)` liefert den Bericht für `league.book(result, stand, bericht, names)`, `names = league.roster(SQUAD[0])`; `season` für den Konstruktor ist `league.brief(names)`. Freundschaftsspiel wie in Version 1: Verein `CLUBS[diff < .4 ? 0 : diff < .8 ? 2 : 5]`, `season = { bent: diff > .8 ? .4 : 0 }`.
- `match.context(out)` füllt das Objekt für `input.setContext`. `match.keys = { slide, elbow, pass, shoot, bribe, threat }` nennt die Tasten in Hinweisen; ohne `keys` (Touch) kommen Hinweise ohne Tastennamen. `match.hint('foul' | 'ball' | 'referee')` gibt den Text.
- `match.rookie = 3` schaltet die Hinweise für Neulinge ein (sonst `null`), `match.onLearnt` meldet das erste Foul, `match.onBrutal(täter, opfer, härte)` ist der Anlass für die Zeitlupe.
- `p.id` ist die Nummer im Spiel: 0..21 Spieler, 22 Schiedsrichter, 23..26 Fans, 27 und 28 Ordner. Ein ausgetauschter Schiedsrichter ist ein neues Objekt am selben Platz in `match.cast`; die Besetzung also nicht einmalig zwischenspeichern.
- `tr.items[].on`: 0 weg, 1 fliegt, 2 liegt. `tr.card.color`: `0xffd21a` oder `0xe0121f`. `av.scars` ist eine Liste von Narbennummern.
- Anstoß, Freistoß und Strafstoß: `match.taker()` ist der eigene Schütze, solange der Ball ruht. Pass, Flanke und Schuss vor dem Pfiff werden vorgemerkt (`queued.whistle`) und mit dem Pfiff ausgeführt, `context.own` gilt dann schon. Die KI spielt ruhende Bälle aus dem Stand (`restKick`), Strafstöße vom Punkt.
- Tackling und Pass teilen sich `inp.pass`: Drücke, die nach einem Ballgewinn aus derselben Serie stammen, verfallen (`jab`).
- `harm` dämpft, was Treffer der KI an Gesundheit kosten: mit der Halbzeitlänge und mit jedem fehlenden Mann. Treffer des Benutzers zählen immer voll.
- Aller Zufall im Regelwerk kommt aus `core/math.js`; `seed(n)` macht ein Spiel wiederholbar.
- Prüfen: `node test/regelwerk.mjs [spiele|eingaben|folgen|liga|tempo] [Verein 0..5]`, `node test/balance.mjs [von] [bis] [diff] [aggr] [Sekunden]`.

## Darsteller (Ergänzung)

- `frame.cast` (optional): Liste von `Player` statt `match.cast`, für Bilder ohne laufendes Spiel (Menü, Vorschau). Höchstens 32 Figuren.
- `frame.ball` (optional): `{pos, quat}` statt `match.ball`.
- `frame.markers === false` blendet alle Markierungen aus; bei `frame.slow > .3`, im Bot-Spiel, in der Pause und nach einem Tor gehen sie von selbst weg.
- `ctx.wounds` (aus `fx.js`, angelegt von Actors): Blut- und Schmutzkarten je Figur. `av.slot` und `av.marks` gehören den Darstellern, das Regelwerk fasst sie nicht an.
- `fx.spray(pos, dir, n, color, life)`: `color` als `0xrrggbb`, `life` in Sekunden. `fx.clear()` räumt Teilchen und Flecken weg, `fx.litres` setzt der Ablauf selbst zurück.
- Drei Netze je Figur: voll, `_l` und ein grobes, das beim Start aus `_l` entsteht (unter 85 Bildpunkten Körpergröße).
- `dt` darf nie negativ sein: ein negatives `dt` macht im Regelwerk aus Positionen `NaN`.

## Ablauf (Ergänzung)
- Start: `core.bin` und `lo`-Texturen parallel, dann `new Renderer(..., { firstTier })` (gemerkte Stufe des Geräts als Startwert für 'auto', einen Tag gültig), Menü, erst danach die `hi`-Texturen (nur Stufe 2 und 3, nicht bei Datensparen oder langsamem Netz).
- Kann der Browser Programme nicht nebenher übersetzen (`glx.patient`), übersetzt `glx.pump()` je Bild eines: Das Menü steht sofort, die Szene baut sich dahinter auf.
- `index.html` fordert alle Dateien des Starts vorab an. Kommt ein Modul dazu, dort eintragen; `test/spiel.mjs` meldet Lücken.
- `camera`: `fit(w, h, touch)`, `follow(match, dt, real)`, `portrait`, `flight(k, match)`, `brutal`, `celebrate`, `replay`, `clearLens`, `cut()`, `project(p)` (−1 bis 1); `mode` 0 nah, 1 TV, 2 Verfolger; `tall` im Hochformat (Angriff nach oben, flach geneigt, Ball bei 60 % der Bildhöhe, Maße in `TALL`).
- Wechselt `camera.tall` während des Spiels, pausiert der Ablauf und nennt beim Fortsetzen die neue Angriffsrichtung. Hochformat und Querformat sind gleichwertig, nichts wird gesperrt.
- Bei jedem Wechsel nach `state === 'kickoff'` beginnt die Kamera am Mittelpunkt.
- Wer ein Ligaspiel durch Neuladen oder Schließen verlässt, hinterlässt bei `pagehide` den Stand in `blutgraetsche_laufend`; beim nächsten Start zählt er nur im Rückstand als Niederlage. Ein im Hintergrund abgeräumter Tab hinterlässt nichts.
- `context.refNear` für die Schiri-Knöpfe filtert der Ablauf (`refMatters`): nur mit Anlass, nie beim Anstoß, mindestens 1,5 s.
- `replay`: `reset(match)`, `record(dt)`, `start(ende)`, `tick(real, camera)`, `stop()`, `on`, `ball`. Feste Felder, rund 3,3 MB.
- `hud.cine(text)` darf den Text wechseln, während es schon läuft. `note` steht am Spielende nach dem Ligatext.
- `window.G` für Tests: `mode`, `ready`, `match`, `renderer`, `kickOff()`, `pause()`, `resume()`, `quit()`, `newMatch()`; mit `G.manual = true` rechnet `G.sim(n, dt)` ohne Bild und `G.step(dt, n)` mit einem Bild am Ende. Teilchen und Wunden laufen nur mit gezeichneten Bildern weiter.
