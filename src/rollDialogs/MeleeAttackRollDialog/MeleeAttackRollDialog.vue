<template>
  <WeaponAttackRollDialog>
  </WeaponAttackRollDialog>
</template>

<script setup lang="ts">
  import { provide } from 'vue';

  import { RollDialogStoreSymbol } from '../RollDialog/RollDialogStore.mjs';
  import type { RollDialogContext } from '../RollDialog/types.mjs';
  import type { WeaponAttackRollDialogData, WeaponAttackRollDialogResult } from '../WeaponAttackRollDialog/types.mjs';
  import WeaponAttackRollDialog from '../WeaponAttackRollDialog/WeaponAttackRollDialog.vue';
  import { useMeleeAttackRollDialogStore } from './MeleeAttackRollDialogStore.mjs';

  const props = defineProps<{
    context: RollDialogContext<WeaponAttackRollDialogData, WeaponAttackRollDialogResult>;
  }>();

  const store = useMeleeAttackRollDialogStore(props.context);

  provide(RollDialogStoreSymbol, store);
</script>
