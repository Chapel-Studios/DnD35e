import type { UseDocumentStoreOptions } from '@documents/document/sheet/DocumentSheetStore.mjs';
import { type PhysicalDocumentStore, physicalItemEffectsTab, type PhysicalItemGetters,usePhysicalItemStore } from '@items/physical/physicalItem/sheet/index.mjs';
import type { VueApplicationContext } from '@vueApps/index.mjs';
import { computed, type ComputedRef } from 'vue';

import type { Ammo } from '../Ammo.mjs';
import { ammoDetailsTab } from './tabs/index.mjs';

const useAmmoStore = (
  context: VueApplicationContext<Ammo>,
  options: UseDocumentStoreOptions = {}
) => {
  const physicalStore = usePhysicalItemStore(context, {
    ...options,
    defaultTabs: [ammoDetailsTab, physicalItemEffectsTab],
    defaultActiveTab: 'details',
  });

  const document = physicalStore._storeUtils.document;
  const { getViewAwareFieldValue, name } = physicalStore.documentGetters;
  const isBaseAmmoType = computed(() => getViewAwareFieldValue<boolean>('system.isBaseAmmoType'));
  const ammoType = computed(() => isBaseAmmoType.value
    ? name.value
    : getViewAwareFieldValue<string>('system.ammoType') ?? '');

  const documentGetters = {
    ...physicalStore.documentGetters,
    isBaseAmmoType,
    ammoType,
    recoveryChance: computed(() => getViewAwareFieldValue<number>('system.recoveryChance')),
  };

  const store: AmmoStore = {
    ...physicalStore,
    documentGetters,
  };

  if (options.registerGlobally ?? true) {
    game.srd35e.stores[document.value.documentName][context.document.uuid] = store;
  }

  return store;
};

interface AmmoGetters extends PhysicalItemGetters {
  isBaseAmmoType: ComputedRef<boolean>;
  ammoType: ComputedRef<string>;
  recoveryChance: ComputedRef<number>;
}

type AmmoStore = PhysicalDocumentStore<Ammo> & {
  documentGetters: AmmoGetters;
}

export type { AmmoStore };
export { useAmmoStore };
