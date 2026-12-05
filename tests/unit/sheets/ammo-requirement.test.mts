// @vitest-environment happy-dom

import { DocumentSheetStoreSymbol, RenderModeStoreSymbol } from '@documents/document/index.mjs';
import { resolveViewAwareFieldPlan } from '@documents/document/sheet/viewAwareFieldPlan.mjs';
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
  const isTrueMode = ref(false);
  const isGM = ref(true);
  const actionIndex = ref(0);
  const masks = ref<Record<string, unknown>>({});
  const isSectionEditable = ref(true);
  const getIsFieldEditable = vi.fn(() => computed(() => isEditMode.value && isSectionEditable.value));
  const isAmmoRequired = ref(false);
  const sourceIsAmmoRequired = ref(false);
  const allowedAmmoBaseTypes = ref(new Set(['Effective Bolt']));
  const allowedAmmoBaseTypesSource = ref(['Source Arrow']);
  const updateViewAwareActionField = vi.fn(async (_actionId: string, _field: string, _value: unknown) => true);
  const getViewAwareFieldValue = vi.fn((path: string, getFromSource = false): unknown => {
    const plan = resolveViewAwareFieldPlan({
      isEditMode: isEditMode.value,
      isPlayMode: !isEditMode.value && !isTrueMode.value,
      isTrueMode: isTrueMode.value,
      isGM: isGM.value,
    }, getFromSource);
    if (plan.checkMasks && path in masks.value) return masks.value[path];
    const values: Record<string, unknown> = plan.readMode === 'source'
      ? { isAmmoRequired: sourceIsAmmoRequired.value, allowedAmmoBaseTypes: allowedAmmoBaseTypesSource.value }
      : { isAmmoRequired: isAmmoRequired.value, allowedAmmoBaseTypes: allowedAmmoBaseTypes.value };
    const match = /^system\.actions\.\d+\.(isAmmoRequired|allowedAmmoBaseTypes)$/.exec(path);
    if (!match) throw new Error(`Expected a numeric action field path, got ${path}`);
    return values[match[1]];
  });

  vi.mocked(useAmmoTypeNames).mockImplementation((selectedNames = []) =>
    computed(() => new Set([...baseAmmoTypes.value, ...toValue(selectedNames)]))
  );

  const wrapper = mount(AmmoRequirement, {
    global: {
      provide: {
        [ActionEditorStoreSymbol]: {
          getters: {
            actionId: ref('attack'),
            isAmmoRequired,
            allowedAmmoBaseTypes,
            allowedAmmoBaseTypesSource,
          },
          actions: {
            getFieldPath: (field: string) => `system.actions.attack.${field}`,
            getOverrideFieldPath: (field: string) => `system.actions.${actionIndex.value}.${field}`,
          },
        },
        [RenderModeStoreSymbol]: { isEditMode },
        [DocumentSheetStoreSymbol]: {
          documentGetters: { getIsFieldEditable, getViewAwareFieldValue },
          documentActions: { updateViewAwareActionField },
        },
      },
    },
  });

  return {
    wrapper,
    isEditMode,
    isTrueMode,
    isGM,
    actionIndex,
    masks,
    isSectionEditable,
    getIsFieldEditable,
    isAmmoRequired,
    sourceIsAmmoRequired,
    allowedAmmoBaseTypes,
    allowedAmmoBaseTypesSource,
    updateViewAwareActionField,
    getViewAwareFieldValue,
  };
}

