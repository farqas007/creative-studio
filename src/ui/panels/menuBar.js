import { el, clear } from '../../utils/dom.js';
import { APP } from '../../core/config.js';
import { logger } from '../../utils/logger.js';
import { formatBytes } from '../../utils/format.js';
import {
  EXPORT_RESOLUTIONS,
  EXPORT_QUALITIES,
  exportCapabilities,
} from '../../export/index.js';

const log = logger('export-ui');

function separator() {
  return el('div', { class: 'cs-menu-sep' });
}

function item(label, onClick, shortcut) {
  const node = el('button', {
    class: 'cs-menu-item',
    onclick: onClick,
  });
  node.appendChild(el('span', { text: label }));
  if (shortcut) node.appendChild(el('span', { class: 'cs-menu-item__kbd', text: shortcut }));
  return node;
}

function openExportDialog(app, dialog) {
  if (app.export._videoExportActive) {
    app.setStatus('Video export already running — choose File → Export Video again to cancel it.');
    return;
  }
  dialog.hidden = false;
  const pending = app.export.pendingDownload();
  if (pending) {
    renderSheetBody(app, dialog, {
      pending,
      preamble: 'You have an unclaimed export. If Chrome blocked the earlier download, click Download to save the file.',
    });
  } else {
    renderSettingsBody(app, dialog);
  }
}

function syncExportDialogSupport(dialog) {
  const caps = exportCapabilities();
  const anyAudio = caps.some((c) => c.withAudio);

  for (const option of dialog.mp4Options || []) {
    option.disabled = !caps.some((c) => c.container === 'mp4');
  }
  for (const option of dialog.webmOptions || []) {
    option.disabled = !caps.some((c) => c.container === 'webm');
  }

  if (dialog.formatSel && caps.length > 0 && !dialog._userPicked) {
    const preferred = caps.find((c) => c.withAudio) || caps[0];
    dialog.formatSel.value = preferred.value;
  }

  if (dialog.exportBtn) {
    try { dialog.exportBtn.disabled = caps.length === 0; } catch {}
  }

  if (caps.length === 0) {
    dialog.supportNote.textContent =
      'This browser cannot record video (MediaRecorder unavailable). Export Project (JSON) is still available.';
  } else if (anyAudio) {
    const lines = [];
    lines.push('Audio is captured from the timeline (video clip audio and audio clips).');
    const mp4Av = caps.find((c) => c.container === 'mp4' && c.withAudio);
    const webmAv = caps.find((c) => c.container === 'webm' && c.withAudio);
    if (mp4Av && !webmAv) {
      lines.push(`${mp4Av.label}; WebM is video-only here.`);
    }
    if (webmAv && !mp4Av) {
      lines.push(`${webmAv.label}; MP4 is video-only here.`);
    }
    dialog.supportNote.textContent = lines.join(' ');
  } else {
    dialog.supportNote.textContent =
      'Audio codecs (AAC/Opus) are not supported by this browser\u2019s MediaRecorder, so video exports are video-only.';
  }
}

