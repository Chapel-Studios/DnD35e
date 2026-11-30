import { computed, type ComputedRef } from 'vue';

import type { RangedAttackEditorStoreActions, RangedAttackEditorStoreGetters, RangedAttackEditorStoreParams } from '../RangedAttack/RangedAttackEditorStore.mjs';
import { useRangedAttackEditorStore } from '../RangedAttack/RangedAttackEditorStore.mjs';
import type { ProjectileAttack } from './ProjectileAttackDataModel.mjs';

interface ProjectileAttackEditorStoreParams extends RangedAttackEditorStoreParams<ProjectileAttack> {}

const useProjectileAttackEditorStore = (params: ProjectileAttackEditorStoreParams): ProjectileAttackEditorStore => {
  const baseStore = useRangedAttackEditorStore<ProjectileAttack>(params);

  const getters: ProjectileAttackEditorStoreGetters = {
    ...baseStore.getters,
    isAmmoRequired: computed(() => params.action.value.isAmmoRequired),
  };

  return {
    ...baseStore,
    getters,
  };
};

interface ProjectileAttackEditorStoreGetters extends RangedAttackEditorStoreGetters {
  isAmmoRequired: ComputedRef<boolean>;
}

interface ProjectileAttackEditorStoreActions extends RangedAttackEditorStoreActions {}


interface ProjectileAttackEditorStore {
  getters: ProjectileAttackEditorStoreGetters;
  actions: ProjectileAttackEditorStoreActions;
}

export type {
  ProjectileAttackEditorStore,
  ProjectileAttackEditorStoreActions,
  ProjectileAttackEditorStoreGetters,
  ProjectileAttackEditorStoreParams,
};

export {
  useProjectileAttackEditorStore,
};
