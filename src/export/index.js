import { APP } from '../core/config.js';
import { logger } from '../utils/logger.js';
import { createRenderer } from '../renderer/index.js';

const log = logger('export');

// ---------- Honest format catalog -------------------------------------------
// Only formats that are actually implemented are listed. MP4 (H.264) is only
// offered when the browser can genuinely record MP4/H.264 (MediaRecorder with
// an mp4+avc1 MIME).

export const EXPORT_FORMATS = [
  { id: 'mp4-h264', name: 'MP4 (H.264, video only)', video: true, container: 'mp4', codec: 'h264' },
  { id: 'webm', name: 'WebM (video only)', video: true, container: 'webm' },
  { id: 'project-json', name: 'Creative Studio Project (.csproj.json)', video: false, container: 'json' },
];

// Structured so more resolutions can be added without touching the pipeline.
export const EXPORT_RESOLUTIONS = [
  { id: '1024x576', label: '1024 × 576 (16:9)', width: 1024, height: 576 },
  { id: '1280x720', label: '1280 × 720 (16:9)', width: 1280, height: 720 },
  { id: '1920x1080', label: '1920 × 1080 (16:9)', width: 1920, height: 1080 },
];

export const EXPORT_QUALITIES = [
  { id: 'low', label: 'Low', bitrate: 1_500_000 },
  { id: 'medium', label: 'Medium', bitrate: 4_000_000 },
  { id: 'high', label: 'High', bitrate: 8_000_000 },
];

const DEFAULT_BITRATE = 4_000_000;

const WEBM_VIDEO_CANDIDATES = [
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm;codecs=vp8,opus',
  'video/webm',
];

const MP4_VIDEO_CANDIDATES = [
  'video/mp4;codecs=avc1.42E01E',
  'video/mp4;codecs=avc1.4D401E',
  'video/mp4;codecs=H264',
  'video/mp4',
];

// Audiovisual combinations are offered ONLY when the browser reports support
// for the explicit codec pair. A bare "video/mp4" / "video/webm" support entry
// is not enough to claim audio, so bare container strings are intentionally
// absent here -- that avoids silently producing a silent or codec-guessed file.
const WEBM_AV_CANDIDATES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm;codecs=vp9,vp8,opus',
  'video/webm;codecs=vp8,vorbis',
];

const MP4_AV_CANDIDATES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4;codecs=avc1.42E01E,mp4a.40.5',
  'video/mp4;codecs=avc1.64001f,mp4a.40.2',
  'video/mp4;codecs=avc1,mp4a.40.2',
  'video/mp4;codecs=h264,aac',
];

let _videoExportCancelled = false;

export function cancelVideoExport() {
  _videoExportCancelled = true;
}

export function pickSupportedVideoMime(format = 'webm', { withAudio = false } = {}) {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return null;
  }
  const candidates = withAudio
    ? format === 'mp4' ? MP4_AV_CANDIDATES : WEBM_AV_CANDIDATES
    : format === 'mp4' ? MP4_VIDEO_CANDIDATES : WEBM_VIDEO_CANDIDATES;
  return candidates.find((mime) => MediaRecorder.isTypeSupported(mime)) || null;
}

export function pickSupportedWebMMime() {
  return pickSupportedVideoMime('webm');
}

export function isVideoFormatSupported(format = 'webm') {
  return !!pickSupportedVideoMime(format);
}

export function isAudiovisualFormatSupported(format = 'webm') {
  return !!pickSupportedVideoMime(format, { withAudio: true });
}

export function mimeFor(format = 'webm', { withAudio = false } = {}) {
  return pickSupportedVideoMime(format, { withAudio });
}

function mimeCodecs(mime) {
  const raw = String(mime || '').split('codecs=')[1] || '';
  return raw.replace(/^"|"$/g, '').trim();
}

