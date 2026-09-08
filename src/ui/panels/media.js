import { el, clear } from '../../utils/dom.js';
import { makePanel, panelEmpty } from '../panel.js';
import { formatBytes, formatDuration } from '../../utils/format.js';
import { EVT } from '../../core/eventTypes.js';
import { previewThumbnail } from '../../photo/index.js';

const KIND_GLYPH = {
  video: '▶',
  audio: '♪',
  image: '▣',
  other: '○',
};

function thumbnailFor(item) {
  if (item.kind !== 'image') return null;
  const img = el('img', { alt: '', loading: 'lazy' });
  previewThumbnail(item, 120).then((data) => {
    if (data && img.isConnected) img.src = data;
  });
  return img;
}

function mediaRow(app, item) {
  const thumb = el('div', { class: 'cs-media-item__thumb' });
  if (item.kind === 'image') {
    thumb.appendChild(thumbnailFor(item));
  } else {
    thumb.textContent = KIND_GLYPH[item.kind] || KIND_GLYPH.other;
  }

  const meta = el('div', { class: 'cs-media-item__meta' });
  meta.appendChild(el('div', { class: 'cs-media-item__name', text: item.name, title: item.name }));
  const sub = [];
  sub.push(item.kind);
  if (item.duration) sub.push(formatDuration(item.duration));
  sub.push(formatBytes(item.size));
  if (item.url === null) sub.push('offline');
  meta.appendChild(el('div', { class: 'cs-media-item__sub', text: sub.join(' · ') }));

  const actions = el('div', { class: 'cs-media-item__actions' });
  const toTimeline = el('button', {
    class: 'cs-iconbtn',
    title: 'Add to timeline',
    'aria-label': `Add ${item.name} to timeline`,
    text: '+',
  });
  const remove = el('button', {
    class: 'cs-iconbtn',
    title: 'Remove from library',
    'aria-label': `Remove ${item.name}`,
    text: '×',
  });

  toTimeline.addEventListener('click', () => {
    const addedClip = app.commit(`Add clip "${item.name}"`, () => {
      const clip = app.timeline.addClip(item);
      if (clip) app.store.set('selection', { clipId: clip.id, trackId: clip.trackId });
      return clip;
    });
    if (addedClip) {
      app.setStatus(`Added "${item.name}" to timeline`);
    } else {
      app.setStatus(`Could not add "${item.name}" to timeline`);
    }
  });

  remove.addEventListener('click', () => {
    app.media.remove(item.id);
    app.store.set('mediaCount', app.media.items().length);
    app.setStatus(`Removed "${item.name}" from library`);
  });

  actions.append(toTimeline, remove);

  return el('div', {
    class: `cs-media-item ${item.url ? 'is-online' : 'is-offline'}`,
  }, [thumb, meta, actions]);
}

export function initMediaPanel(app) {
  const headAction = el('button', { class: 'cs-import', text: 'Import Media' });
  const fileInput = el('input', { type: 'file', accept: 'video/*,audio/*,image/*', multiple: 'true' });
  fileInput.style.display = 'none';
  headAction.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    if (fileInput.files.length) {
      const added = await app.media.importFiles(fileInput.files);
      fileInput.value = '';
      app.store.set('mediaCount', app.media.items().length);
      app.setStatus(`Imported ${added.length} media item${added.length === 1 ? '' : 's'}`);
    }
  });

  const { panel, body } = makePanel({
    id: 'media',
    title: 'Media Library',
    headActions: [headAction],
  });
  body.appendChild(panelEmpty('Import video, audio, or images.<br/>Click “Import Media” to begin.'));
  body.appendChild(fileInput);

  const unsubscribe = app.events.on(EVT.MEDIA_ADDED, () => {
    const items = app.media.items();
    clear(body);
    body.appendChild(fileInput);
    if (items.length === 0) {
      body.appendChild(panelEmpty('Import video, audio, or images.<br/>Click “Import Media” to begin.'));
      return;
    }
    const list = el('div', { class: 'cs-media-list' });
    for (const item of items) list.appendChild(mediaRow(app, item));
    body.appendChild(list);
  });

  app.events.on(EVT.MEDIA_REMOVED, () => app.events.emit(EVT.MEDIA_ADDED, {}));
  app.events.on(EVT.MEDIA_CHANGED, () => app.events.emit(EVT.MEDIA_ADDED, {}));

  return { panel, dispose: unsubscribe };
}