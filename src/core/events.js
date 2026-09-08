import { logger } from '../utils/logger.js';

const log = logger('events');

export class EventBus {
  constructor() {
    this._listeners = new Map();
  }

  on(type, handler) {
    if (!this._listeners.has(type)) this._listeners.set(type, new Set());
    this._listeners.get(type).add(handler);
    return () => this.off(type, handler);
  }

  onAny(handler) {
    const inner = (type, detail) => handler(type, detail);
    this._any = this._any || new Set();
    this._any.add(inner);
    return () => this._any.delete(inner);
  }

  off(type, handler) {
    this._listeners.get(type)?.delete(handler);
  }

  emit(type, detail) {
    if (this._any) {
      for (const handler of this._any) {
        try {
          handler(type, detail);
        } catch (err) {
          log.error('any-handler error', type, err);
        }
      }
    }
    const set = this._listeners.get(type);
    if (!set) return;
    for (const handler of [...set]) {
      try {
        handler(detail, type);
      } catch (err) {
        log.error('handler error for', type, err);
      }
    }
  }

  clear() {
    this._listeners.clear();
    this._any?.clear();
  }
}

export const events = new EventBus();

export default events;