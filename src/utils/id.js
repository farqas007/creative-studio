let counter = 0;

export function uid(prefix = 'id') {
  counter += 1;
  const rand = Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  return `${prefix}_${rand}_${counter.toString(36)}`;
}

export function uuid() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return uid('uuid');
}