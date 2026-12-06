import type { MeleeAttackEditorStore } from '@items/physical/weapon/actions/MeleeAttack/MeleeAttackEditorStore.mjs';
import { useMeleeAttackEditorStore } from '@items/physical/weapon/actions/MeleeAttack/MeleeAttackEditorStore.mjs';
import type { ProjectileAttackEditorStore } from '@items/physical/weapon/actions/ProjectileAttack/ProjectileAttackEditorStore.mjs';
import { useProjectileAttackEditorStore } from '@items/physical/weapon/actions/ProjectileAttack/ProjectileAttackEditorStore.mjs';

import type { ActionDataModel } from './ActionDataModel.mjs';
import type { ActionEditorStoreParams } from './ActionEditorStore.mjs';
import { ACTION_TYPE, type ActionType } from './constants.mjs';

type StoreFactory<ActionEditorStore> =
  (params: ActionEditorStoreParams<any>) => ActionEditorStore;

type StoreTypeLookup = {
  [ACTION_TYPE.MELEE]: StoreFactory<MeleeAttackEditorStore>;
  [ACTION_TYPE.PROJECTILE]: StoreFactory<ProjectileAttackEditorStore>;
  // [ACTION_TYPE.SPELL_CAST]: StoreFactory<ActionEditorStore>;
};

const StoreTypeLookup: StoreTypeLookup = {
  [ACTION_TYPE.MELEE]: useMeleeAttackEditorStore,
  [ACTION_TYPE.PROJECTILE]: useProjectileAttackEditorStore,
  // [ACTION_TYPE.SPELL_CAST]: useActionEditorStore<ActionDataModel>,
};

const createActionStore = <T extends ActionDataModel>(
  actionType: ActionType,
  params: ActionEditorStoreParams<T>
) => {
  const useStore = StoreTypeLookup[actionType];
  return useStore(params);
};

export type {
  StoreFactory,
  StoreTypeLookup,
};

export {
  createActionStore,
};
