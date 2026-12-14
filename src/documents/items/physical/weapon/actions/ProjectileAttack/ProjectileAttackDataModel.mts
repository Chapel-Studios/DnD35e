import { DEX } from '@constants/abilities.mjs';
import type { WieldedHand } from '@constants/equipmentSlots.mjs';
import { reportProvocationError, requestRangedProvocation } from '@documents/combat/aoo/detection.mjs';
import { requiredNumberField } from '@fields/fieldBuilders.mjs';
import type { FamiliarSchema } from '@helpers/formulae/types.mjs';
import { RANGED_ACTION_TYPE } from '@items/baseItem/actions/constants.mjs';
import type { ActionParticipant } from '@items/baseItem/actions/logic/actionParticipant.mjs';
import { participantActor } from '@items/baseItem/actions/logic/actionParticipant.mjs';
import { requestProjectileAmmo, requestProjectileHit } from '@items/physical/ammo/logic/ammoExpenditure.mjs';
import { COMBAT_KEYS } from '@settings/combat/constants.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';
import { getSystemSetting } from '@settings/shared/systemSettings.mjs';
import type { AttackCardFlags } from '@source/dice/chatCards/attackRollCard/attackRollCard.mjs';
import type { RollModifier } from '@source/dice/types.mjs';
import { RangedAttackRollDialogConfig } from '@source/rollDialogs/RangedAttackRollDialog/RangedAttackRollDialogConfig.mjs';
import type { RangedAttackRollDialogData } from '@source/rollDialogs/RangedAttackRollDialog/types.mjs';
import type { AttackRollDialogResult, WeaponAttackRollDialogData } from '@source/rollDialogs/WeaponAttackRollDialog/types.mjs';

import type { Weapon } from '../../Weapon.mjs';
import { RANGED_WEAPON_PROPERTIES, RANGED_WEAPON_PROPERTY } from '../RangedAttack/constants.mjs';
import { RangedWeaponAttack } from '../RangedAttack/RangedAttackDataModel.mjs';
import type { UseWeaponAttackContext, WeaponAttackActionResult } from '../WeaponAttack/types.mjs';
import type { FormulaContext } from '../WeaponAttack/WeaponAttackDataModel.mjs';
import type { ProjectileAttackData, ProjectileAttackSourceData } from './ProjectileAttackSourceData.mjs';

const {
  fields: {
    StringField,
    BooleanField,
    SetField,
  },
} = foundry.data;

class ProjectileAttack extends RangedWeaponAttack {
  declare readonly _source: ProjectileAttackSourceData;
  declare properties: ProjectileAttackData['properties'];

  maxRange = 10;

  protected override _requiresAmmo(): boolean {
    return this.isAmmoRequired;
  }

  protected override async _postExecute(context: UseWeaponAttackContext, result: WeaponAttackActionResult): Promise<void> {
    await super._postExecute(context, result);
    if (result.cancelled) return;
    if (!result.attackMessage) {
      if (this.isAmmoRequired && !getSystemSetting(COMBAT_KEYS.DISABLE_AMMO_TRACKING)) {
        throw new Error('Cannot settle ammunition without an attack card.');
      }
      return;
    }
    const flags = result.attackMessage.getFlag(SYSTEM_ID, 'attackCard') as AttackCardFlags | undefined;
    if (flags?.ammoSpend?.status === 'pending') {
      try {
        await requestProjectileAmmo(result.attackMessage);
      } catch (error) {
        console.error('srd35e | Could not settle projectile ammunition', error);
        ui.notifications.error(game.i18n.localize('srd35e.COMBAT.AmmoSettlementPending'));
        throw error;
      }
    }
    if (game.combat?.started && flags?.attackerTokenUuid && this.getCombatant(context)) {
      try {
        await requestRangedProvocation(result.attackMessage.id, flags.attackAttemptId);
      } catch (error) {
        reportProvocationError(error);
        throw error;
      }
    }
  }

