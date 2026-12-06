import { useItemTypeNames } from '@items/physical/logic/useItemTypeNames.mjs';
import type { MaybeRefOrGetter } from 'vue';

import { AmmoTypeCache } from '../logic/AmmoTypeCache.mjs';

export function useAmmoTypeNames (selectedNames: MaybeRefOrGetter<Iterable<string>> = []) {
  return useItemTypeNames(AmmoTypeCache, 'useAmmoTypeNames#refresh', selectedNames);
}
