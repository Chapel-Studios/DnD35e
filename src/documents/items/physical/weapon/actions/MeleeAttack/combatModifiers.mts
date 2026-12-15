import { CHARGED_CONDITION_ID, PRONE_CONDITION_ID } from '@constants/conditions.mjs';
import { getActiveBonusBudgetId } from '@documents/combat/bonusRoundStore.mjs';
import { getActionEconomy } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatantSrd35e } from '@documents/combat/combatant/CombatantSrd35e.mjs';
import { isTokenFlanking } from '@documents/token/logic/flankingDetection.mjs';
import { isOnHigherGround } from '@documents/token/logic/highGround.mjs';
import type { TokenSrd35e } from '@documents/token/TokenSrd35e.mjs';
import type { ActionParticipant } from '@items/baseItem/actions/logic/actionParticipant.mjs';
import { participantActor, participantToken } from '@items/baseItem/actions/logic/actionParticipant.mjs';
import type { WeaponAttackModifierToggle } from '@source/rollDialogs/WeaponAttackRollDialog/types.mjs';

import type { Weapon } from '../../Weapon.mjs';
import { createWeaponCombatModifiers } from '../WeaponAttack/combatModifiers.mjs';

const localize = (key: string) => game.i18n.localize(`srd35e.COMBAT.CombatModifiers.${key}`);

const createMeleeCombatModifiers = (
  attacker: ActionParticipant,
  targetToken: TokenSrd35e | undefined,
  weaponNonLethalDefault: boolean,
  nonLethalNoPenalty: boolean = false,
  weapon?: Weapon
): WeaponAttackModifierToggle[] => {
  const actor = participantActor(attacker);
  const actorToken = participantToken(attacker) ?? undefined;
  const actorCombatant = actorToken
    ? game.combat?.getCombatantsByToken(actorToken.id)[0] as CombatantSrd35e | undefined
    : undefined;
  const budgetId = actorCombatant && game.combat
    ? getActiveBonusBudgetId(game.combat, actorCombatant.id)
    : undefined;
  const baseModifiers = createWeaponCombatModifiers(attacker, targetToken, weaponNonLethalDefault, nonLethalNoPenalty, weapon);

  const meleeModifiers: WeaponAttackModifierToggle[] = [
    {
      id: 'flanking',
      group: 'combatStatus',
      label: localize('Flanking.Label'),
      tooltip: localize('Flanking.Tooltip'),
      // Live detection only — an already-opted-in ally must be in position and threatening
      // the target. Delayed AoOs can't reconstruct ally positions and are reset to manual
      // by WeaponAttackDataModel's `context.aoo` override regardless of what's computed here.
      checked: !!actorToken && !!targetToken && isTokenFlanking(actorToken, targetToken),
      wasAutoDetected: true,
      createRollModifiers: (checked) => ({
        attackModifiers: checked
          ? [{
            id: 'flanking',
            value: 2,
            label: localize('Flanking.Label'),
            bonusTypeLabel: localize('Flanking.BonusType'),
          }]
          : [],
        damageModifiers: [],
      }),
    },
    {
      id: 'prone',
      group: 'combatStatus',
      label: localize('Prone.Label'),
      tooltip: localize('Prone.Tooltip'),
      checked: actor.statuses.has(PRONE_CONDITION_ID),
      wasAutoDetected: true,
      createRollModifiers: (checked) => ({
        attackModifiers: checked
          ? [{
            id: 'prone',
            value: -4,
            label: localize('Prone.Label'),
            bonusTypeLabel: localize('Prone.BonusType'),
          }] : [],
        damageModifiers: [] }),
    },
    {
      id: 'highGround',
      group: 'combatStatus',
      label: localize('HighGround.Label'),
      tooltip: localize('HighGround.Tooltip'),
      checked: !!actorToken 
        && !!targetToken
        && isOnHigherGround(actorToken, targetToken),
      wasAutoDetected: true,
      createRollModifiers: (checked) => ({
        attackModifiers: checked ? [{
          id: 'highGround',
          value: 1,
          label: localize('HighGround.Label'),
          bonusTypeLabel: localize('HighGround.BonusType'),
        }] : [],
        damageModifiers: [],
      }),
    },
    {
      id: 'charge',
      group: 'attackType',
      label: localize('Charge.Label'),
      tooltip: localize('Charge.Tooltip'),
      // Either signal means "this combatant charged": the action-economy flag (set by the
      // charge movement itself, this turn) or the CHARGED_CONDITION_ID status (set once this
      // very toggle was confirmed on a prior attack this turn, or applied manually via the
      // Token HUD as the escape hatch) — same OR-both pattern as prone/squeezing/defensiveFighting.
      checked: (!!actorCombatant && budgetId !== null && getActionEconomy(actorCombatant, budgetId).used.chargedThisTurn)
        || (budgetId === undefined && actor.statuses.has(CHARGED_CONDITION_ID)),
      wasAutoDetected: true,
      createRollModifiers: (checked) => ({
        attackModifiers: checked
          ? [{
            id: 'charge',
            value: 2,
            label: localize('Charge.Label'),
            bonusTypeLabel: localize('Charge.BonusType'),
          }] : [],
        damageModifiers: [],
      }),
    },
  ];

  return [
    ...baseModifiers,
    ...meleeModifiers,
  ];
};

export {
  createMeleeCombatModifiers,
};
