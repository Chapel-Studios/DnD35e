/**
 * weaponActionSync — auto-create/auto-delete sync for a weapon's system-managed
 * top-level `MeleeWeaponAttack`/`RangedWeaponAttack` entry (poc.10 §10.3), sibling of
 * `masterworkAe.mts`'s `syncMasterworkAeState()`. Reacts to `weaponSubtype` changes —
 * wired from `Weapon._onUpdate()`, not `prepareDerivedData()`, since this performs a
 * genuine array mutation. Thrown attacks are not registered until their dedicated
 * implementation is available.
 *
 * Every entry carries `isSystemCreated: boolean` (`true` on auto-created entries). The
 * moment a user edits any field on one, it flips to `false` and becomes permanent —
 * never auto-deleted again, mirroring how a custom Masterwork AE survives `isMasterwork`
 * toggling off. This module only ever creates a fresh entry or deletes one still
 * `isSystemCreated === true`; it never touches a user-edited (detached) entry.
 *
 * @module
 */
import type { Size } from '@constants/sizes.mjs';
import { SIZE_REACH } from '@constants/sizes.mjs';
import { ACTION_TYPE, type WeaponActionType } from '@items/baseItem/actions/constants.mjs';
import type { WeaponAction } from '@items/baseItem/actions/types.mjs';

import { WEAPON_SUBTYPE } from '../data/constants.mjs';
import type { Weapon } from '../Weapon.mjs';

/** Melee vs. Ranged is driven by `weaponSubtype` (§10.3). */
function isRangedSubtype (weaponSubtype: string): boolean {
  return weaponSubtype === WEAPON_SUBTYPE.RANGED_WEAPON || weaponSubtype === WEAPON_SUBTYPE.TWO_HANDED_RANGED_WEAPON;
}

/**
 * Recomputes the weapon's `system.actions` array to match its current `weaponSubtype`
 * (melee vs. ranged, straight either/or swap). No-ops (no `update()` call at all) when
 * nothing needs to change, to avoid recursively re-triggering `Weapon._onUpdate()`.
 */
async function syncWeaponActions (weapon: Weapon): Promise<void> {
  const isRanged = isRangedSubtype(weapon.system.weaponSubtype);
  const desiredTypes: WeaponActionType[] = isRanged
    ? [ACTION_TYPE.PROJECTILE]
    : [ACTION_TYPE.MELEE];
  const inapplicableTypes: WeaponActionType[] = isRanged
    ? [ACTION_TYPE.MELEE]
    : [ACTION_TYPE.PROJECTILE];

  let actions = [...weapon.system.actions];
  let changed = false;

  for (const type of desiredTypes) {
    if (actions.some((action) => action.type === type && action.isTopLevel)) continue;
    const newAction: Record<string, unknown> = {
      _id: foundry.utils.randomID(),
      type,
      name: { formula: game.i18n.localize('srd35e.WEAPON.ACTIONS.DefaultName'), resolvedValue: null, expectedType: 'string' },
      isSystemCreated: true,
      isTopLevel: true,
    };
    if (type === ACTION_TYPE.MELEE) {
      const baseReach = SIZE_REACH[weapon.actor?.system.size as Size] ?? 1;
      newAction.reachLength = baseReach * 2;
    }
    actions.push(newAction as unknown as WeaponAction);
    changed = true;
  }

  const inapplicableIndex = actions.findIndex((action) => inapplicableTypes.includes(action.type) && action.isTopLevel);
  if (inapplicableIndex !== -1 && actions[inapplicableIndex].isSystemCreated) {
    actions = actions.filter((_, index) => index !== inapplicableIndex);
    changed = true;
  }

  if (!changed) return;
  await weapon.update({ 'system.actions': actions });
}

export { syncWeaponActions };
