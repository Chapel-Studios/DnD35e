import { MeleeWeaponAttack } from '@items/physical/weapon/actions/MeleeAttack/MeleeAttackDataModel.mjs';
import { ProjectileAttack } from '@items/physical/weapon/actions/ProjectileAttack/ProjectileAttackDataModel.mjs';
import type { Weapon } from '@items/physical/weapon/Weapon.mjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  vi.stubGlobal('foundry', {
    ...foundry,
    data: {
      ...foundry.data,
      fields: { ...foundry.data.fields, DocumentIdField: foundry.data.fields.StringField },
    },
  });
});

const item = {
  id: 'weapon', uuid: 'Actor.hero.Item.weapon', name: 'Sword', img: 'sword.webp',
  actor: { uuid: 'Actor.hero', system: { size: 'medium' } },
  system: { isCarried: true, isEquipped: true, equippedSlotIds: ['mainHand'] },
};

class FixtureMeleeAttack extends MeleeWeaponAttack {
  override get item(): Weapon {
    return item as unknown as Weapon;
  }

  override get hasCriticalPreparationIssue(): boolean {
    return false;
  }
}

beforeEach(() => {
  item.system.isCarried = true;
  item.system.isEquipped = true;
});

function makeAction() {
  const action = new FixtureMeleeAttack({});
  action._id = 'melee';
  action.type = 'melee_weapon_attack';
  action.canBeUsedAsAoO = true;
  action.isTopLevel = true;
  action.requiresEquipped = true;
  action.reachLength = 2;
  action.properties = new Set();
  Object.defineProperty(action, 'name', { value: { resolvedValue: 'Sword attack' } });
  return action;
}

describe('AoO action eligibility', () => {
  it('defaults melee weapon attacks to eligible and projects the flag to actor actions', () => {
    const defaultValue = MeleeWeaponAttack.defineSchema().canBeUsedAsAoO.options.initial;
    const action = makeAction();
    const change = action.createActionChange();

    expect(defaultValue).toBe(true);
    expect(change?.value).toMatchObject({
      id: 'melee', itemId: 'weapon', itemUuid: item.uuid, name: 'Sword attack',
      img: 'sword.webp', isTopLevel: true, wieldedHand: 'mainHand', canBeUsedAsAoO: true,
      meleeReach: { baseReach: 1, reachLength: 2, hasReach: false, threatensAdjacent: false },
    });
  });

  it('omits unavailable weapons from the actor index and restores eligible carried actions', () => {
    const action = makeAction();
    item.system.isEquipped = false;
    expect(action.createActionChange()).toBeNull();
    action.requiresEquipped = false;
    expect(action.createActionChange()).not.toBeNull();
    item.system.isCarried = false;
    expect(action.createActionChange()).toBeNull();
    item.system.isCarried = true;
    item.system.isEquipped = true;
    action.requiresEquipped = true;
    expect(action.createActionChange()).not.toBeNull();
  });

  it('defaults projectile attacks to ineligible', () => {
    expect(ProjectileAttack.defineSchema().canBeUsedAsAoO.options.initial).toBe(false);
  });

  it('allows an action to override its AoO eligibility', () => {
    const action = new MeleeWeaponAttack({});
    action.canBeUsedAsAoO = false;
    expect(action.canBeUsedAsAoO).toBe(false);
  });
});
