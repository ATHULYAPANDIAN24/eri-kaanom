/* What is on stage: the map, once it can take orders (before that, and on phones without WebGL, a stand-in that does
   nothing), and the dials it follows. Dials glide to where they are aimed, so no change is ever sudden. */
import { world } from './world.js';

const nothing = () => {};
export let Sky = { flat: true, jobs: [], day: null, ready: () => false, here: () => ({}), fly: () => Promise.resolve(), ...Object.fromEntries(['choose', 'pin', 'mode', 'names', 'speak', 'past', 'splash', 'zoom', 'halt', 'put', 'light', 'warm'].map(k => [k, nothing])) };
/* Its files are asked for all at once; left alone, each would only be found inside the one before. */
export const bring = async () => {
  for (const f of ['sky', 'water', 'city', 'lights', 'vendor/earcut', 'vendor/maplibre-gl']) document.head.append(Object.assign(document.createElement('link'), { rel: 'modulepreload', href: `${f}.js` }));
  document.head.append(Object.assign(document.createElement('link'), { rel: 'prefetch', href: 'vendor/maplibre-gl-worker.js' }));
  return (await import('./sky.js')).Sky;
};
export const raise = real => { Sky = real; };                                 // only after its start(): whoever taps earlier talks to the stand-in

export const aim = { stars: .8, red: 0, heat: 0, beams: 0, glow: 1, spot: 1, lights: 1 };
export function glide(dt) {
  const k = world.calm ? 1 : 1 - Math.exp(-4.2 * dt);
  for (const dial in aim) world[dial] += (aim[dial] - world[dial]) * k;
}