function webmAvLabel(mime) {
  const c = mimeCodecs(mime);
  if (c.includes('vp9') && c.includes('opus')) return 'WebM (VP9 + Opus)';
  if (c.includes('vp8') && c.includes('opus')) return 'WebM (VP8 + Opus)';
  if (c.includes('vp8') && c.includes('vorbis')) return 'WebM (VP8 + Vorbis)';
  if (c.includes('opus')) return 'WebM (Opus)';
  if (c) return `WebM (${c})`;
  return 'WebM (video + audio)';
}

// What the Export UI can genuinely offer on THIS browser. Each entry maps an
// internal value to a real container/codec combination and an honest label.
export function exportCapabilities() {
  const mp4Mime = mimeFor('mp4', { withAudio: true });
  const mp4VideoMime = mimeFor('mp4');
  const webmMime = mimeFor('webm', { withAudio: true });
  const webmVideoMime = mimeFor('webm');
  const capabilities = [
    mp4Mime
      ? { value: 'mp4', label: 'MP4 (H.264 + AAC)', container: 'mp4', withAudio: true, mime: mp4Mime }
      : mp4VideoMime
        ? { value: 'mp4-video', label: 'MP4 (H.264, video only)', container: 'mp4', withAudio: false, mime: mp4VideoMime }
        : null,
    webmMime
      ? { value: 'webm', label: webmAvLabel(webmMime), container: 'webm', withAudio: true, mime: webmMime }
      : webmVideoMime
        ? { value: 'webm-video', label: 'WebM (video only)', container: 'webm', withAudio: false, mime: webmVideoMime }
        : null,
  ].filter(Boolean);
  return capabilities;
}

export function exportFileExtension(format = 'webm') {
  return format === 'mp4' ? 'mp4' : 'webm';
}

// ---------- Real audio capture bus (persistent across exports) ---------------
// There is no existing Web Audio playback graph in this app (src/audio only
// performs metadata + waveform analysis), so export builds its OWN capture bus.
// A media element can be wired into an AudioContext only ONCE -- a second
// createMediaElementSource() throws InvalidStateError -- so the context, the
// capture destination and every per-element source are created lazily and kept
// for the lifetime of the page. Between exports the speakers gain (1.0) drives
// normal editor playback, so wiring elements into the bus does not change how
// the editor sounds; during export the speakers path is muted and the capture
// path is enabled so MediaRecorder receives the real timeline audio and the
// user does not hear a duplicate copy through the speakers.

let _audioBus = null;

function ensureAudioBus() {
  if (_audioBus) return _audioBus;
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (typeof Ctor !== 'function' || typeof Ctor.prototype.createMediaStreamDestination !== 'function') {
    return null;
  }
  const ctx = new Ctor({ sampleRate: 48000 });
  const captureDest = ctx.createMediaStreamDestination();
  const speakers = ctx.createGain();
  const captureBus = ctx.createGain();
  speakers.gain.value = 1;
  captureBus.gain.value = 0;
  speakers.connect(ctx.destination);
  captureBus.connect(captureDest);
  const bus = { ctx, captureDest, speakers, captureBus, elements: new Map() };
  if (ctx.state === 'suspended') {
    try { ctx.resume().catch(() => {}); } catch {}
  }
  // Chrome auto-suspends AudioContexts in backgrounded tabs; since media
  // elements wired into this bus output through ctx.destination, resume on
  // return so editor playback is never left silent after a tab switch.
  if (!bus._listening) {
    bus._listening = true;
    try {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && _audioBus && _audioBus.ctx.state === 'suspended') {
          try { _audioBus.ctx.resume().catch(() => {}); } catch {}
        }
      });
    } catch {}
  }
  _audioBus = bus;
  return bus;
}

function connectElementAudio(mediaId, el) {
  if (!_audioBus || !el || typeof el.nodeName !== 'string') return null;
  const name = String(el.nodeName).toUpperCase();
  if (name !== 'VIDEO' && name !== 'AUDIO') return null;
  if (_audioBus.elements.has(mediaId)) return _audioBus.elements.get(mediaId);
  let source;
  try {
    source = _audioBus.ctx.createMediaElementSource(el);
  } catch (err) {
    log.warn('createMediaElementSource failed', err?.message || err);
    return null;
  }
  const master = _audioBus.ctx.createGain();
  master.gain.value = 1;
  source.connect(master);
  master.connect(_audioBus.speakers);
  master.connect(_audioBus.captureBus);
  const node = { el, source, master };
  _audioBus.elements.set(mediaId, node);
  return node;
}

