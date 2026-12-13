import { logger } from '../utils/logger.js';

const log = logger('media-store');

const DB_NAME = 'creative-studio-media';
const DB_VERSION = 1;
const STORE_NAME = 'blobs';

let _dbPromise = null;

function openDB() {
  if (_dbPromise) return _dbPromise;
  if (typeof indexedDB === 'undefined') {
    _dbPromise = Promise.reject(new Error('IndexedDB not available'));
    return _dbPromise;
  }
  _dbPromise = new Promise((resolve, reject) => {
    let request;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (err) {
      log.error('failed to open IndexedDB', err);
      _dbPromise = Promise.reject(err);
      reject(err);
      return;
    }
    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      const err = request.error;
      log.error('IndexedDB open failed', err);
      reject(err);
    };
  });
  return _dbPromise;
}

function tx(mode) {
  return openDB().then((db) => {
    const transaction = db.transaction(STORE_NAME, mode);
    return transaction.objectStore(STORE_NAME);
  });
}

export function putBlob(id, blob) {
  return tx('readwrite').then(
    (store) =>
      new Promise((resolve, reject) => {
        const req = store.put(blob, id);
        req.onsuccess = () => resolve(true);
        req.onerror = () => {
          log.warn('putBlob failed for', id, req.error);
          reject(req.error);
        };
      })
  ).catch((err) => {
    log.warn('putBlob failed', id, err);
    return false;
  });
}

export function getBlob(id) {
  return tx('readonly').then(
    (store) =>
      new Promise((resolve, reject) => {
        const req = store.get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => {
          log.warn('getBlob failed for', id, req.error);
          reject(req.error);
        };
      })
  ).catch((err) => {
    log.warn('getBlob failed', id, err);
    return null;
  });
}

export function deleteBlob(id) {
  return tx('readwrite').then(
    (store) =>
      new Promise((resolve, reject) => {
        const req = store.delete(id);
        req.onsuccess = () => resolve(true);
        req.onerror = () => {
          log.warn('deleteBlob failed for', id, req.error);
          reject(req.error);
        };
      })
  ).catch((err) => {
    log.warn('deleteBlob failed', id, err);
    return false;
  });
}

export function clearAll() {
  return tx('readwrite').then(
    (store) =>
      new Promise((resolve, reject) => {
        const req = store.clear();
        req.onsuccess = () => resolve(true);
        req.onerror = () => {
          log.warn('clearAll failed', req.error);
          reject(req.error);
        };
      })
  ).catch((err) => {
    log.warn('clearAll failed', err);
    return false;
  });
}

export function hasBlob(id) {
  return tx('readonly').then(
    (store) =>
      new Promise((resolve, reject) => {
        const req = store.count(id);
        req.onsuccess = () => resolve(req.result > 0);
        req.onerror = () => {
          log.warn('hasBlob failed for', id, req.error);
          reject(req.error);
        };
      })
  ).catch((err) => {
    log.warn('hasBlob failed', id, err);
    return false;
  });
}
