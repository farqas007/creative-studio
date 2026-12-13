import { el, clear } from '../../utils/dom.js';
import { makePanel } from '../panel.js';
import { formatTimecode } from '../../utils/format.js';
import { EVT } from '../../core/eventTypes.js';

export function initMonitorPanel(app) {
  const { panel, body } = makePanel({
    id: 'monitor',
    title: 'Program Monitor',
  });
  body.classList.add('cs-monitor');

  const frame = el('div', { class: 'cs-canvas-frame' });
  const canvas = el('canvas', {});
  frame.appendChild(canvas);

  const stage = el('div', { class: 'cs-monitor__stage' }, [frame]);
  clear(body);
  body.appendChild(stage);

  const timecode = el('span', { class: 'cs-timecode', text: formatTimecode(0) });

  const playBtn = el('button', {
    class: 'cs-transport-btn is-primary',
    title: 'Play / pause (Space)',
    'aria-label': 'Play',
    text: '▶',
  });
  const stopBtn = el('button', {
    class: 'cs-transport-btn',
    title: 'Stop & return to start',
    'aria-label': 'Stop',
    text: '■',
  });
  const homeBtn = el('button', {
    class: 'cs-transport-btn',
    title: 'Go to start (Home)',
    'aria-label': 'Home',
    text: '⟲',
  });
  const fitBtn = el('button', {
    class: 'cs-transport-btn',
    title: 'Refit monitor',
    'aria-label': 'Refit',
    text: '↔',
  });

  const transport = el('div', { class: 'cs-monitor__transport' }, [
    playBtn,
    stopBtn,
    homeBtn,
    fitBtn,
    timecode,
  ]);
  panel.appendChild(transport);

  const syncTransport = () => {
    playBtn.textContent = app.timeline.playing ? '❚❚' : '▶';
    playBtn.title = app.timeline.playing ? 'Pause (Space)' : 'Play (Space)';
  };
  app.events.on(EVT.TIMELINE_PLAY, syncTransport);
  app.events.on(EVT.TIMELINE_PAUSE, syncTransport);

  playBtn.addEventListener('click', () => {
    if (app.timeline.playing) {
      app.timeline.pause();
      app.renderer.stop();
      app.renderer.drawFrame({ time: app.timeline.currentTime, playing: false });
    } else {
      app.timeline.play();
      app.renderer.play();
    }
    syncTransport();
  });

  stopBtn.addEventListener('click', () => {
    app.timeline.pause();
    app.renderer.stop();
    app.timeline.setCurrentTime(0);
    app.renderer.drawFrame({ time: 0, playing: false });
    syncTransport();
    playBtn.textContent = '▶';
  });

  homeBtn.addEventListener('click', () => {
    app.timeline.pause();
    app.timeline.setCurrentTime(0);
    app.renderer.drawFrame({ time: 0, playing: false });
    syncTransport();
    playBtn.textContent = '▶';
  });

  fitBtn.addEventListener('click', () => {
    app.renderer.resize();
    app.renderer.drawFrame({ time: app.timeline.currentTime });
  });

  const onTime = ({ time }) => {
    timecode.textContent = formatTimecode(time, app.project.settings.frameRate);
    if (!app.timeline.playing) {
      app.renderer.drawFrame({ time, playing: false });
    }
  };
  app.events.on(EVT.TIMELINE_TIME, onTime);
  app.events.on(EVT.TIMELINE_SEEK, onTime);

  app.events.on(EVT.TIMELINE_CHANGED, () => {
    timecode.textContent = formatTimecode(app.timeline.currentTime, app.project.settings.frameRate);
    if (!app.timeline.playing) {
      app.renderer.drawFrame({ time: app.timeline.currentTime, playing: false });
    }
  });

  app.renderer.attach(canvas);

  if (typeof ResizeObserver !== 'undefined') {
    // Observe the canvas itself: it is created (and attached) before the panel
    // exists in the DOM, so the initial renderer.resize() bails on a 0 rect.
    // A ResizeObserver notification means the canvas's layout size changed, so
    // always re-sync the backing resolution and repaint. renderer.resize() is
    // idempotent (it only rewrites canvas.width/height when they differ). The
    // canvas backing also cannot feed back into layout: min-width:0/min-height:0
    // and the grid tracks use minmax(0, 1fr) (see main.css), so the observe ->
    // resize -> layout-change loop is structurally impossible.
    const ro = new ResizeObserver(() => {
      app.renderer.resize();
      app.renderer.drawFrame({ time: app.timeline.currentTime, playing: false });
    });
    ro.observe(canvas);
  }

  app.renderer.drawFrame({ time: app.timeline.currentTime, playing: false });

  return { panel };
}