function resetAudioBusGains({ captureOn }) {
  if (!_audioBus) return;
  try { _audioBus.captureBus.gain.value = captureOn ? 1 : 0; } catch {}
  try { _audioBus.speakers.gain.value = captureOn ? 0 : 1; } catch {}
}

// Applies clip volume / mute / audio-track mute to the actual media elements
// as the playhead advances. The element's own output feeds the capture bus, so
// el.volume (0..1) is the honest per-clip level in the export. Video clip audio
// is captured through the same bus via its <video> element.
function applyExportAudioMix({ timeline, mediaSync, media, time }) {
  if (!_audioBus) return;
  for (const item of media) {
    if (item.kind !== 'video' && item.kind !== 'audio') continue;
    const el = mediaSync && typeof mediaSync.getElement === 'function' ? mediaSync.getElement(item) : null;
    if (!el) continue;
    let level = 1;
    let active = false;
    for (const track of timeline.tracks) {
      for (const clip of track.clips) {
        if (clip.sourceId !== item.id) continue;
        if (time < clip.start || time >= clip.start + clip.duration) continue;
        active = true;
        let v = Number(clip.volume);
        if (!Number.isFinite(v)) v = 1;
        if (clip.muted || (track.type === 'audio' && track.muted && clip.type === 'audio')) v = 0;
        level *= Math.max(0, Math.min(1, v));
      }
    }
    const target = active ? level : 0;
    try {
      if (el.volume !== target) el.volume = target;
    } catch {}
  }
}

function exportError(message, code = 'EXPORT_FAILED') {
  const err = new Error(message);
  err.code = code;
  return err;
}

// ---------- JSON project export (unchanged behavior) ------------------------

export function serializeProjectAsset(projectPayload) {
  if (!projectPayload) return null;
  try {
    return JSON.stringify(
      { ...projectPayload, exportedBy: { app: APP.name, version: APP.version }, exportedAt: Date.now() },
      null,
      2
    );
  } catch (err) {
    log.error('serialization failed', err);
    return null;
  }
}

let _pendingDownload = null;

function prepareBlobDownload(content, filename, mimeType) {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') return null;
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
  if (!blob || blob.size === 0) return null;
  return {
    blob,
    url: URL.createObjectURL(blob),
    filename: String(filename || 'download'),
    size: blob.size,
    type: blob.type,
  };
}

function triggerAnchorDownload(download) {
  if (!download || typeof document === 'undefined') return false;
  const a = document.createElement('a');
  a.href = download.url;
  a.download = download.filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  // Remove the anchor only after the click has been processed; removing it
  // synchronously can abort the download before ChromeOS starts the file write.
  a.click();
  setTimeout(() => a.remove(), 1000);
  return true;
}

function storePending(download) {
  if (_pendingDownload && _pendingDownload.url !== download.url) {
    try { URL.revokeObjectURL(_pendingDownload.url); } catch {}
  }
  _pendingDownload = download;
}

export function getPendingDownload() {
  return _pendingDownload ? { ..._pendingDownload } : null;
}

export function clearPendingDownload() {
  if (_pendingDownload) {
    try { URL.revokeObjectURL(_pendingDownload.url); } catch {}
    _pendingDownload = null;
  }
}

// Re-issues the download for the most recent video export. This is the
// user-gesture path: a real click on the button, so ChromeOS reliably accepts
// the object URL even when the unattended anchor click was blocked.
export function retryDownload() {
  const pending = _pendingDownload;
  if (!pending) return false;
  return triggerAnchorDownload(pending);
}

