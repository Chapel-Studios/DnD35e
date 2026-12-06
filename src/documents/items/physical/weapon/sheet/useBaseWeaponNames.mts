import { useItemTypeNames } from '@items/physical/logic/useItemTypeNames.mjs';
import type { MaybeRefOrGetter } from 'vue';

import { BaseWeaponNameCache } from '../logic/BaseWeaponNameCache.mjs';

export function useBaseWeaponNames (selectedNames: MaybeRefOrGetter<Iterable<string>> = []) {
  return useItemTypeNames(BaseWeaponNameCache, 'useBaseWeaponNames#refresh', selectedNames);
}
