<template>
  <WeaponAttackActionEditor :propertyOptions="rangedWeaponPropertySelectOptions">
    <template #append>
      <DistanceFormGroup
        :label="'srd35e.WEAPON.ACTIONS.Fields.rangeIncrement.label'"
        :value="rangeIncrement"
        :min="0"
        :field-path="getFieldPath('rangeIncrement')"
        :on-update="(v) => updateActionField('rangeIncrement', v)"
      />

      <slot name="append" />
    </template>
  </WeaponAttackActionEditor>
</template>

<script setup lang="ts">
  import { ActionEditorStoreSymbol } from '@items/baseItem/actions/ActionEditorStore.mjs';
  import { DistanceFormGroup } from '@vc/fields/index.mjs';
  import { inject } from 'vue';

  import { rangedWeaponPropertySelectOptions } from '../../actions/RangedAttack/constants.mjs';
  import type { RangedAttackEditorStore } from '../../actions/RangedAttack/RangedAttackEditorStore.mts';
  import WeaponAttackActionEditor from './WeaponAttackActionEditor.vue';

  const {
    getters: { rangeIncrement },
    actions: {
      updateActionField,
      getFieldPath,
    },
  } = inject(ActionEditorStoreSymbol) as RangedAttackEditorStore;
</script>