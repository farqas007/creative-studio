import { el, clear } from '../../utils/dom.js';
import { TIMELINE } from '../../core/config.js';
import { EVT } from '../../core/eventTypes.js';
import { formatTimecode } from '../../utils/format.js';

const LABEL_W = 120;
const SCRUB_EPSILON = 1e-6;
const DRAG_THRESHOLD_PX = 4;

const SNAP_THRESHOLD_SEC = TIMELINE.snapThresholdSec;

function shortName(name, max = 18) {
  return name.length > max ? `${name.slice(0, max - 1)}…` : name;
}

export function initTimelinePanel(app) {
  const bar = el('div', { class: 'cs-timeline' });
  let scrub = null;
  let drag = null;

  function clampSeekTime(time) {
    const max = Math.max(0, app.timeline.duration() || 0);
    return Math.min(Math.max(0, Number(time) || 0), max);
  }

  function timeFromPointer(rulerEl, clientX) {
    const rect = rulerEl.getBoundingClientRect();
    const x = clientX - rect.left;
    return clampSeekTime((x - LABEL_W) / TIMELINE.pixelsPerSecond);
  }

  function snapStart(proposed, excludeClipId) {
    const s = Math.max(0, proposed);
    const candidates = [];
    for (const track of app.timeline.tracks) {
      for (const clip of track.clips) {
        if (clip.id === excludeClipId) continue;
        candidates.push(clip.start);
        candidates.push(clip.start + clip.duration);
      }
    }
    candidates.push(0);
    candidates.push(app.timeline.currentTime);

    let best = null;
    let bestDist = SNAP_THRESHOLD_SEC;
    for (const c of candidates) {
      const dist = Math.abs(s - c);
      if (dist <= bestDist) {
        bestDist = dist;
        best = c;
      }
    }
    return best != null ? best : s;
  }

  function buildDragHandlers(clipNode, clip, track) {
    let dragCaptureHandler = null;
    let suppressClick = false;

    const finishDrag = (e, commit) => {
      if (!drag || e.pointerId !== drag.pointerId) return;
      if (dragCaptureHandler) {
        clipNode.removeEventListener('pointermove', dragCaptureHandler);
        dragCaptureHandler = null;
      }
      if (typeof clipNode.releasePointerCapture === 'function') {
        try {
          clipNode.releasePointerCapture(drag.pointerId);
        } catch { /* noop */ }
      }
      const { originStart, beforeSnapshot, sawMove, lastStart } = drag;
      drag = null;
      const moved = sawMove && Math.abs(lastStart - originStart) > SCRUB_EPSILON;
      if (commit && moved) {
        app.history.push('Move clip', beforeSnapshot);
      }
      suppressClick = moved;
      clipNode.classList.remove('is-dragging');
      if (moved) renderBody();
    };

    const onMove = (e) => {
      if (!drag || e.pointerId !== drag.pointerId) return;
      if (!drag.sawMove && Math.abs(e.clientX - drag.startX) < DRAG_THRESHOLD_PX) return;
      if (!drag.sawMove) {
        drag.sawMove = true;
      }
      const proposed = drag.originStart + (e.clientX - drag.startX) / TIMELINE.pixelsPerSecond;
      const newStart = snapStart(proposed, clip.id);
      drag.lastStart = newStart;
      app.timeline.moveClip(clip.id, newStart);
      clipNode.style.left = `${LABEL_W + newStart * TIMELINE.pixelsPerSecond}px`;
    };

    clipNode.addEventListener('pointerdown', (e) => {
      if (drag || scrub) return;
      e.preventDefault();
      drag = {
        pointerId: e.pointerId,
        clipId: clip.id,
        originStart: clip.start,
        originTrackId: track.id,
        startX: e.clientX,
        sawMove: false,
        beforeSnapshot: app.history.getState(),
        lastStart: clip.start,
      };
      clipNode.classList.add('is-dragging');
      dragCaptureHandler = onMove;
      clipNode.addEventListener('pointermove', onMove);
      if (typeof clipNode.setPointerCapture === 'function') {
        try { clipNode.setPointerCapture(e.pointerId); } catch { /* noop */ }
      }
    });

    clipNode.addEventListener('pointerup', (e) => finishDrag(e, true));
    clipNode.addEventListener('pointercancel', (e) => finishDrag(e, false));

    clipNode.addEventListener('click', (e) => {
      if (drag || suppressClick) {
        suppressClick = false;
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      e.stopPropagation();
      onSelectClip(clip, track);
    });

    clipNode.addEventListener('dblclick', () => {
      app.timeline.setCurrentTime(clip.start);
    });
  }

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

    const finishScrub = (e, commit) => {
      if (!scrub || e.pointerId !== scrub.pointerId) return;
      if (typeof ruler.releasePointerCapture === 'function') {
        try {
          ruler.releasePointerCapture(scrub.pointerId);
        } catch { /* noop */ }
      }
      const { wasPlaying, beforeTime, beforeSnapshot, lastTime } = scrub;
      scrub = null;
      if (commit && Math.abs(lastTime - beforeTime) > SCRUB_EPSILON) {
        app.history.push('Scrub playhead', beforeSnapshot);
      }
      if (wasPlaying) {
        app.timeline.play();
        app.renderer.play();
      }
    };

    ruler.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      scrub = {
        pointerId: e.pointerId,
        wasPlaying: app.timeline.playing,
        beforeTime: app.timeline.currentTime,
        beforeSnapshot: app.history.getState(),
        lastTime: app.timeline.currentTime,
      };
      if (scrub.wasPlaying) {
        app.timeline.pause();
        app.renderer.stop();
      }
      if (typeof ruler.setPointerCapture === 'function') {
        try {
          ruler.setPointerCapture(e.pointerId);
        } catch { /* noop */ }
      }
      const time = timeFromPointer(ruler, e.clientX);
      scrub.lastTime = time;
      app.timeline.setCurrentTime(time);
    });

    ruler.addEventListener('pointermove', (e) => {
      if (!scrub || e.pointerId !== scrub.pointerId) return;
      const time = timeFromPointer(ruler, e.clientX);
      scrub.lastTime = time;
      app.timeline.setCurrentTime(time);
    });

    ruler.addEventListener('pointerup', (e) => finishScrub(e, true));
    ruler.addEventListener('pointercancel', (e) => finishScrub(e, false));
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
      buildDragHandlers(clipNode, clip, track);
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

  app.events.on(EVT.TIMELINE_CHANGED, () => {
    renderHead();
    if (!scrub && !drag) renderBody();
  });
  app.events.on(EVT.TIMELINE_TIME, (t) => {
    const ph = body.querySelector('.cs-playhead');
    if (ph) ph.style.left = `${LABEL_W + (t?.time ?? app.timeline.currentTime) * TIMELINE.pixelsPerSecond}px`;
  });
  app.events.on(EVT.SELECTION_CHANGED, render);
  app.events.on(EVT.HISTORY_CHANGED, renderHead);

  render();
  return { panel: bar };
}