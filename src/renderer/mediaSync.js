import { logger } from '../utils/logger.js';

const log = logger('media-sync');

const SEEK_EPSILON_SECONDS = 0.05;

// HTMLMediaElement readyState thresholds:
//   HAVE_METADATA   (1) - enough to seek (duration known)
//   HAVE_CURRENT_DATA(2) - current frame/first frame available, safe to play & draw
const SEEKABLE_READY_STATE = 1;
const PLAYABLE_READY_STATE = 2;

// Bounds for how long we will wait for a media seek to settle during export
// before giving up on that element for the current frame. Prevents one stuck
// media element from freezing the entire export forever.
const EXPORT_SEEK_TIMEOUT_MS = 1500;

export class MediaSync {
  constructor({ media = null, onReady = null } = {}) {
    this._media = media;
    this._onReady = onReady;
    this._onFrame = null;
    this._elements = new Map();
    this._ready = new Map();
    this._pendingSeek = new Map();
    this._activeIds = new Set();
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

  notifyFrame(mediaId) {
    if (this._onFrame) this._onFrame(mediaId);
  }

  _handleReady(mediaId, element) {
    this._ready.set(mediaId, true);

    const pending = this._pendingSeek.get(mediaId);
    if (pending != null) {
      this._pendingSeek.delete(mediaId);
      try {
        if (typeof element.currentTime === 'number' && Number.isFinite(pending)) {
          element.currentTime = pending;
        }
      } catch (err) {
        log.warn('seek after ready failed', err?.name || err?.message || err);
      }
    }

    if (this._onReady) this._onReady({ mediaId, element });
    this.notifyFrame(mediaId);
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
      // Metadata is enough to start seeking; current-data means we can play/draw.
      el.addEventListener('loadedmetadata', () => {
        this.notifyFrame(media.id);
        this._seekToPending(media.id, el);
      });
      el.addEventListener('loadeddata', () => this._handleReady(media.id, el));
      el.addEventListener('seeked', () => this.notifyFrame(media.id));
      el.addEventListener('error', () => log.warn(`${media.kind} failed to load`, media.name));
      el.src = url;
    } else {
      return null;
    }

    this._elements.set(media.id, { el, kind: media.kind });
    this._ready.set(media.id, false);
    return el;
  }

  _seekToPending(mediaId, element) {
    const pending = this._pendingSeek.get(mediaId);
    if (pending == null) return;
    this._pendingSeek.delete(mediaId);
    if (typeof element.currentTime !== 'number' || !Number.isFinite(pending)) return;
    try {
      element.currentTime = pending;
    } catch (err) {
      log.warn('seek failed', err?.name || err?.message || err);
    }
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
    if (el.error) return;

    const target = this.sourceTime(clip, time);
    const readyState = typeof el.readyState === 'number' ? el.readyState : 0;

    // Cannot reliably seek before we have at least duration metadata. Remember
    // the requested time and apply it as soon as the element becomes seekable.
    if (readyState < SEEKABLE_READY_STATE) {
      this._pendingSeek.set(media.id, target);
      return;
    }

    // During continuous playback, do NOT re-seek the element every frame. Each
    // `currentTime` assignment issues an async seek that interrupts the element's
    // own playback clock, so per-frame drift-corrective seeking keeps a starting
    // or throttled video pinned back to the timeline target and appears frozen.
    // Only force-seek on explicit clip entry (force=true) or when not playing
    // (scrub/seek), so the visible frame is positioned correctly.
    if (this._playing && !force) return;

    const current = el.currentTime;
    const threshold = SEEK_EPSILON_SECONDS;
    if (Math.abs(current - target) > threshold) {
      try {
        el.currentTime = target;
      } catch (err) {
        log.warn(`${media.kind} seek failed`, err?.name || err?.message || err);
      }
    }
  }

  _playElement(mediaId) {
    const entry = this._elements.get(mediaId);
    if (!entry || entry.kind === 'image') return;
    const el = entry.el;
    if (typeof el.play !== 'function') return;
    if (typeof el.paused === 'boolean' && !el.paused) return;
    if (typeof el.readyState === 'number' && el.readyState < PLAYABLE_READY_STATE) return;
    try {
      const result = el.play();
      if (result && typeof result.catch === 'function') {
        result.catch((err) => log.warn(`play blocked/errored: ${err?.name || err?.message || err}`));
      }
    } catch (err) {
      log.warn(`play error: ${err?.name || err?.message || err}`);
    }
  }

