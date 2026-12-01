
// "Attack Type" and "Combat Status" toggle groups — see phase-10-basic-combat.md §10.7's
// table for exactly which are auto-detected vs. manual-only, and why `proficient`/
// `nonLethal` carry `value: 0` (read directly by id below instead of folded into the

import { DEFENSIVE_FIGHTING_CONDITION_ID, SQUEEZING_CONDITION_ID } from '@constants/conditions.mjs';
import { getActiveBonusBudgetId } from '@documents/combat/bonusRoundStore.mjs';
import { getTwoWeaponFightingChoice } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatantDnd35e } from '@documents/combat/combatant/CombatantDnd35e.mjs';
import type { TokenDnd35e } from '@documents/token/TokenDnd35e.mjs';
import type { ActionParticipant } from '@items/baseItem/actions/logic/actionParticipant.mjs';
import { participantActor, participantToken } from '@items/baseItem/actions/logic/actionParticipant.mjs';
import type { WeaponAttackModifierToggle } from '@source/rollDialogs/WeaponAttackRollDialog/types.mjs';

import { getTwoWeaponFightingPenalty, isWieldingTwoWeapons } from '../../logic/twoWeaponFighting.mjs';
import type { Weapon } from '../../Weapon.mjs';

const localize = (key: string) => game.i18n.localize(`dnd35e.COMBAT.CombatModifiers.${key}`);

const createWeaponCombatModifiers = (
  attacker: ActionParticipant,
  _targetToken: TokenDnd35e | undefined,
  weaponNonLethalDefault: boolean,
  nonLethalNoPenalty: boolean = false,
  weapon?: Weapon
): WeaponAttackModifierToggle[] => {
  const actor = participantActor(attacker);
  const actorToken = participantToken(attacker) ?? undefined;
  const actorCombatant = actorToken
    ? game.combat?.getCombatantsByToken(actorToken.id)[0] as CombatantDnd35e | undefined
    : undefined;
  const budgetId = actorCombatant && game.combat
    ? getActiveBonusBudgetId(game.combat, actorCombatant.id)
    : undefined;

  return [
    {
      id: 'defensiveFighting',
      group: 'attackType',
      label: localize('DefensiveFighting.Label'),
      tooltip: localize('DefensiveFighting.Tooltip'),
      checked: actor.statuses.has(DEFENSIVE_FIGHTING_CONDITION_ID),
      wasAutoDetected: true,
      createRollModifiers: (checked) => ({
        attackModifiers: checked ? [{
          id: 'defensiveFighting',
          value: -4,
          label: localize('DefensiveFighting.Label'),
          bonusTypeLabel: localize('DefensiveFighting.BonusType'),
        }] : [],
        damageModifiers: [],
      }),
    },
    {
      id: 'twoWeaponFighting',
      group: 'attackType',
      label: game.i18n.localize('dnd35e.COMBAT.TwoWeaponFighting'),
      tooltip: localize('TwoWeaponFighting.Tooltip'),
      checked: (actorCombatant && budgetId !== null && getTwoWeaponFightingChoice(actorCombatant, budgetId)) ?? isWieldingTwoWeapons(actor),
      wasAutoDetected: true,
      createRollModifiers: (checked, hand) => ({
        attackModifiers: checked && weapon
          ? [{ id: 'twoWeaponFighting', label: game.i18n.localize('dnd35e.COMBAT.TwoWeaponFighting'), value: getTwoWeaponFightingPenalty(weapon, hand, actor) }]
          : [],
        damageModifiers: [],
      }),
    },
    {
      id: 'squeezing',
      group: 'combatStatus',
      label: localize('Squeezing.Label'),
      tooltip: localize('Squeezing.Tooltip'),
      checked: actor.statuses.has(SQUEEZING_CONDITION_ID),
      wasAutoDetected: true,
      createRollModifiers: (checked) => ({
        attackModifiers: checked
          ? [{
            id: 'squeezing',
            value: -4,
            label: localize('Squeezing.Label'),
            bonusTypeLabel: localize('Squeezing.BonusType'),
          }] : [],
        damageModifiers: [],
      }),
    },
    {
      id: 'proficient',
      group: 'combatStatus',
      label: localize('Proficient.Label'),
      tooltip: localize('Proficient.Tooltip'),
      checked: actor.system.attacks.proficiencies.includes(weapon?.system.weaponBaseType ?? ''),
      wasAutoDetected: false,
      createRollModifiers: (checked) => ({
        attackModifiers: !checked
          ? [{
            id: 'proficient',
            value: -4,
            label: localize('NotProficient.Label'),
            bonusTypeLabel: localize('Proficient.BonusType'),
          }] : [],
        damageModifiers: [],
      }),
    },
    {
      id: 'nonLethal',
      group: 'attackType',
      label: localize('NonLethal.Label'),
      tooltip: localize('NonLethal.Tooltip'),
      checked: weaponNonLethalDefault,
      wasAutoDetected: true,
      createRollModifiers: (checked) => ({
        attackModifiers: (checked !== weaponNonLethalDefault) && !nonLethalNoPenalty
          ? [{
            id: 'nonLethal',
            value: -4,
            label: localize(checked ? 'NonLethal.Label' : 'Lethal.Label'),
            bonusTypeLabel: localize('NonLethal.BonusType'),
          }] : [],
        damageModifiers: [],
      }),
    },
  ];
};

export {
  createWeaponCombatModifiers,
};
