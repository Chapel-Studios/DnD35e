// @vitest-environment happy-dom

import type { DocumentSheetStore } from '@documents/document/index.mjs';
import { mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { h } from 'vue';

// See FormGroup.test.mts for why we mock the CoreMixin barrel.
vi.mock('@documents/document/index.mjs', () => ({
  DocumentSheetStoreSymbol: Symbol.for('test.DocumentSheetStore'),
  RenderModeStoreSymbol: Symbol.for('test.RenderModeStore'),
  defaultDetailsTab: {},
}));
vi.mock('@documents/document/sheet/stores/RenderModeStore.mjs', () => ({
  RenderModeStoreSymbol: Symbol.for('test.RenderModeStore'),
}));

import TextFormGroup from '@vc/fields/formGroups/TextFormGroup.vue';

import { createMockDocumentStore, createMockRenderModeStore, makeGlobalProvide } from './setup';

const FIELD_PATH = 'system.notes';

const mountTextFormGroup = (options: { editable: boolean }) => {
  return mount(TextFormGroup, {
    props: {
      fieldPath: FIELD_PATH,
      label: 'Notes',
      value: 'hello',
    },
    slots: {
      controls: ({ editable }: { editable: boolean }) => h('button', {
        class: 'test-control',
        'data-editable': String(editable),
      }, 'edit'),
    },
    global: {
      provide: makeGlobalProvide({
        documentStore: createMockDocumentStore({
          fieldEditability: { [FIELD_PATH]: options.editable },
          sourceValues: { [FIELD_PATH]: 'hello' },
          labels: { [FIELD_PATH]: 'Notes' },
        }),
        renderModeStore: createMockRenderModeStore({ isGM: true, isEditMode: true }),
      }),
      stubs: {
        FieldControls: { template: '<div class="fc-stub"><slot /></div>' },
      },
    },
  });
};

describe('TextFormGroup — passthrough smoke test', () => {
  it('uses the current source path and updater as props change', async () => {
    const firstPath = 'system.first';
    const secondPath = 'system.second';
    const store = createMockDocumentStore({
      sourceValues: { [firstPath]: 'first source', [secondPath]: 'second source' },
    }) as DocumentSheetStore;
    const writes: Array<[string, unknown]> = [];
    store.documentActions.getViewAwareFieldUpdater = (path) => async (value) => {
      writes.push([path, value]);
      return true;
    };
    const wrapper = mount(TextFormGroup, {
      props: { fieldPath: firstPath },
      global: {
        provide: makeGlobalProvide({
          documentStore: store,
          renderModeStore: createMockRenderModeStore({ isGM: true, isEditMode: true }),
        }),
        stubs: { FieldControls: true },
      },
    });

    expect((wrapper.get('input').element as HTMLInputElement).value).toBe('first source');
    await wrapper.setProps({ fieldPath: secondPath });
    expect((wrapper.get('input').element as HTMLInputElement).value).toBe('second source');
    await wrapper.get('input').setValue('default update');
    expect(writes).toEqual([[secondPath, 'default update']]);

    const firstUpdater = vi.fn();
    const secondUpdater = vi.fn();
    await wrapper.setProps({ onUpdate: firstUpdater });
    await wrapper.get('input').setValue('custom update');
    await wrapper.setProps({ onUpdate: secondUpdater });
    await wrapper.get('input').setValue('replacement update');
    expect(firstUpdater).toHaveBeenCalledOnce();
    expect(firstUpdater).toHaveBeenCalledWith('custom update');
    expect(secondUpdater).toHaveBeenCalledWith('replacement update');

    await wrapper.setProps({ onUpdate: undefined });
    await wrapper.get('input').setValue('default again');
    expect(writes).toEqual([[secondPath, 'default update'], [secondPath, 'default again']]);
    wrapper.unmount();
  });

  it('renders the text input', () => {
    const wrapper = mountTextFormGroup({ editable: true });
    expect(wrapper.find('input[type="text"]').exists()).toBe(true);
  });

  it('forwards a truthy `editable` slot prop to #controls when editable', () => {
    const wrapper = mountTextFormGroup({ editable: true });
    expect(wrapper.find('.test-control').attributes('data-editable')).toBe('true');
  });

  it('forwards a falsy `editable` slot prop when not editable', () => {
    const wrapper = mountTextFormGroup({ editable: false });
    expect(wrapper.find('.test-control').attributes('data-editable')).toBe('false');
  });

  it('forceEdit shows input in play mode but keeps it disabled when resolved editable=false', () => {
    const wrapper = mount(TextFormGroup, {
      props: {
        fieldPath: FIELD_PATH,
        value: 'hello',
        forceEdit: true,
      },
      global: {
        provide: makeGlobalProvide({
          documentStore: createMockDocumentStore({
            fieldEditability: { [FIELD_PATH]: false },
            sourceValues: { [FIELD_PATH]: 'hello' },
          }),
          renderModeStore: createMockRenderModeStore({ isGM: false, isEditMode: false, isPlayMode: true }),
        }),
        stubs: {
          FieldControls: { template: '<div class="fc-stub"><slot /></div>' },
        },
      },
    });

    const input = wrapper.find('input[type="text"]');
    expect(input.exists()).toBe(true);
    expect(input.attributes('disabled')).toBeDefined();
  });

  it('forceEdit remains enabled when resolved editable=true', () => {
    const wrapper = mount(TextFormGroup, {
      props: {
        fieldPath: FIELD_PATH,
        value: 'hello',
        forceEdit: true,
      },
      global: {
        provide: makeGlobalProvide({
          documentStore: createMockDocumentStore({
            fieldEditability: { [FIELD_PATH]: true },
            sourceValues: { [FIELD_PATH]: 'hello' },
          }),
          renderModeStore: createMockRenderModeStore({ isGM: true, isEditMode: false, isPlayMode: true }),
        }),
        stubs: {
          FieldControls: { template: '<div class="fc-stub"><slot /></div>' },
        },
      },
    });

    const input = wrapper.find('input[type="text"]');
    expect(input.exists()).toBe(true);
    expect(input.attributes('disabled')).toBeUndefined();
  });
});
