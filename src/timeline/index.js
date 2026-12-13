import { events } from '../core/events.js';
import { EVT } from '../core/eventTypes.js';
import { TIMELINE } from '../core/config.js';
import { uid } from '../utils/id.js';
import { createVideoClip, VIDEO_TRACK_TYPES } from '../video/index.js';
import { createImageClip } from '../photo/index.js';
import { createAudioClip } from '../audio/index.js';
import { createTextClip } from '../text/index.js';
import { logger } from '../utils/logger.js';

const log = logger('timeline');

export const MIN_CLIP_DURATION = 0.05;
const SPLIT_EPSILON = 1e-6;

function canHoldClipType(trackType, clipType) {
  if (trackType === 'video') return VIDEO_TRACK_TYPES.includes(clipType);
  if (trackType === 'audio') return clipType === 'audio';
  return false;
}

function trackName(tracks, type) {
  const n = tracks.filter((t) => t.type === type).length + 1;
  return type === 'video' ? `Video ${n}` : `Audio ${n}`;
}

export class Timeline {
  constructor() {
    this.tracks = [];
    this.currentTime = 0;
    this.playing = false;
    this.revision = 0;
  }

  _changed(changes = {}) {
    this.revision += 1;
    events.emit(EVT.TIMELINE_CHANGED, { revision: this.revision, ...changes });
  }

  addTrack(type = 'video') {
    if (!['video', 'audio'].includes(type)) {
      log.error('invalid track type', type);
      return null;
    }
    const track = {
      id: uid('track'),
      type,
      name: trackName(this.tracks, type),
      clips: [],
      locked: false,
      muted: type === 'audio' ? false : undefined,
    };
    this.tracks.push(track);
    this._changed({ type: 'track:add', trackId: track.id });
    return track;
  }

  removeTrack(id) {
    const index = this.tracks.findIndex((t) => t.id === id);
    if (index === -1) return false;
    const [track] = this.tracks.splice(index, 1);
    if (this.selection?.trackId === id) this.selection = null;
    this._changed({ type: 'track:remove', trackId: id, removed: track });
    return true;
  }

  getTrack(id) {
    return this.tracks.find((t) => t.id === id) || null;
  }

  _findVideoTrack(preferredId) {
    if (preferredId) {
      const t = this.getTrack(preferredId);
      if (t && t.type === 'video') return t;
    }
    return this.tracks.find((t) => t.type === 'video') || null;
  }

  _findAudioTrack(preferredId) {
    if (preferredId) {
      const t = this.getTrack(preferredId);
      if (t && t.type === 'audio') return t;
    }
    return this.tracks.find((t) => t.type === 'audio') || null;
  }

  createClipForMedia(media, { trackId, start } = {}) {
    const at = start == null ? this.currentTime : start;
    const base = { start: at };

    let clip;
    if (media.kind === 'video') {
      clip = createVideoClip(media, base);
      const track = this._findVideoTrack(trackId);
      if (track) clip.trackId = track.id;
      return clip;
    }
    if (media.kind === 'image') {
      clip = createImageClip(media, base);
      const track = this._findVideoTrack(trackId);
      if (track) clip.trackId = track.id;
      return clip;
    }
    if (media.kind === 'audio') {
      clip = createAudioClip(media, base);
      const track = this._findAudioTrack(trackId);
      if (track) clip.trackId = track.id;
      return clip;
    }
    return null;
  }

  addClip(media, { trackId, start, exactStart } = {}) {
    if (!media) return null;
    const at = exactStart != null ? exactStart : start;
    const clip = this.createClipForMedia(media, { trackId, start: at });
    if (!clip) {
      log.warn('no clip created for media kind', media.kind);
      return null;
    }
    const track = this.tracks.find((t) => t.id === clip.trackId);
    if (!track) return null;
    this._placeInfinitely(track, clip);
    this._changed({ type: 'clip:add', clipId: clip.id });
    return clip;
  }

  insertTextClip(text, { trackId, start, duration } = {}) {
    const clip = createTextClip(text, {
      start: start == null ? this.currentTime : start,
      duration,
    });
    const track = this.tracks.find((t) => t.id === trackId && t.type === 'video');
    if (!track) return null;
    clip.trackId = track.id;
    this._placeInfinitely(track, clip);
    this._changed({ type: 'clip:add', clipId: clip.id });
    return clip;
  }

