import { useItemTypeNames } from '@items/physical/logic/useItemTypeNames.mjs';

import { AmmoTypeCache } from '../logic/AmmoTypeCache.mjs';

export function useAmmoTypeNames () {
  return useItemTypeNames(AmmoTypeCache, 'useAmmoTypeNames#refresh');
}
