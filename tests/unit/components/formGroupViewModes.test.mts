// @vitest-environment happy-dom

import FastHealing from '@actors/creature/sheet/components/FastHealing.vue';
import Fortification from '@actors/creature/sheet/components/Fortification.vue';
import Regeneration from '@actors/creature/sheet/components/Regeneration.vue';
import type { DocumentSheetStore } from '@documents/document/index.mjs';
import CheckBoxFormGroup from '@vc/fields/formGroups/CheckBoxFormGroup.vue';
import ColorFormGroup from '@vc/fields/formGroups/ColorFormGroup.vue';
import ComboBoxFormGroup from '@vc/fields/formGroups/ComboBoxFormGroup.vue';
import ListFormGroup from '@vc/fields/formGroups/ListFormGroup.vue';
import NumberFormGroup from '@vc/fields/formGroups/NumberFormGroup.vue';
import RichTextEditorFormGroup from '@vc/fields/formGroups/RichTextEditorFormGroup.vue';
import SelectFormGroup from '@vc/fields/formGroups/SelectFormGroup.vue';
import TextFormGroup from '@vc/fields/formGroups/TextFormGroup.vue';
import ToggleSwitchFormGroup from '@vc/fields/formGroups/ToggleSwitchFormGroup.vue';
import { flushPromises, mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { computed, defineComponent, h } from 'vue';

import { createMockDocumentStore, createMockRenderModeStore, makeGlobalProvide } from './setup';

vi.mock('@documents/document/index.mjs', () => ({
  DocumentSheetStoreSymbol: Symbol.for('test.DocumentSheetStore'),
  RenderModeStoreSymbol: Symbol.for('test.RenderModeStore'),
  defaultDetailsTab: {},
}));
vi.mock('@documents/document/sheet/stores/RenderModeStore.mjs', () => ({
  RenderModeStoreSymbol: Symbol.for('test.RenderModeStore'),
}));

const FIELD_PATH = 'system.test';

function makeStore(source: unknown, effective: unknown, masked = true): DocumentSheetStore {
  const store = createMockDocumentStore({ sourceValues: { [FIELD_PATH]: source } }) as DocumentSheetStore;
  store.documentGetters.getViewAwareFieldValue = <T,>() => effective as T;
  store.documentGetters.hasMaskForField = () => computed(() => masked);
  return store;
}

const fieldControls = { template: '<div><slot /></div>' };

describe('forced editors in view modes', () => {
  it.each([
    { name: 'fast healing', component: FastHealing },
    { name: 'fortification', component: Fortification },
    { name: 'regeneration', component: Regeneration },
  ])('shows the effective $name value without an editor in Edit mode', ({ component }) => {
    const wrapper = mount(component, {
      global: {
        provide: makeGlobalProvide({
          documentStore: makeStore(1, 7, false),
          renderModeStore: createMockRenderModeStore({ isGM: true, isEditMode: true }),
        }),
        stubs: { FieldControls: fieldControls },
      },
    });

    expect(wrapper.find('input').exists()).toBe(false);
    expect(wrapper.get('.readonly-content').text()).toBe('7');
    wrapper.unmount();
  });

  it.each([
    { name: 'text', component: TextFormGroup, source: ['a', 'b'], selector: 'input', displayed: 'b', input: 'a', result: 'a' },
    { name: 'combo', component: ComboBoxFormGroup, source: ['a', 'b'], selector: 'input', displayed: 'b', input: 'a', result: 'a' },
    { name: 'select', component: SelectFormGroup, source: ['a', 'b'], selector: 'select', displayed: '1', input: '0', result: 'a' },
    { name: 'number', component: NumberFormGroup, source: [1, 2], selector: 'input', displayed: '2', input: '3', result: 3 },
    { name: 'checkbox', component: CheckBoxFormGroup, source: [false, true], selector: 'input', displayed: true, input: false, result: false },
    { name: 'toggle', component: ToggleSwitchFormGroup, source: [false, true], selector: 'input', displayed: true, input: false, result: false },
    { name: 'color', component: ColorFormGroup, source: ['#112233', '#445566'], selector: 'input', displayed: '#445566', input: '#778899', result: '#778899' },
  ])('uses the current source, path and callback in the $name editor', async ({ component, source, selector, displayed, input, result }) => {
    const firstPath = 'system.first';
    const secondPath = 'system.second';
    const store = createMockDocumentStore({
      sourceValues: { [firstPath]: source[0], [secondPath]: source[1] },
    }) as DocumentSheetStore;
    const writes: Array<[string, unknown]> = [];
    store.documentActions.getViewAwareFieldUpdater = (path) => async (value) => {
      writes.push([path, value]);
      return true;
    };
    const wrapper = mount(component, {
      props: {
        fieldPath: firstPath,
        options: [{ value: 'a', label: 'a' }, { value: 'b', label: 'b' }],
      },
      global: {
        provide: makeGlobalProvide({
          documentStore: store,
          renderModeStore: createMockRenderModeStore({ isGM: true, isEditMode: true }),
        }),
        stubs: { FieldControls: fieldControls },
      },
    });

    await wrapper.setProps({ fieldPath: secondPath });
    const element = wrapper.get(selector).element as HTMLInputElement;
    expect(typeof displayed === 'boolean' ? element.checked : element.value).toBe(displayed);
    await wrapper.get(selector).setValue(input);
    expect(writes).toEqual([[secondPath, result]]);

    const update = vi.fn();
    await wrapper.setProps({ onUpdate: update });
    await wrapper.get(selector).setValue(typeof input === 'boolean' ? !input : input);
    expect(update).toHaveBeenCalledWith(typeof result === 'boolean' ? !result : result);
    wrapper.unmount();
  });

  it('uses the current list source and updater after its field path changes', async () => {
    const firstPath = 'system.first';
    const secondPath = 'system.second';
    const store = createMockDocumentStore({
      sourceValues: { [firstPath]: ['a', 'b'], [secondPath]: ['x', 'y'] },
    }) as DocumentSheetStore;
    store.isGM = computed(() => true);
    const writes: Array<[string, unknown]> = [];
    store.documentActions.getViewAwareFieldUpdater = (path) => async (value) => {
      writes.push([path, value]);
      return true;
    };
    const wrapper = mount(ListFormGroup, {
      props: {
        fieldPath: firstPath,
        addButtonTitle: 'add',
        removeButtonTitle: 'remove',
        addItem: () => {},
      },
      slots: {
        'item-edit': ({ item, updateItem }: { item: unknown; updateItem: (v: string) => void }) =>
          h('button', { class: 'value', onClick: () => updateItem('changed') }, String(item)),
        'item-readonly': ({ item }: { item: unknown }) => h('span', String(item)),
      },
      global: {
        provide: makeGlobalProvide({
          documentStore: store,
          renderModeStore: createMockRenderModeStore({ isGM: true, isEditMode: true }),
        }),
        stubs: { FieldControls: fieldControls },
      },
    });

    await wrapper.setProps({ fieldPath: secondPath });
    expect(wrapper.findAll('.value').map(item => item.text())).toEqual(['x', 'y']);
    await wrapper.findAll('.remove-item-btn')[1]!.trigger('click');
    expect(writes).toEqual([[secondPath, ['x']]]);

    const update = vi.fn();
    await wrapper.setProps({ onUpdate: update });
    await wrapper.get('.value').trigger('click');
    expect(update).toHaveBeenCalledWith(['changed', 'y']);
    wrapper.unmount();
  });

  it.each([
    { name: 'player Edit', isGM: false, isEditMode: true, isPlayMode: false, masked: true, expected: 'visible' },
    { name: 'GM Edit', isGM: true, isEditMode: true, isPlayMode: false, masked: true, expected: 'secret' },
    { name: 'GM True', isGM: true, isEditMode: false, isPlayMode: false, masked: true, expected: 'visible' },
  ])('uses the correct text value in $name mode', ({ isGM, isEditMode, isPlayMode, masked, expected }) => {
    const wrapper = mount(TextFormGroup, {
      props: { fieldPath: FIELD_PATH, forceEdit: true },
      global: {
        provide: makeGlobalProvide({
          documentStore: makeStore('secret', 'visible', masked),
          renderModeStore: createMockRenderModeStore({
            isGM,
            isEditMode,
            isPlayMode,
            isTrueMode: !isEditMode && !isPlayMode,
          }),
        }),
        stubs: { FieldControls: fieldControls },
      },
    });

    expect((wrapper.get('input').element as HTMLInputElement).value).toBe(expected);
  });

  it.each([
    { name: 'text', component: TextFormGroup, source: 'secret', effective: 'visible', selector: 'input', expected: 'visible' },
    { name: 'color', component: ColorFormGroup, source: '#112233', effective: '#445566', selector: 'input', expected: '#445566' },
    { name: 'select', component: SelectFormGroup, source: 'secret', effective: 'visible', selector: 'select', expected: '1' },
  ])('uses the view-aware $name value in Play mode', ({ component, source, effective, selector, expected }) => {
    const wrapper = mount(component, {
      props: {
        fieldPath: FIELD_PATH,
        forceEdit: true,
        options: [{ value: 'secret', label: 'Secret' }, { value: 'visible', label: 'Visible' }],
      },
      global: {
        provide: makeGlobalProvide({
          documentStore: makeStore(source, effective),
          renderModeStore: createMockRenderModeStore({ isGM: false, isEditMode: false, isPlayMode: true }),
        }),
        stubs: { FieldControls: fieldControls },
      },
    });
    expect((wrapper.get(selector).element as HTMLInputElement).value).toBe(expected);
  });

  it.each([
    { name: 'checkbox', component: CheckBoxFormGroup },
    { name: 'toggle', component: ToggleSwitchFormGroup },
  ])('uses the view-aware $name value in Play mode', ({ component }) => {
    const wrapper = mount(component, {
      props: { fieldPath: FIELD_PATH, forceEdit: true },
      global: {
        provide: makeGlobalProvide({
          documentStore: makeStore(true, false),
          renderModeStore: createMockRenderModeStore({ isGM: false, isEditMode: false, isPlayMode: true }),
        }),
        stubs: { FieldControls: fieldControls },
      },
    });
    expect((wrapper.get('input[type="checkbox"]').element as HTMLInputElement).checked).toBe(false);
  });

  it('uses the view-aware list when forced into Play mode', () => {
    const wrapper = mount(ListFormGroup, {
      props: {
        fieldPath: FIELD_PATH,
        forceEdit: true,
        addButtonTitle: 'add',
        removeButtonTitle: 'remove',
        addItem: () => {},
      },
      slots: {
        'item-edit': ({ item }: { item: unknown }) => h('span', { class: 'value' }, String(item)),
        'item-readonly': ({ item }: { item: unknown }) => h('span', String(item)),
      },
      global: {
        provide: makeGlobalProvide({
          documentStore: makeStore(['secret'], ['visible']),
          renderModeStore: createMockRenderModeStore({ isGM: false, isEditMode: false, isPlayMode: true }),
        }),
        stubs: { FieldControls: fieldControls },
      },
    });
    expect(wrapper.get('.value').text()).toBe('visible');
  });
});

describe('rich-text masked editing', () => {
  it('opens and saves the current field after its path changes', async () => {
    const firstPath = 'system.first';
    const secondPath = 'system.second';
    const store = createMockDocumentStore({
      sourceValues: { [firstPath]: '<p>first</p>', [secondPath]: '<p>second</p>' },
    }) as DocumentSheetStore;
    const writes: Array<[string, unknown]> = [];
    store.documentActions.getViewAwareFieldUpdater = (path) => async (value) => {
      writes.push([path, value]);
      return true;
    };
    store.documentGetters.documentUuid = computed(() => 'Actor.test');
    store._storeUtils.getSchemaField = () => undefined;
    store._storeUtils.enrichHTML = async value => value;
    const proseMirror = defineComponent({
      props: { value: String },
      setup: props => () => h('div', { class: 'prose-value' }, props.value),
    });
    const wrapper = mount(RichTextEditorFormGroup, {
      props: { fieldPath: firstPath, label: 'Description' },
      global: {
        provide: makeGlobalProvide({
          documentStore: store,
          renderModeStore: createMockRenderModeStore({ isGM: true, isEditMode: true }),
        }),
        stubs: { FieldControls: fieldControls, 'prose-mirror': proseMirror },
      },
    });

    await wrapper.setProps({ fieldPath: secondPath });
    await wrapper.get('.edit-button').trigger('click');
    expect(wrapper.get('.prose-value').text()).toBe('<p>second</p>');
    wrapper.getComponent(proseMirror).vm.$emit('save', { target: { value: '<p>edited</p>' } });
    await flushPromises();
    expect(writes).toEqual([[secondPath, '<p>edited</p>']]);
    wrapper.unmount();
  });

  it('opens the masked value for a player in Edit mode', async () => {
    const store = makeStore('<p>secret</p>', '<p>visible</p>');
    const update = vi.fn(async () => true);
    store.documentActions.getViewAwareFieldUpdater = () => update;
    store.documentGetters.documentUuid = computed(() => 'Actor.test');
    store._storeUtils.getSchemaField = () => undefined;
    store._storeUtils.enrichHTML = async value => value;
    const proseMirror = defineComponent({
      props: { value: String },
      setup: props => () => h('div', { class: 'prose-value' }, props.value),
    });
    const wrapper = mount(RichTextEditorFormGroup, {
      props: { fieldPath: FIELD_PATH, label: 'Description' },
      global: {
        provide: makeGlobalProvide({
          documentStore: store,
          renderModeStore: createMockRenderModeStore({ isGM: false, isEditMode: true }),
        }),
        stubs: { FieldControls: fieldControls, 'prose-mirror': proseMirror },
      },
    });

    await wrapper.get('.edit-button').trigger('click');
    expect(wrapper.get('.prose-value').text()).toBe('<p>visible</p>');
    wrapper.getComponent(proseMirror).vm.$emit('save', { target: { value: '<p>edited</p>' } });
    await flushPromises();
    expect(update).toHaveBeenCalledWith('<p>edited</p>');
  });
});