  _pauseElement(mediaId) {
    const entry = this._elements.get(mediaId);
    if (!entry || entry.kind === 'image') return;
    const el = entry.el;
    if (typeof el.pause !== 'function') return;
    if (typeof el.paused === 'boolean' && el.paused) return;
    el.pause();
  }

  syncActive(timeline, time, opts = {}) {
    if (!timeline || !this._media) return;
    const previous = this._activeIds;
    const activeNow = new Set();

    for (const track of timeline.tracks) {
      for (const clip of track.clips) {
        if (!clip.sourceId) continue;
        if (time < clip.start || time >= clip.start + clip.duration) continue;
        const media = this._media.get(clip.sourceId);
        if (!media) continue;
        activeNow.add(media.id);
        const el = this.getElement(media);
        if (!el) continue;
        // Force-seek when a clip first enters the playhead (position the correct
        // source frame). Continuation within the same clip is left to play
        // naturally; syncClip skips seeking during continuous playback.
        const entering = !previous.has(media.id);
        this.syncClip(clip, time, { force: entering });
      }
    }

    // Pause any element that was active a moment ago but is no longer under the
    // playhead, so switching clips never leaves a previous video playing.
    for (const id of previous) {
      if (!activeNow.has(id)) this._pauseElement(id);
    }
    this._activeIds = activeNow;

    // Drive playback ONLY for the active clips while the timeline is playing.
    if (this._playing) {
      for (const id of activeNow) this._playElement(id);
    }
  }

  play() {
    this._playing = true;
    // Start any currently-active, ready media elements synchronously. This runs
    // inside the user's Play button / Space keydown activation, so browser
    // autoplay policy allows audible media to start -- unlike deferring the
    // play() to the requestAnimationFrame render loop, which is outside the
    // user-activation window and would be rejected with NotAllowedError.
    // The render loop remains responsible for timeline progression and frames.
    for (const id of [...this._activeIds]) {
      this._playElement(id);
    }
  }

  pause() {
    this._playing = false;
    for (const id of [...this._activeIds]) this._pauseElement(id);
    this._activeIds.clear();
  }

  // ---- Export-specific synchronization --------------------------------
  // The exporter drives a deterministic frame clock (frame / fps). It must
  // not rely on the browser's normal playback clock, so these methods force a
  // seek to the exact timeline-derived source time and WAIT for the seeked
  // frame to settle before the exporter draws/captures the frame.

  pauseAllElements() {
    if (!this._elements) return;
    for (const id of [...this._elements.keys()]) this._pauseElement(id);
    this._activeIds.clear();
  }

  activeClipsAt(timeline, time) {
    const clips = [];
    if (!timeline || !Array.isArray(timeline.tracks)) return clips;
    for (const track of timeline.tracks) {
      if (track.type !== 'video') continue;
      for (const clip of track.clips) {
        if (!clip || clip.type === 'text') continue;
        if (time >= clip.start && time < clip.start + clip.duration) {
          clips.push(clip);
        }
      }
    }
    return clips;
  }

  // Force-seek a media element to the exact source time for clip at timeline
  // time. Unlike syncClip (which skips seeking during continuous playback),
  // this is used by the frame-based exporter and always aligns the element.
  //   pause:    true  -> pause element after seeking (deterministic video-only)
  //   maxDrift: allowed |current-target| before a seek is issued. During live
  //             audio capture we let elements play and only correct real drift,
  //             so per-frame seeks do not glitch the captured audio stream.
  syncForExport(clip, time, { pause = true, maxDrift = 0 } = {}) {
    if (!clip || !clip.sourceId || !this._media) return;
    const media = this._media.get(clip.sourceId);
    if (!media) return;
    const entry = this._elements.get(media.id);
    if (!entry || entry.kind === 'image') return;
    const el = entry.el;
    if (typeof el.currentTime !== 'number') return;
    if (el.error) return;

    const target = this.sourceTime(clip, time);
    const readyState = typeof el.readyState === 'number' ? el.readyState : 0;
    if (readyState < SEEKABLE_READY_STATE) {
      this._pendingSeek.set(media.id, target);
      return;
    }
    if (pause) {
      try { el.pause(); } catch {}
    }
    const drift = Math.abs(el.currentTime - target);
    if (drift > maxDrift) {
      try {
        el.currentTime = target;
      } catch (err) {
        log.warn(`${media.kind} export seek failed`, err?.name || err?.message || err);
      }
    }
  }

