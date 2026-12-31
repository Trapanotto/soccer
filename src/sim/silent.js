// Platzhalter für Ton, Anzeige, Effekte und Stadion: das Regelwerk läuft damit ohne Browser.
import { Ball } from './ball.js';
const nothing = () => { };
const mute = (...names) => { const o = {}; for (const n of names) o[n] = nothing; return o; };

export function silentEnv() {
  const sound = mute('kick', 'touch', 'bounce', 'post', 'board', 'net', 'slide', 'thud', 'whoosh', 'splash', 'step', 'crunch', 'scream', 'whistle', 'roar', 'ooh');
  sound.at = () => sound;
  const net = mute('push');
  return {
    ball: new Ball(), sound, hud: mute('feed', 'big', 'score', 'names'),
    fx: mute('burst', 'paint', 'pool', 'scuff', 'dirt', 'mud', 'spray'),
    stage: { excite: 0, goalFor: nothing, nets: [net, net] },
  };
}
