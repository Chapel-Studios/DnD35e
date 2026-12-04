import type { TokenSrd35e } from '@documents/token/TokenSrd35e.mjs';
import type { ActionParticipant } from '@items/baseItem/actions/logic/actionParticipant.mjs';
import type { WeaponAttackModifierToggle } from '@source/rollDialogs/WeaponAttackRollDialog/types.mjs';

import type { Weapon } from '../../Weapon.mjs';
import { createWeaponCombatModifiers } from '../WeaponAttack/combatModifiers.mjs';

// dialog's generic situational-modifier sum).
const createRangedCombatModifiers = (
  attacker: ActionParticipant,
  targetToken: TokenSrd35e | undefined,
  weaponNonLethalDefault: boolean,
  nonLethalNoPenalty: boolean = false,
  weapon?: Weapon
): WeaponAttackModifierToggle[] => {
  const baseModifiers = createWeaponCombatModifiers(attacker, targetToken, weaponNonLethalDefault, nonLethalNoPenalty, weapon);
  return baseModifiers;
};

export { createRangedCombatModifiers };
