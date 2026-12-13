import { APP, TIMELINE } from './config.js';
import { events } from './events.js';
import { EVT } from './eventTypes.js';
import { store } from './state.js';
import { initShortcuts, registerShortcut } from './shortcuts.js';
import { createMediaManager } from '../media/index.js';
import { createProject, Project } from '../project/index.js';
import { createTimeline } from '../timeline/index.js';
import { createHistory } from '../history/index.js';
import { createRenderer } from '../renderer/index.js';
import { createMediaSync } from '../renderer/mediaSync.js';
import {
  exportProjectJSON,
  EXPORT_FORMATS,
  exportVideo,
  cancelVideoExport,
  downloadVideoBlob,
  isVideoFormatSupported,
  getPendingDownload,
  retryDownload,
  clearPendingDownload,
} from '../export/index.js';
import { createUI } from '../ui/index.js';
import { logger } from '../utils/logger.js';

const log = logger('bootstrap');

function currentSnapshot(timeline, storeRef) {
  return {
    timeline: timeline ? timeline.serialize() : { tracks: [], currentTime: 0, playing: false },
    selection: storeRef.get('selection'),
  };
}

export function createApp() {
  const media = createMediaManager();
  const project = createProject();
  const timeline = createTimeline();
  const renderer = createRenderer();
  const mediaSync = createMediaSync({ media });

  project.newProject();
  timeline.setupDefaults();
  project.attachTimeline(timeline);

  const history = createHistory({
    limit: TIMELINE.historyLimit,
    getState: () => currentSnapshot(timeline, store),
  });

  history.applySnapshot = (snapshot) => {
    timeline.load(snapshot.timeline);
    store.set('selection', snapshot.selection);
    store.set('timelineRevision', timeline.revision);
  };

  const app = {
    media,
    project,
    timeline,
    history,
    renderer,
    mediaSync,
    store,
    events,
    export: {
      formats: EXPORT_FORMATS,
      projectJSON: (filename) => {
        project.mediaMeta = media.serializeMeta();
        return exportProjectJSON(project.serialize(), filename);
      },
      exportVideo: (opts = {}) =>
        exportVideo({
          timeline,
          media: media.items(),
          mediaSync,
          fps: project.settings.frameRate,
          ...opts,
        }),
      isFormatSupported: (format) => isVideoFormatSupported(format),
      pendingDownload: () => getPendingDownload(),
      retryDownload: () => retryDownload(),
      clearPendingDownload: () => clearPendingDownload(),
      cancelVideoExport,
      downloadVideoBlob,
    },
    setStatus: (msg, ms = 3000) => events.emit(EVT.STATUS, { msg, ms }),
    commit: (label, mutate) => {
      const before = history.getState();
      const result = mutate();
      history.push(label, before);
      return result;
    },
    snapshotNow: () => history.getState(),
    saveProject: () => {
      project.mediaMeta = media.serializeMeta();
      const saved = project.saveToStorage();
      app.setStatus(saved ? `Project "${project.name}" saved` : 'Failed to save project', 2500);
      return saved;
    },
  };

  return app;
}

export async function loadSavedProject(app) {
  const saved = Project.loadFromStorage();
  if (!saved) return false;
  try {
    app.project.deserialize(saved);
    app.timeline.load(saved.timeline);
    store.set('mediaCount', 0);
    app.store.set('project.name', app.project.name);
    app.store.set('timelineRevision', app.timeline.revision);
    app.setStatus(`Restoring project "${app.project.name}"…`);
    await app.media.restoreFromSerialized(saved.media || []);
    app.store.set('mediaCount', app.media.items().length);
    const offline = app.media.items().filter((m) => !m.url);
    if (offline.length) {
      app.setStatus(`Restored "${app.project.name}" — ${offline.length} media file(s) offline (re-import to restore)`, 5000);
    } else {
      app.setStatus(`Restored project "${app.project.name}"`);
    }
    return true;
  } catch (err) {
    log.error('could not restore saved project', err);
    return false;
  }
}

export function bootstrap() {
  const app = createApp();

  registerShortcut('Mod+Z', () => app.history.undo(), {
    id: 'undo',
    description: 'Undo',
  });
  registerShortcut('Mod+Shift+Z', () => app.history.redo(), {
    id: 'redo',
    description: 'Redo',
  });
  registerShortcut('Mod+Y', () => app.history.redo(), {
    id: 'redo-alt',
    description: 'Redo (alternate)',
  });
  registerShortcut('Mod+S', () => app.saveProject(), {
    id: 'save',
    description: 'Save project',
  });
  registerShortcut('Space', (e) => {
    app.timeline.togglePlay();
    return true;
  }, {
    id: 'play-toggle',
    description: 'Play / pause',
  });
  registerShortcut('Home', () => {
    app.timeline.pause();
    app.timeline.setCurrentTime(0);
  }, {
    id: 'home',
    description: 'Go to start',
  });
  registerShortcut('Delete', () => {
    const selection = app.store.get('selection');
    if (selection?.clipId) {
      const found = app.timeline.findClip(selection.clipId);
      if (found) {
        app.commit('Delete clip', () => {
          app.timeline.removeClip(selection.clipId);
          app.store.set('selection', null);
        });
      }
    }
  }, {
    id: 'delete-clip',
    description: 'Delete selected clip',
  });

  loadSavedProject(app).catch((err) => {
    log.warn('saved project restore failed', err);
  });

  window.addEventListener('beforeunload', () => {
    app.media.revokeAllUrls().catch(() => {});
  });

  const ui = createUI(app);

  app.renderer.setTickHandler((dt) => {
    if (app.timeline.playing) app.timeline.tick(dt);
  });

  events.on(EVT.MEDIA_REMOVED, ({ item }) => app.mediaSync.dispose(item.id));
  events.on(EVT.TIMELINE_PLAY, () => {
    app.mediaSync.play();
    app.renderer.play();
  });
  events.on(EVT.TIMELINE_PAUSE, () => {
    app.mediaSync.pause();
    app.renderer.stop();
    app.renderer.drawFrame({ time: app.timeline.currentTime, playing: false });
  });

  app.mediaSync.setFrameHandler(() => {
    if (app.timeline && !app.timeline.playing && app.renderer) {
      app.renderer.drawFrame({ time: app.timeline.currentTime, playing: false });
    }
  });

  app.renderer.setState({
    timeline: app.timeline,
    media: app.media.items(),
    mediaSync: app.mediaSync,
    fps: app.project.settings.frameRate,
  });

  initShortcuts();
  ui.render();

  store.set('app.ready', true);
  store.set('mediaCount', app.media.items().length);
  store.set('history.canUndo', app.history.canUndo());
  store.set('history.canRedo', app.history.canRedo());

  app.events.emit(EVT.APP_READY, { app });
  log.info(`${APP.name} ${APP.version} started (${APP.phase} phase)`);
  return app;
}

export default bootstrap;