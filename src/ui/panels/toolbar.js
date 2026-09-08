import { el, clear } from '../../utils/dom.js';
import { EVT } from '../../core/eventTypes.js';

export const TOOLS = [
  { id: 'select', label: 'Select', symbol: '▣' },
  { id: 'move', label: 'Move', symbol: '✥' },
  { id: 'trim', label: 'Trim', symbol: '❙' },
  { id: 'text', label: 'Text', symbol: 'T' },
  { id: 'color', label: 'Color', symbol: '◐' },
  { id: 'effects', label: 'Effects', symbol: '✦' },
];

function onToolClick(app, toolId) {
  app.store.set('tool', toolId);
  app.events.emit(EVT.TOOL_CHANGED, { tool: toolId });
  if (toolId !== 'select') {
    app.setStatus(`"${toolId}" tool selected — full tooling arrives in a later phase`);
  } else {
    app.setStatus('Selection tool active');
  }
}

export function renderToolbar(container, app) {
  const bar = el('div', { class: 'cs-toolbar' });

  const buttons = new Map();
  for (const tool of TOOLS) {
    const node = el('button', {
      class: 'cs-tool',
      title: `${tool.label} tool`,
      dataset: { tool: tool.id },
    });
    node.appendChild(el('span', { class: 'cs-tool__icon', text: tool.symbol }));
    node.appendChild(el('span', { class: 'cs-tool__label', text: tool.label }));
    node.addEventListener('click', () => {
      onToolClick(app, tool.id);
      bar.querySelectorAll('.cs-tool').forEach((b) => b.classList.remove('is-active'));
      node.classList.add('is-active');
    });
    buttons.set(tool.id, node);
    bar.appendChild(node);
  }

  buttons.get('select')?.classList.add('is-active');

  // Keep active state in sync with store changes (e.g. from shortcuts).
  app.store.subscribe((path, value) => {
    if (path === 'tool') {
      bar.querySelectorAll('.cs-tool').forEach((b) => b.classList.remove('is-active'));
      buttons.get(value)?.classList.add('is-active');
    }
  });

  return bar;
}