  _placeInfinitely(track, clip) {
    let attempts = 0;
    const MAX_PLACEMENT_ATTEMPTS = 100000;
    while (this._overlaps(track, clip)) {
      clip.start = (clip.start || 0) + 0.5;
      attempts += 1;
      if (attempts > MAX_PLACEMENT_ATTEMPTS) {
        log.warn('placement exceeded max attempts, placing at end', clip.name);
        let end = 0;
        for (const c of track.clips) end = Math.max(end, c.start + c.duration);
        clip.start = end;
        break;
      }
    }
    clip.id = uid('clip');
    track.clips.push(clip);
    return clip;
  }

  _overlaps(track, clip) {
    return track.clips.some(
      (c) => c.id !== clip.id && c.start < clip.start + clip.duration && c.start + c.duration > clip.start
    );
  }

  _removeClipFromTrack(track, clipId) {
    const index = track.clips.findIndex((c) => c.id === clipId);
    if (index !== -1) track.clips.splice(index, 1);
  }

  _pushClipOrdered(track, clip) {
    const index = track.clips.findIndex((c) => c.start > clip.start);
    if (index === -1) track.clips.push(clip);
    else track.clips.splice(index, 0, clip);
    return clip;
  }

  moveClip(clipId, newStart, { trackId } = {}) {
    const found = this.findClip(clipId);
    if (!found) return null;
    const { track, clip } = found;
    const start = Math.max(0, Number(newStart) || 0);

    let targetTrack = track;
    if (trackId && trackId !== track.id) {
      const candidate = this.getTrack(trackId);
      if (!candidate || !canHoldClipType(candidate.type, clip.type)) return null;
      targetTrack = candidate;
    }

    clip.start = start;
    if (targetTrack !== track) {
      this._removeClipFromTrack(track, clipId);
      this._pushClipOrdered(targetTrack, clip);
    }

    this._changed({ type: 'clip:move', clipId, trackId: targetTrack.id });
    return clip;
  }

  trimClipLeft(clipId, delta) {
    const found = this.findClip(clipId);
    if (!found) return null;
    const { clip } = found;
    const d = Number(delta);
    if (!Number.isFinite(d) || !Number.isFinite(clip.duration)) return null;

    const sourceOut = Number.isFinite(clip.out) ? clip.out : clip.in + clip.duration;
    const minIn = Number.isFinite(clip.in) ? clip.in : 0;
    const minDelta = Math.max(-clip.start, -minIn);
    const maxDelta = Math.min(
      clip.duration - MIN_CLIP_DURATION,
      sourceOut - minIn - MIN_CLIP_DURATION
    );
    if (minDelta > maxDelta) return null;
    const capped = Math.max(minDelta, Math.min(maxDelta, d));

    clip.start += capped;
    clip.in += capped;
    clip.duration -= capped;
    this._changed({ type: 'clip:trim', clipId, side: 'left', delta: capped });
    return clip;
  }

  trimClipRight(clipId, delta) {
    const found = this.findClip(clipId);
    if (!found) return null;
    const { clip } = found;
    const d = Number(delta);
    if (!Number.isFinite(d) || !Number.isFinite(clip.duration)) return null;

    const sourceIn = Number.isFinite(clip.in) ? clip.in : 0;
    const sourceDuration = Number.isFinite(clip.out) ? clip.out - sourceIn : clip.duration;
    const maxDuration = Math.max(MIN_CLIP_DURATION, sourceDuration);
    const newDuration = Math.min(maxDuration, Math.max(MIN_CLIP_DURATION, clip.duration + d));
    const capped = newDuration - clip.duration;

    clip.duration = newDuration;
    clip.out = sourceIn + newDuration;
    this._changed({ type: 'clip:trim', clipId, side: 'right', delta: capped });
    return clip;
  }

