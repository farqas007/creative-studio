import { el } from '../utils/dom.js';
import { renderMenuBar } from './panels/menuBar.js';
import { renderToolbar } from './panels/toolbar.js';
import { initMediaPanel } from './panels/media.js';
import { initMonitorPanel } from './panels/monitor.js';
import { initInspectorPanel } from './panels/inspector.js';
import { initTimelinePanel } from './panels/timeline.js';
import { initStatusBar } from './panels/statusBar.js';
import { EVT } from '../core/eventTypes.js';
import { TOOLS } from './panels/toolbar.js';
import { listShortcuts } from '../core/shortcuts.js';
import { Project } from '../project/index.js';
import { logger } from '../utils/logger.js';

const log = logger('ui');

function buildWorkspace(app) {
  const media = initMediaPanel(app);
  const monitor = initMonitorPanel(app);
  const inspector = initInspectorPanel(app);
  const workspace = el('div', { class: 'cs-workspace' }, [
    media.panel,
    monitor.panel,
    inspector.panel,
  ]);
  return workspace;
}

function buildTimeline(app) {
  const timeline = initTimelinePanel(app);
  return timeline.panel;
}

function buildStatusBar(app) {
  return initStatusBar(app);
}

function wireMenus(app, root) {
  app.events.on('ui:menu', (detail) => {
    const action = detail?.action;
    switch (action) {
      case 'new-project': {
        const confirmReset = !app.history.canUndo() || confirm('Create a new project? Current unsaved edits will be kept in the Last Save until overwritten.');
        if (!confirmReset) return;
        app.timeline.pause();
        app.timeline.tracks = [];
        app.timeline.setupDefaults();
        app.timeline.setCurrentTime(0);
        app.project.newProject();
        app.project.attachTimeline(app.timeline);
        app.media.clear();
        app.mediaSync?.disposeAll();
        app.history.clear();
        app.store.set('selection', null);
        app.store.set('mediaCount', 0);
        app.setStatus('New project created');
        break;
      }
      case 'load-project': {
        const saved = Project.loadFromStorage();
        if (!saved) {
          app.setStatus('No saved project found');
          break;
        }
        (async () => {
          try {
            app.timeline.pause();
            app.timeline.tracks = [];
            app.project.deserialize(saved);
            app.timeline.load(saved.timeline);
            app.timeline.setCurrentTime(saved.timeline.currentTime || 0);
            app.media.clear();
            app.mediaSync?.disposeAll();
            app.store.set('mediaCount', 0);
            app.store.set('selection', null);
            app.history.clear();
            app.setStatus(`Restoring project "${app.project.name}"…`);
            await app.media.restoreFromSerialized(saved.media || []);
            app.store.set('mediaCount', app.media.items().length);
            const offline = app.media.items().filter((m) => !m.url);
            if (offline.length) {
              app.setStatus(`Restored "${app.project.name}" — ${offline.length} media file(s) offline (re-import to restore)`, 5000);
            } else {
              app.setStatus(`Restored project "${app.project.name}"`);
            }
          } catch (err) {
            log.error('load failed', err);
            app.setStatus('Could not restore project');
          }
        })();
        break;
      }
      case 'toggle-timeline': {
        root.classList.toggle('has-timeline');
        app.renderer.resize();
        break;
      }
      case 'fit-monitor':
        app.renderer.resize();
        app.renderer.drawFrame({ time: app.timeline.currentTime, playing: false });
        break;
      case 'shortcuts': {
        const lines = listShortcuts();
        const text = lines.map((s) => `${s.accelerator}\t—\t${s.description}`).join('\n');
        app.setStatus(text || 'No shortcuts registered', 6000);
        log.info(text);
        break;
      }
      default:
        break;
    }
  });

  app.events.on(EVT.TOOL_CHANGED, ({ tool }) => {
    root.dataset.tool = tool || 'select';
  });
}

export function createUI(app) {
  let root = null;

  function render() {
    root = document.getElementById('app') || document.body;
    root.className = 'cs-root has-timeline';
    root.dataset.tool = 'select';
    clearRoot(root);

    const menuBar = renderMenuBar(root, app);
    const toolbar = renderToolbar(root, app);

    const workspace = buildWorkspace(app);

    const statusBar = buildStatusBar(app);
    const timelineBar = buildTimeline(app);

    root.append(menuBar, toolbar, workspace, timelineBar, statusBar);
    wireMenus(app, root);

    app.events.emit(EVT.UI_READY, {});
    return root;
  }

  return {
    render,
    get root() {
      return root;
    },
  };
}

function clearRoot(root) {
  while (root.firstChild) root.removeChild(root.firstChild);
}

export { TOOLS };