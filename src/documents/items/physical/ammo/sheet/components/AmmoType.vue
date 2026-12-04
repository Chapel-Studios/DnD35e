<script setup lang="ts">
  import { DocumentSheetStoreSymbol } from '@documents/document/index.mjs';
  import type { CheckBoxFormGroupProps, SelectFormGroupProps, SelectOption } from '@vc/fields/formGroups/types.mjs';
  import { CheckBoxFormGroup, FormGroupSection, SelectFormGroup } from '@vc/fields/index.mjs';
  import { computed, inject } from 'vue';

  import type { AmmoStore } from '../AmmoStore.mjs';
  import { useAmmoTypeNames } from '../useAmmoTypeNames.mjs';

  const {
    documentGetters: { isBaseAmmoType, getIsFieldEditable, getViewAwareFieldValue },
    documentActions: { getViewAwareFieldUpdater },
  } = inject(DocumentSheetStoreSymbol) as AmmoStore;

  const typeUpdater = getViewAwareFieldUpdater('system.ammoType');
  const isBaseUpdater = getViewAwareFieldUpdater('system.isBaseAmmoType');
  const isBaseEditable = getIsFieldEditable('system.isBaseAmmoType');
  const isBaseProps: CheckBoxFormGroupProps = {
    fieldPath: 'system.isBaseAmmoType',
    onUpdate: newValue => {
      if (newValue) void typeUpdater('');
      void isBaseUpdater(newValue);
    },
  };
  const names = useAmmoTypeNames(() => [getViewAwareFieldValue<string>('system.ammoType') ?? '']);
  const typeProps = computed<SelectFormGroupProps<string>>(() => ({
    fieldPath: 'system.ammoType',
    readOnly: !isBaseEditable.value,
    options: [
      { label: 'srd35e.COMMON.None', value: '' },
      ...[...names.value].map(name => ({ label: name, value: name } as SelectOption<string>)),
    ],
  }));
</script>

<template>
  <FormGroupSection
    label="srd35e.AMMO.FIELDS.ammoType.label"
    field-path="system.isBaseAmmoType"
    class="ammo-type"
  >
    <CheckBoxFormGroup v-bind="isBaseProps" hide-field-controls />
    <SelectFormGroup v-if="!isBaseAmmoType" v-bind="typeProps" hide-field-controls />
  </FormGroupSection>
</template>

<style lang="scss" scoped>
  .ammo-type {
    grid-column: span 2;

    :deep(.form-group-section-content) {
      grid-auto-flow: column;
    }
  }
</style>
