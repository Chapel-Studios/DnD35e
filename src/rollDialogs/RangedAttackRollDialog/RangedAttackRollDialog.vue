<template>
  <WeaponAttackRollDialog>
    <div v-if="targetDistance !== null" class="form-group subgrid half">
      <label for="target-distance">{{ format('srd35e.COMBAT.TargetDistance', { unit: distanceUnit }) }}</label>
      <input id="target-distance" v-model.number="targetDistance" type="number" min="0" step="any">
    </div>
    <div v-if="requiresAmmo" class="form-group subgrid half">
      <label for="ammo-select">{{ localize('srd35e.COMBAT.Ammo') }}</label>
      <select id="ammo-select" v-model="ammo">
        <option :value="null">{{ localize('srd35e.COMBAT.AmmoNoneSelected') }}</option>
        <option v-for="opt in ammoOptions" :key="opt.itemUuid" :value="opt.itemUuid">
          {{ format('srd35e.COMBAT.AmmoOption', { name: opt.name, quantity: opt.quantity }) }}
        </option>
      </select>
    </div>
  </WeaponAttackRollDialog>
</template>

<script setup lang="ts">
  import { useSettingsStore } from '@settings/index.mjs';
  import { provide } from 'vue';

  import { RollDialogStoreSymbol } from '../RollDialog/RollDialogStore.mjs';
  import type { RollDialogContext } from '../RollDialog/types.mjs';
  import WeaponAttackRollDialog from '../WeaponAttackRollDialog/WeaponAttackRollDialog.vue';
  import { useRangedAttackRollDialogStore } from './RangedAttackRollDialogStore.mjs';
  import type { RangedAttackRollDialogData, RangedAttackRollDialogResult } from './types.mjs';

  const props = defineProps<{
    context: RollDialogContext<RangedAttackRollDialogData, RangedAttackRollDialogResult>;
  }>();

  const store = useRangedAttackRollDialogStore(props.context);
  const { ammoOptions, ammo, targetDistance, requiresAmmo } = store.ranged;
  const { measurement: { distanceDisplayShortLabel: distanceUnit } } = useSettingsStore();
  provide(RollDialogStoreSymbol, store);

  function localize(key: string): string {
    return game.i18n.localize(key);
  }

  function format(key: string, data: Record<string, string | number>): string {
    return game.i18n.format(key, data);
  }
</script>

<style scoped lang="scss">
  .form-group {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;

    label {
      font-weight: 500;
      font-size: 0.9rem;
    }
  }

  .half.subgrid {
    display: grid;
    grid-column: auto;
    grid-auto-flow: column;
    grid-template-columns: minmax(min-content, 50%);
    padding: 0 1rem;
  }
</style>