  splitClipAt(clipId, time) {
    const found = this.findClip(clipId);
    if (!found) return null;
    const { track, clip } = found;
    const t = Number(time);
    if (!Number.isFinite(t)) return null;
    if (!Number.isFinite(clip.start) || !Number.isFinite(clip.duration)) return null;

    const leftDuration = t - clip.start;
    const rightDuration = clip.start + clip.duration - t;
    if (leftDuration <= SPLIT_EPSILON || rightDuration <= SPLIT_EPSILON) return null;
    if (leftDuration < MIN_CLIP_DURATION || rightDuration < MIN_CLIP_DURATION) return null;

    const sourceIn = Number.isFinite(clip.in) ? clip.in : 0;
    const sourceOut = Number.isFinite(clip.out) ? clip.out : sourceIn + clip.duration;
    const splitSource = sourceIn + leftDuration;

    const left = { ...clip };
    left.duration = leftDuration;
    left.out = splitSource;

    const right = { ...clip };
    right.id = uid('clip');
    right.start = t;
    right.duration = rightDuration;
    right.in = splitSource;
    right.out = sourceOut;

    const index = track.clips.indexOf(clip);
    track.clips.splice(index, 1, left, right);
    this._changed({ type: 'clip:split', clipId, leftClipId: left.id, rightClipId: right.id });
    return { left, right };
  }

  removeClip(clipId) {
    for (const track of this.tracks) {
      const index = track.clips.findIndex((c) => c.id === clipId);
      if (index !== -1) {
        const [clip] = track.clips.splice(index, 1);
        this._changed({ type: 'clip:remove', clipId, removed: clip });
        return clip;
      }
    }
    return null;
  }

  findClip(clipId) {
    for (const track of this.tracks) {
      const clip = track.clips.find((c) => c.id === clipId);
      if (clip) return { track, clip };
    }
    return null;
  }

  getClipAt(time) {
    for (const track of this.tracks) {
      const clip = track.clips.find(
        (c) => time >= c.start && time < c.start + c.duration
      );
      if (clip) return clip;
    }
    return null;
  }

  getVideoClipsAt(time) {
    const result = [];
    for (const track of this.tracks) {
      if (track.type !== 'video') continue;
      for (const clip of track.clips) {
        if (time >= clip.start && time < clip.start + clip.duration) {
          result.push({ track, clip });
        }
      }
    }
    return result;
  }

  duration() {
    let max = 0;
    for (const track of this.tracks) {
      for (const clip of track.clips) {
        max = Math.max(max, clip.start + clip.duration);
      }
    }
    return max;
  }

  allClips() {
    return this.tracks.flatMap((track) => track.clips);
  }

  setCurrentTime(t) {
    const time = Math.max(0, t);
    this.currentTime = time;
    events.emit(EVT.TIMELINE_SEEK, { time });
    events.emit(EVT.TIMELINE_TIME, { time });
  }

  tick(dtSeconds) {
    if (!this.playing) return;
    const next = this.currentTime + dtSeconds;
    if (next >= this.duration()) {
      this.pause();
      this.setCurrentTime(this.duration() || 0);
      return;
    }
    this.setCurrentTime(next);
  }

  play() {
    if (this.playing) return;
    this.playing = true;
    events.emit(EVT.TIMELINE_PLAY, { time: this.currentTime });
    this._changed({ type: 'play' });
  }

  pause() {
    if (!this.playing) return;
    this.playing = false;
    events.emit(EVT.TIMELINE_PAUSE, { time: this.currentTime });
    this._changed({ type: 'pause' });
  }

  togglePlay() {
    if (this.playing) this.pause();
    else this.play();
  }

  serialize() {
    return {
      currentTime: this.currentTime,
      playing: this.playing,
      tracks: this.tracks.map((t) => ({
        id: t.id,
        type: t.type,
        name: t.name,
        locked: t.locked,
        muted: t.muted ?? false,
        clips: t.clips.map((c) => ({ ...c })),
      })),
    };
  }

  load(data) {
    if (!data) return;
    this.tracks = (data.tracks || []).map((t) => ({
      id: t.id || uid('track'),
      type: t.type,
      name: t.name,
      locked: t.locked ?? false,
      muted: t.muted ?? false,
      clips: (t.clips || []).map((c) => ({ ...c, id: c.id || uid('clip') })),
    }));
    this.currentTime = data.currentTime ?? 0;
    this.playing = data.playing ?? false;
    this._changed({ type: 'load' });
  }

  setupDefaults() {
    const videoTracks = TIMELINE.defaultVideoTracks;
    const audioTracks = TIMELINE.defaultAudioTracks;
    for (let i = 0; i < videoTracks; i++) this.addTrack('video');
    for (let i = 0; i < audioTracks; i++) this.addTrack('audio');
  }
}

export function createTimeline() {
  return new Timeline();
}