vi.mock('@items/physical/physicalItem/PhysicalItem.mjs', () => ({
  PhysicalItem: class {
    getContributedActorChanges() {
      return [{ key: 'system.inventoryValue', value: 5 }];
    }
  },
}));

import { EFFECT_CHANGE_PHASE } from '@effects/baseActiveEffect/data/constants.mjs';
import { containerItemType } from '@items/itemTypes.mjs';
import { Ammo } from '@items/physical/ammo/Ammo.mjs';
import type { ContainerTypeOption } from '@items/physical/container/data/constants.mjs';
import { CONTAINER_TYPE } from '@items/physical/container/data/constants.mjs';
import { describe, expect, it, vi } from 'vitest';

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

  it('contributes ammo carried inside a usable quiver', () => {
    const { ammo, items } = makeAmmo();
    ammo.system.containerUuid = quiver.uuid;
    items.push(quiver);
    expect(ammo.getContributedActorChanges(EFFECT_CHANGE_PHASE.POST)).toHaveLength(2);
  });

  it.each([
    { isCarried: false },
    { isBroken: true },
    { quantity: 0 },
  ])('does not contribute ineligible ammo: %o', state => {
    const { ammo } = makeAmmo();
    Object.assign(ammo.system, state);
    expect(ammo.getContributedActorChanges(EFFECT_CHANGE_PHASE.POST)).toEqual([inheritedChange]);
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
