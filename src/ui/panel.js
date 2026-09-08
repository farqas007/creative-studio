import { el } from '../utils/dom.js';

export function makePanel({ id, title, headActions = [], bodyAttrs = {} }) {
  const head = el('div', { class: 'cs-panel__head' });
  const titleNode = el('span', { text: title });
  head.appendChild(titleNode);

  if (headActions.length) {
    const actions = el('div', { class: 'cs-panel__head-actions' });
    for (const action of headActions) actions.appendChild(action);
    head.appendChild(actions);
  }

  const body = el('div', { class: 'cs-panel__body', ...bodyAttrs });
  const panel = el('section', { class: 'cs-panel', dataset: { panel: id } }, [head, body]);
  return { panel, head, body, title: titleNode };
}

export function panelEmpty(message) {
  return el('div', { class: 'cs-empty', html: message });
}

export function iconButton(label, symbol, onClick, { title = '', active = false } = {}) {
  return el('button', {
    class: `cs-iconbtn${active ? ' is-active' : ''}`,
    text: symbol,
    title: title || label,
    'aria-label': label,
    onclick: onClick,
  });
}