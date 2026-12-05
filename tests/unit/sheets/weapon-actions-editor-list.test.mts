// @vitest-environment happy-dom

import { DocumentSheetStoreSymbol } from '@documents/document/index.mjs';
import { WeaponActionTypeSelectOptions } from '@items/baseItem/actions/constants.mjs';
import ActionsEditorList from '@items/baseItem/sheet/components/actions/ActionsEditorList.vue';
import { mount } from '@vue/test-utils';
import { enableAutoUnmount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { computed, ref } from 'vue';

enableAutoUnmount(afterEach);

vi.mock('@documents/document/index.mjs', () => ({
  DocumentSheetStoreSymbol: Symbol('documentSheet'),
}));

vi.mock('@items/baseItem/sheet/components/actions/ActionAccordionRow.vue', () => ({
  default: { template: '<li class="action-row-stub" />' },
}));

vi.mock('@vc/fields/formGroups/FieldControls.vue', () => ({
  default: { template: '<div class="field-controls-stub" />' },
}));

function mountActionsList() {
  const editable = ref(true);
  const topLevelActions = ref([]);
  const addAction = vi.fn().mockResolvedValue(true);
  const getIsFieldEditable = vi.fn(() => computed(() => editable.value));
  const wrapper = mount(ActionsEditorList, {
    attachTo: document.body,
    global: {
      provide: {
        [DocumentSheetStoreSymbol]: {
          documentGetters: { topLevelActions, getIsFieldEditable },
          documentActions: { addAction },
        },
      },
    },
  });
  return { wrapper, editable, addAction, getIsFieldEditable };
}

describe('weapon actions editor list', () => {
  it('lets an editable user add a top-level action of a selected type', async () => {
    const { wrapper, addAction, getIsFieldEditable } = mountActionsList();

    expect(getIsFieldEditable).toHaveBeenCalledWith('system.actions');
    expect(wrapper.find('.actions-empty').exists()).toBe(true);

    await wrapper.get('.add-action-btn').trigger('click');
    const actionType = WeaponActionTypeSelectOptions[1].value;
    await wrapper.findAll('.add-action-picker button')[1].trigger('click');

    expect(addAction).toHaveBeenCalledOnce();
    expect(addAction).toHaveBeenCalledWith(actionType);
  });

  it('hides the add-action control when the action list is not editable', async () => {
    const { wrapper, editable } = mountActionsList();
    editable.value = false;
    await wrapper.vm.$nextTick();

    expect(wrapper.find('.add-action-controls').exists()).toBe(false);
  });

  it('closes the picker on outside clicks even when propagation is stopped', async () => {
    const { wrapper } = mountActionsList();

    await wrapper.get('.add-action-btn').trigger('click');
    await wrapper.get('.add-action-picker').trigger('click');
    expect(wrapper.find('.add-action-picker').exists()).toBe(true);

    const outside = wrapper.get('.actions-empty');
    outside.element.addEventListener('click', event => event.stopPropagation());
    await outside.trigger('click');
    expect(wrapper.find('.add-action-picker').exists()).toBe(false);
  });

  it('removes the outside-click listener when the list is unmounted', () => {
    const removeEventListener = vi.spyOn(document, 'removeEventListener');
    const { wrapper } = mountActionsList();

    wrapper.unmount();

    expect(removeEventListener).toHaveBeenCalledWith('click', expect.any(Function), true);
    removeEventListener.mockRestore();
  });
});
