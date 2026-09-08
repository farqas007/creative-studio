import { el, clear } from '../../utils/dom.js';
import { APP } from '../../core/config.js';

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
          item('Export Video…', () => app.setStatus('Video export arrives in a later phase')),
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
      menuPop.appendChild(...group.items());
      const rect = node.getBoundingClientRect();
      menuPop.style.left = `${rect.left}px`;
      menuPop.style.top = `${rect.bottom + 2}px`;
      menuPop.classList.add('is-open');
      openGroup = group;
    });
    bar.appendChild(node);
  }

  bar.appendChild(menuPop);

  document.addEventListener('click', (e) => {
    if (!menuPop.contains(e.target)) closeMenu();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeMenu();
  });

  return bar;
}