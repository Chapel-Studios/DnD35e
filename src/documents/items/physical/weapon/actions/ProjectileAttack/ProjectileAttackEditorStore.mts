import { computed, type ComputedRef } from 'vue';

import type { RangedAttackEditorStoreActions, RangedAttackEditorStoreGetters, RangedAttackEditorStoreParams } from '../RangedAttack/RangedAttackEditorStore.mjs';
import { useRangedAttackEditorStore } from '../RangedAttack/RangedAttackEditorStore.mjs';
import type { ProjectileAttack } from './ProjectileAttackDataModel.mjs';
import type { ProjectileAttackSourceData } from './ProjectileAttackSourceData.mjs';

interface ProjectileAttackEditorStoreParams extends RangedAttackEditorStoreParams<ProjectileAttack> {}

const useProjectileAttackEditorStore = (params: ProjectileAttackEditorStoreParams): ProjectileAttackEditorStore => {
  const baseStore = useRangedAttackEditorStore<ProjectileAttack>(params);

  const getters: ProjectileAttackEditorStoreGetters = {
    ...baseStore.getters,
    strRating: computed(() => params.action.value.strRating),
    isAmmoRequired: computed(() => params.action.value.isAmmoRequired),
    allowedAmmoBaseTypes: computed(() => params.action.value.allowedAmmoBaseTypes),
    allowedAmmoBaseTypesSource: computed(() => {
      const sourceAction = params.sourceAction.value as Pick<ProjectileAttackSourceData, 'allowedAmmoBaseTypes'> | undefined;
      return sourceAction ? new Set(sourceAction.allowedAmmoBaseTypes) : undefined;
    }),
  };

  return {
    ...baseStore,
    getters,
  };
};

interface ProjectileAttackEditorStoreGetters extends RangedAttackEditorStoreGetters {
  strRating: ComputedRef<number>;
  isAmmoRequired: ComputedRef<boolean>;
  allowedAmmoBaseTypes: ComputedRef<Set<string>>;
  allowedAmmoBaseTypesSource: ComputedRef<Set<string> | undefined>;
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
