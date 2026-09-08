const DEFAULTS = {
  app: {
    ready: false,
  },
  project: {
    name: 'Untitled Project',
    modified: 0,
  },
  tool: 'select',
  selection: null,
  playing: false,
  time: 0,
  timelineRevision: 0,
  mediaCount: 0,
  history: {
    canUndo: false,
    canRedo: false,
  },
};

function setPath(state, path, value) {
  const parts = path.split('.');
  let node = state;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    if (node[key] == null || typeof node[key] !== 'object') node[key] = {};
    node = node[key];
  }
  node[parts[parts.length - 1]] = value;
}

function getPath(state, path) {
  return path
    .split('.')
    .reduce((node, key) => (node == null ? undefined : node[key]), state);
}

export class Store {
  constructor(initial = {}) {
    this._state = initial;
    this._listeners = new Set();
  }

  get(path) {
    return getPath(this._state, path);
  }

  set(path, value) {
    const before = getPath(this._state, path);
    if (Object.is(before, value)) return;
    setPath(this._state, path, value);
    this._emit(path, value);
  }

  update(fn) {
    fn(this._state);
    this._emit('*', this._state);
  }

  subscribe(listener) {
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  }

  snapshot() {
    return JSON.parse(JSON.stringify(this._state));
  }

  reset() {
    this._state = JSON.parse(JSON.stringify(DEFAULTS));
    this._emit('*', this._state);
  }

  _emit(path, value) {
    for (const listener of [...this._listeners]) {
      try {
        listener(path, value);
      } catch (err) {
        console.error('[cs:store] listener error', err);
      }
    }
  }
}

export function createStore() {
  return new Store(structuredClone(DEFAULTS));
}

export const store = createStore();