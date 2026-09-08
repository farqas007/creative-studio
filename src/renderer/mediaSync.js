import { logger } from '../utils/logger.js';

const log = logger('media-sync');

const SEEK_EPSILON_SECONDS = 0.05;
const DRIFT_THRESHOLD_SECONDS = 0.25;

export class MediaSync {
  constructor({ media = null, onReady = null } = {}) {
    this._media = media;
    this._onReady = onReady;
    this._onFrame = null;
    this._elements = new Map();
    this._ready = new Map();
    this._playing = false;
  }

  get isPlaying() {
    return this._playing;
  }

  setReadyHandler(fn) {
    this._onReady = fn;
    return this;
  }

  setFrameHandler(fn) {
    this._onFrame = fn;
    return this;
  }

  _notifyFrame(mediaId) {
    if (this._onFrame) this._onFrame(mediaId);
  }

  _handleReady(mediaId, element) {
    this._ready.set(mediaId, true);
    if (this._onReady) this._onReady({ mediaId, element });
    this._notifyFrame(mediaId);
  }

  getElement(media) {
    if (!media || !media.id) return null;
    const cached = this._elements.get(media.id);
    if (cached) return cached.el;
    const url = media.url || media.dataUrl;
    if (!url) return null;

    let el;
    if (media.kind === 'image') {
      el = new Image();
      el.onload = () => this._handleReady(media.id, el);
      el.onerror = () => log.warn('image failed to load', media.name);
      el.src = url;
    } else if (media.kind === 'video' || media.kind === 'audio') {
      if (typeof document === 'undefined') return null;
      el = document.createElement(media.kind);
      el.preload = 'auto';
      el.addEventListener('loadeddata', () => this._handleReady(media.id, el));
      el.addEventListener('seeked', () => this._notifyFrame(media.id));
      el.addEventListener('error', () => log.warn(`${media.kind} failed to load`, media.name));
      el.src = url;
    } else {
      return null;
    }

    this._elements.set(media.id, { el, kind: media.kind });
    this._ready.set(media.id, false);
    return el;
  }

  isReady(mediaId) {
    return this._ready.get(mediaId) === true;
  }

  sourceTime(clip, time) {
    const inPoint = Number.isFinite(clip.in) ? clip.in : 0;
    const local = Math.max(0, time - (clip.start || 0));
    return Math.max(0, inPoint + local);
  }

  syncClip(clip, time, { force = false } = {}) {
    if (!clip || !clip.sourceId || !this._media) return;
    const media = this._media.get(clip.sourceId);
    if (!media) return;
    const entry = this._elements.get(media.id);
    if (!entry || entry.kind === 'image') return;
    const el = entry.el;
    if (typeof el.currentTime !== 'number') return;
    const target = this.sourceTime(clip, time);
    const current = el.currentTime;
    const threshold = this._playing && !force ? DRIFT_THRESHOLD_SECONDS : SEEK_EPSILON_SECONDS;
    if (Math.abs(current - target) > threshold) {
      el.currentTime = target;
    }
  }

  syncActive(timeline, time, opts = {}) {
    if (!timeline || !this._media) return;
    for (const track of timeline.tracks) {
      for (const clip of track.clips) {
        if (!clip.sourceId) continue;
        if (time < clip.start || time >= clip.start + clip.duration) continue;
        const media = this._media.get(clip.sourceId);
        if (!media) continue;
        const el = this.getElement(media);
        if (!el) continue;
        this.syncClip(clip, time, opts);
      }
    }
  }

  play() {
    this._playing = true;
    for (const [, entry] of this._elements) {
      if (entry.kind === 'image') continue;
      if (typeof entry.el.play !== 'function') continue;
      try {
        const result = entry.el.play();
        if (result && typeof result.catch === 'function') {
          result.catch((err) => log.warn(`play blocked: ${err?.name || err}`));
        }
      } catch (err) {
        log.warn(`play error: ${err?.name || err}`);
      }
    }
  }

  pause() {
    this._playing = false;
    for (const [, entry] of this._elements) {
      if (typeof entry.el.pause !== 'function') continue;
      entry.el.pause();
    }
  }

  dispose(mediaId) {
    const entry = this._elements.get(mediaId);
    if (entry) {
      try {
        if (typeof entry.el.pause === 'function') entry.el.pause();
        if (entry.kind === 'image') {
          entry.el.onload = null;
          entry.el.onerror = null;
        }
        if (typeof entry.el.removeAttribute === 'function') entry.el.removeAttribute('src');
        if (typeof entry.el.load === 'function') entry.el.load();
      } catch (err) {
        log.warn('dispose error', err);
      }
      this._elements.delete(mediaId);
    }
    this._ready.delete(mediaId);
  }

  disposeAll() {
    for (const id of [...this._elements.keys()]) this.dispose(id);
  }
}

export function createMediaSync(opts = {}) {
  return new MediaSync(opts);
}