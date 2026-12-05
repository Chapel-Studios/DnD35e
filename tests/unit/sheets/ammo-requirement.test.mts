// @vitest-environment happy-dom

import { DocumentSheetStoreSymbol, RenderModeStoreSymbol } from '@documents/document/index.mjs';
import { ActionEditorStoreSymbol } from '@items/baseItem/actions/ActionEditorStore.mjs';
import { useAmmoTypeNames } from '@items/physical/ammo/sheet/useAmmoTypeNames.mjs';
import AmmoRequirement from '@items/physical/weapon/sheet/components/AmmoRequirement.vue';
import { mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { computed, nextTick, ref, toValue } from 'vue';

vi.mock('@documents/document/index.mjs', () => ({
  defaultDetailsTab: {},
  DocumentSheetStoreSymbol: Symbol('documentSheet'),
  RenderModeStoreSymbol: Symbol('renderMode'),
}));

vi.mock('@items/baseItem/actions/ActionEditorStore.mjs', () => ({
  ActionEditorStoreSymbol: Symbol('actionEditor'),
}));

vi.mock('@items/physical/ammo/sheet/useAmmoTypeNames.mjs', () => ({
  useAmmoTypeNames: vi.fn(),
}));

vi.mock('@vc/fields/index.mjs', () => ({
  FormGroupSection: {
    name: 'FormGroupSection',
    props: ['label', 'fieldPath'],
    template: '<div class="form-group-section-stub"><slot /></div>',
  },
  CheckBoxFormGroup: {
    name: 'CheckBoxFormGroup',
    props: ['label', 'value', 'fieldPath', 'onUpdate', 'hideFieldControls'],
    template: '<div class="checkbox-stub" />',
  },
  MultiSelectFormGroup: {
    name: 'MultiSelectFormGroup',
    props: ['label', 'hint', 'value', 'options', 'fieldPath', 'onUpdate', 'readOnly'],
    template: '<div class="multi-select-stub" />',
  },
}));

const baseAmmoTypes = ref(new Set(['Arrow', 'Bolt']));

function mountAmmoRequirement(isEditModeValue = true) {
  const isEditMode = ref(isEditModeValue);
  const isSectionEditable = ref(true);
  const getIsFieldEditable = vi.fn(() => computed(() => isEditMode.value && isSectionEditable.value));
  const isAmmoRequired = ref(false);
  const allowedAmmoBaseTypes = ref(new Set(['Effective Bolt']));
  const allowedAmmoBaseTypesSource = ref(new Set(['Source Arrow']));
  const updateActionField = vi.fn();

  vi.mocked(useAmmoTypeNames).mockImplementation((selectedNames = []) =>
    computed(() => new Set([...baseAmmoTypes.value, ...toValue(selectedNames)]))
  );

  const wrapper = mount(AmmoRequirement, {
    global: {
      provide: {
        [ActionEditorStoreSymbol]: {
          getters: {
            isAmmoRequired,
            allowedAmmoBaseTypes,
            allowedAmmoBaseTypesSource,
          },
          actions: {
            updateActionField,
            getFieldPath: (field: string) => `system.actions.attack.${field}`,
          },
        },
        [RenderModeStoreSymbol]: { isEditMode },
        [DocumentSheetStoreSymbol]: {
          documentGetters: { getIsFieldEditable },
        },
      },
    },
  });

  return {
    wrapper,
    isEditMode,
    isSectionEditable,
    getIsFieldEditable,
    isAmmoRequired,
    allowedAmmoBaseTypes,
    allowedAmmoBaseTypesSource,
    updateActionField,
  };
}

describe('projectile ammo requirement editor', () => {
  beforeEach(() => {
    baseAmmoTypes.value = new Set(['Arrow', 'Bolt']);
  });

  it('shows the ammo type multi-select only when ammunition is required', async () => {
    const { wrapper, isAmmoRequired, updateActionField } = mountAmmoRequirement();
    const formGroupSection = wrapper.findComponent({ name: 'FormGroupSection' });
    const checkbox = wrapper.findComponent({ name: 'CheckBoxFormGroup' });

    expect(formGroupSection.props('label')).toBe('srd35e.WEAPON.ACTIONS.Fields.ammoRequirement.label');
    expect(formGroupSection.props('fieldPath')).toBe('system.actions.attack.isAmmoRequired');
    expect(formGroupSection.classes()).toContain('grid-full-row');
    expect(checkbox.exists()).toBe(true);
    expect(checkbox.props('label')).toBe('srd35e.WEAPON.ACTIONS.Fields.isAmmoRequired.label');
    expect(checkbox.props('hideFieldControls')).toBe(true);
    expect(checkbox.classes()).toContain('ammo-req-checkbox');
    expect(wrapper.findComponent({ name: 'MultiSelectFormGroup' }).exists()).toBe(false);

    (checkbox.props('onUpdate') as (value: boolean) => void)(true);
    expect(updateActionField).toHaveBeenCalledWith('isAmmoRequired', true);

    isAmmoRequired.value = true;
    await nextTick();

    const multiSelect = wrapper.findComponent({ name: 'MultiSelectFormGroup' });
    expect(multiSelect.exists()).toBe(true);
    expect(multiSelect.classes()).toContain('ammo-req-multi-select');
    expect(multiSelect.props('fieldPath')).toBe('system.actions.attack.allowedAmmoBaseTypes');
    expect(multiSelect.props('value')).toEqual(new Set(['Source Arrow']));
    expect(multiSelect.props('options').map((option: { value: string }) => option.value)).toEqual([
      'Arrow',
      'Bolt',
      'Effective Bolt',
      'Source Arrow',
    ]);

    (multiSelect.props('onUpdate') as (value: string[]) => void)(['Bolt']);
    expect(updateActionField).toHaveBeenLastCalledWith('allowedAmmoBaseTypes', ['Bolt']);
  });

  it('forwards the section lock to the ammo type selector and reacts to unlocking', async () => {
    const { wrapper, isAmmoRequired, isSectionEditable, getIsFieldEditable } = mountAmmoRequirement();
    isAmmoRequired.value = true;
    await nextTick();

    const multiSelect = wrapper.findComponent({ name: 'MultiSelectFormGroup' });
    expect(getIsFieldEditable).toHaveBeenCalledWith('system.actions.attack.isAmmoRequired');
    expect(multiSelect.props('readOnly')).toBe(false);

    isSectionEditable.value = false;
    await nextTick();
    expect(multiSelect.props('readOnly')).toBe(true);

    isSectionEditable.value = true;
    await nextTick();
    expect(multiSelect.props('readOnly')).toBe(false);
  });

  it('shows effective ammo types outside edit mode', async () => {
    const { wrapper, isAmmoRequired } = mountAmmoRequirement(false);
    isAmmoRequired.value = true;
    await nextTick();

    expect(wrapper.findComponent({ name: 'MultiSelectFormGroup' }).props('value')).toEqual(new Set(['Effective Bolt']));
  });
});
