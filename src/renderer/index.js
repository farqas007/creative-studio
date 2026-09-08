import { logger } from '../utils/logger.js';
import { formatTimecode } from '../utils/format.js';
import { APP } from '../core/config.js';

const log = logger('renderer');

function hexToRgba(hex, alpha = 1) {
  const n = parseInt(hex.replace('#', ''), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r},${g},${b},${alpha})`;
}

const ACENT = '#ff5c8a';

export class Renderer {
  constructor() {
    this.canvas = null;
    this.ctx = null;
    this.width = 0;
    this.height = 0;
    this._frameId = 0;
    this._lastTs = 0;
    this._onTick = null;
    this._state = {
      media: [],
    };
  }

  attach(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.resize();
    return this;
  }

  setState(state = {}) {
    this._state = { ...this._state, ...state };
    return this;
  }

  setTickHandler(fn) {
    this._onTick = fn;
    return this;
  }

  resize() {
    if (!this.canvas || !this.ctx) return;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const dpr = window.devicePixelRatio || 1;
    this.width = Math.round(rect.width * dpr);
    this.height = Math.round(rect.height * dpr);
    if (this.canvas.width !== this.width) this.canvas.width = this.width;
    if (this.canvas.height !== this.height) this.canvas.height = this.height;
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.scale(dpr, dpr);
  }

  _dims() {
    const rect = this.canvas.getBoundingClientRect();
    return { w: Math.max(1, rect.width), h: Math.max(1, rect.height) };
  }

  _drawClipFrame(ctx, clipAt, w, h) {
    if (!clipAt || !clipAt.sourceId) return false;
    const mediaSync = this._state.mediaSync;
    if (!mediaSync) return false;
    const media = (this._state.media || []).find?.((m) => m.id === clipAt.sourceId);
    if (!media) return false;
    const el = mediaSync.getElement(media);
    if (!el || !mediaSync.isReady(media.id)) return false;
    const srcW = media.kind === 'image' ? el.naturalWidth || el.width : el.videoWidth || 0;
    const srcH = media.kind === 'image' ? el.naturalHeight || el.height : el.videoHeight || 0;
    if (!srcW || !srcH) return false;
    const scale = Math.min(w / srcW, h / srcH);
    const dw = srcW * scale;
    const dh = srcH * scale;
    ctx.save();
    ctx.drawImage(el, (w - dw) / 2, (h - dh) / 2, dw, dh);
    ctx.restore();
    return true;
  }

  drawFrame({ time = 0, clip = null, playing = false, fps = 30 } = {}) {
    if (!this.ctx) return;
    const { w, h } = this._dims();
    const ctx = this.ctx;

    ctx.clearRect(0, 0, w, h);
    const gradient = ctx.createLinearGradient(0, 0, w, h);
    gradient.addColorStop(0, '#14121f');
    gradient.addColorStop(1, '#0b0b13');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);

    const cx = w / 2;
    const cy = h / 2;

    const timeline = this._state.timeline || null;
    const clipAt = clip || timeline?.getClipAt?.(time) || null;

    const mediaSync = this._state.mediaSync || null;
    if (timeline && mediaSync) mediaSync.syncActive(timeline, time);

    let frameDrawn = false;
    if (clipAt) frameDrawn = this._drawClipFrame(ctx, clipAt, w, h);

    if (!frameDrawn) {
      ctx.save();
      ctx.globalAlpha = 0.12 + (playing ? 0.08 : 0);
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        ctx.arc(cx, cy, 60 + i * 34 + Math.sin(time / 4 + i) * 8, 0, Math.PI * 2);
      }
      ctx.lineWidth = 2;
      ctx.strokeStyle = ACENT;
      ctx.stroke();
      ctx.restore();
    }

    ctx.fillStyle = 'rgba(242,241,250,0.12)';
    ctx.font = '500 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (clipAt && !frameDrawn) {
      ctx.fillStyle = hexToRgba('#f2f1fa', 0.92);
      ctx.font = 'bold 22px system-ui, sans-serif';
      ctx.fillText(clipAt.name || 'Clip', cx, cy - 16);

      ctx.font = '500 11px system-ui, sans-serif';
      const media = (this._state.media || []).find?.((m) => m.id === clipAt.sourceId);
      const detail = media
        ? `${media.kind} · ${clipAt.type}`
        : `${clipAt.type} clip`;
      ctx.fillStyle = 'rgba(242,241,250,0.55)';
      ctx.fillText(detail, cx, cy + 10);
    } else if (!clipAt) {
      ctx.fillStyle = 'rgba(242,241,250,0.25)';
      ctx.font = '500 13px system-ui, sans-serif';
      ctx.fillText('No clip at playhead', cx, cy - 8);
      ctx.fillStyle = 'rgba(242,241,250,0.4)';
      ctx.font = '600 28px system-ui, sans-serif';
      ctx.fillText(APP.shortName, cx, cy + 28);
    } else if (frameDrawn) {
      ctx.fillStyle = 'rgba(242,241,250,0.18)';
      ctx.font = '500 11px system-ui, sans-serif';
      ctx.fillText(clipAt.name || 'Clip', cx, cy - (h / 2) + 14);
    }

    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.font = '500 12px ui-monospace, "SF Mono", monospace';
    ctx.fillStyle = 'rgba(242,241,250,0.7)';
    ctx.fillText(formatTimecode(time, fps), w - 10, h - 8);

    ctx.textAlign = 'left';
    if (this._state.timeline) {
      const dur = this._state.timeline.duration();
      ctx.fillStyle = 'rgba(242,241,250,0.35)';
      ctx.fillText(`${Math.max(1, Math.round(dur))}s`, 4, h - 8);
    }
  }

  play() {
    if (this._frameId) return;
    this._lastTs = performance.now();
    const loop = (ts) => {
      const dt = (ts - this._lastTs) / 1000;
      this._lastTs = ts;
      if (this._onTick) this._onTick(dt);
      const timeline = this._state.timeline;
      if (timeline?.playing) {
        const clip = timeline.getClipAt(timeline.currentTime);
        this.drawFrame({ time: timeline.currentTime, clip, playing: true, fps: this._state.fps || 30 });
        this._frameId = requestAnimationFrame(loop);
      } else {
        this._frameId = 0;
      }
    };
    this._frameId = requestAnimationFrame(loop);
  }

  stop() {
    if (this._frameId) {
      cancelAnimationFrame(this._frameId);
      this._frameId = 0;
    }
  }

  destroy() {
    this.stop();
    this._onTick = null;
    this.canvas = null;
    this.ctx = null;
  }
}

export function createRenderer() {
  return new Renderer();
}

export function renderPlaceholder(canvas, { text = 'Creative Studio', tint = ACENT } = {}) {
  return new Renderer().attach(canvas).drawFrame({ clip: null });
}