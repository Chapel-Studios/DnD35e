vi.mock('@items/physical/physicalItem/PhysicalItem.mjs', () => ({
  PhysicalItem: class {
    getContributedActorChanges() {
      return [{ key: 'system.inventoryValue', value: 5 }];
    }
    _onCreate() {}
    async _onUpdate() {}
    _onDelete() {}
  },
}));

import { EFFECT_CHANGE_PHASE } from '@effects/baseActiveEffect/data/constants.mjs';
import { containerItemType } from '@items/itemTypes.mjs';
import { Ammo } from '@items/physical/ammo/Ammo.mjs';
import { AmmoTypeCache } from '@items/physical/ammo/logic/AmmoTypeCache.mjs';
import type { ContainerTypeOption } from '@items/physical/container/data/constants.mjs';
import { CONTAINER_TYPE } from '@items/physical/container/data/constants.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

const quiver = {
  uuid: 'Actor.hero.Item.quiver',
  type: containerItemType,
  system: {
    containerType: CONTAINER_TYPE.QUIVER as ContainerTypeOption,
    isCarried: true,
    isBroken: false,
    quantity: 1,
  },
};

function makeAmmo() {
  const items: Array<typeof quiver> = [];
  const ammo: Ammo = Object.assign(Object.create(Ammo.prototype) as Ammo, {
    uuid: 'Actor.hero.Item.arrows',
    name: 'Arrows',
    _source: { name: 'Arrow' },
    _preparationWarnings: [],
    actor: { items, _preparationWarnings: [] },
    system: {
      ammoType: 'arrow',
      quantity: 20,
      isBroken: false,
      isCarried: true,
      containerUuid: null,
    },
  });
  return { ammo, items };
}

describe('ammo actor contributions', () => {
  const inheritedChange = { key: 'system.inventoryValue', value: 5 };

  it('contributes loose carried ammo in the post phase and preserves inherited changes', () => {
    const { ammo } = makeAmmo();
    expect(ammo.getContributedActorChanges(EFFECT_CHANGE_PHASE.POST)).toEqual([
      inheritedChange,
      expect.objectContaining({
        key: 'system.attacks.ammoOptions',
        type: 'add',
        phase: EFFECT_CHANGE_PHASE.POST,
        value: { itemUuid: ammo.uuid, name: 'Arrows', ammoType: 'arrow', quantity: 20 },
      }),
    ]);
    expect(ammo.getContributedActorChanges(EFFECT_CHANGE_PHASE.INITIAL)).toEqual([inheritedChange]);
  });

  class TestAmmo extends Ammo {
    createForTest(data: { name?: string; system?: { isBaseAmmoType?: boolean } }) {
      this._onCreate(data as DeepPartial<this['_source']>, {}, 'gm');
    }

    updateForTest(data: { name?: string; system?: { isBaseAmmoType?: boolean } }) {
      return this._onUpdate(data as DeepPartial<this['_source']>, {}, 'gm');
    }

    deleteForTest() {
      this._onDelete({}, 'gm');
    }
  }

  describe('ammo base-name lifecycle', () => {
    afterEach(() => vi.restoreAllMocks());

    it('invalidates for compendium base creation, rename, flag changes and deletion', async () => {
      const invalidate = vi.spyOn(AmmoTypeCache, 'invalidate');
      const ammo = Object.assign(Object.create(TestAmmo.prototype) as TestAmmo, {
        pack: 'srd35e.weapons',
        system: { isBaseAmmoType: true },
      });
      ammo.createForTest({ system: { isBaseAmmoType: true } });
      await ammo.updateForTest({ name: 'Renamed Arrow' });
      await ammo.updateForTest({ system: { isBaseAmmoType: false } });
      ammo.deleteForTest();
      expect(invalidate).toHaveBeenCalledTimes(4);
    });

    it('does not invalidate for a world item or an unrelated update', async () => {
      const invalidate = vi.spyOn(AmmoTypeCache, 'invalidate');
      const worldAmmo = Object.assign(Object.create(TestAmmo.prototype) as TestAmmo, {
        pack: null,
        system: { isBaseAmmoType: true },
      });
      await worldAmmo.updateForTest({ name: 'Arrow' });
      const variant = Object.assign(Object.create(TestAmmo.prototype) as TestAmmo, {
        pack: 'srd35e.weapons',
        system: { isBaseAmmoType: false },
      });
      await variant.updateForTest({ name: 'Silver Arrow' });
      variant.deleteForTest();
      expect(invalidate).not.toHaveBeenCalled();
    });
  });

  it('contributes ammo carried inside a usable quiver', () => {
    const { ammo, items } = makeAmmo();
    ammo.system.containerUuid = quiver.uuid;
    items.push(quiver);
    expect(ammo.getContributedActorChanges(EFFECT_CHANGE_PHASE.POST)).toHaveLength(2);
  });

  it('uses the base item source name instead of its displayed name for base ammo', () => {
    const { ammo } = makeAmmo();
    ammo.system.isBaseAmmoType = true;
    expect(ammo.getContributedActorChanges(EFFECT_CHANGE_PHASE.POST)).toContainEqual(
      expect.objectContaining({ value: expect.objectContaining({ ammoType: 'Arrow' }) })
    );
  });

  it.each([
    { isCarried: false },
    { isBroken: true },
  ])('does not contribute ineligible ammo: %o', state => {
    const { ammo } = makeAmmo();
    Object.assign(ammo.system, state);
    expect(ammo.getContributedActorChanges(EFFECT_CHANGE_PHASE.POST)).toEqual([inheritedChange]);
  });

  it('contributes depleted loose ammo so it remains visible in the picker', () => {
    const { ammo } = makeAmmo();
    ammo.system.quantity = 0;
    expect(ammo.getContributedActorChanges(EFFECT_CHANGE_PHASE.POST)).toContainEqual(
      expect.objectContaining({ key: 'system.attacks.ammoOptions', value: expect.objectContaining({ quantity: 0 }) })
    );
  });

  it.each([
    { containerType: CONTAINER_TYPE.BAG },
    { isCarried: false },
    { isBroken: true },
    { quantity: 0 },
  ])('does not contribute ammo in an ineligible container: %o', state => {
    const { ammo, items } = makeAmmo();
    ammo.system.containerUuid = quiver.uuid;
    items.push({ ...quiver, system: { ...quiver.system, ...state } });
    expect(ammo.getContributedActorChanges(EFFECT_CHANGE_PHASE.POST)).toEqual([inheritedChange]);
  });

  it('does not treat an unresolved container as loose ammo', () => {
    const { ammo } = makeAmmo();
    ammo.system.containerUuid = quiver.uuid;
    expect(ammo.getContributedActorChanges(EFFECT_CHANGE_PHASE.POST)).toEqual([inheritedChange]);
    expect(ammo._preparationWarnings).toMatchObject([{ field: 'system.containerUuid', severity: 'warning' }]);
  });

  it('resolves a quiver on an actor in a compendium without a global UUID lookup', () => {
    const { ammo, items } = makeAmmo();
    ammo.system.containerUuid = 'Compendium.world.actors.Actor.hero.Item.quiver';
    items.push({ ...quiver, uuid: ammo.system.containerUuid });
    expect(ammo.getContributedActorChanges(EFFECT_CHANGE_PHASE.POST)).toHaveLength(2);
  });
});
