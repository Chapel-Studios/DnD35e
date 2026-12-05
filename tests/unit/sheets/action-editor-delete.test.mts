// @vitest-environment happy-dom

import { DocumentSheetStoreSymbol } from '@documents/document/index.mjs';
import { ActionEditorStoreSymbol } from '@items/baseItem/actions/ActionEditorStore.mjs';
import ActionEditor from '@items/baseItem/sheet/components/actions/ActionEditor.vue';
import { mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { computed, ref } from 'vue';

vi.mock('@documents/document/index.mjs', () => ({
  DocumentSheetStoreSymbol: Symbol('documentSheet'),
}));

vi.mock('@items/baseItem/actions/ActionEditorStore.mjs', () => ({
  ActionEditorStoreSymbol: Symbol('actionEditor'),
}));

vi.mock('@helpers/formulae/index.mjs', () => ({
  FormulaFormGroup: { template: '<div />' },
}));

vi.mock('@vc/fields/index.mjs', () => ({
  CheckBoxFormGroup: { template: '<div />' },
  NumberFormGroup: { template: '<div />' },
  SelectFormGroup: { template: '<div />' },
}));

vi.mock('@vc/fields/formGroups/FieldControls.vue', () => ({
  default: { template: '<div />' },
}));

vi.mock('@items/baseItem/sheet/components/actions/ActionChainBox.vue', () => ({
  default: { template: '<div />' },
}));

vi.mock('@items/baseItem/sheet/components/actions/ActionLinkHeader.vue', () => ({
  default: { template: '<div />' },
}));

function mountActionEditor(options: { editable?: boolean; chainOwnerFieldPath?: string } = {}) {
  const editable = ref(options.editable ?? true);
  const deleteAction = vi.fn().mockResolvedValue(true);
  const wrapper = mount(ActionEditor, {
    global: {
      provide: {
        [DocumentSheetStoreSymbol]: {
          documentGetters: {
            getIsFieldVisible: () => computed(() => true),
            getIsFieldEditable: () => computed(() => editable.value),
          },
        },
        [ActionEditorStoreSymbol]: {
          getters: {
            actionFieldPath: ref('system.actions.attack'),
            chainOwnerFieldPath: ref(options.chainOwnerFieldPath),
            activationCost: ref('standard'),
            displayName: ref('Attack'),
            localizedActionTypeLabel: ref('Melee Attack'),
            isSystemCreated: ref(false),
            isActionEditorOpen: ref(false),
            nameFormulaData: ref({ formula: '' }),
            nameFormulaSourceText: ref(''),
            familiarContexts: ref({}),
            provokes: ref(false),
            maxTargets: ref(1),
          },
          actions: {
            getFieldPath: (field: string) => `system.actions.attack.${field}`,
            deleteAction,
            toggleActionEditor: vi.fn(),
            updateActionField: vi.fn(),
          },
        },
      },
    },
  });
  return { wrapper, deleteAction };
}

describe('action editor delete control', () => {
  it('deletes an editable top-level action from its row', async () => {
    const { wrapper, deleteAction } = mountActionEditor();

    await wrapper.get('.action-delete-btn').trigger('click');

    expect(deleteAction).toHaveBeenCalledOnce();
  });

  it('allows deleting linked actions and hides the control when not editable', async () => {
    const linked = mountActionEditor({ chainOwnerFieldPath: 'system.actions.parent.chain' });
    const readOnly = mountActionEditor({ editable: false });

    expect(linked.wrapper.find('.action-delete-btn').exists()).toBe(true);
    await linked.wrapper.get('.action-delete-btn').trigger('click');
    expect(linked.deleteAction).toHaveBeenCalledOnce();
    expect(readOnly.wrapper.find('.action-delete-btn').exists()).toBe(false);
  });
});
