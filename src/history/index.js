import { events } from '../core/events.js';
import { EVT } from '../core/eventTypes.js';
import { logger } from '../utils/logger.js';

const log = logger('history');

export class History {
  constructor({ limit = 50, getState } = {}) {
    this.limit = limit;
    this.getState = getState || (() => ({}));
    this.undoStack = [];
    this.redoStack = [];
    this.notify = () => {};
  }

  _emit() {
    this.notify({ canUndo: this.canUndo(), canRedo: this.canRedo() });
    events.emit(EVT.HISTORY_CHANGED, { canUndo: this.canUndo(), canRedo: this.canRedo() });
  }

  push(label = 'Edit', restoreState) {
    const snapshot = restoreState !== undefined ? restoreState : this.getState();
    this.undoStack.push({ label, snapshot });
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack = [];
    this._emit();
  }

  canUndo() {
    return this.undoStack.length > 0;
  }

  canRedo() {
    return this.redoStack.length > 0;
  }

  undo() {
    const entry = this.undoStack.pop();
    if (!entry) {
      this._emit();
      return false;
    }
    const current = { label: entry.label, snapshot: this.getState() };
    this.redoStack.push(current);
    this._apply(entry.snapshot);
    events.emit(EVT.HISTORY_UNDO, { label: entry.label });
    this._emit();
    return true;
  }

  redo() {
    const entry = this.redoStack.pop();
    if (!entry) {
      this._emit();
      return false;
    }
    this.undoStack.push({ label: entry.label, snapshot: this.getState() });
    this._apply(entry.snapshot);
    events.emit(EVT.HISTORY_REDO, { label: entry.label });
    this._emit();
    return true;
  }

  _apply(snapshot) {
    if (typeof this.applySnapshot === 'function') {
      this.applySnapshot(snapshot);
    }
  }

  clear() {
    this.undoStack = [];
    this.redoStack = [];
    this._emit();
  }
}

export function createHistory(opts) {
  return new History(opts);
}