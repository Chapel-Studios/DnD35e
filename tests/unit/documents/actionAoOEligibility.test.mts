import type { IAction } from '@items/baseItem/actions/types.mjs';
import { MeleeWeaponAttack } from '@items/physical/weapon/actions/MeleeAttack/MeleeAttackDataModel.mjs';
import { ProjectileAttack } from '@items/physical/weapon/actions/ProjectileAttack/ProjectileAttackDataModel.mjs';
import type { Weapon } from '@items/physical/weapon/Weapon.mjs';
import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  vi.stubGlobal('foundry', {
    ...foundry,
    data: {
      ...foundry.data,
      fields: { ...foundry.data.fields, DocumentIdField: foundry.data.fields.StringField },
    },
  });
});

const item = { id: 'weapon', uuid: 'Item.weapon' } as unknown as Weapon;

class FixtureMeleeAttack extends MeleeWeaponAttack {
  override get item(): Weapon {
    return item;
  }

  override get hasCriticalPreparationIssue(): boolean {
    return false;
  }
}

describe('AoO action eligibility', () => {
  it('defaults melee weapon attacks to eligible and projects the flag to actor actions', () => {
    const defaultValue = MeleeWeaponAttack.defineSchema().canBeUsedAsAoO.options.initial;
    const action = new FixtureMeleeAttack({});
    action._id = 'melee';
    action.type = 'melee_weapon_attack';
    action.canBeUsedAsAoO = true;
    const change = action.createActionChange();

    expect(defaultValue).toBe(true);
    expect((change?.value as IAction).canBeUsedAsAoO).toBe(true);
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
