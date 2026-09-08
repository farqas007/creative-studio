import { APP } from '../core/config.js';
import { logger } from '../utils/logger.js';

const log = logger('export');

export const EXPORT_FORMATS = [
  { id: 'mp4-h264', name: 'MP4 (H.264)', video: true, container: 'mp4', codec: 'h264' },
  { id: 'webm', name: 'WebM (VP9)', video: true, container: 'webm', codec: 'vp9' },
  { id: 'png-sequence', name: 'PNG Sequence', video: false, container: 'png' },
  { id: 'project-json', name: 'Creative Studio Project (.csproj.json)', video: false, container: 'json' },
];

export function serializeProjectAsset(projectPayload) {
  if (!projectPayload) return null;
  try {
    return JSON.stringify(
      { ...projectPayload, exportedBy: { app: APP.name, version: APP.version }, exportedAt: Date.now() },
      null,
      2
    );
  } catch (err) {
    log.error('serialization failed', err);
    return null;
  }
}

export function downloadBlob(content, filename, mimeType = 'application/json') {
  if (typeof document === 'undefined') return false;
  const blob = content instanceof Blob
    ? content
    : new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return true;
}

export function exportProjectJSON(projectPayload, filename) {
  const json = serializeProjectAsset(projectPayload);
  if (!json) {
    log.error('could not serialize project for export');
    return false;
  }
  const name = filename || `${(projectPayload?.name || 'untitled').replace(/[^\w.-]+/g, '-')}.csproj.json`;
  return downloadBlob(json, name, 'application/json');
}

export function exportSettingsSupported() {
  return false;
}

export async function renderVideoExport(settings) {
  log.info('video export requested', settings);
  throw new Error(
    'Video/audio rendering is implemented in a later phase. JSON project export is available in this foundation build.'
  );
}

export async function runExport(projectPayload, formatId) {
  const format = EXPORT_FORMATS.find((f) => f.id === formatId) || EXPORT_FORMATS[3];
  if (format.container === 'json') {
    return exportProjectJSON(projectPayload);
  }
  try {
    await renderVideoExport({ formatId, ...format });
  } catch (err) {
    log.warn(err.message);
    return exportProjectJSON(projectPayload);
  }
  return false;
}