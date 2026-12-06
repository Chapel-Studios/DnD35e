import { characterActorType } from '@actors/actorTypes.mjs';
import type { Creature } from '@actors/creature/Creature.mjs';
import { areTokensEngagedInMelee } from '@documents/token/logic/reach.mjs';
import { areOpposed, getActorMeleeReaches } from '@documents/token/logic/threatHighlights.mjs';
import type { TokenSrd35e } from '@documents/token/TokenSrd35e.mjs';
import type { ActionParticipant } from '@items/baseItem/actions/logic/actionParticipant.mjs';
import { participantToken } from '@items/baseItem/actions/logic/actionParticipant.mjs';
import type { WeaponAttackModifierToggle } from '@source/rollDialogs/WeaponAttackRollDialog/types.mjs';

import type { Weapon } from '../../Weapon.mjs';
import { createWeaponCombatModifiers } from '../WeaponAttack/combatModifiers.mjs';

const localize = (key: string) => game.i18n.localize(`srd35e.COMBAT.CombatModifiers.${key}`);

function isTargetEngagedInMelee(attacker: ActionParticipant, targetToken: TokenSrd35e | undefined): boolean {
  const attackerToken = participantToken(attacker);
  const targetActor = targetToken?.actor;
  if (
    !attackerToken
    || !targetToken
    || !areOpposed(attackerToken.document.disposition, targetToken.document.disposition)
    || targetActor?.type !== characterActorType
  ) return false;

  const targetReaches = getActorMeleeReaches(targetActor as Creature);
  return canvas.tokens.placeables.some(friendToken => {
    const friendActor = friendToken.actor;
    if (
      !friendToken.isVisible
      || friendActor?.type !== characterActorType
      || friendToken.document.disposition !== attackerToken.document.disposition
      || !areOpposed(friendToken.document.disposition, targetToken.document.disposition)
    ) return false;

    return areTokensEngagedInMelee(
      friendToken,
      getActorMeleeReaches(friendActor as Creature),
      targetToken,
      targetReaches
    );
  });
}

// dialog's generic situational-modifier sum).
const createRangedCombatModifiers = (
  attacker: ActionParticipant,
  targetToken: TokenSrd35e | undefined,
  weaponNonLethalDefault: boolean,
  nonLethalNoPenalty: boolean = false,
  weapon?: Weapon
): WeaponAttackModifierToggle[] => {
  const baseModifiers = createWeaponCombatModifiers(attacker, targetToken, weaponNonLethalDefault, nonLethalNoPenalty, weapon);
  return [
    ...baseModifiers,
    {
      id: 'firingIntoMelee',
      group: 'combatStatus',
      label: localize('FiringIntoMelee.Label'),
      tooltip: localize('FiringIntoMelee.Tooltip'),
      checked: isTargetEngagedInMelee(attacker, targetToken),
      wasAutoDetected: true,
      createRollModifiers: (checked) => ({
        attackModifiers: checked
          ? [{
            id: 'firingIntoMelee',
            label: localize('FiringIntoMelee.Label'),
            value: -4,
            bonusTypeLabel: localize('FiringIntoMelee.BonusType'),
          }]
          : [],
        damageModifiers: [],
      }),
    },
  ];
};

export { createRangedCombatModifiers };