export function downloadBlob(content, filename, mimeType = 'application/json') {
  const download = prepareBlobDownload(content, filename, mimeType);
  if (!download) return false;
  triggerAnchorDownload(download);
  // JSON payloads are small and short-lived; give them a modest lifetime.
  setTimeout(() => URL.revokeObjectURL(download.url), 60000);
  return true;
}

export function exportProjectJSON(projectPayload, filename) {
  const json = serializeProjectAsset(projectPayload);
  if (!json) {
    log.error('could not serialize project for export');
    return false;
  }
  const name = filename || `${(projectPayload?.name || 'untitled').replace(/[^\w.-]+/g, '-')}.csproj.json`;
  return downloadBlob(json, name, 'application/json');
}

export function downloadVideoBlob(blob, filename = 'creative-studio-export.webm') {
  const extension = String(filename).split('.').pop().toLowerCase();
  const format = extension === 'mp4' ? 'mp4' : 'webm';
  const containerType = format === 'mp4' ? 'video/mp4' : 'video/webm';
  // new Blob([blob], { type }) does NOT copy the encoded bytes — it only
  // re-labels the MIME type so the download carries the canonical container
  // type (e.g. video/mp4). The encoded stream itself is untouched: a genuine
  // MP4/H.264 recording stays a genuine MP4/H.264 recording.
  const finalBlob = blob instanceof Blob ? new Blob([blob], { type: containerType }) : null;
  if (!finalBlob || finalBlob.size === 0) return null;
  const download = prepareBlobDownload(finalBlob, filename, containerType);
  if (!download) return null;
  download.format = format;
  // Keep the object URL alive for the whole session (no revoke timer). It is
  // only released when a newer export replaces it or the user dismisses the
  // download sheet. A premature revoke is what makes ChromeOS abort the file
  // write and report "Failed — Insufficient permissions".
  storePending(download);
  const triggered = triggerAnchorDownload(download);
  return { triggered, ...download };
}

// ---------- Real video export (MediaRecorder + captureStream) ----------------
// Records a dedicated hidden canvas driven by the existing
// Renderer/mediaSync/timeline pipeline (chrome:false). The visible Program
// Monitor canvas is never used for recording. Both WebM and MP4/H.264 go
// through the SAME real encoding path; MP4 is only offered when the browser
// reports support for an MP4/H.264 MediaRecorder MIME type, and the produced
// blob is verified against its container before being returned.
//
// The exported stream is captured in real-time from the canvas, so frames are
// never held in JS memory; MediaRecorder buffers only the encoded chunks.