  // Resolves when the element's current frame is within `tolerance` of the target
  // (or a seek landed, or the bounded timeout elapsed). Uses a short poll rather
  // than relying on a seeked event alone: during a live audio capture elements
  // keep playing, so the exporter must not stall waiting for a seek that was
  // intentionally skipped because the element already tracks the export clock.
  waitForExportFrame(mediaId, target, { timeoutMs = EXPORT_SEEK_TIMEOUT_MS, tolerance = 0.5 / 60 } = {}) {
    return new Promise((resolve) => {
      const entry = this._elements.get(mediaId);
      if (!entry || entry.kind === 'image') {
        resolve(true);
        return;
      }
      const el = entry.el;
      if (typeof el.currentTime !== 'number') {
        resolve(true);
        return;
      }
      const atTarget = () => Math.abs(el.currentTime - target) <= tolerance;
      if (atTarget()) {
        resolve(true);
        return;
      }

      let done = false;
      let tick = 0;
      const timer = setTimeout(() => finish(false), timeoutMs);
      const finish = (ok) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        el.removeEventListener('seeked', onSeeked);
        el.removeEventListener('error', onError);
        resolve(ok);
      };
      const onSeeked = () => finish(true);
      const onError = () => finish(false);
      el.addEventListener('seeked', onSeeked);
      el.addEventListener('error', onError);

      const poll = () => {
        if (done) return;
        tick += 1;
        if (atTarget()) { finish(true); return; }
        if (el.seeking) {
          if (tick > timeoutMs / 16) finish(false);
          else setTimeout(poll, 16);
          return;
        }
        const drift = Math.abs(el.currentTime - target);
        // A playing element free-runs in real time and will sit within a couple
        // of frames of the real-time export clock — accept it.
        if (drift <= Math.max(tolerance, 2 / 60)) { finish(true); return; }
        // Otherwise it is stuck away from the target: re-issue the seek.
        if (tick > 1) {
          try { el.currentTime = target; } catch {}
        }
        if (tick > timeoutMs / 16) finish(false);
        else setTimeout(poll, 16);
      };
      setTimeout(poll, 16);
    });
  }

  // Resolves when the element is at least PLAYABLE_READY_STATE so the exporter
  // can guarantee metadata/data is present before the first drawn frame.
  // Bounded timeout so slow loads cannot freeze export.
  waitForReady(mediaId, { timeoutMs = EXPORT_SEEK_TIMEOUT_MS } = {}) {
    return new Promise((resolve) => {
      const entry = this._elements.get(mediaId);
      if (!entry || entry.kind === 'image') {
        resolve(true);
        return;
      }
      const el = entry.el;
      if (typeof el.readyState === 'number' && el.readyState >= PLAYABLE_READY_STATE) {
        resolve(true);
        return;
      }
      let done = false;
      const finish = (ok) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        el.removeEventListener('loadeddata', onReady);
        el.removeEventListener('canplay', onReady);
        el.removeEventListener('loadedmetadata', onMeta);
        el.removeEventListener('error', onError);
        resolve(ok);
      };
      const timer = setTimeout(() => finish(false), timeoutMs);
      const onReady = () => finish(true);
      const onMeta = () => finish(true);
      const onError = () => finish(false);
      el.addEventListener('loadeddata', onReady);
      el.addEventListener('canplay', onReady);
      el.addEventListener('loadedmetadata', onMeta);
      el.addEventListener('error', onError);
    });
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
    this._pendingSeek.delete(mediaId);
    this._activeIds.delete(mediaId);
  }

  disposeAll() {
    for (const id of [...this._elements.keys()]) this.dispose(id);
  }
}

export function createMediaSync(opts = {}) {
  return new MediaSync(opts);
}
