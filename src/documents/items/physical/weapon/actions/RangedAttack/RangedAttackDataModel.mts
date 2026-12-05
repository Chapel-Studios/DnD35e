import { PRONE_CONDITION_ID } from '@constants/conditions.mjs';
import { getActionEconomy } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatantSrd35e } from '@documents/combat/combatant/CombatantSrd35e.mjs';
import type { CombatSrd35e } from '@documents/combat/CombatSrd35e.mjs';
import { getRangeIncrement, getTokenDistance } from '@documents/token/logic/rangeIncrement.mjs';
import type { TokenSrd35e } from '@documents/token/TokenSrd35e.mjs';
import { requiredNumberField, useSrd35eField } from '@fields/fieldBuilders.mjs';
import type { RangedActionType } from '@items/baseItem/actions/constants.mjs';
import {
  ACTION_TYPE,
  RANGED_ACTION_TYPE,
  RANGED_ACTION_TYPES,
} from '@items/baseItem/actions/constants.mjs';
import type { ActionParticipant } from '@items/baseItem/actions/logic/actionParticipant.mjs';
import { participantActor, participantToken } from '@items/baseItem/actions/logic/actionParticipant.mjs';
import { useSettingsStore } from '@settings/index.mjs';
import type { WeaponAttackRollDialogData } from '@source/rollDialogs/WeaponAttackRollDialog/types.mjs';

import type { UseWeaponAttackContext, WeaponAttackActionResult } from '../WeaponAttack/types.mjs';
import { WeaponAttackDataModel } from '../WeaponAttack/WeaponAttackDataModel.mjs';
import { createRangedCombatModifiers } from './combatModifiers.mjs';
import { RANGED_WEAPON_PROPERTIES, RANGED_WEAPON_PROPERTY } from './constants.mjs';
import type { RangedAttackData, RangedAttackSourceData } from './RangedAttackSourceData.mjs';

const {
  fields: {
    StringField,
    SetField,
  },
} = foundry.data;

abstract class RangedWeaponAttack extends WeaponAttackDataModel {
  declare readonly _source: RangedAttackSourceData;
  declare properties: RangedAttackData['properties'];
  declare abstract maxRange: number;

  /** Story F will enable roll-formula diagnostics for ranged actions; H proves melee first. */
  protected override get preparationRollFormulaFields(): readonly string[] {
    return [];
  }

  static override defineSchema(): Record<string, any> {
    const schema = super.defineSchema();
    schema.type = new StringField({
      required: true,
      blank: false,
      choices: [...RANGED_ACTION_TYPES],
      initial: RANGED_ACTION_TYPE.PROJECTILE,
      validate: (value: unknown) => 
        typeof value === 'string' && RANGED_ACTION_TYPES.includes(value as RangedActionType),
    });
    schema.rangeIncrement = useSrd35eField(requiredNumberField(2, 0), {
      measurementUnit: 'distance',
    });
    schema.properties = new SetField(new StringField({ choices: [...RANGED_WEAPON_PROPERTIES] }));
    return schema;
  }

  protected override _canExecute(context: UseWeaponAttackContext): WeaponAttackActionResult {
    const result = super._canExecute(context);
    if (result.cancelled) return result;

    // SRD: a charge's mandatory attack must be melee — block ranged/thrown before the dialog opens.
    const combat = game.combat;
    const actorToken = participantToken(context.actor);
    const actor = participantActor(context.actor);
    const combatant = actorToken
      ? combat?.getCombatantsByToken(actorToken.id)[0] as CombatantSrd35e<CombatSrd35e> | undefined
      : undefined;

    if (
      actor.statuses.has(PRONE_CONDITION_ID)
      && !this.properties.has(RANGED_WEAPON_PROPERTY.RANGED_CAN_USE_PRONE)
    ) {
      ui.notifications.warn(game.i18n.localize('srd35e.WEAPON.ACTIONS.cannotUseProne'));
      result.cancelled = true;
    }
    
    if (
      combat?.started
      && combatant
      && !context.isFree
      && this.type !== ACTION_TYPE.MELEE
      && context.bonusRoundId !== null
      && getActionEconomy(combatant, context.bonusRoundId).used.chargedThisTurn
    ) {
      ui.notifications.warn(game.i18n.localize('srd35e.COMBAT.ChargeMeleeOnly'));
      result.cancelled = true;
      result.reason = 'chargeMeleeOnly';
    }

    if (result.cancelled) return result;

    const rangeIncrement = this._getRangeIncrement(context);
    if (rangeIncrement === null) {
      const warning = game.i18n.localize('srd35e.WEAPON.ACTIONS.rangeNotCalculated');
      ui.notifications.warn(warning);
      result.warnings.push(warning);
    } else if (rangeIncrement >= this.maxRange) {
      const warning = game.i18n.localize('srd35e.WEAPON.ACTIONS.outOfRange');
      ui.notifications.warn(warning);
      result.warnings.push(warning);
    }

    return result;
  }

  protected override _getAttackRollDialogData(context: UseWeaponAttackContext): Partial<WeaponAttackRollDialogData> {
    const attackerToken = participantToken(context.actor);
    const targetToken = context.target?.[0]
      ? participantToken(context.target[0])
      : undefined;
    const targetDistance = attackerToken && targetToken
      ? getTokenDistance(attackerToken, targetToken)
      : null;
    const { measurement: { convertToLocalizedDistance } } = useSettingsStore();

    return {
      rangeIncrement: this.rangeIncrement,
      targetDistance: targetDistance ?? convertToLocalizedDistance(2),
    };
  }

  private _getRangeIncrement(context: UseWeaponAttackContext): number | null {
    if (!context.target?.[0]) return null;
    
    const actorToken = participantToken(context.actor);
    const targetToken = participantToken(context.target?.[0]);
    if (!actorToken || !targetToken) return null;
    
    return getRangeIncrement(actorToken, targetToken, this.rangeIncrement);
  }
  
  protected override _getCombatModifiers(
    actor: ActionParticipant,
    targetToken: TokenSrd35e | undefined,
    weaponNonLethalDefault: boolean,
    nonLethalNoPenalty: boolean
  ) {
    return createRangedCombatModifiers(actor, targetToken, weaponNonLethalDefault, nonLethalNoPenalty, this.item);
  }
}

interface RangedWeaponAttack extends WeaponAttackDataModel,
  RangedAttackData {}

export { RangedWeaponAttack };
