import { getRangeIncrementForDistance } from '@documents/token/logic/rangeIncrement.mjs';
import type { ComputedRef, WritableComputedRef } from 'vue';
import { computed } from 'vue';

import type { RollDialogContext } from '../RollDialog/types.mjs';
import type { WeaponAttackRollDialogStore } from '../WeaponAttackRollDialog/WeaponAttackRollDialogStore.mjs';
import { useWeaponAttackRollDialogStore } from '../WeaponAttackRollDialog/WeaponAttackRollDialogStore.mjs';
import type { AmmoOption, RangedAttackRollDialogData, RangedAttackRollDialogResult } from './types.mjs';

/**
 * Store for ranged-only ammo selection and live range-distance modifiers, composed with
 * the shared weapon attack roll dialog store.
 */
function useRangedAttackRollDialogStore(
  context: RollDialogContext<RangedAttackRollDialogData, RangedAttackRollDialogResult>
): RangedAttackRollDialogStore {
  const getRangeModifiers = () => {
    const { targetDistance, rangeIncrement } = context.data;
    if (targetDistance === undefined || rangeIncrement === undefined) return [];

    const increments = getRangeIncrementForDistance(targetDistance, rangeIncrement);
    return increments > 0
      ? [{
        id: 'rangePenalty',
        label: game.i18n.localize('srd35e.WEAPON.ACTIONS.rangePenalty'),
        value: increments * -2,
      }]
      : [];
  };
  const baseStore = useWeaponAttackRollDialogStore(context, getRangeModifiers);

  const ammoOptions = computed(() => context.data.ammoOptions ?? []);
  const ammo = computed({
    get: () => context.data.ammo ?? null,
    set: (value: string | null) => { context.data.ammo = value; },
  });
  const targetDistance = computed({
    get: () => context.data.targetDistance ?? null,
    set: (value: number | null) => {
      if (value !== null && Number.isFinite(value)) context.data.targetDistance = Math.max(0, value);
    },
  });
  const warnings = computed(() => {
    const { targetDistance, rangeIncrement, maxRange } = context.data;
    const existing = context.data.warnings ?? [];
    if (targetDistance === undefined || rangeIncrement === undefined || maxRange === undefined) return existing;
    const outOfRange = game.i18n.localize('srd35e.WEAPON.ACTIONS.outOfRange');
    const updated = existing.filter(warning => warning !== outOfRange);
    if (getRangeIncrementForDistance(targetDistance, rangeIncrement) >= maxRange) updated.push(outOfRange);
    return updated;
  });

  const rollAction = (): void => {
    const selectedAmmo = context.data.ammoOptions?.find(option => option.itemUuid === context.data.ammo);
    context.resolve({
      ...baseStore.actions.getResult(),
      ammo: context.data.ammo ?? null,
      selectedAmmo: selectedAmmo
        ? { itemUuid: selectedAmmo.itemUuid, name: selectedAmmo.name }
        : null,
      warnings: [...warnings.value],
      ...(context.data.targetDistance !== undefined ? { targetDistance: context.data.targetDistance } : {}),
    });
  };

  return {
    ...baseStore,
    app: { ...baseStore.app, warnings },
    ranged: { ammoOptions, ammo, targetDistance, requiresAmmo: context.data.ammoOptions !== undefined },
    actions: { ...baseStore.actions, roll: rollAction },
  };
}

type RangedAttackRollDialogRangedStore = {
  ammoOptions: ComputedRef<AmmoOption[]>;
  ammo: WritableComputedRef<string | null>;
  targetDistance: WritableComputedRef<number | null>;
  requiresAmmo: boolean;
};

interface RangedAttackRollDialogStore extends WeaponAttackRollDialogStore {
  ranged: RangedAttackRollDialogRangedStore;
}

export type { RangedAttackRollDialogRangedStore, RangedAttackRollDialogStore };
export { useRangedAttackRollDialogStore };