  override async _continue(stepId: string, message: ChatMessage, targetId: string): Promise<WeaponAttackActionResult> {
    const result = await super._continue(stepId, message, targetId);
    const flags = message.getFlag(SYSTEM_ID, 'attackCard') as AttackCardFlags | undefined;
    if (!result.cancelled && result.hit && flags?.ammoSpend?.recovery) {
      try {
        await requestProjectileHit(message);
      } catch (error) {
        console.error('srd35e | Could not withdraw hit ammunition from recovery', error);
        ui.notifications.error('srd35e.COMBAT.AMMO_RECOVERY.Failed', { localize: true });
      }
    }
    return result;
  }

  static override defineSchema(): Record<string, any> {
    const schema = super.defineSchema();
    schema.type = new StringField({
      required: true,
      blank: false,
      choices: [RANGED_ACTION_TYPE.PROJECTILE],
      initial: RANGED_ACTION_TYPE.PROJECTILE,
      validate: (value: unknown) => value === RANGED_ACTION_TYPE.PROJECTILE,
    });
    schema.canBeUsedAsAoO = new BooleanField({ required: true, initial: false });
    schema.isAmmoRequired = new BooleanField({ required: true, nullable: false, initial: false });
    schema.strRating = requiredNumberField(0, 0);
    schema.allowedAmmoBaseTypes = new SetField(new StringField({ required: true, blank: false }));
    schema.properties = new SetField(new StringField({ choices: [...RANGED_WEAPON_PROPERTIES] }));
    return schema;
  }

  public static override PrepareActionContext(
    attacker: ActionParticipant,
    item: Weapon,
    targets: ActionParticipant[],
    isFree?: boolean
  ): UseWeaponAttackContext | null {
    const context = super.PrepareActionContext(attacker, item, targets, isFree);

    if (!context) return null;
    
    context.attackAbility = DEX;

    return context;
  }

  protected override _buildAttackModifiersForHand(
    context: UseWeaponAttackContext,
    hand: WieldedHand,
    additional: RollModifier[] = []
  ): RollModifier[] {
    const actor = participantActor(context.actor);
    const modifiers = super._buildAttackModifiersForHand(context, hand, additional);
    
    if (
      this._usesDamageAbility()
      && this.strRating > 0
      && actor.system.abilities.str.mod < this.strRating
    ) {
      modifiers.push({
        id: 'strRating',
        label: game.i18n.localize('srd35e.WEAPON.ACTIONS.strRatingPenalty'),
        value: -2,
      });
    }

    return modifiers;
  }

  protected override _usesDamageAbility(): boolean {
    return this.properties?.has(RANGED_WEAPON_PROPERTY.RANGED_USES_STR_DAMAGE);
  }

  protected override _getDamageAbilityWieldMultiplier(_hand: WieldedHand): number {
    return 1;
  }

  protected override _getDamageAbilityCap(): number | null {
    return this.strRating > 0
      ? this.strRating
      : null;
  }

  protected override async _getRollDialogResult(
    dialogData: WeaponAttackRollDialogData,
    formulaContext: FormulaContext,
    formulaContexts: FamiliarSchema
  ): Promise<AttackRollDialogResult | null> {
    const rangedDialogData: RangedAttackRollDialogData = {
      ...dialogData,
    };
    if (this.isAmmoRequired && !getSystemSetting(COMBAT_KEYS.DISABLE_AMMO_TRACKING)) {
      rangedDialogData.ammoOptions = dialogData.actor.system.attacks.ammoOptions
        .filter(ao => this.allowedAmmoBaseTypes.has(ao.ammoType));
    }
    return await RangedAttackRollDialogConfig.roll(rangedDialogData, formulaContext, formulaContexts);
  }
}

interface ProjectileAttack extends RangedWeaponAttack, ProjectileAttackData {}

export {
  ProjectileAttack,
};
