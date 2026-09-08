export const TRANSITIONS = [
  {
    id: 'transition.none',
    name: 'None (Cut)',
    type: 'cut',
    defaultDuration: 0,
  },
  {
    id: 'transition.crossfade',
    name: 'Crossfade',
    type: 'dissolve',
    defaultDuration: 0.5,
  },
  {
    id: 'transition.dip-to-black',
    name: 'Dip to Black',
    type: 'dissolve',
    defaultDuration: 0.5,
  },
  {
    id: 'transition.wipe-left',
    name: 'Wipe Left',
    type: 'wipe',
    defaultDuration: 0.5,
  },
  {
    id: 'transition.wipe-right',
    name: 'Wipe Right',
    type: 'wipe',
    defaultDuration: 0.5,
  },
  {
    id: 'transition.iris',
    name: 'Iris',
    type: 'iris',
    defaultDuration: 0.4,
  },
];

export function getTransition(id) {
  return TRANSITIONS.find((t) => t.id === id) || null;
}

export function attachTransition(clip, transitionId, duration) {
  if (!clip) return null;
  const def = getTransition(transitionId);
  if (!def) return clip;
  clip.transition = {
    id: def.id,
    name: def.name,
    type: def.type,
    duration: duration ?? def.defaultDuration,
  };
  return clip;
}

export function detachTransition(clip) {
  if (clip) clip.transition = null;
  return clip;
}