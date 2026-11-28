import { useItemTypeNames } from '@items/physical/logic/useItemTypeNames.mjs';

import { BaseWeaponNameCache } from '../logic/BaseWeaponNameCache.mjs';

export function useBaseWeaponNames () {
  return useItemTypeNames(BaseWeaponNameCache, 'useBaseWeaponNames#refresh');
}
