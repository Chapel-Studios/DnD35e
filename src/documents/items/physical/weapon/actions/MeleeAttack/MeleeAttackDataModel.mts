import { DEX } from '@constants/abilities.mjs';
import type { WieldedHand } from '@constants/equipmentSlots.mjs';
import { BOTH_HANDS_EQUIP_SLOT } from '@constants/equipmentSlots.mjs';
import { getOpportunityReachResult } from '@documents/combat/aoo/positions.mjs';
import { getMeleeReach, getMeleeReachResult, type MeleeReachResult } from '@documents/token/logic/meleeThreat.mjs';
import { isWithinReach } from '@documents/token/logic/reach.mjs';
import type { TokenSrd35e } from '@documents/token/TokenSrd35e.mjs';
import { useSrd35eField } from '@fields/fieldBuilders.mjs';
import type { FamiliarSchema } from '@helpers/formulae/types.mjs';
import { ACTION_TYPE, WEAPON_ACTION_TYPES } from '@items/baseItem/actions/constants.mjs';
import { type ActionParticipant,participantActor, participantName, participantToken } from '@items/baseItem/actions/logic/actionParticipant.mjs';
import type { ActionResult } from '@items/baseItem/actions/types.mjs';
import { MeleeAttackRollDialogConfig } from '@source/rollDialogs/MeleeAttackRollDialog/MeleeAttackRollDialogConfig.mjs';
import type { AttackRollDialogResult, WeaponAttackRollDialogData } from '@source/rollDialogs/WeaponAttackRollDialog/types.mjs';

import { WEAPON_SUBTYPE } from '../../data/constants.mjs';
import type { IMeleeWeaponAction, WeaponAttackActionResult } from '../WeaponAttack/types.mjs';
import type { UseWeaponAttackContext } from '../WeaponAttack/types.mjs';
import { type FormulaContext,WeaponAttackDataModel } from '../WeaponAttack/WeaponAttackDataModel.mjs';
import { createMeleeCombatModifiers } from './combatModifiers.mjs';
import { MELEE_WEAPON_PROPERTIES, MELEE_WEAPON_PROPERTY } from './constants.mjs';
import type { MeleeAttackData, MeleeAttackSourceData } from './MeleeAttackSourceData.mjs';

const {
  fields: {
    BooleanField,
    NumberField,
    StringField,
    SetField,
  },
} = foundry.data;

class MeleeWeaponAttack extends WeaponAttackDataModel {
  declare readonly _source: MeleeAttackSourceData;
  declare properties: MeleeAttackData['properties'];

  protected override get actionIndexData(): IMeleeWeaponAction | null {
    const entry = super.actionIndexData;
    const actor = this.item?.actor;
    return entry && actor
      ? { ...entry, type: ACTION_TYPE.MELEE, meleeReach: getMeleeReach(actor.system.size, this) }
      : null;
  }

  static override defineSchema(): Record<string, any> {
    const schema = super.defineSchema();
    schema.type = new StringField({
      required: true,
      blank: false,
      choices: [...WEAPON_ACTION_TYPES],
      initial: ACTION_TYPE.MELEE,
      validate: (value: unknown) => value === ACTION_TYPE.MELEE,
    });
    schema.canBeUsedAsAoO = new BooleanField({ required: true, initial: true });
    // Same contexts as the base `name` field - only the default text differs.
    schema.name.initial = () => ({
      formula: '#self.name $l(srd35e.WEAPON.ACTIONS.Type.melee_weapon_attack)',
      resolvedValue: null,
      expectedType: 'string',
    });
    // Total effective reach in squares while the `reach` property is active - only
    // meaningful in combination with it (see `_validateMeleeReach()`). Static `initial`
    // fallback of 1 (Medium's un-doubled reach) is only ever used if a caller creates
    // this DataModel directly without going through `weaponActionSync.mts`, which seeds
    // the real default (double the wielding actor's size-based reach) at creation time
    // - stays editable afterward for homebrew weapons with more than double reach.
    schema.reachLength = useSrd35eField(new NumberField({
      required: true,
      initial: 1,
      min: 0,
    }), { measurementUnit: 'distance' });
    // Weapon Properties (§10.4) — finesse/reach/threatensAdjacent/nonLethal/nonLethalNoPenalty.
    schema.properties = new SetField(new StringField({ choices: [...MELEE_WEAPON_PROPERTIES] }));
    
    return schema;
  }

  protected override _canExecute(context: UseWeaponAttackContext): WeaponAttackActionResult {
    const superResult = super._canExecute(context);
    if (superResult.cancelled) return superResult;

    const reachResult = this._validateMeleeReach(context);
    superResult.warnings.push(...reachResult.warnings);
    if (reachResult.cancelled) {
      superResult.cancelled = true;
      superResult.reason = reachResult.reason;
    }

    return superResult;
  }

  protected override async _executeCheck(context: UseWeaponAttackContext, warnings: readonly string[] = []): Promise<WeaponAttackActionResult> {
    const actor = participantActor(context.actor);

    // This has to happen here instead of in PrepareActionContext because we need instance data
    // All light weapons are finesse weapons as well
    // TODO(alpha.3): auto-check and disable the finesse property UI for light weapons.
    if (
      actor.system.attacks.finesseTypes?.includes(this.item?.system.weaponBaseType ?? '')
      && (
        this.properties?.has(MELEE_WEAPON_PROPERTY.FINESSE)
        || this.item?.system.weaponSubtype === WEAPON_SUBTYPE.LIGHT_WEAPON
      )
    ) {
      context.attackAbility = DEX;
    }

    const superResult = await super._executeCheck(context, warnings);
    if (superResult.cancelled) return superResult;

    return superResult;
  }

