// @vitest-environment happy-dom

import type { DocumentSheetStore } from '@documents/document/index.mjs';
import CheckBoxFormGroup from '@vc/fields/formGroups/CheckBoxFormGroup.vue';
import ColorFormGroup from '@vc/fields/formGroups/ColorFormGroup.vue';
import ListFormGroup from '@vc/fields/formGroups/ListFormGroup.vue';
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