function runExportFlow(app, dialog) {
  if (app.export._videoExportActive) {
    app.setStatus('Export already in progress.');
    return;
  }
  const caps = exportCapabilities();
  const cap = caps.find((c) => c.value === dialog.formatSel.value) || (caps.find((c) => c.withAudio) || caps[0]);
  if (!cap) {
    app.setStatus('No video format is supported in this browser — use Export Project (JSON).');
    syncExportDialogSupport(dialog);
    return;
  }
  const label = cap.label;
  const withAudio = cap.withAudio;

  const resolution =
    EXPORT_RESOLUTIONS.find((r) => r.id === dialog.resolutionSel.value) || EXPORT_RESOLUTIONS[0];
  const fps = Number(dialog.fpsSel.value) || 30;
  const quality = EXPORT_QUALITIES.find((q) => q.id === dialog.qualitySel.value) || EXPORT_QUALITIES[1];

  app.export._videoExportActive = true;
  dialog.exportBtn.disabled = true;
  let lastBucket = -1;
  app.setStatus(`Preparing export (${label})…`);

  app.export
    .exportVideo({
      format: cap.container,
      withAudio,
      resolution,
      fps,
      bitrate: quality.bitrate,
      onProgress: ({ ratio }) => {
        const bucket = Math.floor(ratio * 50);
        if (bucket !== lastBucket) {
          lastBucket = bucket;
          app.setStatus(`Exporting (${label})… ${Math.floor(ratio * 100)}%`, 3000);
        }
      },
    })
    .then(({ blob, format: f, size, type, withAudio: exportedAudio, codecs }) => {
      const extension = f === 'mp4' ? 'mp4' : 'webm';
      const filename = `creative-studio-export.${extension}`;

      // Inspect the generated blob BEFORE handing it to the download path.
      const isRealMp4 = f === 'mp4' ? /^video\/mp4/i.test(type) && !/webm/i.test(type) : true;
      log.info('export blob ready', { filename, format: f, size, type, isRealMp4, withAudio: exportedAudio, codecs });

      if (f === 'mp4' && !isRealMp4) {
        app.setStatus(`${label} export failed: produced a ${type} blob, expected video/mp4 — not downloading a mislabeled file.`);
        return;
      }
      if (!Number.isFinite(size) || size <= 0) {
        app.setStatus(`${label} export failed: produced an empty file (${size} bytes) — not downloading.`);
        return;
      }
      if (withAudio && !exportedAudio) {
        app.setStatus(`${label} export failed: the recorder produced no audio track — not downloading a silent file.`);
        return;
      }

      const audioNote = withAudio ? ` (${formatBytes(size)}, audio from timeline)` : ` (${formatBytes(size)})`;
      app.setStatus(`${label} export complete — ${filename}${audioNote}`);

      let triggered = false;
      let pending = null;
      try {
        const result = app.export.downloadVideoBlob(blob, filename);
        triggered = !!(result && result.triggered);
        pending = app.export.pendingDownload();
      } catch (err) {
        log.warn('download trigger failed', err);
      }
      if (!pending) {
        app.setStatus(`${label} export complete, but the download could not be prepared in the browser.`);
        return;
      }

      renderSheetBody(app, dialog, {
        pending,
        preamble: triggered
          ? 'Automatic download was triggered. If Chrome blocked it, click Download to save the file to ChromeOS.'
          : 'Export complete, but Chrome blocked the download. Click Download to save the file.',
      });
    })
    .catch((err) => {
      if (err && err.code === 'EXPORT_CANCELLED') {
        app.setStatus('Export cancelled');
      } else {
        log.warn('video export failed', err);
        app.setStatus(`${label} export failed: ${err && err.message ? err.message : String(err)}`);
      }
    })
    .finally(() => {
      app.export._videoExportActive = false;
      dialog.exportBtn.disabled = false;
    });
}

function renderSettingsBody(app, dialog) {
  clear(dialog.card);
  dialog._userPicked = false;
  dialog.card.appendChild(el('h3', { text: 'Export Video' }));

  const formatSel = el('select', { class: 'cs-export-select' });
  const caps = exportCapabilities();
  const mp4Options = [];
  const webmOptions = [];
  for (const cap of caps) {
    const option = el('option', { value: cap.value, text: cap.label });
    formatSel.appendChild(option);
    (cap.container === 'mp4' ? mp4Options : webmOptions).push(option);
  }
  if (caps.length === 0) {
    formatSel.append(
      el('option', { value: '', text: 'No video format available' })
    );
  }
  formatSel.addEventListener('change', () => { dialog._userPicked = true; });
  dialog.formatSel = formatSel;
  dialog.mp4Options = mp4Options;
  dialog.webmOptions = webmOptions;

  const resolutionSel = el('select', { class: 'cs-export-select' });
  for (const res of EXPORT_RESOLUTIONS) {
    resolutionSel.appendChild(el('option', { value: res.id, text: res.label }));
  }
  dialog.resolutionSel = resolutionSel;

  const fpsSel = el('select', { class: 'cs-export-select' });
  const frameRate = Number(app?.project?.settings?.frameRate) || 30;
  const fpsChoices = [...new Set([frameRate, 24, 30, 60])].sort((a, b) => a - b);
  for (const f of fpsChoices) {
    fpsSel.appendChild(el('option', { value: String(f), text: `${f} fps` }));
  }
  dialog.fpsSel = fpsSel;

  const qualitySel = el('select', { class: 'cs-export-select' });
  for (const q of EXPORT_QUALITIES) {
    qualitySel.appendChild(el('option', { value: q.id, text: q.label }));
  }
  dialog.qualitySel = qualitySel;

  dialog.supportNote = el('div', { class: 'cs-export-note' });

  function row(labelText, control) {
    const row = el('div', { class: 'cs-export-row' });
    row.appendChild(el('label', { class: 'cs-export-label', text: labelText }));
    row.appendChild(control);
    return row;
  }

  dialog.card.append(
    row('Format', formatSel),
    dialog.supportNote,
    row('Resolution', resolutionSel),
    row('Frame rate', fpsSel),
    row('Quality', qualitySel)
  );

  const footer = el('div', { class: 'cs-export-footer' });
  const cancelBtn = el('button', {
    class: 'cs-btn cs-btn--ghost',
    type: 'button',
    text: 'Cancel',
    onclick: () => {
      dialog.hidden = true;
    },
  });
  dialog.exportBtn = el('button', {
    class: 'cs-btn cs-btn--primary',
    type: 'button',
    text: 'Export',
    onclick: () => runExportFlow(app, dialog),
  });
  footer.append(cancelBtn, dialog.exportBtn);
  dialog.card.appendChild(footer);

  syncExportDialogSupport(dialog);
}