describe('projectile ammo requirement editor', () => {
  beforeEach(() => {
    baseAmmoTypes.value = new Set(['Arrow', 'Bolt']);
  });

  it('shows the ammo type multi-select only when ammunition is required', async () => {
    const { wrapper, sourceIsAmmoRequired, updateViewAwareActionField, getViewAwareFieldValue } = mountAmmoRequirement();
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
    expect(updateViewAwareActionField).toHaveBeenCalledWith('attack', 'isAmmoRequired', true);

    sourceIsAmmoRequired.value = true;
    await nextTick();

    const multiSelect = wrapper.findComponent({ name: 'MultiSelectFormGroup' });
    expect(multiSelect.exists()).toBe(true);
    expect(multiSelect.classes()).toContain('ammo-req-multi-select');
    expect(multiSelect.props('fieldPath')).toBe('system.actions.attack.allowedAmmoBaseTypes');
    expect(multiSelect.props('value')).toEqual(new Set(['Source Arrow']));
    expect(multiSelect.props('options').map((option: { value: string }) => option.value)).toEqual([
      'Arrow',
      'Bolt',
      'Source Arrow',
    ]);
    expect(getViewAwareFieldValue).toHaveBeenCalledWith('system.actions.0.allowedAmmoBaseTypes', true);

    (multiSelect.props('onUpdate') as (value: string[]) => void)(['Bolt']);
    expect(updateViewAwareActionField).toHaveBeenLastCalledWith('attack', 'allowedAmmoBaseTypes', ['Bolt']);
  });

  it('forwards the section lock to the ammo type selector and reacts to unlocking', async () => {
    const { wrapper, sourceIsAmmoRequired, isSectionEditable, getIsFieldEditable } = mountAmmoRequirement();
    sourceIsAmmoRequired.value = true;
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
    const { wrapper, isAmmoRequired, getViewAwareFieldValue } = mountAmmoRequirement(false);
    isAmmoRequired.value = true;
    await nextTick();

    expect(wrapper.findComponent({ name: 'MultiSelectFormGroup' }).props('value')).toEqual(new Set(['Effective Bolt']));
    expect(getViewAwareFieldValue).toHaveBeenCalledWith('system.actions.0.allowedAmmoBaseTypes', false);
  });

  it.each([true, false])('does not expose real ammo types to players when edit mode is %s', async (isEditMode) => {
    const { wrapper, isGM, isAmmoRequired, sourceIsAmmoRequired, masks } = mountAmmoRequirement(isEditMode);
    isGM.value = false;
    isAmmoRequired.value = true;
    sourceIsAmmoRequired.value = true;
    masks.value = { 'system.actions.0.allowedAmmoBaseTypes': ['Masked Ammo'] };
    await nextTick();

    const multiSelect = wrapper.findComponent({ name: 'MultiSelectFormGroup' });
    expect(multiSelect.props('value')).toEqual(new Set(['Masked Ammo']));
    expect(multiSelect.props('options').map((option: { value: string }) => option.value)).toEqual([
      'Arrow', 'Bolt', 'Masked Ammo',
    ]);
  });

  it('uses the source requirement for authoring and the effective requirement in Play/True', async () => {
    const { wrapper, isEditMode, isTrueMode, sourceIsAmmoRequired, getViewAwareFieldValue } = mountAmmoRequirement();
    sourceIsAmmoRequired.value = true;
    await nextTick();

    expect(wrapper.findComponent({ name: 'CheckBoxFormGroup' }).props('value')).toBe(true);
    expect(wrapper.findComponent({ name: 'MultiSelectFormGroup' }).exists()).toBe(true);
    expect(getViewAwareFieldValue).toHaveBeenCalledWith('system.actions.0.isAmmoRequired', true);

    isEditMode.value = false;
    await nextTick();
    expect(wrapper.findComponent({ name: 'CheckBoxFormGroup' }).props('value')).toBe(false);
    expect(wrapper.findComponent({ name: 'MultiSelectFormGroup' }).exists()).toBe(false);

    isTrueMode.value = true;
    await nextTick();
    expect(wrapper.findComponent({ name: 'CheckBoxFormGroup' }).props('value')).toBe(false);
    expect(wrapper.findComponent({ name: 'MultiSelectFormGroup' }).exists()).toBe(false);
  });

  it.each([true, false])('uses a masked requirement for players when edit mode is %s', async (isEditMode) => {
    const { wrapper, isGM, isAmmoRequired, sourceIsAmmoRequired, masks } = mountAmmoRequirement(isEditMode);
    isGM.value = false;
    isAmmoRequired.value = true;
    sourceIsAmmoRequired.value = true;
    masks.value = { 'system.actions.0.isAmmoRequired': false };
    await nextTick();

    expect(wrapper.findComponent({ name: 'CheckBoxFormGroup' }).props('value')).toBe(false);
    expect(wrapper.findComponent({ name: 'MultiSelectFormGroup' }).exists()).toBe(false);
  });

  it('resolves fields at the current numeric index when the action index changes', async () => {
    const { wrapper, sourceIsAmmoRequired, actionIndex, getViewAwareFieldValue } = mountAmmoRequirement();
    sourceIsAmmoRequired.value = true;
    actionIndex.value = 2;
    await nextTick();

    expect(wrapper.findComponent({ name: 'MultiSelectFormGroup' }).exists()).toBe(true);
    expect(getViewAwareFieldValue).toHaveBeenCalledWith('system.actions.2.isAmmoRequired', true);
    expect(getViewAwareFieldValue).toHaveBeenCalledWith('system.actions.2.allowedAmmoBaseTypes', true);
  });

  it('refreshes the masked requirement and selection after owner edits without changing source values', async () => {
    const { wrapper, isGM, masks, sourceIsAmmoRequired, allowedAmmoBaseTypesSource, updateViewAwareActionField } = mountAmmoRequirement();
    isGM.value = false;
    masks.value = {
      'system.actions.0.isAmmoRequired': false,
      'system.actions.0.allowedAmmoBaseTypes': ['Masked Ammo'],
    };
    updateViewAwareActionField.mockImplementation(async (_actionId, field, value) => {
      masks.value[`system.actions.0.${field}`] = value;
      return true;
    });
    await nextTick();

    const checkbox = wrapper.findComponent({ name: 'CheckBoxFormGroup' });
    expect(checkbox.props('value')).toBe(false);
    expect(wrapper.findComponent({ name: 'MultiSelectFormGroup' }).exists()).toBe(false);
    await checkbox.props('onUpdate')(true);
    await nextTick();

    expect(updateViewAwareActionField).toHaveBeenLastCalledWith('attack', 'isAmmoRequired', true);
    expect(checkbox.props('value')).toBe(true);
    const multiSelect = wrapper.findComponent({ name: 'MultiSelectFormGroup' });
    expect(multiSelect.exists()).toBe(true);
    await multiSelect.props('onUpdate')(['Bolt']);
    await nextTick();

    expect(updateViewAwareActionField).toHaveBeenLastCalledWith('attack', 'allowedAmmoBaseTypes', ['Bolt']);
    expect(multiSelect.props('value')).toEqual(new Set(['Bolt']));
    expect(sourceIsAmmoRequired.value).toBe(false);
    expect(allowedAmmoBaseTypesSource.value).toEqual(['Source Arrow']);
  });
});
