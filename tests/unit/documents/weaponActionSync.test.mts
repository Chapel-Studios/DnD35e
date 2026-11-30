import { ACTION_TYPE } from '@items/baseItem/actions/constants.mjs';
import type { WeaponAction } from '@items/baseItem/actions/types.mjs';
import { WEAPON_SUBTYPE } from '@items/physical/weapon/data/constants.mjs';
import { syncWeaponActions } from '@items/physical/weapon/logic/weaponActionSync.mjs';
import type { Weapon } from '@items/physical/weapon/Weapon.mjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

function makeWeapon(weaponSubtype: string, actions: WeaponAction[] = []) {
  const update = vi.fn<Weapon['update']>();
  const weapon: Partial<Weapon> = {
    system: { weaponSubtype, actions } as Weapon['system'],
    update,
  };
  return { weapon: weapon as Weapon, update };
}

describe('syncWeaponActions', () => {
  beforeEach(() => {
    vi.stubGlobal('foundry', {
      ...foundry,
      utils: { ...foundry.utils, randomID: () => 'new-action' },
    });
  });

  it.each([
    [WEAPON_SUBTYPE.LIGHT_WEAPON, ACTION_TYPE.MELEE],
    [WEAPON_SUBTYPE.RANGED_WEAPON, ACTION_TYPE.PROJECTILE],
    [WEAPON_SUBTYPE.TWO_HANDED_RANGED_WEAPON, ACTION_TYPE.PROJECTILE],
  ])('creates a scalar action type for %s', async (subtype, type) => {
    const { weapon, update } = makeWeapon(subtype);
    await syncWeaponActions(weapon);
    expect(update).toHaveBeenCalledWith({
      'system.actions': [expect.objectContaining({ type, isTopLevel: true, isSystemCreated: true })],
    });
  });

  it('does not replace an existing top-level projectile attack', async () => {
    const action = { type: ACTION_TYPE.PROJECTILE, isTopLevel: true } as WeaponAction;
    const { weapon, update } = makeWeapon(WEAPON_SUBTYPE.RANGED_WEAPON, [action]);
    await syncWeaponActions(weapon);
    expect(update).not.toHaveBeenCalled();
  });

  it.each([true, false])('preserves custom actions when switching subtype (system-created: %s)', async (isSystemCreated) => {
    const action = { type: ACTION_TYPE.MELEE, isTopLevel: true, isSystemCreated } as WeaponAction;
    const { weapon, update } = makeWeapon(WEAPON_SUBTYPE.RANGED_WEAPON, [action]);
    await syncWeaponActions(weapon);
    const updatedActions = update.mock.calls[0][0]['system.actions'] as WeaponAction[];
    expect(updatedActions).toHaveLength(isSystemCreated ? 1 : 2);
    expect(updatedActions).toContainEqual(expect.objectContaining({ type: ACTION_TYPE.PROJECTILE }));
    expect(updatedActions.includes(action)).toBe(!isSystemCreated);
  });
});