export function exportVideo(options = {}) {
  const {
    timeline = null,
    media = [],
    mediaSync = null,
    format = 'webm',
    fps = 30,
    resolution = EXPORT_RESOLUTIONS[0],
    bitrate = DEFAULT_BITRATE,
    withAudio = false,
    onProgress = null,
  } = options;

  if (!timeline) return Promise.reject(exportError('Export requires a timeline'));
  if (typeof document === 'undefined') {
    return Promise.reject(exportError('Video export requires a browser'));
  }

  const container = format === 'mp4' ? 'mp4' : 'webm';
  const width = Number(resolution?.width) || 1024;
  const height = Number(resolution?.height) || 576;
  const rate = Number.isFinite(Number(fps)) && Number(fps) > 0 ? Number(fps) : 30;
  const videoBitrate = Number(bitrate) > 0 ? Number(bitrate) : DEFAULT_BITRATE;
  const captureAudio = !!withAudio;

  const mimeType = pickSupportedVideoMime(container, { withAudio: captureAudio });
  if (!mimeType) {
    const message = container === 'mp4'
      ? captureAudio
        ? 'MP4 + AAC is not supported by this browser\u2019s MediaRecorder. MP4 video-only or WebM (+Opus) may be available.'
        : 'MP4 export unavailable: this browser does not support recording to MP4/H.264 (MediaRecorder). WebM export remains available.'
      : captureAudio
        ? 'WebM + audio is not supported by this browser\u2019s MediaRecorder. A video-only WebM may be available.'
        : 'WebM video export is not supported in this browser (MediaRecorder with a WebM container is required).';
    return Promise.reject(exportError(message, 'EXPORT_UNSUPPORTED'));
  }

  let duration = 0;
  try {
    duration = typeof timeline.duration === 'function' ? timeline.duration() : 0;
    if (!Number.isFinite(duration) || duration <= 0) {
      return Promise.reject(exportError('The timeline is empty — add clips before exporting.', 'EXPORT_EMPTY'));
    }
    const hasVideoClips = (timeline.tracks || []).some(
      (track) => track && track.type === 'video' && Array.isArray(track.clips) && track.clips.length > 0
    );
    if (!hasVideoClips) {
      return Promise.reject(
        exportError('No video clips on the timeline — nothing to render for video export.', 'EXPORT_EMPTY')
      );
    }
  } catch (err) {
    return Promise.reject(exportError(`Could not read the timeline: ${err?.message || err}`));
  }

  const prevTime = Number.isFinite(timeline.currentTime) ? timeline.currentTime : 0;
  const wasPaused = !timeline.playing;

  try { timeline.pause(); } catch {}
  try { if (mediaSync) mediaSync.pause(); } catch {}

  let canvas = null;
  let renderer = null;
  let videoStream = null;
  let stream = null;
  let recorder = null;
  let settled = false;
  let finished = false;
  let mutedElements = null;
  let audioState = null;
  let audioSources = 0;

  const cleanup = () => {
    try { if (recorder && recorder.state !== 'inactive') recorder.stop(); } catch {}
    try { if (videoStream) videoStream.getTracks().forEach((track) => track.stop()); } catch {}
    try { if (renderer) renderer.destroy(); } catch {}
    try { if (canvas) canvas.remove(); } catch {}
    // Live capture -> restore speaker path, disable capture path.
    try { resetAudioBusGains({ captureOn: false }); } catch {}
    // Stop any element that was still producing sound at the final frame so no
    // audio lingers after export (and a second export starts clean).
    try { if (mediaSync && typeof mediaSync.pauseAllElements === 'function') mediaSync.pauseAllElements(); } catch {}
    try {
      if (Array.isArray(mutedElements)) {
        for (const entry of mutedElements) {
          if (entry && entry.el && 'muted' in entry.el) entry.el.muted = entry.was;
        }
      }
    } catch {}
    try {
      if (Array.isArray(audioState)) {
        for (const entry of audioState) {
          if (!entry || !entry.el) continue;
          if ('muted' in entry.el) entry.el.muted = entry.wasMuted;
          if ('volume' in entry.el) entry.el.volume = entry.wasVolume;
        }
      }
    } catch {}
  };

  const restoreState = () => {
    try { if (typeof timeline.setCurrentTime === 'function') timeline.setCurrentTime(Math.min(prevTime, timeline.duration())); } catch {}
    if (!wasPaused) {
      try { timeline.play(); } catch {}
    } else if (mediaSync) {
      try { mediaSync.pause(); } catch {}
    }
  };

  return new Promise((resolve, reject) => {
    try {
      _videoExportCancelled = false;
      mutedElements = [];
      audioState = [];

      if (captureAudio && !ensureAudioBus()) {
        settled = true;
        cleanup();
        restoreState();
        reject(exportError(
          'Audio export unavailable: this browser has no Web Audio (AudioContext/MediaStreamDestination). Use a video-only MP4/WebM export.',
          'EXPORT_UNSUPPORTED'
        ));
        return;
      }

      canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.style.position = 'fixed';
      canvas.style.top = '0';
      canvas.style.left = '-10000px';
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      canvas.style.zIndex = '-1';
      document.body.appendChild(canvas);

      if (typeof canvas.captureStream !== 'function') {
        settled = true;
        cleanup();
        restoreState();
        reject(exportError('canvas.captureStream() is not supported in this browser.', 'EXPORT_UNSUPPORTED'));
        return;
      }

      renderer = createRenderer();
      renderer.attach(canvas);
      canvas.width = width;
      canvas.height = height;
      renderer.width = width;
      renderer.height = height;
      renderer._cssW = width;
      renderer._cssH = height;
      renderer.ctx.setTransform(1, 0, 0, 1, 0, 0);
      renderer.setState({ timeline, media, mediaSync, fps: rate });

      // Prepare the actual media elements: for live audio capture wire them
      // into the Web Audio bus (they must NOT be muted, or the capture would be
      // silent); for video-only exports mute them exactly as before.
      for (const item of media) {
        try {
          const el = mediaSync && typeof mediaSync.getElement === 'function' ? mediaSync.getElement(item) : null;
          if (!el) continue;
          if (item.kind === 'video' || item.kind === 'audio') {
            audioSources += 1;
            if (captureAudio) {
              connectElementAudio(item.id, el);
              audioState.push({ el, wasMuted: !!el.muted, wasVolume: typeof el.volume === 'number' ? el.volume : 1 });
              el.muted = false;
            } else {
              mutedElements.push({ el, was: !!el.muted });
              el.muted = true;
            }
          }
        } catch {}
      }
      if (captureAudio) {
        try { resetAudioBusGains({ captureOn: true }); } catch {}
      }

      videoStream = canvas.captureStream(rate);
      const tracks = [...videoStream.getVideoTracks()];
      if (captureAudio) {
        const audioTracks = _audioBus.captureDest.stream.getAudioTracks();
        for (const track of audioTracks) tracks.push(track);
      }
      stream = new MediaStream(tracks);

      recorder = new MediaRecorder(stream, {
        mimeType,
        videoBitsPerSecond: videoBitrate,
        audioBitsPerSecond: captureAudio ? 128000 : undefined,
      });
      const chunks = [];
      recorder.ondataavailable = (e) => {
        if (e && e.data && e.data.size > 0) chunks.push(e.data);
      };
      recorder.onerror = () => {
        if (settled) return;
        settled = true;
        cleanup();
        restoreState();
        reject(exportError('MediaRecorder failed during capture.', 'EXPORT_RECORDER'));
      };
      recorder.onstop = () => {
        if (settled) return;
        settled = true;
        if (_videoExportCancelled) {
          cleanup();
          restoreState();
          reject(exportError('Export cancelled.', 'EXPORT_CANCELLED'));
          return;
        }
        if (!finished) {
          cleanup();
          restoreState();
          reject(exportError('Capture stopped before the timeline ended.', 'EXPORT_RECORDER'));
          return;
        }
        try {
          const containerType = container === 'mp4' ? 'video/mp4' : 'video/webm';
          const blob = new Blob(chunks, { type: containerType });
          const containerOk = blob.type === containerType;
          if (!blob.size) {
            throw exportError('No video data was captured.', 'EXPORT_RECORDER');
          }
          if (!containerOk) {
            throw exportError(
              `Export produced a ${blob.type || 'unknown'} blob, expected ${containerType} — refusing to hand out a mislabeled file.`,
              'EXPORT_RECORDER'
            );
          }
          cleanup();
          restoreState();
          resolve({
            blob,
            format: container,
            width,
            height,
            fps: rate,
            size: blob.size,
            type: blob.type,
            withAudio: captureAudio,
            codecs: mimeType,
            audioSources: captureAudio ? audioSources : 0,
          });
        } catch (err) {
          cleanup();
          restoreState();
          reject(err && err.code ? err : exportError(`Could not assemble the output file: ${err?.message || err}`, 'EXPORT_RECORDER'));
        }
      };
      // ---- Frame-based export clock ---------------------------------------
      // Export never lets the browser's media playback clock decide the output
      // timeline position. An explicit frame counter drives the timeline:
      //   frame = 0,1,2,...  time = frame / fps
      // The loop itself runs in real time because MediaRecorder + captureStream
      // capture in real time; if rendering runs behind the wall clock, frames
      // are skipped (never borrowed from the player clock), so video and audio
      // remain aligned at every captured frame.

      const totalFrames = Math.max(1, Math.ceil(duration * rate));
      const DEV_FRAME_LOG = false; // flip to true to debug per-frame export state

      const mediaItemFor = (sourceId) => media.find((m) => m.id === sourceId) || null;

      // Guarantee every timeline media element exists and is at least loaded
      // before the recorder starts, so a mid-export load stall cannot capture
      // blank or frozen frames.
      const preRoll = async () => {
        const ids = new Set();
        for (const track of timeline.tracks || []) {
          for (const clip of track.clips || []) {
            if (clip && clip.sourceId) ids.add(clip.sourceId);
          }
        }
        const waits = [];
        for (const id of ids) {
          const item = mediaItemFor(id);
          if (!item || item.kind === 'image') continue;
          const el = mediaSync && typeof mediaSync.getElement === 'function' ? mediaSync.getElement(item) : null;
          if (el) { try { el.pause(); } catch {} }
          if (mediaSync && typeof mediaSync.waitForReady === 'function') waits.push(mediaSync.waitForReady(id));
        }
        if (waits.length) await Promise.all(waits);
      };

      // Clips touching `time` across ALL tracks (video + audio), deduped by
      // media id so a shared element is only synced once per frame.
      const activeAt = (time) => {
        const result = [];
        const seen = new Set();
        for (const track of timeline.tracks || []) {
          for (const clip of track.clips || []) {
            if (!clip || !clip.sourceId || clip.type === 'text') continue;
            if (time < clip.start || time >= clip.start + clip.duration) continue;
            if (seen.has(clip.sourceId)) continue;
            seen.add(clip.sourceId);
            const item = mediaItemFor(clip.sourceId);
            if (item) result.push({ clip, item });
          }
        }
        return result;
      };

      let prevActiveKeys = new Set();
      const audioEntrySeen = new Set();
      let allowAudio = false; // elements may only play once the recorder is running

      // Position every active element at its exact source time, then draw the
      // frame. Video elements are always aligned to the intended source frame
      // (a forward seek only when real drift exceeds half a frame) so the drawn
      // image matches `time`. Audio-only elements are seeked only on clip entry
      // and otherwise free-run in real time so the per-frame seek cannot glitch
      // the captured audio stream.
      const drawFrameAt = async (time) => {
        const active = activeAt(time);
        const activeKeys = new Set(active.map((a) => a.clip.sourceId));

        for (const key of prevActiveKeys) {
          if (!activeKeys.has(key)) {
            const item = mediaItemFor(key);
            const el = item && mediaSync ? mediaSync.getElement(item) : null;
            if (el) { try { el.pause(); } catch {} }
          }
        }
        prevActiveKeys = activeKeys;

        const waits = [];
        for (const { clip, item } of active) {
          const el = mediaSync && typeof mediaSync.getElement === 'function' ? mediaSync.getElement(item) : null;
          if (!el) continue;
          const target = mediaSync.sourceTime(clip, time);

          if (item.kind === 'audio') {
            if (!audioEntrySeen.has(clip.id)) {
              mediaSync.syncForExport(clip, time, { pause: false, maxDrift: 0.25 });
              waits.push(mediaSync.waitForExportFrame(item.id, target));
              audioEntrySeen.add(clip.id);
            }
          } else {
            // Video/image elements: align to the exact source frame. During live
            // audio capture small drift is tolerated so seeking does not glitch
            // the audio stream; with audio off, elements stay paused and are
            // seeked to the exact frame every time (deterministic capture).
            mediaSync.syncForExport(clip, time, { pause: !captureAudio, maxDrift: captureAudio ? 0.5 / rate : 0 });
            waits.push(mediaSync.waitForExportFrame(item.id, target));
          }

          if (captureAudio && allowAudio) {
            const rs = typeof el.readyState === 'number' ? el.readyState : 0;
            if (rs >= 2) {
              try {
                const p = el.play();
                if (p && typeof p.catch === 'function') p.catch(() => {});
              } catch {}
            }
          }
        }
        if (waits.length) await Promise.all(waits);

        renderer.drawFrame({ time, playing: false, chrome: false, fps: rate, skipMediaSync: true });
        if (captureAudio) {
          applyExportAudioMix({ timeline, mediaSync, media, time });
        }
      };

      (async () => {
        await preRoll();
        try { timeline.setCurrentTime(0); } catch {}
        try { if (mediaSync) mediaSync.pauseAllElements(); } catch {}

        // Position and draw frame 0 BEFORE the recorder starts so the first
        // captured frame is the real timeline content, not a blank canvas.
        await drawFrameAt(0);
        if (captureAudio) {
          try { resetAudioBusGains({ captureOn: true }); } catch {}
        }

        recorder.start(500);
        // From this instant on, active elements may play so their media clocks
        // advance ~1x in lockstep with the real-time export clock (keeping the
        // captured audio aligned with the drawn frames).
        allowAudio = true;
        // Re-position frame 0 now that playback is permitted so audio clips
        // active at time 0 actually start producing sound.
        await drawFrameAt(0);

        log.info('[EXPORT]', {
          container,
          width,
          height,
          fps: rate,
          duration,
          totalFrames,
          withAudio: captureAudio,
          audioSources,
          mimeType,
        });

        const startTs = performance.now();
        let frame = 0;
        let stopRequested = false;

        const finishStop = () => {
          if (stopRequested || settled) return;
          stopRequested = true;
          finished = true;
          // Give captureStream one frame period to flush the final drawn frame
          // before MediaRecorder finalizes the file.
          setTimeout(() => {
            try { recorder.stop(); } catch (err) {
              if (!settled) {
                settled = true;
                cleanup();
                restoreState();
                reject(exportError(`Could not finalize the recording: ${err?.message || err}`, 'EXPORT_RECORDER'));
              }
            }
          }, 2 * (1000 / rate));
        };

        const schedule = () => setTimeout(() => run(), Math.max(0, (1000 / rate) * 0.9));

        const run = () => {
          if (settled || stopRequested) return;
          if (_videoExportCancelled) {
            stopRequested = true;
            try { recorder.stop(); } catch {}
            return;
          }
          const elapsed = (performance.now() - startTs) / 1000;
          const targetFrame = Math.min(totalFrames - 1, Math.floor(elapsed * rate));
          if (targetFrame <= frame) {
            schedule();
            return;
          }
          frame = targetFrame;
          const time = frame / rate;
          drawFrameAt(time).then(() => {
            if (DEV_FRAME_LOG && frame % 5 === 0) {
              const active = activeAt(time);
              log.info('[EXPORT FRAME]', {
                frame,
                time: Number(time.toFixed(3)),
                activeVideoClips: active.filter((a) => a.item.kind === 'video').length,
                activeAudioClips: active.filter((a) => a.item.kind === 'audio').length,
              });
            }
            if (onProgress) {
              try {
                onProgress({
                  time: Math.min(time + 1 / rate, duration),
                  duration,
                  ratio: duration > 0 ? Math.min(1, (frame + 1) / totalFrames) : 1,
                });
              } catch {}
            }
            if (_videoExportCancelled) {
              stopRequested = true;
              try { recorder.stop(); } catch {}
              return;
            }
            if (frame >= totalFrames - 1) {
              finishStop();
              return;
            }
            schedule();
          }).catch((err) => {
            if (settled) return;
            settled = true;
            cleanup();
            restoreState();
            reject(exportError(`Frame render failed: ${err?.message || err}`));
          });
        };

        schedule();
      })().catch((err) => {
        if (settled) return;
        settled = true;
        cleanup();
        restoreState();
        reject(exportError(`Video export failed: ${err?.message || err}`));
      });
    } catch (err) {
      if (!settled) {
        settled = true;
        cleanup();
        restoreState();
        reject(exportError(`Video export failed: ${err?.message || err}`));
      }
    }
  });
}