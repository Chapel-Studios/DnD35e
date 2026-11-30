<script setup lang="ts">
  import { ActionEditorStoreSymbol } from '@items/baseItem/actions/ActionEditorStore.mjs';
  import { CheckBoxFormGroup } from '@vc/fields/index.mjs';
  import { inject } from 'vue';

  import type { ProjectileAttackEditorStore } from '../../actions/ProjectileAttack/ProjectileAttackEditorStore.mjs';
  import RangedAttackActionEditor from './RangedAttackActionEditor.vue';

  const {
    getters: { isAmmoRequired },
    actions: {
      updateActionField,
      getFieldPath,
    },
  } = inject(ActionEditorStoreSymbol) as ProjectileAttackEditorStore;
</script>

<template>
  <RangedAttackActionEditor>
    <template #append>
      <CheckBoxFormGroup
        :label="'dnd35e.WEAPON.ACTIONS.Fields.isAmmoRequired.label'"
        :value="isAmmoRequired"
        :field-path="getFieldPath('isAmmoRequired')"
        :on-update="(v) => updateActionField('isAmmoRequired', v)"
      />
    </template>
  </RangedAttackActionEditor>
</template>