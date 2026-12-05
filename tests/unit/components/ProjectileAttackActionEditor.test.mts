// @vitest-environment happy-dom

import { DocumentSheetStoreSymbol, RenderModeStoreSymbol } from '@documents/document/index.mjs';
import { ActionEditorStoreSymbol } from '@items/baseItem/actions/ActionEditorStore.mjs';
import { RANGED_WEAPON_PROPERTY, type RangedWeaponProperty } from '@items/physical/weapon/actions/RangedAttack/constants.mjs';
import ProjectileAttackActionEditor from '@items/physical/weapon/sheet/components/ProjectileAttackActionEditor.vue';
import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { computed, defineComponent, h, nextTick, ref } from 'vue';

afterEach(() => vi.unstubAllGlobals());

describe('ProjectileAttackActionEditor', () => {
  it('uses view-aware values and updates for ranged fields while retaining permission field paths', async () => {
    const isEditMode = ref(false);
    const sourceProperties = new Set<RangedWeaponProperty>();
    const effectiveProperties = new Set<RangedWeaponProperty>([RANGED_WEAPON_PROPERTY.RANGED_USES_STR_DAMAGE]);
    const updateViewAwareActionField = vi.fn();
    const getViewAwareFieldValue = vi.fn((path: string, editMode: boolean) => {
      if (path === 'system.actions.0.properties') return editMode ? sourceProperties : effectiveProperties;
      if (path === 'system.actions.0.strRating') return editMode ? 3 : 2;
      if (path === 'system.actions.0.rangeIncrement') return editMode ? 20 : 40;
      throw new Error(`Unexpected field path: ${path}`);
    });
    const store = {
      getters: {
        actionId: computed(() => 'shot'),
        properties: computed(() => new Set<RangedWeaponProperty>()),
        strRating: computed(() => 9),
        rangeIncrement: computed(() => 99),
        requiresEquipped: computed(() => false),
      },
      actions: {
        getFieldPath: (field: string) => `system.actions.shot.${field}`,
        getOverrideFieldPath: (field: string) => `system.actions.0.${field}`,
        updateActionField: vi.fn(),
      },
    };
    const wrapper = mount(ProjectileAttackActionEditor, {
      global: {
        provide: {
          [ActionEditorStoreSymbol]: store,
          [DocumentSheetStoreSymbol]: {
            documentGetters: {
              getViewAwareFieldValue,
              getIsFieldEditable: () => computed(() => true),
            },
            documentActions: { updateViewAwareActionField },
          },
          [RenderModeStoreSymbol]: { isEditMode },
        },
        stubs: {
          ActionEditor: defineComponent({ setup: (_, { slots }) => () => h('div', slots.append?.()) }),
          AttackFormula: true,
          DamageFormula: true,
          DamageTypes: true,
          CritRange: true,
          CritMultiplier: true,
          AmmoRequirement: defineComponent({ setup: () => () => null }),
          CheckBoxFormGroup: true,
          NumberFormGroup: defineComponent({
            name: 'NumberFormGroup',
            props: { value: null, fieldPath: String, onUpdate: Function },
            setup: props => () => h('input', {
              class: 'str-rating',
              value: props.value,
              'data-field-path': props.fieldPath,
            }),
          }),
          DistanceFormGroup: defineComponent({
            name: 'DistanceFormGroup',
            props: { value: null, fieldPath: String, onUpdate: Function },
            setup: props => () => h('input', {
              class: 'range-increment',
              value: props.value,
              'data-field-path': props.fieldPath,
            }),
          }),
          MultiSelectFormGroup: defineComponent({
            name: 'MultiSelectFormGroup',
            props: { value: null, fieldPath: String, onUpdate: Function },
            setup: props => () => h('div', {
              class: 'properties',
              'data-field-path': props.fieldPath,
            }),
          }),
        },
      },
    });

    try {
      expect(wrapper.get('.range-increment').element.getAttribute('value')).toBe('40');
      expect(wrapper.get('.range-increment').attributes('data-field-path')).toBe('system.actions.shot.rangeIncrement');
      expect(wrapper.get('.str-rating').element.getAttribute('value')).toBe('2');
      expect(wrapper.get('.str-rating').attributes('data-field-path')).toBe('system.actions.shot.strRating');
      expect(wrapper.get('.properties').attributes('data-field-path')).toBe('system.actions.shot.properties');
      expect([...wrapper.findComponent({ name: 'MultiSelectFormGroup' }).props('value') as Set<RangedWeaponProperty>])
        .toEqual([RANGED_WEAPON_PROPERTY.RANGED_USES_STR_DAMAGE]);
      expect(getViewAwareFieldValue).toHaveBeenCalledWith('system.actions.0.properties', false);
      expect(getViewAwareFieldValue).toHaveBeenCalledWith('system.actions.0.strRating', false);
      expect(getViewAwareFieldValue).toHaveBeenCalledWith('system.actions.0.rangeIncrement', false);

      const rangeUpdate = wrapper.findComponent({ name: 'DistanceFormGroup' }).props('onUpdate') as (value: number) => void;
      const strengthUpdate = wrapper.findComponent({ name: 'NumberFormGroup' }).props('onUpdate') as (value: number) => void;
      const propertiesUpdate = wrapper.findComponent({ name: 'MultiSelectFormGroup' }).props('onUpdate') as (value: RangedWeaponProperty[]) => void;
      rangeUpdate(50);
      strengthUpdate(4);
      propertiesUpdate([RANGED_WEAPON_PROPERTY.RANGED_USES_STR_DAMAGE]);
      expect(updateViewAwareActionField).toHaveBeenNthCalledWith(1, 'shot', 'rangeIncrement', 50);
      expect(updateViewAwareActionField).toHaveBeenNthCalledWith(2, 'shot', 'strRating', 4);
      expect(updateViewAwareActionField).toHaveBeenNthCalledWith(3, 'shot', 'properties', [RANGED_WEAPON_PROPERTY.RANGED_USES_STR_DAMAGE]);

      isEditMode.value = true;
      await nextTick();
      expect(wrapper.find('.str-rating').exists()).toBe(false);
      expect(wrapper.get('.range-increment').element.getAttribute('value')).toBe('20');
      expect(getViewAwareFieldValue).toHaveBeenCalledWith('system.actions.0.properties', true);
    } finally {
      wrapper.unmount();
    }
  });
});
