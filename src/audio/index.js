export const AUDIO_PEAKS = 128;

export function createAudioClip(media, { start = 0 } = {}) {
  const duration = Number.isFinite(media.duration) && media.duration > 0
    ? media.duration
    : 5;
  return {
    type: 'audio',
    sourceId: media.id,
    name: media.name,
    start,
    duration,
    in: 0,
    out: duration,
    volume: 1,
    muted: false,
    waveform: null,
  };
}

export function getAudioMetadata(url) {
  return new Promise((resolve, reject) => {
    if (typeof document === 'undefined') {
      reject(new Error('getAudioMetadata requires a browser DOM'));
      return;
    }
    const audio = document.createElement('audio');
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      const meta = { duration: audio.duration };
      URL.revokeObjectURL(audio.src);
      resolve(meta);
    };
    audio.onerror = () => reject(new Error('Could not read audio metadata'));
    audio.src = url;
  });
}

export function makeWaveformPlaceholder(points = AUDIO_PEAKS, seed = 1) {
  const out = new Array(points);
  let s = seed * 3.7 + 1;
  for (let i = 0; i < points; i++) {
    s = (s * 16807) % 2147483647;
    const r = s / 2147483647;
    out[i] = 0.2 + Math.abs(Math.sin(i * 0.55 + seed)) * r;
  }
  return out;
}

export function analyzeWaveform(url, samples = AUDIO_PEAKS) {
  return new Promise((resolve, reject) => {
    if (typeof OfflineAudioContext === 'undefined') {
      reject(new Error('Web Audio offline analysis is not available'));
      return;
    }
    const ctx = new OfflineAudioContext(1, 44100 * 10, 44100);
    fetch(url)
      .then((res) => res.arrayBuffer())
      .then((buffer) => ctx.decodeAudioData(buffer))
      .then((decoded) => {
        const data = decoded.getChannelData(0);
        const step = Math.max(1, Math.floor(data.length / samples));
        const peaks = new Array(samples);
        for (let i = 0; i < samples; i++) {
          let max = 0;
          for (let j = i * step; j < Math.min((i + 1) * step, data.length); j++) {
            const v = Math.abs(data[j]);
            if (v > max) max = v;
          }
          peaks[i] = max;
        }
        resolve(peaks);
      })
      .catch((err) => {
        console.warn('[cs:audio] waveform analysis failed', err);
        resolve(makeWaveformPlaceholder(samples));
      });
  });
}