  protected override _getDamageAbilityWieldMultiplier(hand: WieldedHand): number {
    return hand === BOTH_HANDS_EQUIP_SLOT
      ? 1.5
      : super._getDamageAbilityWieldMultiplier(hand);
  }

  protected override _getCombatModifiers(
    actor: ActionParticipant,
    targetToken: TokenSrd35e | undefined,
    weaponNonLethalDefault: boolean,
    nonLethalNoPenalty: boolean
  ) {
    return createMeleeCombatModifiers(actor, targetToken, weaponNonLethalDefault, nonLethalNoPenalty, this.item);
  }

  // protected override async _resolveAttackRollDialog(
  //   context: UseWeaponAttackContext,
  //   formulaContext: FormulaContext,
  //   targetToken: TokenSrd35e | undefined,
  //   attackRoll: WeaponRollBreakdownData,
  //   damageRoll: WeaponDamageRollBreakdownData,
  //   resolvedName: string | null,
  //   weaponNonLethalDefault: boolean,
  //   nonLethalNoPenalty: boolean
  // ): Promise<WeaponAttackRollDialogResult | null> {
  //   const combatModifierToggles = createMeleeCombatModifiers(context.actor, targetToken, weaponNonLethalDefault, nonLethalNoPenalty, this.item);
    
  //   // const rollAttackToHit = game.i18n.localize('srd35e.ROLL.RollAttackToHit');
  //   const title = resolvedName
  //     ?? game.i18n.format('srd35e.ROLL.RollAttackTitle', { weapon: this.item?.name });

  //   const dialogData: WeaponAttackRollDialogData = {
  //     title,
  //     rollMode: game.settings.get('core', 'messageMode') as RollMode,
  //     actor: participantActor(context.actor),
  //     target: context.target?.map(participantActor) || null,
  //     targetToken: targetToken ?? null,
  //     wieldedHand: context.wieldedHand,
  //     handBab: context.handBab,
  //     attackRoll,
  //     damageRoll,
  //     combatModifierToggles,
  //   };

  //   const formulaContexts = FormulaData.buildFamiliarSchema(formulaContext, [], buildAttackerSelfAlias());
  //   if (formulaContexts.target) {
  //     formulaContexts.target = { ...formulaContexts.target, display: game.i18n.localize('srd35e.ROLL.Defender') };
  //   }
  //   return await MeleeAttackRollDialogConfig.roll(dialogData, formulaContext, formulaContexts);
  // }

  protected override async _getRollDialogResult(
    dialogData: WeaponAttackRollDialogData,
    formulaContext: FormulaContext,
    formulaContexts: FamiliarSchema
  ): Promise<AttackRollDialogResult | null> {
    return await MeleeAttackRollDialogConfig.roll(dialogData, formulaContext, formulaContexts);
  }
  
  /**
   * Melee reach validation (§10.5/§10.10) — only applies to actions with no `range`
   * block (ranged/thrown actions use range increments instead, handled by Story D/F).
   * Self-contained: no dependency on the Attack Roll Dialog. Only reports/blocks on
   * reach when both sides resolve to an actual placed token — a token-less participant
   * (§10.7 fallback) has no position to check, so that target is silently assumed to be
   * in reach rather than blocked or warned about.
   */
  private _validateMeleeReach(context: UseWeaponAttackContext): ActionResult {
    const result: ActionResult = { cancelled: false, warnings: [], reason: 'success' };

    const attackerToken = participantToken(context.actor);
    const attackerActor = participantActor(context.actor);
    const reach = getMeleeReach(attackerActor.system.size, this);
    // `reachLength` is authored as the weapon's total effective reach (defaults to
    // double the wielder's size at creation - see weaponActionSync.mts - but stays
    // editable for homebrew reach weapons longer than the standard double).
    const effectiveReach = reach.hasReach ? reach.reachLength : reach.baseReach;

    for (const targetParticipant of context.target ?? []) {
      const targetToken = participantToken(targetParticipant);
      if (!attackerToken || !targetToken) continue;

      let reachResult: MeleeReachResult;
      if (context.aoo) {
        reachResult = getOpportunityReachResult(attackerToken.document, context.aoo.opportunity, reach);
      } else if (canvas.grid.isSquare) {
        reachResult = getMeleeReachResult(
          canvas.grid.getOffsetRange(attackerToken.bounds),
          canvas.grid.getOffsetRange(targetToken.bounds),
          reach
        );
      } else if (!isWithinReach(attackerToken, targetToken, effectiveReach)) {
        reachResult = 'outOfReach';
      } else if (reach.hasReach && !reach.threatensAdjacent && isWithinReach(attackerToken, targetToken, reach.baseReach)) {
        reachResult = 'reachDeadZone';
      } else {
        reachResult = 'inReach';
      }
      if (reachResult === 'outOfReach') {
        ui.notifications.warn(game.i18n.format('srd35e.COMBAT.TargetOutOfReach', { target: participantName(targetParticipant) }));
        result.cancelled = true;
        result.reason = 'outOfReach';
        return result;
      }
      if (reachResult === 'reachDeadZone') {
        ui.notifications.warn(game.i18n.format('srd35e.COMBAT.TargetTooCloseForReach', { target: participantName(targetParticipant) }));
        result.cancelled = true;
        result.reason = 'reachDeadZone';
        return result;
      }
    }

    return result;
  }
}
interface MeleeWeaponAttack extends WeaponAttackDataModel,
  MeleeAttackData {}

export {
  MeleeWeaponAttack,
};