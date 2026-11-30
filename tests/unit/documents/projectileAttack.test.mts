import { Character } from '@actors/character/Character.mjs';
import { PRONE_CONDITION_ID } from '@constants/conditions.mjs';
import { getRangeIncrement } from '@documents/token/logic/rangeIncrement.mjs';
import type { TokenDnd35e } from '@documents/token/TokenDnd35e.mjs';
import { ACTION_TYPE } from '@items/baseItem/actions/constants.mjs';
import type { ActionParticipant } from '@items/baseItem/actions/logic/actionParticipant.mjs';
import { ProjectileAttack } from '@items/physical/weapon/actions/ProjectileAttack/ProjectileAttackDataModel.mjs';
import type { RangedWeaponProperty } from '@items/physical/weapon/actions/RangedAttack/constants.mjs';
import type { UseWeaponAttackContext, WeaponAttackActionResult } from '@items/physical/weapon/actions/WeaponAttack/types.mjs';
import type { FormulaContext } from '@items/physical/weapon/actions/WeaponAttack/WeaponAttackDataModel.mjs';
import type { Weapon } from '@items/physical/weapon/Weapon.mjs';
import type { RollModifier } from '@source/dice/types.mjs';
import { RangedAttackRollDialogConfig } from '@source/rollDialogs/RangedAttackRollDialog/RangedAttackRollDialogConfig.mjs';
import type { WeaponAttackRollDialogData } from '@source/rollDialogs/WeaponAttackRollDialog/types.mjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@documents/token/logic/rangeIncrement.mjs', () => ({ getRangeIncrement: vi.fn(() => 2) }));
vi.mock('@items/baseItem/actions/logic/actionParticipant.mjs', () => ({
  participantActor: (participant: ActionParticipant) => 'actor' in participant ? participant.actor : participant,
  participantToken: (participant: ActionParticipant) => 'actor' in participant ? participant : null,
}));

class FixtureProjectile extends ProjectileAttack {
  override properties = new Set<RangedWeaponProperty>();
  override rangeIncrement = 20;
  override strRating = 0;
  override maxTargets = 1;
  override type = ACTION_TYPE.PROJECTILE;
  modifiers: RollModifier[] = [];

  protected override async _executeCheck(context: UseWeaponAttackContext): Promise<WeaponAttackActionResult> {
    this.modifiers = this._buildAttackModifiersForHand(context, 'mainHand');
    return { cancelled: false, reason: '', warnings: [] };
  }

  protected override async _postExecute(): Promise<void> {}

  openDialog(data: WeaponAttackRollDialogData, formulaContext: FormulaContext) {
    return this._getRollDialogResult(data, formulaContext, {});
  }
}

function fixture() {
  const actor = Object.assign(Object.create(Character.prototype) as Character, {
    system: {
      size: 'medium', bab: 4,
      abilities: { str: { mod: 1 }, dex: { mod: 3 } },
      attacks: { ammoOptions: [
        { itemUuid: 'Item.arrow', name: 'Arrow', ammoType: 'Arrow', quantity: 20 },
        { itemUuid: 'Item.bolt', name: 'Bolt', ammoType: 'Bolt', quantity: 10 },
        { itemUuid: 'Item.missing', name: 'Uncached Arrow', ammoType: 'Uncached Arrow', quantity: 5 },
      ] },
    },
    statuses: new Set<string>(),
  });
  const token = Object.assign(Object.create(null) as TokenDnd35e, { actor, id: 'attacker' });
  const target = Object.assign(Object.create(null) as TokenDnd35e, { actor, id: 'target' });
  const context: UseWeaponAttackContext = {
    actor: token, target: [target], wieldedHand: 'mainHand', isFree: false,
    availableBab: 4, handBab: { mainHand: 4, offHand: 4, bothHands: 4 },
    attackAbility: 'dex', damageAbility: 'str',
    attackSituationalModifier: '', damageSituationalModifier: '',
  };
  return { actor, token, target, context, action: new FixtureProjectile({}) };
}

beforeEach(() => {
  vi.stubGlobal('game', { ...game, combat: null });
  vi.stubGlobal('ui', { notifications: { warn: vi.fn() } });
  vi.mocked(getRangeIncrement).mockClear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('projectile range handling', () => {
  it('does not warn about unknown range when the attack is already blocked', async () => {
    const { actor, context, action } = fixture();
    actor.statuses.add(PRONE_CONDITION_ID);
    context.target = [];
    const result = await action.executeAction(context);
    expect(result.cancelled).toBe(true);
    expect(ui.notifications.warn).toHaveBeenCalledExactlyOnceWith('dnd35e.WEAPON.ACTIONS.cannotUseProne');
    expect(result.warnings).not.toContain('dnd35e.WEAPON.ACTIONS.rangeNotCalculated');
    expect(getRangeIncrement).not.toHaveBeenCalled();
    expect(action.modifiers).toEqual([]);
  });

  it.each(['noTarget', 'noAttackerToken', 'noTargetToken'])('allows %s with an explicit range warning and no automatic penalty', async mode => {
    const { actor, context, action } = fixture();
    if (mode === 'noTarget') context.target = [];
    else if (mode === 'noAttackerToken') context.actor = actor;
    else context.target = [actor];

    const result = await action.executeAction(context);

    expect(result.cancelled).toBe(false);
    expect(result.warnings).toContain('dnd35e.WEAPON.ACTIONS.rangeNotCalculated');
    expect(ui.notifications.warn).toHaveBeenCalledOnce();
    expect(getRangeIncrement).not.toHaveBeenCalled();
    expect(action.modifiers.some(mod => mod.id === 'rangePenalty')).toBe(false);
  });

  it('retains the measured range penalty when both placed tokens are available', async () => {
    const { context, token, target, action } = fixture();
    const result = await action.executeAction(context);
    expect(result).toMatchObject({ cancelled: false, warnings: [] });
    expect(getRangeIncrement).toHaveBeenCalledWith(token, target, 20);
    expect(action.modifiers).toContainEqual(expect.objectContaining({ id: 'rangePenalty', value: -4 }));
    expect(ui.notifications.warn).not.toHaveBeenCalled();
  });
});

describe('projectile ammunition names', () => {
  it('passes matching compendium names and saved uncached names to the dialog without case conversion', async () => {
    const { actor, action } = fixture();
    action.isAmmoRequired = true;
    action.allowedAmmoBaseTypes = new Set(['Arrow', 'Uncached Arrow']);
    const roll = vi.spyOn(RangedAttackRollDialogConfig, 'roll').mockResolvedValue(null);
    const item = Object.create(null) as Weapon;
    const formulaContext: FormulaContext = {
      actor, self: actor, item, weapon: item, thisAttack: action, target: null,
    };
    const modifiersByHand = { mainHand: [], offHand: [], bothHands: [] };
    await action.openDialog({
      actor, title: 'Projectile Attack', rollMode: 'publicroll', target: null,
      wieldedHand: 'mainHand', handBab: { mainHand: 4, offHand: 4, bothHands: 4 },
      attackRoll: { label: 'Attack', immutableModifiersByHand: modifiersByHand },
      damageRoll: { label: 'Damage', immutableModifiersByHand: modifiersByHand },
      combatModifierToggles: [],
    }, formulaContext);

    expect(roll).toHaveBeenCalledWith(expect.objectContaining({
      ammoOptions: [actor.system.attacks.ammoOptions[0], actor.system.attacks.ammoOptions[2]],
    }), formulaContext, {});
  });
});
