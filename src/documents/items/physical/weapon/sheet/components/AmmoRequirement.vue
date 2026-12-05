<script setup lang="ts">
  import type { RenderModeStore } from '@documents/document/index.mjs';
  import { DocumentSheetStoreSymbol, RenderModeStoreSymbol } from '@documents/document/index.mjs';
  import { ActionEditorStoreSymbol } from '@items/baseItem/actions/ActionEditorStore.mjs';
  import { useAmmoTypeNames } from '@items/physical/ammo/sheet/useAmmoTypeNames.mjs';
  import type { ProjectileAttackEditorStore } from '@items/physical/weapon/actions/ProjectileAttack/ProjectileAttackEditorStore.mjs';
  import type { WeaponStore } from '@items/physical/weapon/sheet/WeaponStore.mjs';
  import type { SelectOption } from '@vc/fields/formGroups/types.mjs';
  import { CheckBoxFormGroup, FormGroupSection, MultiSelectFormGroup } from '@vc/fields/index.mjs';
  import { computed, inject } from 'vue';

  const {
    getters: { actionId },
    actions: {
      getFieldPath,
      getOverrideFieldPath,
    },
  } = inject(ActionEditorStoreSymbol) as ProjectileAttackEditorStore;
  const { isEditMode } = inject(RenderModeStoreSymbol) as RenderModeStore;
  const {
    documentGetters: { getIsFieldEditable, getViewAwareFieldValue },
    documentActions: { updateViewAwareActionField },
  } = inject(DocumentSheetStoreSymbol) as WeaponStore;
  const isAmmoRequirementEditable = computed(() => getIsFieldEditable(getFieldPath('isAmmoRequired')).value);
  const isAmmoRequired = computed(() => getViewAwareFieldValue<boolean>(
    getOverrideFieldPath('isAmmoRequired'),
    isEditMode.value
  ));
  const editValue = computed(() => new Set(getViewAwareFieldValue<string[] | Set<string>>(
    getOverrideFieldPath('allowedAmmoBaseTypes'),
    isEditMode.value
  )));

  const ammoTypeNames = useAmmoTypeNames(() => editValue.value);
  const ammoTypeOptions = computed<SelectOption<string>[]>(() =>
    [...ammoTypeNames.value]
      .sort((a, b) => a.localeCompare(b))
      .map(name => ({ label: name, value: name }))
  );
</script>
<template>
  <FormGroupSection
    :label="'srd35e.WEAPON.ACTIONS.Fields.ammoRequirement.label'"
    :field-path="getFieldPath('isAmmoRequired')"
    class="grid-full-row ammo-req"
  >
    <CheckBoxFormGroup
      :label="'srd35e.WEAPON.ACTIONS.Fields.isAmmoRequired.label'"
      :value="isAmmoRequired"
      :field-path="getFieldPath('isAmmoRequired')"
      :on-update="(value) => updateViewAwareActionField(actionId, 'isAmmoRequired', value)"
      :hide-field-controls="true"
      class="ammo-req-checkbox"
    />
    <MultiSelectFormGroup
      v-if="isAmmoRequired"
      :label="'srd35e.WEAPON.ACTIONS.Fields.allowedAmmoBaseTypes.label'"
      :hint="'srd35e.WEAPON.ACTIONS.Fields.allowedAmmoBaseTypes.hint'"
      :value="editValue"
      :options="ammoTypeOptions"
      :field-path="getFieldPath('allowedAmmoBaseTypes')"
      :on-update="(value) => updateViewAwareActionField(actionId, 'allowedAmmoBaseTypes', value)"
      :read-only="!isAmmoRequirementEditable"
      class="ammo-req-multi-select"
    />
  </FormGroupSection>
</template>

<style lang="scss" scoped>
  .ammo-req {
    .ammo-req-checkbox {
      grid-auto-flow: column;
      padding: 0;
    }

    .ammo-req-multi-select {
      width: 100%;
    }
  }
</style>