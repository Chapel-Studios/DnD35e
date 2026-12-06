import type { ComputedRef } from 'vue';
import { computed } from 'vue';

import type { WeaponAttackEditorStoreActions, WeaponAttackEditorStoreGetters, WeaponAttackEditorStoreParams } from '../WeaponAttack/WeaponAttackEditorStore.mjs';
import { useWeaponAttackEditorStore } from '../WeaponAttack/WeaponAttackEditorStore.mjs';
import type { RangedWeaponProperty } from './constants.mjs';
import type { RangedWeaponAttack } from './RangedAttackDataModel.mjs';

interface RangedAttackEditorStoreParams<T extends RangedWeaponAttack> extends WeaponAttackEditorStoreParams<T> {}

const useRangedAttackEditorStore = <T extends RangedWeaponAttack> (params: RangedAttackEditorStoreParams<T>): RangedAttackEditorStore => {
  const baseStore = useWeaponAttackEditorStore<T>(params);
  
  const getters: RangedAttackEditorStoreGetters = {
    ...baseStore.getters,
    properties: computed(() => params.action.value.properties),
    rangeIncrement: computed(() => params.action.value.rangeIncrement),
  };
  
  return {
    ...baseStore,
    getters,
  };
};

interface RangedAttackEditorStoreGetters extends
  Omit<WeaponAttackEditorStoreGetters, 'properties'>
{
  properties: ComputedRef<Set<RangedWeaponProperty>>;
  rangeIncrement: ComputedRef<number>;
}

interface RangedAttackEditorStoreActions extends WeaponAttackEditorStoreActions {}

interface RangedAttackEditorStore {
  getters: RangedAttackEditorStoreGetters;
  actions: RangedAttackEditorStoreActions;
}

export type {
  RangedAttackEditorStore,
  RangedAttackEditorStoreActions,
  RangedAttackEditorStoreGetters,
  RangedAttackEditorStoreParams,
};

export {
  useRangedAttackEditorStore,
};
