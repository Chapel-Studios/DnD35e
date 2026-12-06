<template>
  <ActionEditor>
    <template #append>
      <AttackFormula class="grid-full-row" />
      <DamageFormula class="grid-full-row" />
      <DamageTypes class="grid-full-row" />
      <CritRange />
      <CritMultiplier />
      <CheckBoxFormGroup
        :label="'srd35e.WEAPON.ACTIONS.Fields.requiresEquipped.label'"
        :hint="'srd35e.WEAPON.ACTIONS.Fields.requiresEquipped.hint'"
        :value="requiresEquipped"
        :field-path="getFieldPath('requiresEquipped')"
        :on-update="(v) => updateActionField('requiresEquipped', v)"
      />
      <slot name="append" />
      <MultiSelectFormGroup
        :label="'srd35e.WEAPON.ACTIONS.Fields.properties.label'"
        :value="properties"
        :options="propertyOptions"
        :field-path="getFieldPath('properties')"
        :on-update="(value) => updateViewAwareActionField(actionId, 'properties', value)"
        class="grid-full-row"
      />
    </template>
  </ActionEditor>
</template>

<script lang="ts">
  export interface WeaponAttackActionEditorProps<T extends AllWeaponProperties> {
    propertyOptions: SelectOption<T>[];
  }
</script>

<script setup lang="ts" generic="T extends AllWeaponProperties">
  import type { RenderModeStore } from '@documents/document/index.mjs';
  import { DocumentSheetStoreSymbol, RenderModeStoreSymbol } from '@documents/document/index.mjs';
  import { ActionEditorStoreSymbol } from '@items/baseItem/actions/ActionEditorStore.mjs';
  import ActionEditor from '@items/baseItem/sheet/components/actions/ActionEditor.vue';
  import type { WeaponStore } from '@items/physical/weapon/sheet/WeaponStore.mjs';
  import type { SelectOption } from '@vc/fields/index.mjs';
  import { CheckBoxFormGroup, MultiSelectFormGroup } from '@vc/fields/index.mjs';
  import { computed, inject } from 'vue';

  import type { AllWeaponProperties } from '../../actions/WeaponAttack/constants.mjs';
  import type { WeaponAttackEditorStore } from '../../actions/WeaponAttack/WeaponAttackEditorStore.mjs';
  import AttackFormula from './actions/AttackFormula.vue';
  import CritMultiplier from './actions/CritMultiplier.vue';
  import CritRange from './actions/CritRange.vue';
  import DamageFormula from './actions/DamageFormula.vue';
  import DamageTypes from './actions/DamageTypes.vue';

  const { propertyOptions } = defineProps<WeaponAttackActionEditorProps<T>>();

  const {
    getters: {
      actionId,
      requiresEquipped,
    },
    actions: {
      updateActionField,
      getFieldPath,
      getOverrideFieldPath,
    },
  } = inject(ActionEditorStoreSymbol) as WeaponAttackEditorStore;
  const { isEditMode } = inject(RenderModeStoreSymbol) as RenderModeStore;
  const {
    documentGetters: { getViewAwareFieldValue },
    documentActions: { updateViewAwareActionField },
  } = inject(DocumentSheetStoreSymbol) as WeaponStore;

  const properties = computed(() => new Set(getViewAwareFieldValue<Iterable<AllWeaponProperties>>(
    getOverrideFieldPath('properties'),
    isEditMode.value
  )));
</script>
