// @vitest-environment happy-dom

import { mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { h } from 'vue';

// FormGroup imports `DocumentSheetStoreSymbol` from the heavy `@documents/document/index.mjs`
// barrel, which transitively pulls in document mixins, sheet stores, and Vue app classes
// that won't initialise cleanly in the unit env (they expect real Foundry ClientDocument /
// ApplicationV2 bases). Mock the barrel to expose just the Symbol the component needs.
vi.mock('@documents/document/index.mjs', () => ({
  DocumentSheetStoreSymbol: Symbol.for('test.DocumentSheetStore'),
  RenderModeStoreSymbol: Symbol.for('test.RenderModeStore'),
  defaultDetailsTab: {},
}));
// Same for FieldControls' deeper imports (it's stubbed in the mount but still gets parsed).
vi.mock('@documents/document/sheet/stores/RenderModeStore.mjs', () => ({
  RenderModeStoreSymbol: Symbol.for('test.RenderModeStore'),
}));

import FormGroup from '@vc/fields/formGroups/FormGroup.vue';

import { createMockDocumentStore, createMockRenderModeStore, makeGlobalProvide } from './setup';

/**
 * Smoke test: FormGroup respects the visibility result returned by the document store.
 *
 * This is the cheapest possible verification that the override cascade wiring reaches
 * the DOM. The cascade logic itself is covered exhaustively in field-override-cascade.test.mts.
 */

const mountFormGroup = (options: {
  isGM: boolean;
  visible: boolean;
  fieldPath?: string;
}) => {
  const fieldPath = options.fieldPath ?? 'system.hp.value';
  return mount(FormGroup, {
    props: {
      fieldPath,
      label: 'HP',
      value: 10,
    },
    slots: {
      default: '<input class="test-input" type="text" />',
    },
    global: {
      provide: makeGlobalProvide({
        documentStore: createMockDocumentStore({
          fieldVisibility: { [fieldPath]: options.visible },
          labels: { [fieldPath]: 'HP' },
        }),
        renderModeStore: createMockRenderModeStore({ isGM: options.isGM, isEditMode: true }),
      }),
      stubs: {
        // Render the default slot so the `#controls` slot content actually appears.
        FieldControls: { template: '<div class="fc-stub"><slot /></div>' },
      },
    },
  });
};

describe('FormGroup — visibility cascade smoke test', () => {
  it('updates visibility and editability when the field path changes', async () => {
    const editablePath = 'system.changes.0.value';
    const restrictedPath = 'system.changes.1.value';
    const wrapper = mount(FormGroup, {
      props: { fieldPath: editablePath },
      slots: { default: '<input class="test-input" />', readonly: '<span>Read only</span>' },
      global: {
        provide: makeGlobalProvide({
          documentStore: createMockDocumentStore({
            fieldVisibility: { [editablePath]: true, [restrictedPath]: false },
            fieldEditability: { [editablePath]: true, [restrictedPath]: false },
          }),
        }),
        stubs: { FieldControls: true, MaskedBadge: true },
      },
    });

    expect(wrapper.attributes('hidden')).toBeUndefined();
    expect(wrapper.find('.test-input').exists()).toBe(true);

    await wrapper.setProps({ fieldPath: restrictedPath });
    expect(wrapper.attributes('hidden')).toBeDefined();
    expect(wrapper.find('.test-input').exists()).toBe(false);
    expect(wrapper.text()).toContain('Read only');

    await wrapper.setProps({ fieldPath: editablePath });
    expect(wrapper.attributes('hidden')).toBeUndefined();
    expect(wrapper.find('.test-input').exists()).toBe(true);
  });

  it('reports readonly fields as not editable to control slots', () => {
    const wrapper = mount(FormGroup, {
      props: { fieldPath: 'system.hp.value', label: 'HP', readOnly: true },
      slots: {
        controls: ({ editable }: { editable: boolean }) => h('button', { 'data-editable': String(editable) }),
      },
      global: {
        provide: makeGlobalProvide({ documentStore: createMockDocumentStore() }),
        stubs: { FieldControls: { template: '<div><slot /></div>' } },
      },
    });

    expect(wrapper.get('button').attributes('data-editable')).toBe('false');
  });
  it('hides the field for a non-GM user when getIsFieldVisible returns false', () => {
    const wrapper = mountFormGroup({ isGM: false, visible: false });
    const root = wrapper.find('.form-group');
    expect(root.exists()).toBe(true);
    // FormGroup sets the HTML `hidden` attribute when `isFieldVisible` is false.
    expect(root.attributes('hidden')).toBeDefined();
  });

  it('shows the field for a GM user even when (in this case) visible is also true', () => {
    const wrapper = mountFormGroup({ isGM: true, visible: true });
    const root = wrapper.find('.form-group');
    expect(root.exists()).toBe(true);
    expect(root.attributes('hidden')).toBeUndefined();
    // The default slot renders inside the form group when the field is editable.
    expect(wrapper.find('input.test-input').exists()).toBe(true);
  });
});
