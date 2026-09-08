import { el, clear } from '../../utils/dom.js';
import { TIMELINE } from '../../core/config.js';
import { EVT } from '../../core/eventTypes.js';
import { formatTimecode } from '../../utils/format.js';

const LABEL_W = 120;

function shortName(name, max = 18) {
  return name.length > max ? `${name.slice(0, max - 1)}…` : name;
}

export function initTimelinePanel(app) {
  const bar = el('div', { class: 'cs-timeline' });

  const undoBtn = el('button', { text: '↩ Undo', title: 'Undo (Ctrl+Z)' });
  const redoBtn = el('button', { text: '↪ Redo', title: 'Redo (Ctrl+Shift+Z)' });
  const addVideoBtn = el('button', { text: '＋ Video Track' });
  const addAudioBtn = el('button', { text: '＋ Audio Track' });

  undoBtn.addEventListener('click', () => app.history.undo());
  redoBtn.addEventListener('click', () => app.history.redo());
  addVideoBtn.addEventListener('click', () => {
    app.commit('Add video track', () => app.timeline.addTrack('video'));
  });
  addAudioBtn.addEventListener('click', () => {
    app.commit('Add audio track', () => app.timeline.addTrack('audio'));
  });

  const head = el('div', { class: 'cs-timeline__head' }, [
    el('span', { class: 'cs-timeline__title', text: 'Timeline' }),
    addVideoBtn,
    addAudioBtn,
    el('span', { style: { flex: '1' } }),
    undoBtn,
    redoBtn,
  ]);

  const body = el('div', { class: 'cs-timeline__body' });
  bar.append(head, body);

  function contentWidth() {
    const duration = Math.max(app.timeline.duration() || 0, 30);
    return Math.round(duration * TIMELINE.pixelsPerSecond);
  }

  function renderRuler() {
    const ruler = el('div', { class: 'cs-ruler' });
    const totalSec = Math.max(Math.ceil(app.timeline.duration() || 0), 30);
    ruler.style.width = `${LABEL_W + contentWidth()}px`;

    for (let s = 0; s <= totalSec; s++) {
      const x = LABEL_W + s * TIMELINE.pixelsPerSecond;
      const tick = el('div', {
        style: {
          position: 'absolute',
          left: `${x}px`,
          top: s % 5 === 0 ? '0' : '8px',
          width: '1px',
          height: s % 5 === 0 ? '22px' : '14px',
          background: s % 5 === 0 ? 'rgba(242,241,250,0.35)' : 'rgba(242,241,250,0.15)',
        },
      });
      ruler.appendChild(tick);
      if (s % 5 === 0) {
        ruler.appendChild(
          el('span', {
            class: 'cs-ruler__label',
            text: formatTimecode(s, 1).slice(3),
            style: {
              position: 'absolute',
              left: `${x + 4}px`,
              top: '3px',
              fontSize: '9px',
              color: 'rgba(242,241,250,0.5)',
              userSelect: 'none',
            },
          })
        );
      }
    }

    ruler.addEventListener('click', (e) => {
      const rect = ruler.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const time = Math.max(0, (x - LABEL_W) / TIMELINE.pixelsPerSecond);
      app.timeline.setCurrentTime(time);
    });
    return ruler;
  }

  function onSelectClip(clip, track) {
    const selection = app.store.get('selection');
    if (selection?.clipId === clip.id) {
      app.store.set('selection', null);
      app.events.emit(EVT.SELECTION_CHANGED, { clipId: null });
    } else {
      app.store.set('selection', { clipId: clip.id, trackId: track.id });
      app.events.emit(EVT.SELECTION_CHANGED, { clipId: clip.id });
    }
  }

  function renderTrack(track) {
    const row = el('div', { class: 'cs-track' });
    row.style.width = `${LABEL_W + contentWidth()}px`;

    const label = el('div', { class: 'cs-track__label' }, [
      el('span', { class: 'cs-track__label-type', text: track.type }),
      el('span', { text: track.name, title: track.name }),
    ]);
    row.appendChild(label);

    const selection = app.store.get('selection');
    for (const clip of track.clips) {
      const left = LABEL_W + clip.start * TIMELINE.pixelsPerSecond;
      const width = Math.max(16, clip.duration * TIMELINE.pixelsPerSecond);
      const kind = ['video', 'audio', 'image', 'text'].includes(clip.type) ? clip.type : 'video';
      const sub = clip.type === 'text' ? `title · ${clip.duration.toFixed(1)}s` : `${clip.duration.toFixed(1)}s`;
      const clipNode = el('div', {
        class: `cs-clip cs-clip--${kind}${selection?.clipId === clip.id ? ' is-selected' : ''}`,
        style: { left: `${left}px`, width: `${width}px` },
        title: `${clip.name}\nstart ${clip.start.toFixed(1)}s · ${clip.duration.toFixed(1)}s`,
      });
      clipNode.appendChild(el('span', { class: 'cs-clip__name', text: shortName(clip.name) }));
      clipNode.appendChild(el('span', { class: 'cs-clip__sub', text: sub }));
      clipNode.addEventListener('click', (e) => {
        e.stopPropagation();
        onSelectClip(clip, track);
      });
      clipNode.addEventListener('dblclick', () => {
        app.timeline.setCurrentTime(clip.start);
      });
      row.appendChild(clipNode);
    }
    return row;
  }

  function renderBody() {
    clear(body);
    body.appendChild(renderRuler());
    const tracksWrap = el('div', { class: 'cs-tracks' });
    tracksWrap.style.width = `${LABEL_W + contentWidth()}px`;
    for (const track of app.timeline.tracks) {
      tracksWrap.appendChild(renderTrack(track));
    }
    body.appendChild(tracksWrap);

    const playhead = el('div', { class: 'cs-playhead' });
    const x = LABEL_W + app.timeline.currentTime * TIMELINE.pixelsPerSecond;
    playhead.style.left = `${x}px`;
    body.appendChild(playhead);
    body.scrollLeft = Math.max(0, x - body.clientWidth / 2);
  }

  function renderHead() {
    undoBtn.disabled = !app.history.canUndo();
    redoBtn.disabled = !app.history.canRedo();
    undoBtn.style.opacity = app.history.canUndo() ? '1' : '0.4';
    redoBtn.style.opacity = app.history.canRedo() ? '1' : '0.4';
  }

  function render() {
    renderHead();
    renderBody();
  }

  app.events.on(EVT.TIMELINE_CHANGED, render);
  app.events.on(EVT.TIMELINE_TIME, (t) => {
    const ph = body.querySelector('.cs-playhead');
    if (ph) ph.style.left = `${LABEL_W + (t?.time ?? app.timeline.currentTime) * TIMELINE.pixelsPerSecond}px`;
  });
  app.events.on(EVT.SELECTION_CHANGED, render);
  app.events.on(EVT.HISTORY_CHANGED, renderHead);

  render();
  return { panel: bar };
}