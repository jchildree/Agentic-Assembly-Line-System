// ESM named exports; babel-jest down-compiles to CommonJS for require() in tests.
export const LOADERS = [
  { id: 'l01', label: 'Ouroboros Arc' },
  { id: 'l02', label: 'Serpentine' },
  { id: 'l03', label: 'Breathing Rings' },
  { id: 'l04', label: 'Orbiting Comet' },
  { id: 'l05', label: 'Coiling Spiral' },
  { id: 'l06', label: 'Ring of Scales' },
  { id: 'l07', label: 'Liquid Wobble' },
  { id: 'l08', label: 'Chasing Arcs' },
  { id: 'l09', label: 'Segmented Snake' },
  { id: 'l10', label: 'Conic Sweep' },
  { id: 'l11', label: 'Ripple Rings' },
  { id: 'l12', label: 'Vine Tendril' },
  { id: 'l13', label: 'Pulsing Dots' },
  { id: 'l14', label: 'Yin-Yang Swirl' },
  { id: 'l15', label: 'Twisting Ribbon' },
  { id: 'l16', label: 'Droplet Orbit' },
  { id: 'l17', label: 'Nested Arcs' },
  { id: 'l18', label: 'Sine Wave' },
  { id: 'l19', label: 'Heartbeat Ring' },
  { id: 'l20', label: 'Dash River' },
];

export const LOADER_IDS = LOADERS.map(l => l.id);

export const DEFAULT_LOADER_ID = 'l01';

export function isValidLoaderId(id) {
  return typeof id === 'string' && LOADER_IDS.includes(id);
}

export function normalizeLoaderId(id) {
  return isValidLoaderId(id) ? id : DEFAULT_LOADER_ID;
}
