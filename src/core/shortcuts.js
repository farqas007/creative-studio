import { logger } from '../utils/logger.js';

const log = logger('shortcuts');

const MODIFIERS = ['mod', 'ctrl', 'meta', 'alt', 'shift'];

const registry = new Map();

function isMac() {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
}

function keyToken(e) {
  return e.key === ' ' ? 'space' : e.key.toLowerCase();
}

function tokensToSet(tokens) {
  const set = new Set(tokens.map((t) => t.trim().toLowerCase()));
  if (set.has('cmd')) set.add('mod');
  if (set.has('ctrl') || set.has('command')) set.add('mod');
  return set;
}

function matches(event, tokens) {
  const set = tokensToSet(tokens);
  const wantMod = set.has('mod');
  const mod = isMac() ? event.metaKey : event.ctrlKey;
  if (wantMod && !mod) return false;
  if (!wantMod && (event.ctrlKey || event.metaKey)) return false;
  if (set.has('shift') !== event.shiftKey) return false;
  if (set.has('alt') !== event.altKey) return false;
  if (set.has('ctrl') !== event.ctrlKey) return false;
  if (set.has('meta') !== event.metaKey) return false;

  const key = keyToken(event);
  const keyTokens = [...set].filter((t) => !MODIFIERS.includes(t));
  if (keyTokens.length === 0) return false;
  return keyTokens.some((k) => k === key);
}

export function registerShortcut(accelerator, handler, { id, description } = {}) {
  const tokens = accelerator.split('+').map((t) => t.trim().toLowerCase());
  const entry = { id: id || accelerator, accelerator, tokens, handler, description };
  registry.set(entry.id, entry);
  return () => registry.delete(entry.id);
}

export function unregisterShortcut(id) {
  registry.delete(id);
}

export function listShortcuts() {
  return [...registry.values()].map((s) => ({ id: s.id, accelerator: s.accelerator, description: s.description }));
}

function onKeyDown(event) {
  const target = event.target;
  if (target instanceof HTMLElement) {
    const tag = target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable) {
      if (['space', 'backspace', 'delete', 'enter'].includes(keyToken(event))) return;
    }
  }

  for (const entry of registry.values()) {
    if (!entry.handler) continue;
    if (matches(event, entry.tokens)) {
      let result;
      try {
        result = entry.handler(event);
      } catch (err) {
        log.error('shortcut handler failed', entry.id, err);
        continue;
      }
      if (result !== false) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
    }
  }
}

let attached = false;

export function initShortcuts() {
  if (attached) return () => {};
  attached = true;
  window.addEventListener('keydown', onKeyDown, true);
  return () => {
    attached = false;
    window.removeEventListener('keydown', onKeyDown, true);
  };
}