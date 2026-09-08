export const APP = {
  name: 'Creative Studio',
  shortName: 'CS',
  version: '0.1.0',
  phase: 'foundation',
  author: 'Creative Studio Team',
};

export const UI = {
  menuBarHeight: '30px',
  toolbarHeight: '42px',
  statusBarHeight: '24px',
  timelineHeight: '260px',
};

export const PROJECT = {
  storageKey: 'creative-studio.project.v1',
  defaultName: 'Untitled Project',
  defaults: {
    lastModified: () => Date.now(),
    settings: {
      frameRate: 30,
      width: 1920,
      height: 1080,
      backgroundColor: '#05050a',
    },
  },
};

export const TIMELINE = {
  defaultVideoTracks: 1,
  defaultAudioTracks: 1,
  pixelsPerSecond: 40,
  rowHeight: 44,
  rulerHeight: 22,
  historyLimit: 50,
  snapThresholdSec: 0.05,
};

export const CLIP = {
  defaultImageDuration: 5,
  defaultTextDuration: 5,
};

export const STORAGE = {
  enabled: typeof localStorage !== 'undefined',
  key: PROJECT.storageKey,
};