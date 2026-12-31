// Der vollständige Renderer des Spiels: Kulisse aus scene.js plus Figuren, Ball, Effekte und Markierungen.
import { SceneRenderer } from './scene.js';
import { Actors } from './actors.js';
import { Fx } from './fx.js';
import { BallView } from './ball.js';
import { Props } from './props.js';
import { Markers } from './markers.js';

export class Renderer extends SceneRenderer {
  /** tier: 0..3 oder 'auto'; extras ersetzt einzelne Zusatzmodule (Tests) */
  constructor(canvas, core, textures, tier = 'auto', extras = {}) { super(canvas, core, textures, tier, { Actors, Fx, BallView, Props, Markers, ...extras }); }
}
export { guessTier } from './quality.js';
