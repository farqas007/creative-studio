import { APP } from '../core/config.js';

export const VIDEO_TRACK_TYPES = ['video', 'text', 'image'];

export function createVideoClip(media, { start = 0 } = {}) {
  const duration = Number.isFinite(media.duration) && media.duration > 0
    ? media.duration
    : 5;
  return {
    type: 'video',
    sourceId: media.id,
    name: media.name,
    start,
    duration,
    in: 0,
    out: duration,
  };
}

export function getVideoMetadata(url) {
  return new Promise((resolve, reject) => {
    if (typeof document === 'undefined') {
      reject(new Error('getVideoMetadata requires a browser DOM'));
      return;
    }
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      const meta = {
        duration: video.duration,
        width: video.videoWidth,
        height: video.videoHeight,
      };
      URL.revokeObjectURL(video.src);
      resolve(meta);
    };
    video.onerror = () => reject(new Error('Could not read video metadata'));
    video.src = url;
  });
}

export function videoPathFor(item) {
  return item?.url && typeof item === 'object' ? item.url : null;
}

export function describeApp() {
  return `${APP.name} v${APP.version} video module ready`;
}