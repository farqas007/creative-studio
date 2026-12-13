export const EFFECT_CATEGORIES = ['color', 'blur', 'stylize', 'transform'];

export const EFFECTS = [
  {
    id: 'effect.brightness-contrast',
    name: 'Brightness & Contrast',
    category: 'color',
    appliesTo: ['video', 'image'],
    params: [
      { key: 'brightness', name: 'Brightness', min: -100, max: 100, step: 1, value: 0 },
      { key: 'contrast', name: 'Contrast', min: -100, max: 100, step: 1, value: 0 },
    ],
  },
  {
    id: 'effect.saturation',
    name: 'Saturation',
    category: 'color',
    appliesTo: ['video', 'image'],
    params: [
      { key: 'saturation', name: 'Saturation', min: -100, max: 100, step: 1, value: 0 },
    ],
  },
  {
    id: 'effect.hue-shift',
    name: 'Hue Shift',
    category: 'color',
    appliesTo: ['video', 'image'],
    params: [
      { key: 'hue', name: 'Hue (deg)', min: -180, max: 180, step: 1, value: 0 },
    ],
  },
  {
    id: 'effect.temperature',
    name: 'Color Temperature',
    category: 'color',
    appliesTo: ['video', 'image'],
    params: [
      { key: 'temperature', name: 'Warmth', min: -100, max: 100, step: 1, value: 0 },
    ],
  },
  {
    id: 'effect.gaussian-blur',
    name: 'Gaussian Blur',
    category: 'blur',
    appliesTo: ['video', 'image', 'text'],
    params: [
      { key: 'radius', name: 'Radius', min: 0, max: 50, step: 0.5, value: 0 },
    ],
  },
  {
    id: 'effect.vignette',
    name: 'Vignette',
    category: 'stylize',
    appliesTo: ['video', 'image'],
    params: [
      { key: 'strength', name: 'Strength', min: 0, max: 100, step: 1, value: 0 },
    ],
  },
  {
    id: 'effect.grain',
    name: 'Film Grain',
    category: 'stylize',
    appliesTo: ['video', 'image'],
    params: [
      { key: 'amount', name: 'Amount', min: 0, max: 100, step: 1, value: 0 },
    ],
  },
  {
    id: 'effect.sharpen',
    name: 'Sharpen',
    category: 'transform',
    appliesTo: ['video', 'image'],
    params: [
      { key: 'amount', name: 'Amount', min: 0, max: 100, step: 1, value: 0 },
    ],
  },
];

export function getEffect(id) {
  return EFFECTS.find((e) => e.id === id) || null;
}

export function createEffectInstance(id) {
  const def = getEffect(id);
  if (!def) return null;
  return {
    id: def.id,
    name: def.name,
    category: def.category,
    enabled: true,
    params: Object.fromEntries(def.params.map((p) => [p.key, p.value])),
  };
}

export function applyEffectToClip(clip, effectId) {
  if (!clip) return null;
  clip.effects = clip.effects || [];
  const def = getEffect(effectId);
  if (!def) return clip;
  if (!def.appliesTo.includes(clip.type)) return clip;
  if (!clip.effects.some((e) => e.id === effectId)) {
    clip.effects.push(createEffectInstance(effectId));
  }
  return clip;
}

function brightnessFilter(value) {
  return `brightness(${(1 + value / 100).toFixed(3)})`;
}

function contrastFilter(value) {
  return `contrast(${(1 + value / 100).toFixed(3)})`;
}

function saturateFilter(value) {
  return `saturate(${(1 + value / 100).toFixed(3)})`;
}

function hueRotateFilter(value) {
  return `hue-rotate(${value}deg)`;
}

function blurFilter(value) {
  return `blur(${value}px)`;
}

export function buildClipFilter(clip) {
  if (!clip || !Array.isArray(clip.effects) || clip.effects.length === 0) return '';
  const parts = [];
  for (const eff of clip.effects) {
    if (eff.enabled === false) continue;
    const p = eff.params || {};
    switch (eff.id) {
      case 'effect.brightness-contrast':
        if (p.brightness) parts.push(brightnessFilter(Number(p.brightness)));
        if (p.contrast) parts.push(contrastFilter(Number(p.contrast)));
        break;
      case 'effect.saturation':
        if (p.saturation) parts.push(saturateFilter(Number(p.saturation)));
        break;
      case 'effect.hue-shift':
        if (p.hue) parts.push(hueRotateFilter(Number(p.hue)));
        break;
      case 'effect.gaussian-blur':
        if (p.radius) parts.push(blurFilter(Number(p.radius)));
        break;
      default:
        break;
    }
  }
  return parts.join(' ');
}
