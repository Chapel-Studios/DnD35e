import { Character } from '@actors/character/Character.mjs';
import { DAMAGE_TYPE_PIERCING } from '@constants/attacks/damageTypes.mjs';
import { PRONE_CONDITION_ID } from '@constants/conditions.mjs';
import * as provocationDetection from '@documents/combat/aoo/detection.mjs';
import { getRangeIncrement, getTokenDistance } from '@documents/token/logic/rangeIncrement.mjs';
import type { TokenSrd35e } from '@documents/token/TokenSrd35e.mjs';
import { FormulaData } from '@helpers/formulae/FormulaData.mjs';
import { ACTION_TYPE } from '@items/baseItem/actions/constants.mjs';
import type { ActionParticipant } from '@items/baseItem/actions/logic/actionParticipant.mjs';
import * as ammoExpenditure from '@items/physical/ammo/logic/ammoExpenditure.mjs';
import { ProjectileAttack } from '@items/physical/weapon/actions/ProjectileAttack/ProjectileAttackDataModel.mjs';
import { RANGED_WEAPON_PROPERTY, type RangedWeaponProperty } from '@items/physical/weapon/actions/RangedAttack/constants.mjs';
import type { UseWeaponAttackContext, WeaponAttackActionResult } from '@items/physical/weapon/actions/WeaponAttack/types.mjs';
import type { FormulaContext } from '@items/physical/weapon/actions/WeaponAttack/WeaponAttackDataModel.mjs';
import type { Weapon } from '@items/physical/weapon/Weapon.mjs';
import * as settings from '@settings/index.mjs';
import * as dice from '@source/dice/index.mjs';
import * as rollModifiers from '@source/dice/rollModifiers.mjs';
import type { RollModifier } from '@source/dice/types.mjs';
import { RangedAttackRollDialogConfig } from '@source/rollDialogs/RangedAttackRollDialog/RangedAttackRollDialogConfig.mjs';
import { RollDefenseDialogConfig } from '@source/rollDialogs/RollDefenseDialog/RollDefenseDialogConfig.mjs';
import type { WeaponAttackRollDialogData } from '@source/rollDialogs/WeaponAttackRollDialog/types.mjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@documents/token/logic/rangeIncrement.mjs', () => ({
  getRangeIncrement: vi.fn(() => 2),
  getRangeIncrementForDistance: vi.fn(() => 0),
  getTokenDistance: vi.fn(() => 10),
}));
vi.mock('@documents/combat/attackResolutionLock.mjs', () => ({
  requestResolutionClaim: vi.fn(async () => {}),
  resolutionSnapshot: vi.fn(() => 'snapshot'),
}));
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

  dialogData(context: UseWeaponAttackContext) {
    return this._getAttackRollDialogData(context);
  }
}

class PipelineProjectile extends ProjectileAttack {
  protected override _getCombatModifiers() { return []; }

  commit(context: UseWeaponAttackContext, result: WeaponAttackActionResult) {
    return this._postExecute(context, result);
  }
}

class CapturingPipelineProjectile extends PipelineProjectile {
  rollDialogData: WeaponAttackRollDialogData | null = null;

