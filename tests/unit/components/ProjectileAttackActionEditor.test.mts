// @vitest-environment happy-dom

import { ActionEditorStoreSymbol } from '@items/baseItem/actions/ActionEditorStore.mjs';
import { RANGED_WEAPON_PROPERTY, type RangedWeaponProperty } from '@items/physical/weapon/actions/RangedAttack/constants.mjs';
import ProjectileAttackActionEditor from '@items/physical/weapon/sheet/components/ProjectileAttackActionEditor.vue';
import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { computed, defineComponent, h, nextTick, ref } from 'vue';

afterEach(() => vi.unstubAllGlobals());

describe('ProjectileAttackActionEditor', () => {
  it('shows Strength Rating only when the Uses STR for Damage property is selected', async () => {
    const properties = ref(new Set<RangedWeaponProperty>());
    const updateActionField = vi.fn();
    const store = {
      getters: {
        properties: computed(() => properties.value),
        strRating: computed(() => 3),
      },
      actions: {
        getFieldPath: (field: string) => `system.actions.0.${field}`,
        updateActionField,
      },
    };
    const wrapper = mount(ProjectileAttackActionEditor, {
      global: {
        provide: { [ActionEditorStoreSymbol]: store },
        stubs: {
          RangedAttackActionEditor: defineComponent({
            setup: (_, { slots }) => () => h('div', slots.append?.()),
          }),
          AmmoRequirement: defineComponent({ setup: () => () => null }),
          NumberFormGroup: defineComponent({
            props: { value: Number, fieldPath: String },
            setup: props => () => h('input', {
              class: 'str-rating',
              value: props.value,
              'data-field-path': props.fieldPath,
            }),
          }),
        },
      },
    });

    try {
      expect(wrapper.find('.str-rating').exists()).toBe(false);
      properties.value = new Set([RANGED_WEAPON_PROPERTY.RANGED_USES_STR_DAMAGE]);
      await nextTick();
      expect(wrapper.get('.str-rating').attributes('data-field-path')).toBe('system.actions.0.strRating');
      expect(wrapper.get('.str-rating').element.getAttribute('value')).toBe('3');

      properties.value = new Set();
      await nextTick();
      expect(wrapper.find('.str-rating').exists()).toBe(false);
    } finally {
      wrapper.unmount();
    }
  });
});
