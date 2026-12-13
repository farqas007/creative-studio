import { logger } from '../utils/logger.js';
import { formatTimecode } from '../utils/format.js';
import { APP } from '../core/config.js';
import { buildClipFilter } from '../effects/index.js';

const log = logger('renderer');

const ACENT = '#ff5c8a';

export class Renderer {
  constructor() {
    this.canvas = null;
    this.ctx = null;
    this.width = 0;
    this.height = 0;
    this._cssW = 0;
    this._cssH = 0;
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
    if (!this.canvas || !this.ctx) return false;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      return false;
    }
    const dpr = window.devicePixelRatio || 1;
    this.width = Math.round(rect.width * dpr);
    this.height = Math.round(rect.height * dpr);
    this._cssW = rect.width;
    this._cssH = rect.height;
    const changed =
      this.canvas.width !== this.width || this.canvas.height !== this.height;
    if (this.canvas.width !== this.width) this.canvas.width = this.width;
    if (this.canvas.height !== this.height) this.canvas.height = this.height;
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.scale(dpr, dpr);
    return changed;
  }

  _dims() {
    if (this._cssW && this._cssH) return { w: this._cssW, h: this._cssH };
    const rect = this.canvas.getBoundingClientRect();
    return { w: Math.max(1, rect.width), h: Math.max(1, rect.height) };
  }

  _applyTransform(ctx, clip, w, h) {
    const t = clip.transform;
    if (!t) return;
    const cx = w / 2;
    const cy = h / 2;
    ctx.translate(cx + (t.x || 0), cy + (t.y || 0));
    if (t.rotation) ctx.rotate((t.rotation * Math.PI) / 180);
    if (t.scale && t.scale !== 1) ctx.scale(t.scale, t.scale);
    ctx.globalAlpha *= t.opacity ?? 1;
    ctx.translate(-cx, -cy);
  }

  _drawMediaClip(ctx, clipAt, w, h) {
    if (!clipAt || !clipAt.sourceId) return false;
    const mediaSync = this._state.mediaSync;
    if (!mediaSync) return false;
    const media = (this._state.media || []).find?.((m) => m.id === clipAt.sourceId);
    if (!media) return false;
    const el = mediaSync.getElement(media);
    if (!el) return false;
    if (!mediaSync.isReady(media.id) && (el.tagName !== 'VIDEO' || el.readyState < 2)) {
      return false;
    }
    const srcW = media.kind === 'image' ? el.naturalWidth || el.width : el.videoWidth || 0;
    const srcH = media.kind === 'image' ? el.naturalHeight || el.height : el.videoHeight || 0;
    if (!srcW || !srcH) {
      return false;
    }

    const filter = buildClipFilter(clipAt);
    ctx.save();
    if (filter) ctx.filter = filter;
    this._applyTransform(ctx, clipAt, w, h);
    const scale = Math.min(w / srcW, h / srcH);
    const dw = srcW * scale;
    const dh = srcH * scale;
    ctx.drawImage(el, (w - dw) / 2, (h - dh) / 2, dw, dh);
    ctx.restore();
    return true;
  }

  _drawTextClip(ctx, clip, w, h) {
    if (!clip || clip.type !== 'text' || !clip.content) return false;
    const style = clip.style || {};
    const fontSize = Number(style.fontSize) || 48;
    const fontFamily = style.fontFamily || 'system-ui';
    const fontWeight = style.fontWeight || '700';
    const color = style.color || '#ffffff';
    const align = style.align || 'center';
    const vertical = style.vertical || 'middle';
    const opacity = style.opacity ?? 1;
    const letterSpacing = Number(style.letterSpacing) || 0;

    ctx.save();
    const filter = buildClipFilter(clip);
    if (filter) ctx.filter = filter;
    this._applyTransform(ctx, clip, w, h);
    ctx.globalAlpha *= opacity;
    ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
    ctx.textBaseline = 'middle';

    let lineX = w / 2;
    if (align === 'left') {
      ctx.textAlign = 'left';
      lineX = fontSize * 0.6 + 12;
    } else if (align === 'right') {
      ctx.textAlign = 'right';
      lineX = w - fontSize * 0.6 - 12;
    } else {
      ctx.textAlign = 'center';
      lineX = w / 2;
    }

    let lineY = h / 2;
    if (vertical === 'top') lineY = fontSize + 12;
    else if (vertical === 'bottom') lineY = h - fontSize - 12;

    const text = String(clip.content);
    if (style.background) {
      const bgColor = style.background;
      ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
      const metrics = ctx.measureText(text);
      const boxX = align === 'left' ? lineX : align === 'right' ? lineX - metrics.width : lineX - metrics.width / 2;
      const boxY = lineY - fontSize * 0.72;
      ctx.fillStyle = bgColor;
      ctx.fillRect(boxX - 8, boxY, metrics.width + 16, fontSize * 1.44);
    }

    if (letterSpacing) {
      ctx.letterSpacing = `${letterSpacing}px`;
    }

    ctx.fillStyle = color;
    ctx.fillText(text, lineX, lineY);

    if (letterSpacing) {
      ctx.letterSpacing = '0px';
    }

    ctx.restore();
    return true;
  }

  _drawClipLayer(ctx, clip, w, h) {
    if (clip.type === 'text') return this._drawTextClip(ctx, clip, w, h);
    return this._drawMediaClip(ctx, clip, w, h);
  }

  _drawBackground(ctx, w, h) {
    const gradient = ctx.createLinearGradient(0, 0, w, h);
    gradient.addColorStop(0, '#14121f');
    gradient.addColorStop(1, '#0b0b13');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);
  }

  _drawPlaceholder(ctx, w, h, time, playing) {
    const cx = w / 2;
    const cy = h / 2;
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

  drawFrame({ time = 0, clip = null, playing = false, fps = 30, chrome = true, skipMediaSync = false } = {}) {
    if (!this.ctx) return;
    // Self-healing: if the canvas got a real layout size but resize() has not
    // run yet (e.g. the first draw happens before the panel is connected), sync
    // the backing resolution on the first connected paint instead of drawing
    // into a stale default 300x150 buffer.
    if (!this._cssW || !this._cssH) this.resize();
    const { w, h } = this._dims();

    const ctx = this.ctx;

    ctx.clearRect(0, 0, w, h);
    this._drawBackground(ctx, w, h);

    const cx = w / 2;
    const cy = h / 2;

    const timeline = this._state.timeline || null;

    const mediaSync = this._state.mediaSync || null;
    // Normal editor playback uses mediaSync.syncActive() to position media.
    // The frame-based exporter pre-syncs elements itself (syncForExport) so it
    // passes skipMediaSync:true to avoid the preview auto-seek path interfering
    // with the deterministic export clock.
    if (timeline && mediaSync && !skipMediaSync) mediaSync.syncActive(timeline, time);

    let activeLayers = [];
    if (timeline && typeof timeline.getVideoClipsAt === 'function') {
      activeLayers = timeline.getVideoClipsAt(time).map((entry) => entry.clip);
    } else if (clip) {
      activeLayers = [clip];
    } else if (timeline) {
      const c = timeline.getClipAt(time);
      if (c) activeLayers = [c];
    }

    let frameDrawn = false;
    if (activeLayers.length > 0) {
      frameDrawn = true;
      this._drawClipLayer(ctx, activeLayers[0], w, h);
      for (let i = 1; i < activeLayers.length; i++) {
        this._drawClipLayer(ctx, activeLayers[i], w, h);
      }
    }

    // Editor chrome (placeholder rings, labels, timecode, duration) is only
    // painted for the Program Monitor. Export renders pass chrome:false so the
    // recorded pipeline is clean video only.
    if (!frameDrawn && chrome) {
      this._drawPlaceholder(ctx, w, h, time, playing);
    }

    if (chrome) {
      ctx.fillStyle = 'rgba(242,241,250,0.12)';
      ctx.font = '500 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      if (activeLayers.length > 0) {
        ctx.fillStyle = 'rgba(242,241,250,0.18)';
        ctx.font = '500 11px system-ui, sans-serif';
        const topClip = activeLayers[activeLayers.length - 1];
        ctx.fillText(topClip.name || 'Clip', cx, (h / 2) + 14);
      } else {
        ctx.fillStyle = 'rgba(242,241,250,0.25)';
        ctx.font = '500 13px system-ui, sans-serif';
        ctx.fillText('No clip at playhead', cx, cy - 8);
        ctx.fillStyle = 'rgba(242,241,250,0.4)';
        ctx.font = '600 28px system-ui, sans-serif';
        ctx.fillText(APP.shortName, cx, cy + 28);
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
        ctx.font = '500 12px ui-monospace, "SF Mono", monospace';
        ctx.fillText(`${Math.max(1, Math.round(dur))}s`, 4, h - 8);
      }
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
        this.drawFrame({ time: timeline.currentTime, playing: true, fps: this._state.fps || 30 });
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
