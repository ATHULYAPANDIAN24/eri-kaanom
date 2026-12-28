/* What is on stage: the map, once it has arrived (before that, and on phones without WebGL, a stand-in that does
   nothing), and the dials it follows. Dials glide to where they are aimed, so no change is ever sudden. */
import { world } from './world.js';

const nothing = () => {};
export let Sky = { flat: true, jobs: [], day: null, ready: () => false, here: () => ({}), fly: () => Promise.resolve(), ...Object.fromEntries(['choose', 'pin', 'mode', 'names', 'speak', 'past', 'splash', 'zoom', 'halt', 'put', 'light', 'warm'].map(k => [k, nothing])) };
export const bring = async () => { Sky = (await import('./sky.js')).Sky; };

export const aim = { stars: .8, red: 0, heat: 0, beams: 0, glow: 1, spot: 1, lights: 1 };
export function glide(dt) {
  const k = world.calm ? 1 : 1 - Math.exp(-4.2 * dt);
  for (const dial in aim) world[dial] += (aim[dial] - world[dial]) * k;
}
