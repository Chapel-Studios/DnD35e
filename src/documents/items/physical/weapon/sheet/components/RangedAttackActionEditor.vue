<template>
  <WeaponAttackActionEditor :propertyOptions="rangedWeaponPropertySelectOptions">
    <template #append>
      <DistanceFormGroup
        :label="'srd35e.WEAPON.ACTIONS.Fields.rangeIncrement.label'"
        :value="rangeIncrement"
        :min="0"
        :field-path="getFieldPath('rangeIncrement')"
        :on-update="(value) => updateViewAwareActionField(actionId, 'rangeIncrement', value)"
      />

      <slot name="append" />
    </template>
  </WeaponAttackActionEditor>
</template>

<script setup lang="ts">
  import type { RenderModeStore } from '@documents/document/index.mjs';
  import { DocumentSheetStoreSymbol, RenderModeStoreSymbol } from '@documents/document/index.mjs';
  import { ActionEditorStoreSymbol } from '@items/baseItem/actions/ActionEditorStore.mjs';
  import type { WeaponStore } from '@items/physical/weapon/sheet/WeaponStore.mjs';
  import { DistanceFormGroup } from '@vc/fields/index.mjs';
  import { computed, inject } from 'vue';

  import { rangedWeaponPropertySelectOptions } from '../../actions/RangedAttack/constants.mjs';
  import type { RangedAttackEditorStore } from '../../actions/RangedAttack/RangedAttackEditorStore.mts';
  import WeaponAttackActionEditor from './WeaponAttackActionEditor.vue';

  const {
    getters: { actionId },
    actions: {
      getFieldPath,
      getOverrideFieldPath,
    },
  } = inject(ActionEditorStoreSymbol) as RangedAttackEditorStore;
  const { isEditMode } = inject(RenderModeStoreSymbol) as RenderModeStore;
  const {
    documentGetters: { getViewAwareFieldValue },
    documentActions: { updateViewAwareActionField },
  } = inject(DocumentSheetStoreSymbol) as WeaponStore;

  const rangeIncrement = computed(() => getViewAwareFieldValue<number>(
    getOverrideFieldPath('rangeIncrement'),
    isEditMode.value
  ));
</script>