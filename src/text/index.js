import { CLIP } from '../core/config.js';
import { uid } from '../utils/id.js';

export const TITLE_PRESETS = [
  {
    id: 'title.centered',
    name: 'Centered Title',
    align: 'center',
    vertical: 'middle',
  },
  {
    id: 'title.lowerThird',
    name: 'Lower Third',
    align: 'left',
    vertical: 'bottom',
  },
  {
    id: 'title.headline',
    name: 'Headline',
    align: 'center',
    vertical: 'top',
  },
  {
    id: 'title.credits',
    name: 'Credits Roll',
    align: 'center',
    vertical: 'middle',
  },
  {
    id: 'title.caption',
    name: 'Caption',
    align: 'center',
    vertical: 'bottom',
  },
];

export const DEFAULT_TEXT_STYLE = {
  fontFamily: 'system-ui',
  fontSize: 48,
  fontWeight: '700',
  color: '#ffffff',
  background: null,
  align: 'center',
  vertical: 'middle',
  letterSpacing: 0,
  opacity: 1,
};

export function getTitlePreset(id) {
  return TITLE_PRESETS.find((p) => p.id === id) || TITLE_PRESETS[0];
}

export function createTextClip(text = 'Title', { start = 0, duration = CLIP.defaultTextDuration, presetId } = {}) {
  const preset = getTitlePreset(presetId);
  return {
    id: uid('clip'),
    type: 'text',
    sourceId: null,
    name: text.length > 24 ? `${text.slice(0, 24)}…` : text,
    start,
    duration,
    in: 0,
    out: duration,
    content: text,
    style: {
      ...DEFAULT_TEXT_STYLE,
      align: preset.align,
      vertical: preset.vertical,
    },
    presetId: preset.id,
  };
}

export function updateTextClip(clip, patch) {
  if (!clip) return null;
  if (patch.content != null) {
    clip.content = patch.content;
    clip.name = patch.content.length > 24 ? `${patch.content.slice(0, 24)}…` : patch.content;
  }
  if (patch.style) clip.style = { ...clip.style, ...patch.style };
  if (patch.presetId) clip.presetId = patch.presetId;
  return clip;
}