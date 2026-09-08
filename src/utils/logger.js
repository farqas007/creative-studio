const LEVELS = ['debug', 'info', 'warn', 'error'];
const current = LEVELS.indexOf('debug');

function now() {
  return new Date().toISOString().slice(11, 23);
}

function make(scope) {
  const prefix = scope ? `[cs:${scope}]` : '[cs]';
  const out = {};
  for (const level of LEVELS) {
    out[level] = (...args) => {
      if (LEVELS.indexOf(level) < current) return;
      const fn = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;
      fn(`${now()} ${prefix} ${level.toUpperCase()}`, ...args);
    };
  }
  return out;
}

export function logger(scope) {
  return make(scope);
}

export const log = make('app');