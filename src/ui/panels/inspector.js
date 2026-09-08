import { el, clear } from '../../utils/dom.js';
import { makePanel } from '../panel.js';
import { EFFECTS, applyEffectToClip } from '../../effects/index.js';
import { TRANSITIONS, attachTransition } from '../../transitions/index.js';
import { TITLE_PRESETS, getTitlePreset, createTextClip, updateTextClip } from '../../text/index.js';
import { formatTimecode } from '../../utils/format.js';
import { EVT } from '../../core/eventTypes.js';

export function initInspectorPanel(app) {
  const { panel, body } = makePanel({ id: 'inspector', title: 'Inspector' });

  const tabs = [
    { id: 'properties', label: 'Properties' },
    { id: 'effects', label: 'Effects' },
    { id: 'transitions', label: 'Transitions' },
    { id: 'text', label: 'Insert Text' },
  ];

  const tabBar = el('div', { class: 'cs-tabs' });
  panel.insertBefore(tabBar, body);

  const tabNodes = new Map();
  let activeTab = 'properties';

  function setActiveTab(id) {
    activeTab = id;
    tabNodes.forEach((node, tabId) => node.classList.toggle('is-active', tabId === id));
    render();
  }

  for (const tab of tabs) {
    const node = el('button', {
      class: 'cs-tab',
      text: tab.label,
      dataset: { tab: tab.id },
    });
    node.addEventListener('click', () => setActiveTab(tab.id));
    tabNodes.set(tab.id, node);
    tabBar.appendChild(node);
  }

  function selectedClip() {
    const selection = app.store.get('selection');
    if (!selection?.clipId) return null;
    return app.timeline.findClip(selection.clipId);
  }

  function field(label, inputNode) {
    const wrap = el('div', { class: 'cs-field' });
    wrap.appendChild(el('label', { text: label }));
    wrap.appendChild(inputNode);
    return wrap;
  }

  function renderProperties() {
    clear(body);
    const found = selectedClip();
    if (!found) {
      body.appendChild(el('div', {
        class: 'cs-hint',
        html: 'Select a clip on the timeline to edit its properties.',
      }));
      return;
    }
    const { clip } = found;

    const nameInput = el('input', { value: clip.name });
    nameInput.addEventListener('change', () => {
      app.commit('Rename clip', () => {
        clip.name = nameInput.value || clip.name;
        app.timeline._changed({ type: 'clip:edit', clipId: clip.id });
      });
    });

    const typeInput = el('input', { value: clip.type, readonly: 'true' });

    const startInput = el('input', { value: formatTimecode(clip.start, app.project.settings.frameRate), readonly: 'true' });
    const durInput = el('input', { value: `${clip.duration.toFixed(2)}s`, readonly: 'true' });

    body.appendChild(field('Clip Name', nameInput));
    body.appendChild(field('Type', typeInput));
    body.appendChild(field('In (TC)', startInput));
    body.appendChild(field('Duration', durInput));

    if (clip.type === 'text') {
      const contentInput = el('input', { value: clip.content || '' });
      contentInput.placeholder = 'Title text…';
      contentInput.addEventListener('change', () => {
        app.commit('Edit title text', () => {
          updateTextClip(clip, { content: contentInput.value });
          app.timeline._changed({ type: 'clip:edit', clipId: clip.id });
        });
      });
      body.appendChild(field('Title Text', contentInput));
    }

    if (clip.effects?.length) {
      body.appendChild(el('div', { class: 'cs-hint', text: `${clip.effects.length} effect(s): ${clip.effects.map((e) => e.name).join(', ')}` }));
    }
    if (clip.transition) {
      body.appendChild(el('div', {
        class: 'cs-hint',
        text: `Transition: ${clip.transition.name} (${clip.transition.duration}s)`,
      }));
    }

    const removeBtn = el('button', {
      class: 'cs-import',
      text: 'Remove Clip',
      style: { marginTop: '10px', background: 'transparent', border: '1px solid #ff5c5c', color: '#ff5c5c' },
    });
    removeBtn.addEventListener('click', () => {
      app.commit('Remove clip', () => {
        app.timeline.removeClip(clip.id);
        app.store.set('selection', null);
      });
    });
    body.appendChild(removeBtn);
  }

  function renderEffects() {
    clear(body);
    const found = selectedClip();
    if (!found) {
      body.appendChild(el('div', {
        class: 'cs-hint',
        html: 'Select a clip to attach effects.',
      }));
      return;
    }
    const { clip } = found;
    body.appendChild(el('div', {
      class: 'cs-hint',
      text: `Adding effects to: ${clip.name}`,
    }));
    for (const effect of EFFECTS) {
      if (!effect.appliesTo.includes(clip.type)) continue;
      const has = clip.effects?.some((e) => e.id === effect.id);
      const addBtn = el('button', {
        class: 'cs-catalog-item__add',
        text: has ? 'Applied' : 'Add',
        disabled: has ? '' : null,
      });
      addBtn.addEventListener('click', () => {
        app.commit(`Apply effect ${effect.name}`, () => {
          applyEffectToClip(clip, effect.id);
          app.timeline._changed({ type: 'clip:edit', clipId: clip.id });
        });
        render();
      });
      body.appendChild(el('div', { class: 'cs-catalog-item' }, [
        el('div', { class: 'cs-catalog-item__meta' }, [
          el('div', { class: 'cs-catalog-item__name', text: effect.name }),
          el('div', { class: 'cs-catalog-item__type', text: `${effect.category} · ${effect.appliesTo.join('/')}` }),
        ]),
        addBtn,
      ]));
    }
  }

  function renderTransitions() {
    clear(body);
    const found = selectedClip();
    if (!found) {
      body.appendChild(el('div', {
        class: 'cs-hint',
        html: 'Select a clip to attach an out transition.',
      }));
      return;
    }
    const { clip } = found;
    body.appendChild(el('div', {
      class: 'cs-hint',
      text: `Transition for: ${clip.name}`,
    }));
    for (const transition of TRANSITIONS) {
      const addBtn = el('button', {
        class: 'cs-catalog-item__add',
        text: clip.transition?.id === transition.id ? 'Applied' : 'Set',
      });
      addBtn.addEventListener('click', () => {
        app.commit(`Set transition ${transition.name}`, () => {
          attachTransition(clip, transition.id);
          app.timeline._changed({ type: 'clip:edit', clipId: clip.id });
        });
        render();
      });
      body.appendChild(el('div', { class: 'cs-catalog-item' }, [
        el('div', { class: 'cs-catalog-item__meta' }, [
          el('div', { class: 'cs-catalog-item__name', text: transition.name }),
          el('div', { class: 'cs-catalog-item__type', text: transition.type }),
        ]),
        addBtn,
      ]));
    }
  }

  function renderText() {
    clear(body);
    const track = app.timeline.tracks.find((t) => t.type === 'video');
    if (!track) {
      body.appendChild(el('div', {
        class: 'cs-hint',
        html: 'Add a video track first.',
      }));
      return;
    }

    body.appendChild(el('div', {
      class: 'cs-hint',
      html: 'Insert a titled text clip at the playhead on the first video track.',
    }));

    const inputRow = el('div', { class: 'cs-text-input-row' });
    const textInput = el('input', { placeholder: 'Type your title…', value: 'New Title' });
    const insertBtn = el('button', { class: 'cs-import', text: 'Insert' });
    inputRow.append(textInput, insertBtn);

    const presetSelect = el('select', {});
    for (const preset of TITLE_PRESETS) {
      presetSelect.appendChild(el('option', { value: preset.id, text: preset.name }));
    }

    insertBtn.addEventListener('click', () => {
      const preset = getTitlePreset(presetSelect.value);
      const clip = app.commit(`Insert title "${textInput.value || 'Title'}"`, () => {
        const created = app.timeline.insertTextClip(textInput.value || 'Title', {
          trackId: track.id,
          presetId: preset.id,
        });
        if (created) {
          app.store.set('selection', { clipId: created.id, trackId: created.trackId });
        }
        return created;
      });
      if (clip) {
        app.setStatus(`Inserted title clip "${clip.name}"`);
        textInput.value = 'New Title';
      }
    });

    body.appendChild(inputRow);
    body.appendChild(field('Title preset', presetSelect));
  }

  const renderers = {
    properties: renderProperties,
    effects: renderEffects,
    transitions: renderTransitions,
    text: renderText,
  };

  function render() {
    renderers[activeTab]?.();
  }

  app.events.on(EVT.SELECTION_CHANGED, render);
  app.events.on(EVT.TIMELINE_CHANGED, render);

  setActiveTab('properties');
  return { panel };
}