  protected override async _getRollDialogResult(dialogData: WeaponAttackRollDialogData) {
    this.rollDialogData = dialogData;
    return null;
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
  const token = Object.assign(Object.create(null) as TokenSrd35e, { actor, id: 'attacker' });
  const target = Object.assign(Object.create(null) as TokenSrd35e, { actor, id: 'target' });
  const context: UseWeaponAttackContext = {
    actor: token, target: [target], wieldedHand: 'mainHand', isFree: false, isAoO: false,
    availableBab: 4, handBab: { mainHand: 4, offHand: 4, bothHands: 4 },
    attackAbility: 'dex', damageAbility: 'str',
    attackSituationalModifier: '', damageSituationalModifier: '',
  };
  return { actor, token, target, context, action: new FixtureProjectile({}) };
}

async function prepareProjectileRollDialog(strengthModifier: number, strRating: number, usesStrForDamage = true) {
  const { actor, token, target, context } = fixture();
  actor.system.abilities.str.mod = strengthModifier;
  Object.assign(token, { document: { uuid: 'Scene.test.Token.attacker' } });
  Object.assign(target, { document: { uuid: 'Scene.test.Token.target' } });

  const action = Object.assign(new CapturingPipelineProjectile({}), {
    rangeIncrement: 20,
    properties: new Set<RangedWeaponProperty>(usesStrForDamage ? [RANGED_WEAPON_PROPERTY.RANGED_USES_STR_DAMAGE] : []),
    strRating,
    critRange: 20,
    critMultiplier: 2,
    damageTypes: new Set(),
    _id: 'shot',
  });
  const item = {
    actor,
    uuid: 'Actor.archer.Item.bow',
    name: 'Bow',
    effectOverrides: {},
    system: { actions: [action], equippedSlotIds: ['mainHand'] },
  };
  Object.defineProperty(action, 'parent', { value: { parent: item } });

  vi.spyOn(FormulaData, 'resolveSource').mockReturnValue('0');
  vi.spyOn(FormulaData, 'buildFamiliarSchema').mockReturnValue({});
  vi.spyOn(dice, 'extractFlatModifier').mockReturnValue({ flat: 0, hasDice: false });
  vi.spyOn(dice, 'groupFlatDamageBySource').mockReturnValue([]);
  vi.spyOn(dice, 'groupDamageDiceBySource').mockReturnValue([]);
  vi.spyOn(dice, 'flavorDamageDiceBySource').mockReturnValue({ formula: '0', exemptDiceIndices: [] });
  vi.spyOn(dice, 'collectDamageTypes').mockReturnValue([]);

  await action.executeAction(context);
  return action.rollDialogData;
}

beforeEach(() => {
  vi.stubGlobal('game', { ...game, combat: null });
  vi.stubGlobal('ui', { notifications: { warn: vi.fn() } });
  vi.mocked(getRangeIncrement).mockReset().mockReturnValue(2);
  vi.mocked(getTokenDistance).mockReset().mockReturnValue(10);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('projectile range handling', () => {
  it('signals a committed projectile attack after ammo settlement, including attacks without ammo', async () => {
    const { context, token } = fixture();
    context.isFree = true;
    Object.assign(token, { document: { uuid: 'Scene.test.Token.attacker' } });
    const combatant = { id: 'attacker' };
    vi.stubGlobal('game', { ...game, combat: { started: true, getFlag: () => undefined, getCombatantsByToken: () => [combatant] } });
    const signal = vi.spyOn(provocationDetection, 'requestRangedProvocation').mockResolvedValue();
    const spend = vi.spyOn(ammoExpenditure, 'requestProjectileAmmo').mockResolvedValue();
    const action = new PipelineProjectile({});
    const flags: Record<string, unknown> = {
      attackAttemptId: 'attempt1', attackerTokenUuid: 'Scene.test.Token.attacker', ammoSpend: { status: 'pending' },
    };
    const message = { id: 'shot', getFlag: () => flags } as unknown as ChatMessage;
    const result = { cancelled: false, reason: '', warnings: [], attackMessage: message };
    await action.commit(context, result);
    expect(spend).toHaveBeenCalledOnce();
    expect(signal).toHaveBeenCalledWith('shot', 'attempt1');
    expect(spend.mock.invocationCallOrder[0]).toBeLessThan(signal.mock.invocationCallOrder[0]);
    delete flags.ammoSpend;
    await action.commit(context, result);
    expect(spend).toHaveBeenCalledOnce();
    expect(signal).toHaveBeenCalledTimes(2);
    await action.commit(context, { ...result, cancelled: true });
    expect(signal).toHaveBeenCalledTimes(2);
    vi.stubGlobal('game', { ...game, combat: null });
    await action.commit(context, result);
    expect(signal).toHaveBeenCalledTimes(2);
  });

  it('withdraws hit ammunition from recovery only after a resolved hit with tracked recovery', async () => {
    const hit = vi.spyOn(ammoExpenditure, 'requestProjectileHit').mockResolvedValue();
    const resolve = vi.spyOn(Object.getPrototypeOf(ProjectileAttack.prototype) as ProjectileAttack, '_continue');
    const flags: Record<string, unknown> = { ammoSpend: { status: 'spent', recovery: { recoveryChance: 50 } } };
    const message = { getFlag: () => flags } as unknown as ChatMessage;
    const action = new PipelineProjectile({});

    resolve.mockResolvedValueOnce({ cancelled: false, reason: '', warnings: [], hit: false });
    await action._continue('damage', message, 'Actor.target');
    resolve.mockResolvedValueOnce({ cancelled: true, reason: 'dialogCancelled', warnings: [] });
    await action._continue('damage', message, 'Actor.target');
    expect(hit).not.toHaveBeenCalled();

    resolve.mockResolvedValueOnce({ cancelled: false, reason: '', warnings: [], hit: true });
    await action._continue('damage', message, 'Actor.target');
    expect(hit).toHaveBeenCalledWith(message);

    flags.ammoSpend = { status: 'spent', recovery: null };
    resolve.mockResolvedValueOnce({ cancelled: false, reason: '', warnings: [], hit: true });
    await action._continue('damage', message, 'Actor.target');
    expect(hit).toHaveBeenCalledOnce();
  });

  it('rejects projectile attacks as AoO responses even if marked eligible', async () => {
    const { context } = fixture();
    context.isAoO = true;
    const action = Object.assign(new PipelineProjectile({}), { type: ACTION_TYPE.PROJECTILE, canBeUsedAsAoO: true });
    const result = await action.executeAction(context);
    expect(result.cancelled).toBe(true);
    expect(result.reason).toBe('noActionAvailable');
  });

  it.each([
    { strengthModifier: 5, strRating: 3, attackPenalty: undefined, damageBonus: 3 },
    { strengthModifier: 5, strRating: 0, attackPenalty: undefined, damageBonus: 5 },
    { strengthModifier: 2, strRating: 3, attackPenalty: -2, damageBonus: 2 },
    { strengthModifier: -1, strRating: 0, attackPenalty: undefined, damageBonus: -1 },
  ])('applies the composite-bow STR-rating rules: STR $strengthModifier, rating $strRating', async ({
    strengthModifier, strRating, attackPenalty, damageBonus,
  }) => {
    const dialogData = await prepareProjectileRollDialog(strengthModifier, strRating);
    expect(dialogData).not.toBeNull();
    const attackModifiers = dialogData!.attackRoll.immutableModifiersByHand.mainHand;
    const strRatingModifier = attackModifiers.find(modifier => modifier.id === 'strRating');
    expect(strRatingModifier?.value).toBe(attackPenalty);
    expect(dialogData!.combatModifierToggles.some(toggle => toggle.id === 'strRating')).toBe(false);
    expect(dialogData!.damageRoll.immutableModifiersByHand.mainHand.find(modifier => modifier.id === 'damageAbility')?.value).toBe(damageBonus);
  });

  it('ignores a saved STR rating when STR damage is disabled', async () => {
    const dialogData = await prepareProjectileRollDialog(1, 3, false);
    expect(dialogData).not.toBeNull();
    expect(dialogData!.attackRoll.immutableModifiersByHand.mainHand.some(modifier => modifier.id === 'strRating')).toBe(false);
    expect(dialogData!.damageRoll.immutableModifiersByHand.mainHand.some(modifier => modifier.id === 'damageAbility')).toBe(false);
  });

  it('handles a zero range increment before measuring or dividing distance', async () => {
    const { token, target } = fixture();
    const { getRangeIncrement: measureRangeIncrement } = await vi.importActual<typeof import('@documents/token/logic/rangeIncrement.mjs')>('@documents/token/logic/rangeIncrement.mjs');
    expect(measureRangeIncrement(token, target, 0)).toBe(0);
  });

  it.each([
    { initialIncrements: 12, chosenDistance: 15, warnings: [], isAmmoRequired: false, disabled: false },
    { initialIncrements: 2, chosenDistance: 1001, warnings: ['srd35e.WEAPON.ACTIONS.outOfRange'], isAmmoRequired: false, disabled: false },
    { initialIncrements: 2, chosenDistance: 15, warnings: [], isAmmoRequired: true, disabled: false },
    { initialIncrements: 2, chosenDistance: 15, warnings: [], isAmmoRequired: true, disabled: true },
  ])('snapshots the attack at distance $chosenDistance with tracking disabled=$disabled', async ({ initialIncrements, chosenDistance, warnings, isAmmoRequired, disabled }) => {
    const { actor, token, target, context } = fixture();
    Object.defineProperty(actor, 'items', { value: [] });
    Object.assign(token, { document: { uuid: 'Scene.test.Token.attacker' } });
    Object.assign(target, { document: { uuid: 'Scene.test.Token.target' } });
    vi.mocked(getRangeIncrement).mockReturnValue(initialIncrements);
    const action = Object.assign(new PipelineProjectile({}), {
      rangeIncrement: 20, properties: new Set<RangedWeaponProperty>(), strRating: 0,
      critRange: 20, damageTypes: new Set(), _id: 'shot', type: ACTION_TYPE.PROJECTILE,
      isAmmoRequired, allowedAmmoBaseTypes: new Set(['Arrow']),
    });
    vi.stubGlobal('game', { ...game, settings: { get: (_scope: string, key: string) => key === 'disableAmmoTracking' && disabled } });
    const spend = vi.spyOn(ammoExpenditure, 'requestProjectileAmmo').mockResolvedValue();
    const item = { actor, uuid: 'Actor.archer.Item.bow', name: 'Bow', effectOverrides: {}, system: { actions: [action], equippedSlotIds: ['mainHand'] } };
    Object.defineProperty(action, 'parent', { value: { parent: item } });
    vi.spyOn(FormulaData, 'resolveSource').mockReturnValue('0');
    vi.spyOn(FormulaData, 'buildFamiliarSchema').mockReturnValue({});
    vi.spyOn(dice, 'extractFlatModifier').mockReturnValue({ flat: 0, hasDice: false });
    vi.spyOn(dice, 'groupFlatDamageBySource').mockReturnValue([]);
    vi.spyOn(dice, 'groupDamageDiceBySource').mockReturnValue([]);
    vi.spyOn(dice, 'flavorDamageDiceBySource').mockReturnValue({ formula: '0', exemptDiceIndices: [] });
    vi.spyOn(dice, 'collectDamageTypes').mockReturnValue([]);
    vi.spyOn(rollModifiers, 'buildModifiersD20Formula').mockReturnValue({ formula: '1d20', displayFormula: '1d20' });
    vi.spyOn(rollModifiers, 'buildModifiersDamageFormula').mockReturnValue({ formula: '0', exemptDiceIndices: [] });
    const dialog = vi.spyOn(RangedAttackRollDialogConfig, 'roll').mockResolvedValue({
      rollMode: 'publicroll',
      wieldMode: 'mainHand',
      attackModifiers: [],
      damageModifiers: [],
      combatModifiers: [],
      targetDistance: chosenDistance,
      warnings,
      ...(!disabled ? {
        ammo: 'Item.fire-arrows',
        selectedAmmo: { itemUuid: 'Item.fire-arrows', name: 'Fire Arrows' },
      } : {}),
    });
    let flags: dice.AttackCardFlags | undefined;
    const message = Object.assign(Object.create(null) as ChatMessage, { getFlag: () => flags, update: vi.fn() });
    const card = vi.spyOn(dice, 'buildAttackCard').mockImplementation(async (_actor, _roll, _mods, snapshot) => {
      flags = snapshot;
      return message;
    });
    vi.spyOn(dice.D20Roll.prototype, 'isCriticalThreat').mockReturnValue(false);
    Object.defineProperty(dice.D20Roll.prototype, 'evaluate', { configurable: true, value: vi.fn().mockResolvedValue(undefined) });
    try {
      const result = await action.executeAction(context);
      expect(result).toMatchObject({ cancelled: false, warnings });
      expect(dialog).toHaveBeenCalledWith(expect.objectContaining({
        warnings: [],
        rangeIncrement: 20,
        maxRange: 10,
        targetDistance: 10,
      }), expect.anything(), expect.anything());
      expect(card).toHaveBeenCalledOnce();
      expect(flags?.warnings).toEqual(warnings);
      expect(flags?.targetDistance).toBe(chosenDistance);
      expect(flags?.selectedAmmo).toEqual(disabled ? undefined : { itemUuid: 'Item.fire-arrows', name: 'Fire Arrows' });
      expect(flags?.ammoSpend).toEqual(isAmmoRequired ? {
        status: disabled ? 'waived' : 'pending',
        itemUuid: disabled ? null : 'Item.fire-arrows',
      } : undefined);
      expect(spend).toHaveBeenCalledTimes(isAmmoRequired && !disabled ? 1 : 0);
      expect(flags?.provokesRanged).toBe(true);
      expect(message.update).not.toHaveBeenCalled();
    } finally {
      Reflect.deleteProperty(dice.D20Roll.prototype, 'evaluate');
    }
  });

  it.each([9, 10, 12])('notifies without cancellation when the measured range exceeds the maximum: %s increments', async increments => {
    const { context, action, token, target } = fixture();
    vi.mocked(getRangeIncrement).mockReturnValue(increments);
    const result = await action.executeAction(context);
    expect(result.cancelled).toBe(false);
    expect(ui.notifications.warn).toHaveBeenCalledTimes(increments >= 10 ? 1 : 0);
    expect(getRangeIncrement).toHaveBeenCalledWith(token, target, 20);
  });

  it.each([
    { isGM: false, selfDefense: true, isOwner: true, permitted: true },
    { isGM: false, selfDefense: false, isOwner: true, permitted: false },
    { isGM: false, selfDefense: true, isOwner: false, permitted: false },
    { isGM: true, selfDefense: false, isOwner: false, permitted: true },
  ])('preserves direct continuation permissions with warnings: GM=$isGM, self-defense=$selfDefense, ownership=$isOwner', async ({ isGM, selfDefense, isOwner, permitted }) => {
    const { action, actor } = fixture();
    Object.defineProperties(actor, {
      isOwner: { value: isOwner },
      effectOverrides: { value: {} },
      toObject: { value: () => ({}) },
    });
    Object.assign(actor.system, { defense: { armorClass: 10, touchAC: 10, concealment: 0, denyDexToAC: false, criticalImmune: false } });
    Object.defineProperty(action, 'parent', { value: { parent: { actor } } });
    const fromUuidSync = vi.fn(() => actor);
    vi.stubGlobal('game', { ...game, user: { isGM }, settings: { get: () => selfDefense } });
    vi.stubGlobal('foundry', { ...foundry, utils: { ...foundry.utils, fromUuidSync } });
    vi.spyOn(FormulaData, 'buildFamiliarSchema').mockReturnValue({});
    const dialog = vi.spyOn(RollDefenseDialogConfig, 'roll').mockResolvedValue(null);
    const message = Object.assign(Object.create(null) as ChatMessage, {
      getFlag: () => ({ warnings: ['Out of range'], targets: [], expectedDamageFormula: '0', expectedDamageModifierList: [] }),
    });
    const result = await action.continueAction('damage', message, 'Actor.defender');
    expect(result.reason).toBe(permitted ? 'dialogCancelled' : 'notPermitted');
    expect(dialog).toHaveBeenCalledTimes(permitted ? 1 : 0);
    if (permitted) {
      expect(dialog).toHaveBeenCalledWith(expect.objectContaining({ warnings: ['Out of range'] }), expect.anything(), expect.anything());
      expect(ui.notifications.warn).not.toHaveBeenCalled();
    }
  });

  it.each([
    { ac: 18, confirmation: 24, ignoreCriticalHit: false, hit: true, critical: true },
    { ac: 18, confirmation: 17, ignoreCriticalHit: false, hit: true, critical: false },
    { ac: 18, confirmation: 24, ignoreCriticalHit: true, hit: true, critical: false },
    { ac: 22, confirmation: 24, ignoreCriticalHit: false, hit: false, critical: false },
  ])('resolves projectile defense and carries ranged snapshots into the resolution card: $hit / $critical', async ({ ac, confirmation, ignoreCriticalHit, hit, critical }) => {
    const { action, actor } = fixture();
    Object.defineProperties(actor, {
      effectOverrides: { value: {} },
      toObject: { value: () => ({}) },
    });
    Object.assign(actor.system, { defense: { armorClass: ac, touchAC: 10, concealment: 0, denyDexToAC: false, criticalImmune: false } });
    Object.defineProperty(action, 'parent', { value: { parent: { actor } } });
    vi.stubGlobal('game', { ...game, user: { isGM: true }, settings: { get: () => false } });
    vi.stubGlobal('foundry', { ...foundry, utils: { ...foundry.utils, fromUuidSync: () => actor } });
    vi.spyOn(FormulaData, 'buildFamiliarSchema').mockReturnValue({});
    const dialog = vi.spyOn(RollDefenseDialogConfig, 'roll').mockResolvedValue({
      rollMode: 'publicroll', checkMode: 'normal', finalModifiers: [{ label: 'AC', value: ac }],
      concealment: 0, applyHalfDamage: true, ignoreCriticalHit,
    });
    const damageModifiers = [{ id: 'arrow', label: 'Arrow', value: 0, formula: '1d8', exemptDiceIndices: [1] }];
    const flags: Partial<dice.AttackCardFlags> = {
      attackAttemptId: 'attempt', weaponName: 'Bow', targets: [{ actorUuid: 'Actor.target', tokenUuid: null, targetImage: '', resolved: false, hit: null }],
      warnings: ['Out of ammunition'], selectedAmmo: { itemUuid: 'Actor.archer.Item.arrows', name: 'Arrows' },
      ammoSpend: { status: 'unavailable', itemUuid: 'Actor.archer.Item.arrows' },
      targetDistance: 75, modifierList: [{ label: 'Range', value: -4 }],
      damageModifiers, expectedDamageFormula: '1d8', expectedDamageModifierList: damageModifiers,
      damageType: [DAMAGE_TYPE_PIERCING], nonLethal: false, actionEconomySpent: null,
      critRange: 20, critMultiplier: 3, critConfirmTotal: confirmation,
    };
    const message = Object.assign(Object.create(null) as ChatMessage, {
      id: 'attack', getFlag: () => flags,
      rolls: [{ total: 20, isCriticalThreat: () => true }],
    });
    const damage = vi.spyOn(dice.DamageRoll.prototype, 'evaluateCritical').mockResolvedValue({} as dice.DamageRoll);
    const card = vi.spyOn(dice, 'buildResolutionCard').mockResolvedValue({ id: 'resolution' } as ChatMessage);
    vi.spyOn(dice, 'markTargetRowResolved').mockResolvedValue();

    const result = await action.continueAction('damage', message, 'Actor.target');

    expect(result).toMatchObject({ cancelled: false, hit, criticalHit: critical });
    expect(dialog).toHaveBeenCalledWith(expect.objectContaining({
      actor, attacker: actor, warnings: ['Out of ammunition'], damageModifierList: damageModifiers,
    }), expect.anything(), expect.anything());
    expect(card).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({
      hit, criticalHit: critical, applyHalfDamage: true, damageType: [DAMAGE_TYPE_PIERCING],
      selectedAmmo: flags.selectedAmmo, targetDistance: 75, attackModifiers: flags.modifierList, warnings: flags.warnings,
      ammoSpend: flags.ammoSpend,
    }), hit ? expect.any(dice.DamageRoll) : null);
    expect(damage).toHaveBeenCalledTimes(hit ? 1 : 0);
    if (hit) expect(damage).toHaveBeenCalledWith(critical ? 3 : 1, expect.anything());
  });
  it('does not warn about unknown range when the attack is already blocked', async () => {
    const { actor, context, action } = fixture();
    actor.statuses.add(PRONE_CONDITION_ID);
    context.target = [];
    const result = await action.executeAction(context);
    expect(result.cancelled).toBe(true);
    expect(ui.notifications.warn).toHaveBeenCalledExactlyOnceWith('srd35e.WEAPON.ACTIONS.cannotUseProne');
    expect(result.warnings).not.toContain('srd35e.WEAPON.ACTIONS.rangeNotCalculated');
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
    expect(result.warnings).toContain('srd35e.WEAPON.ACTIONS.rangeNotCalculated');
    expect(ui.notifications.warn).toHaveBeenCalledOnce();
    expect(getRangeIncrement).not.toHaveBeenCalled();
    expect(action.modifiers.some(mod => mod.id === 'rangePenalty')).toBe(false);
  });

  it('passes measured target distance and the weapon range increment into the dialog', () => {
    const { context, action } = fixture();
    vi.mocked(getTokenDistance).mockReturnValue(35);
    expect(action.dialogData(context)).toEqual({ rangeIncrement: 20, maxRange: 10, targetDistance: 35 });
  });

  it('defaults the dialog target distance to 10 feet when no target is available', () => {
    const { context, action } = fixture();
    context.target = [];
    vi.spyOn(settings, 'useSettingsStore').mockReturnValue({
      measurement: { convertToLocalizedDistance: (squares: number) => squares * 5 },
    } as ReturnType<typeof settings.useSettingsStore>);

    expect(action.dialogData(context)).toEqual({ rangeIncrement: 20, maxRange: 10, targetDistance: 10 });
  });
});

describe('projectile ammunition names', () => {
  it('omits ammunition selection when tracking is disabled', async () => {
    const { actor, action } = fixture();
    action.isAmmoRequired = true;
    vi.stubGlobal('game', { ...game, settings: { get: () => true } });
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

    expect(roll.mock.calls[0][0].ammoOptions).toBeUndefined();
  });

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