function renderSheetBody(app, dialog, { pending, preamble }) {
  clear(dialog.card);
  dialog.card.appendChild(el('h3', { text: 'Export ready' }));

  const info = el('div', { class: 'cs-export-file' });
  info.appendChild(el('div', { class: 'cs-export-file__name', text: pending.filename }));
  const metaFields = [
    String(pending.format || '').toUpperCase(),
    stringOrDash(pending.type),
    typeof pending.size === 'number' && pending.size > 0 ? formatBytes(pending.size) : null,
  ].filter(Boolean);
  info.appendChild(el('div', { class: 'cs-export-file__meta', text: metaFields.join(' · ') }));
  dialog.card.appendChild(info);

  dialog.card.appendChild(el('div', { class: 'cs-export-note', text: preamble }));

  const footer = el('div', { class: 'cs-export-footer' });
  const doneBtn = el('button', {
    class: 'cs-btn cs-btn--ghost',
    type: 'button',
    text: 'Done',
    onclick: () => {
      app.export.clearPendingDownload();
      dialog.hidden = true;
    },
  });
  dialog.downloadBtn = el('button', {
    class: 'cs-btn cs-btn--primary',
    type: 'button',
    text: 'Download',
    onclick: () => {
      try {
        const ok = app.export.retryDownload();
        app.setStatus(ok ? `Download started — ${pending.filename}` : 'Download not available — please export again.');
      } catch (err) {
        log.warn('manual download failed', err);
        app.setStatus('Download failed — try the export again.');
      }
    },
  });
  footer.append(doneBtn, dialog.downloadBtn);
  dialog.card.appendChild(footer);
}

function stringOrDash(value) {
  return typeof value === 'string' && value ? value : '—';
}

function buildExportDialog(app) {
  const dialog = el('div', { class: 'cs-export-dialog', hidden: true });
  dialog.card = el('div', { class: 'cs-export-dialog__card' });
  dialog.appendChild(dialog.card);
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.hidden = true;
  });
  return dialog;
}

export function renderMenuBar(container, app) {
  const bar = el('div', { class: 'cs-menubar' });
  bar.appendChild(
    el('div', {
      class: 'cs-menubar__brand',
      text: `${APP.name}`,
      title: `${APP.name} v${APP.version}`,
    })
  );

  const groups = [
    {
      label: 'File',
      items() {
        return [
          item('New Project', () => app.events.emit('ui:menu', { action: 'new-project' }), 'Ctrl+N'),
          separator(),
          item('Save Project', () => app.saveProject(), 'Ctrl+S'),
          item('Restore Last Save', () => app.events.emit('ui:menu', { action: 'load-project' })),
          separator(),
          item('Export Project (JSON)', () => app.export.projectJSON()),
          item('Export Video…', () => openExportDialog(app, exportDialog)),
        ];
      },
    },
    {
      label: 'Edit',
      items() {
        return [
          item('Undo', () => app.history.undo(), 'Ctrl+Z'),
          item('Redo', () => app.history.redo(), 'Ctrl+Shift+Z'),
          separator(),
          item('Clear History', () => {
            app.history.clear();
            app.setStatus('History cleared');
          }),
        ];
      },
    },
    {
      label: 'View',
      items() {
        return [
          item('Toggle Timeline', () => app.events.emit('ui:menu', { action: 'toggle-timeline' })),
          item('Fit Projector', () => app.events.emit('ui:menu', { action: 'fit-monitor' })),
        ];
      },
    },
    {
      label: 'Help',
      items() {
        return [
          item('Keyboard Shortcuts', () => app.events.emit('ui:menu', { action: 'shortcuts' })),
          separator(),
          item(`About ${APP.name}`, () => app.setStatus(`${APP.name} v${APP.version} — foundation build`)),
        ];
      },
    },
  ];

  let openGroup = null;

  function closeMenu() {
    menuPop.classList.remove('is-open');
    openGroup = null;
  }

  const menuPop = el('div', { class: 'cs-menu-pop' });

  for (const group of groups) {
    const node = el('a', { class: 'cs-menubar__item', text: group.label });
    node.addEventListener('click', (e) => {
      e.stopPropagation();
      if (openGroup === group) {
        closeMenu();
        return;
      }
      clear(menuPop);
      // Element.append() (not appendChild) is used because appendChild only
      // appends its FIRST argument; a spread of all menu items would otherwise
      // silently keep only the first item in the popup.
      menuPop.append(...group.items());
      const rect = node.getBoundingClientRect();
      menuPop.style.left = `${rect.left}px`;
      menuPop.style.top = `${rect.bottom + 2}px`;
      menuPop.classList.add('is-open');
      openGroup = group;
    });
    bar.appendChild(node);
  }

  bar.appendChild(menuPop);

  const exportDialog = buildExportDialog(app);
  document.body.appendChild(exportDialog);

  document.addEventListener('click', (e) => {
    if (!menuPop.contains(e.target)) closeMenu();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeMenu();
  });

  return bar;
}