import { el } from '../../utils/dom.js';
import { EVT } from '../../core/eventTypes.js';
import { APP } from '../../core/config.js';
import { formatTimecode } from '../../utils/format.js';

export function initStatusBar(app) {
  const msg = el('span', { class: 'cs-statusbar__msg', text: 'Ready' });
  const tool = el('span', { class: 'cs-pill', text: 'select' });
  const media = el('span', { class: 'cs-pill', text: '0 media' });
  const time = el('span', { class: 'cs-pill mono', text: '00:00:00:00' });
  const version = el('span', { class: 'cs-pill', text: `v${APP.version}` });

  const bar = el('div', { class: 'cs-statusbar' }, [msg, el('span', { style: { flex: '1' } }), tool, media, time, version]);

  let timer = null;
  app.events.on(EVT.STATUS, ({ msg: text, ms = 4000 }) => {
    msg.textContent = text;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      msg.textContent = 'Ready';
    }, ms);
  });

  app.events.on(EVT.TOOL_CHANGED, ({ tool: name }) => {
    tool.textContent = name;
  });

  app.events.on(EVT.TIMELINE_TIME, ({ time: seconds }) => {
    time.textContent = formatTimecode(seconds, app.project.settings.frameRate);
  });

  app.store.subscribe((path, value) => {
    if (path === 'mediaCount') media.textContent = `${value} media`;
  });

  return bar;
}