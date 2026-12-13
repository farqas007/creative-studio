import { events } from '../core/events.js';
import { EVT } from '../core/eventTypes.js';
import { uid } from '../utils/id.js';
import { logger } from '../utils/logger.js';
import { putBlob, getBlob, deleteBlob } from './mediaStore.js';

const log = logger('media');

export function detectKind(mime = '', name = '') {
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (mime.startsWith('video/') || ['mp4', 'webm', 'mov', 'mkv', 'avi', 'm4v', 'ogv'].includes(ext)) {
    return 'video';
  }
  if (mime.startsWith('audio/') || ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus'].includes(ext)) {
    return 'audio';
  }
  if (mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'avif'].includes(ext)) {
    return 'image';
  }
  return 'other';
}

function readAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function readMetadata(item, url) {
  return new Promise((resolve) => {
    if (item.kind === 'video') {
      const video = document.createElement('video');
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      video.preload = 'metadata';
      video.onloadedmetadata = () => {
        item.duration = video.duration;
        item.dimensions = { width: video.videoWidth, height: video.videoHeight };
        done();
      };
      video.onerror = done;
      video.src = url;
      return;
    }
    if (item.kind === 'audio') {
      const audio = document.createElement('audio');
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      audio.preload = 'metadata';
      audio.onloadedmetadata = () => {
        item.duration = audio.duration;
        done();
      };
      audio.onerror = done;
      audio.src = url;
      return;
    }
    if (item.kind === 'image') {
      const img = new Image();
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      img.onload = () => {
        item.dimensions = { width: img.naturalWidth, height: img.naturalHeight };
        done();
      };
      img.onerror = done;
      img.src = url;
      return;
    }
    resolve();
  });
}

export class MediaManager {
  constructor() {
    this._items = [];
  }

  items() {
    return this._items;
  }

  get(id) {
    return this._items.find((m) => m.id === id) || null;
  }

  getByKind(kind) {
    return this._items.filter((m) => m.kind === kind);
  }

  async importFiles(fileList) {
    const files = [...fileList];
    const added = [];
    for (const file of files) {
      const kind = detectKind(file.type, file.name);
      const item = {
        id: uid('media'),
        name: file.name,
        kind,
        mime: file.type || 'application/octet-stream',
        size: file.size,
        addedAt: Date.now(),
        url: URL.createObjectURL(file),
        duration: null,
        dimensions: null,
        dataUrl: null,
      };

      putBlob(item.id, file).catch(() => {
        log.warn('could not persist media blob to IndexedDB', item.name);
      });

      readMetadata(item, item.url).then(() => {
        events.emit(EVT.MEDIA_CHANGED, { item });
      });

      this._items.push(item);
      added.push(item);
      events.emit(EVT.MEDIA_ADDED, { item });
    }
    log.info(`imported ${added.length} media item(s)`);
    return added;
  }

  async importAsDataUrl(fileList) {
    const files = [...fileList];
    const added = [];
    for (const file of files) {
      const kind = detectKind(file.type, file.name);
      const dataUrl = await readAsDataURL(file);
      const item = {
        id: uid('media'),
        name: file.name,
        kind,
        mime: file.type || 'application/octet-stream',
        size: file.size,
        addedAt: Date.now(),
        url: dataUrl,
        duration: null,
        dimensions: null,
        dataUrl,
      };
      this._items.push(item);
      added.push(item);
      events.emit(EVT.MEDIA_ADDED, { item });
    }
    return added;
  }

  remove(id) {
    const index = this._items.findIndex((m) => m.id === id);
    if (index === -1) return false;
    const [item] = this._items.splice(index, 1);
    if (item.url && !item.dataUrl) URL.revokeObjectURL(item.url);
    deleteBlob(id).catch(() => {});
    events.emit(EVT.MEDIA_REMOVED, { item });
    return true;
  }

  serializeMeta() {
    return this._items.map((m) => ({
      id: m.id,
      name: m.name,
      kind: m.kind,
      mime: m.mime,
      size: m.size,
      addedAt: m.addedAt,
      duration: m.duration ?? null,
      dimensions: m.dimensions ?? null,
    }));
  }

  async restoreFromSerialized(meta) {
    const restorePromises = meta.map(async (m) => {
      const item = {
        id: m.id,
        name: m.name,
        kind: m.kind,
        mime: m.mime,
        size: m.size,
        addedAt: m.addedAt ?? Date.now(),
        duration: m.duration ?? null,
        dimensions: m.dimensions ?? null,
        url: null,
        dataUrl: null,
      };

      try {
        const blob = await getBlob(m.id);
        if (blob && blob.size > 0) {
          item.url = URL.createObjectURL(blob);
        } else {
          log.warn('no blob in IndexedDB for', m.id, m.name);
        }
      } catch (err) {
        log.warn('failed to restore blob for', m.id, m.name, err);
      }

      this._items.push(item);
      return item;
    });

    await Promise.allSettled(restorePromises);

    if (meta.length) events.emit(EVT.MEDIA_CHANGED, { restored: true });
  }

  async revokeAllUrls() {
    for (const item of this._items) {
      if (item.url && !item.dataUrl) {
        URL.revokeObjectURL(item.url);
      }
    }
  }

  clear() {
    const removed = this._items;
    this._items = [];
    for (const item of removed) {
      if (item.url && !item.dataUrl) URL.revokeObjectURL(item.url);
    }
    return removed.length;
  }
}

export function createMediaManager() {
  return new MediaManager();
}
