import { events } from '../core/events.js';
import { EVT } from '../core/eventTypes.js';
import { TIMELINE } from '../core/config.js';
import { uid } from '../utils/id.js';
import { createVideoClip } from '../video/index.js';
import { createImageClip } from '../photo/index.js';
import { createAudioClip } from '../audio/index.js';
import { createTextClip } from '../text/index.js';
import { logger } from '../utils/logger.js';

const log = logger('timeline');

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
    while (this._overlaps(track, clip)) {
      clip.start += 0.5;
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