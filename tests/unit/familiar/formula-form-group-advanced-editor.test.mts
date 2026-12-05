// @vitest-environment happy-dom

import { mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { computed, nextTick } from 'vue';

// FormulaFormGroup injects these two stores via their direct module paths (not the
// `@documents/document/index.mjs` barrel other FormGroups use), so mock those exact
// specifiers with the same `Symbol.for(...)` identities `../components/setup.ts` provides.
vi.mock('@documents/document/sheet/DocumentSheetStore.mjs', () => ({
  DocumentSheetStoreSymbol: Symbol.for('test.DocumentSheetStore'),
}));
vi.mock('@documents/document/sheet/stores/RenderModeStore.mjs', () => ({
  RenderModeStoreSymbol: Symbol.for('test.RenderModeStore'),
}));

import type { DocumentSheetStore } from '@documents/document/sheet/DocumentSheetStore.mjs';
import { FormulaField } from '@helpers/formulae/FormulaField.mjs';
import FormulaFormGroup from '@helpers/formulae/FormulaFormGroup.vue';
import type { FamiliarSchema } from '@helpers/formulae/types.mjs';

import { createMockDocumentStore, createMockRenderModeStore, makeGlobalProvide } from '../components/setup';

/**
 * Regression tests for poc §7.10 Half 2: the advanced (multiline) formula editor
 * modal button on `FormulaFormGroup`.
 */

const schema: FamiliarSchema = {
  self: { properties: { flag: { type: 'boolean', accessPath: 'system.flag', value: 'true' } } },
};

const mountFormulaFormGroup = (options: { hideAdvancedEditor?: boolean; value?: string } = {}) => {
  return mount(FormulaFormGroup, {
    props: {
      fieldPath: 'system.changes.0.condition',
      value: options.value ?? '#self.flag',
      contexts: schema,
      hideAdvancedEditor: options.hideAdvancedEditor,
    },
    global: {
      provide: makeGlobalProvide({
        renderModeStore: createMockRenderModeStore({ isEditMode: true }),
      }),
      stubs: {
        FormGroup: {
          template: '<div class="fg-stub"><slot name="controls" :editable="true" /><slot /><slot name="readonly" /></div>',
        },
        FamiliarOverlayInput: {
          // Real component renders the advanced-editor button via its `#decoration`
          // slot (poc §7.10 follow-up — moved out of FormGroup's #controls so it stays
          // visible even when `hideFieldControls`/`hideLabel` are set); the stub
          // must render that slot for these assertions to see the button at all.
          template: '<div class="familiar-overlay-input-stub"><input /><slot name="decoration" /></div>',
        },
        FormulaMultilineModal: {
          props: ['open', 'formula', 'contexts', 'expectedType', 'label', 'onCommit'],
          emits: ['close'],
          template: '<div class="modal-stub" :data-open="open" :data-formula="formula">'
            + '<button class="modal-stub-close" @click="$emit(\'close\')"></button>'
            + '<button class="modal-stub-commit" @click="onCommit(\'2\')"></button></div>',
        },
      },
    },
  });
};

describe('FormulaFormGroup — advanced (multiline) editor modal', () => {
  it.each([
    { isGM: false, masked: true, expectedPath: 'system.nameFormula' },
    { isGM: false, masked: false, expectedPath: 'system.nameFormula.formula' },
    { isGM: true, masked: true, expectedPath: 'system.nameFormula.formula' },
  ])('routes inferred saves to $expectedPath', async ({ isGM, masked, expectedPath }) => {
    const path = 'system.nameFormula';
    const maskedFormula = { formula: 'visible', resolvedValue: null, expectedType: 'string' };
    const store = createMockDocumentStore({
      masks: masked ? { [path]: maskedFormula } : {},
      sourceValues: { [path]: maskedFormula },
    }) as DocumentSheetStore;
    const field = new FormulaField({ expectedType: 'string' });
    store._storeUtils.getSchemaField = fieldPath => fieldPath === path ? field : undefined;
    const update = vi.fn(async () => true);
    const getUpdater = vi.fn(() => update);
    store.documentActions.getViewAwareFieldUpdater = getUpdater;
    const wrapper = mount(FormulaFormGroup, {
      props: { fieldPath: path, value: 'secret', contexts: schema },
      global: {
        provide: makeGlobalProvide({
          documentStore: store,
          renderModeStore: createMockRenderModeStore({ isGM, isEditMode: true }),
        }),
        stubs: {
          FormGroup: { template: '<div><slot /></div>' },
          FamiliarOverlayInput: { template: '<div><slot name="decoration" /></div>' },
          FormulaMultilineModal: {
            props: ['onCommit'],
            template: '<button class="commit" @click="onCommit(\'2\')" />',
          },
        },
      },
    });

    await wrapper.get('.commit').trigger('click');
    expect(getUpdater).toHaveBeenCalledWith(expectedPath);
    expect(update).toHaveBeenCalledWith('2');
    wrapper.unmount();
  });

  it('blocks parent formula editors when the leaf is locked, including custom updates', async () => {
    const path = 'system.nameFormula';
    const locked = computed(() => false);
    const store = createMockDocumentStore() as DocumentSheetStore;
    const field = new FormulaField({ expectedType: 'string' });
    store._storeUtils.getSchemaField = fieldPath => fieldPath === path ? field : undefined;
    store.documentGetters.getIsFieldEditable = fieldPath =>
      fieldPath === `${path}.formula` ? locked : computed(() => true);
    const update = vi.fn();
    const wrapper = mount(FormulaFormGroup, {
      props: { fieldPath: path, value: 'original', contexts: schema, onUpdate: update },
      global: {
        provide: makeGlobalProvide({
          documentStore: store,
          renderModeStore: createMockRenderModeStore({ isGM: false, isEditMode: true }),
        }),
        stubs: {
          FormGroup: { props: ['readOnly'], template: '<div :data-readonly="readOnly"><slot /></div>' },
          FamiliarOverlayInput: {
            props: ['disabled'],
            template: '<div><input :disabled="disabled" /><slot name="decoration" /></div>',
          },
          FormulaMultilineModal: {
            props: ['onCommit'],
            template: '<button class="commit" @click="onCommit(\'2\')" />',
          },
        },
      },
    });

    expect(wrapper.get('[data-readonly]').attributes('data-readonly')).toBe('true');
    expect(wrapper.get('input').attributes('disabled')).toBeDefined();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await wrapper.get('.commit').trigger('click');
    expect(update).not.toHaveBeenCalled();
    warn.mockRestore();
    wrapper.unmount();
  });

  it('preserves an explicit read-only restriction', async () => {
    const update = vi.fn();
    const wrapper = mount(FormulaFormGroup, {
      props: { fieldPath: 'system.nameFormula', value: 'original', contexts: schema, readOnly: true, onUpdate: update },
      global: {
        provide: makeGlobalProvide({
          documentStore: createMockDocumentStore(),
          renderModeStore: createMockRenderModeStore({ isGM: true, isEditMode: true }),
        }),
        stubs: {
          FormGroup: { props: ['readOnly'], template: '<div :data-readonly="readOnly"><slot /></div>' },
          FamiliarOverlayInput: {
            props: ['disabled'],
            template: '<div><input :disabled="disabled" /><slot name="decoration" /></div>',
          },
          FormulaMultilineModal: {
            props: ['onCommit'],
            template: '<button class="commit" @click="onCommit(\'2\')" />',
          },
        },
      },
    });

    expect(wrapper.get('[data-readonly]').attributes('data-readonly')).toBe('true');
    expect(wrapper.get('input').attributes('disabled')).toBeDefined();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await wrapper.get('.commit').trigger('click');
    expect(update).not.toHaveBeenCalled();
    warn.mockRestore();
    wrapper.unmount();
  });

  it('uses the current custom updater when one is added, replaced, or removed', async () => {
    const wrapper = mountFormulaFormGroup();
    const firstUpdater = vi.fn();
    const secondUpdater = vi.fn();
    await wrapper.setProps({ onUpdate: firstUpdater });
    await wrapper.get('.modal-stub-commit').trigger('click');
    await wrapper.setProps({ onUpdate: secondUpdater });
    await wrapper.get('.modal-stub-commit').trigger('click');
    expect(firstUpdater).toHaveBeenCalledOnce();
    expect(firstUpdater).toHaveBeenCalledWith('2');
    expect(secondUpdater).toHaveBeenCalledWith('2');

    await wrapper.setProps({ onUpdate: undefined });
    await wrapper.get('.modal-stub-commit').trigger('click');
    expect(secondUpdater).toHaveBeenCalledOnce();
    wrapper.unmount();
  });

  it('updates formula editability when a keyed row changes its field path', async () => {
    const editablePath = 'system.changes.0.value';
    const lockedPath = 'system.changes.1.value';
    const wrapper = mount(FormulaFormGroup, {
      props: { fieldPath: lockedPath, value: '1', contexts: schema },
      global: {
        provide: makeGlobalProvide({
          documentStore: createMockDocumentStore({
            fieldEditability: { [editablePath]: true, [lockedPath]: false },
          }),
          renderModeStore: createMockRenderModeStore({ isGM: false, isEditMode: true }),
        }),
        stubs: {
          FormGroup: { template: '<div><slot /></div>' },
          FamiliarOverlayInput: {
            props: ['disabled'],
            template: '<div><input :disabled="disabled" /><slot name="decoration" /></div>',
          },
          FormulaMultilineModal: true,
        },
      },
    });

    expect(wrapper.get('input').attributes('disabled')).toBeDefined();
    expect(wrapper.find('.field-control-btn').exists()).toBe(false);

    await wrapper.setProps({ fieldPath: editablePath });
    expect(wrapper.get('input').attributes('disabled')).toBeUndefined();
    expect(wrapper.find('.field-control-btn').exists()).toBe(true);

    await wrapper.setProps({ fieldPath: lockedPath });
    expect(wrapper.get('input').attributes('disabled')).toBeDefined();
    expect(wrapper.find('.field-control-btn').exists()).toBe(false);
  });

  it('does not expose a masked source formula to a player in Edit mode', () => {
    const wrapper = mount(FormulaFormGroup, {
      props: {
        fieldPath: 'system.formula',
        value: 'visible',
        sourceValue: 'secret',
        contexts: schema,
      },
      global: {
        provide: makeGlobalProvide({
          documentStore: createMockDocumentStore({
            masks: { 'system.formula': 'visible' },
            sourceValues: { 'system.formula': 'visible' },
          }),
          renderModeStore: createMockRenderModeStore({ isGM: false, isEditMode: true }),
        }),
        stubs: {
          FormGroup: { template: '<div><slot /></div>' },
          FamiliarOverlayInput: { template: '<div><slot name="decoration" /></div>' },
          FormulaMultilineModal: {
            props: ['formula'],
            template: '<div class="modal-stub" :data-formula="formula" />',
          },
        },
      },
    });

    expect(wrapper.get('.modal-stub').attributes('data-formula')).toBe('visible');
  });

  it('displays the formula from a masked FormulaData object', () => {
    const maskedFormula = { formula: 'visible', resolvedValue: null, expectedType: 'string' };
    const wrapper = mount(FormulaFormGroup, {
      props: {
        fieldPath: 'system.nameFormula',
        value: 'secret',
        sourceValue: 'secret',
        contexts: schema,
      },
      global: {
        provide: makeGlobalProvide({
          documentStore: createMockDocumentStore({
            masks: { 'system.nameFormula': maskedFormula },
            sourceValues: { 'system.nameFormula': maskedFormula },
          }),
          renderModeStore: createMockRenderModeStore({ isGM: false, isEditMode: true }),
        }),
        stubs: {
          FormGroup: { template: '<div><slot /></div>' },
          FamiliarOverlayInput: { template: '<div><slot name="decoration" /></div>' },
          FormulaMultilineModal: {
            props: ['formula'],
            template: '<div class="modal-stub" :data-formula="formula" />',
          },
        },
      },
    });

    expect(wrapper.get('.modal-stub').attributes('data-formula')).toBe('visible');
  });

  it('uses the mask for a locked player field in Edit mode', () => {
    const wrapper = mount(FormulaFormGroup, {
      props: { fieldPath: 'system.formula', value: 'secret', sourceValue: 'secret', contexts: schema },
      global: {
        provide: makeGlobalProvide({
          documentStore: createMockDocumentStore({
            fieldEditability: { 'system.formula': false },
            masks: { 'system.formula': 'visible' },
            sourceValues: { 'system.formula': 'visible' },
          }),
          renderModeStore: createMockRenderModeStore({ isGM: false, isEditMode: true }),
        }),
        stubs: {
          FormGroup: { template: '<div><slot name="readonly" /></div>' },
          FamiliarOverlayInput: true,
          FormulaMultilineModal: true,
        },
      },
    });

    expect(wrapper.text()).toContain('visible');
    expect(wrapper.text()).not.toContain('secret');
  });

  it('does not expose the advanced editor for a locked field', () => {
    const wrapper = mount(FormulaFormGroup, {
      props: { fieldPath: 'system.formula', value: 'visible', contexts: schema },
      global: {
        provide: makeGlobalProvide({
          documentStore: createMockDocumentStore({ fieldEditability: { 'system.formula': false } }),
          renderModeStore: createMockRenderModeStore({ isGM: false, isEditMode: true }),
        }),
        stubs: {
          FormGroup: { template: '<div><slot /></div>' },
          FamiliarOverlayInput: { template: '<div><slot name="decoration" /></div>' },
          FormulaMultilineModal: true,
        },
      },
    });

    expect(wrapper.find('.field-control-btn').exists()).toBe(false);
  });

  it('renders the advanced editor button by default', () => {
    const wrapper = mountFormulaFormGroup();
    expect(wrapper.find('.field-control-btn').exists()).toBe(true);
  });

  it('suppresses the advanced editor button when hideAdvancedEditor is true', () => {
    const wrapper = mountFormulaFormGroup({ hideAdvancedEditor: true });
    expect(wrapper.find('.field-control-btn').exists()).toBe(false);
    expect(wrapper.find('.modal-stub').exists()).toBe(false);
  });

  it('opens the modal (passing the current formula) when the button is clicked', async () => {
    const wrapper = mountFormulaFormGroup({ value: '#self.flag' });
    expect(wrapper.find('.modal-stub').attributes('data-open')).toBe('false');

    await wrapper.find('.field-control-btn').trigger('click');
    await nextTick();

    const modal = wrapper.find('.modal-stub');
    expect(modal.attributes('data-open')).toBe('true');
    expect(modal.attributes('data-formula')).toBe('#self.flag');
  });

  it('closes the modal when it emits close', async () => {
    const wrapper = mountFormulaFormGroup();
    await wrapper.find('.field-control-btn').trigger('click');
    await nextTick();
    expect(wrapper.find('.modal-stub').attributes('data-open')).toBe('true');

    await wrapper.find('.modal-stub-close').trigger('click');
    await nextTick();
    expect(wrapper.find('.modal-stub').attributes('data-open')).toBe('false');
  });
});
