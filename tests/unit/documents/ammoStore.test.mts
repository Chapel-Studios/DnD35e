const mocks = vi.hoisted(() => ({ physicalStore: vi.fn() }));

vi.mock('@items/physical/physicalItem/sheet/index.mjs', () => ({
  usePhysicalItemStore: mocks.physicalStore,
  physicalItemEffectsTab: {},
}));
vi.mock('@items/physical/ammo/sheet/tabs/index.mjs', () => ({ ammoDetailsTab: {} }));

import type { Ammo } from '@items/physical/ammo/Ammo.mjs';
import { useAmmoStore } from '@items/physical/ammo/sheet/AmmoStore.mjs';
import type { VueApplicationConfiguration, VueApplicationContext } from '@vueApps/VueAppTypes.mjs';
import { describe, expect, it, vi } from 'vitest';
import { computed, ref } from 'vue';

describe('ammo sheet type', () => {
  it('uses the view-aware name for a base and the view-aware type for a variant', () => {
    const isBase = ref(true);
    const name = ref('Visible Arrow');
    const selectedType = ref('Bolt');
    const recoveryChance = ref(50);
    const document = Object.assign(Object.create(null) as Ammo, {
      uuid: 'Item.arrows',
      system: { recoveryChance: 50 },
    });
    mocks.physicalStore.mockReturnValue({
      _storeUtils: { document: ref(document) },
      documentGetters: {
        name: computed(() => name.value),
        getViewAwareFieldValue: (path: string) => {
          if (path === 'system.isBaseAmmoType') return isBase.value;
          if (path === 'system.recoveryChance') return recoveryChance.value;
          return selectedType.value;
        },
      },
    });
    const context: VueApplicationContext<Ammo> = {
      document,
      appConfigOptions: Object.assign(Object.create(null) as VueApplicationConfiguration<Ammo>, { document }),
      close: async () => {},
    };
    const { documentGetters } = useAmmoStore(context, { registerGlobally: false });

    expect(documentGetters.ammoType.value).toBe('Visible Arrow');
    name.value = 'Masked Arrow';
    expect(documentGetters.ammoType.value).toBe('Masked Arrow');
    isBase.value = false;
    expect(documentGetters.ammoType.value).toBe('Bolt');
    selectedType.value = 'Masked Type';
    expect(documentGetters.ammoType.value).toBe('Masked Type');
    expect(documentGetters.recoveryChance.value).toBe(50);
    recoveryChance.value = 25;
    expect(documentGetters.recoveryChance.value).toBe(25);
  });
});
