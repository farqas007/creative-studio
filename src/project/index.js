import { APP, PROJECT } from '../core/config.js';
import { events } from '../core/events.js';
import { EVT } from '../core/eventTypes.js';
import { uid } from '../utils/id.js';
import { logger } from '../utils/logger.js';

const log = logger('project');

const STORAGE_KEY = PROJECT.storageKey;

function storageAvailable() {
  try {
    return typeof localStorage !== 'undefined';
  } catch {
    return false;
  }
}

export class Project {
  constructor() {
    this.id = '';
    this.name = '';
    this.settings = { ...PROJECT.defaults.settings };
    this.createdAt = 0;
    this.lastModified = 0;
    this.timeline = null;
    this.mediaMeta = [];
  }

  newProject(name = PROJECT.defaultName) {
    const now = Date.now();
    this.id = uid('project');
    this.name = name;
    this.settings = { ...PROJECT.defaults.settings };
    this.createdAt = now;
    this.lastModified = now;
    this.timeline = null;
    this.mediaMeta = [];
    this._notify(EVT.PROJECT_NEW);
    return this;
  }

  _notify(type) {
    this.lastModified = Date.now();
    events.emit(type, { project: this.serialize(), name: this.name });
  }

  touch() {
    this.lastModified = Date.now();
    events.emit(EVT.PROJECT_CHANGED, { project: this.serialize(), name: this.name });
  }

  attachTimeline(timeline) {
    this.timeline = timeline;
  }

  serialize() {
    const timeline =
      typeof this.timeline?.serialize === 'function'
        ? this.timeline.serialize()
        : this.timelineData || { tracks: [], currentTime: 0, playing: false };
    return {
      app: APP.name,
      schemaVersion: 1,
      id: this.id,
      name: this.name,
      settings: this.settings,
      createdAt: this.createdAt,
      lastModified: this.lastModified,
      timeline,
      media: this.mediaMeta,
    };
  }

  deserialize(data) {
    if (!data || typeof data !== 'object') return false;
    this.id = data.id || uid('project');
    this.name = data.name || PROJECT.defaultName;
    this.settings = { ...PROJECT.defaults.settings, ...(data.settings || {}) };
    this.createdAt = data.createdAt || Date.now();
    this.lastModified = data.lastModified || this.createdAt;
    this.timelineData = data.timeline || { tracks: [], currentTime: 0, playing: false };
    this.mediaMeta = Array.isArray(data.media) ? data.media : [];
    this._notify(EVT.PROJECT_LOADED);
    return true;
  }

  saveToStorage() {
    if (!storageAvailable()) return false;
    try {
      const payload = this.serialize();
      const timeline = this.timeline ? this.timeline.serialize() : payload.timeline;
      payload.timeline = timeline;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      this.lastModified = Date.now();
      events.emit(EVT.PROJECT_SAVED, { name: this.name });
      return true;
    } catch (err) {
      log.error('failed to save project to storage', err);
      return false;
    }
  }

  static loadFromStorage() {
    if (!storageAvailable()) return null;
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    try {
      const data = JSON.parse(raw);
      if (data?.app !== APP.name) return null;
      return data;
    } catch (err) {
      log.error('failed to parse stored project', err);
      return null;
    }
  }

  clearStorage() {
    if (!storageAvailable()) return;
    localStorage.removeItem(STORAGE_KEY);
  }
}

export function createProject() {
  return new Project();
}