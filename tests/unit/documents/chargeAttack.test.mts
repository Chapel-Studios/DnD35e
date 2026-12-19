import type { Creature } from '@actors/creature/index.mjs';
import { CHARGED_CONDITION_ID, DEFENSIVE_FIGHTING_CONDITION_ID } from '@constants/conditions.mjs';
import { BOTH_HANDS_EQUIP_SLOT, MAIN_HAND_EQUIP_SLOT, OFF_HAND_EQUIP_SLOT } from '@constants/equipmentSlots.mjs';
import { initializeBonusRoundBudget } from '@documents/combat/combatant/bonusRoundBudget.mjs';
import { canUseHandAttack, getActionEconomy, getHandBab, markChargedThisTurn, refundAction, resetActionEconomy, spendAction } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatantSrd35e } from '@documents/combat/combatant/CombatantSrd35e.mjs';
import { getWeaponActionChoices } from '@documents/token/hud/tokenHudActions.mjs';
import { isTokenFlanking } from '@documents/token/logic/flankingDetection.mjs';
import type { TokenSrd35e } from '@documents/token/TokenSrd35e.mjs';
import type { FamiliarSchema } from '@helpers/formulae/types.mjs';
import { WEAPON_ACTION_TYPE } from '@items/baseItem/actions/constants.mjs';
import type { ActionParticipant } from '@items/baseItem/actions/logic/actionParticipant.mjs';
import type { ActionResult, UseActionContext } from '@items/baseItem/actions/types.mjs';
import { createMeleeCombatModifiers } from '@items/physical/weapon/actions/MeleeAttack/combatModifiers.mjs';
import { createRangedCombatModifiers } from '@items/physical/weapon/actions/RangedAttack/combatModifiers.mjs';
import type { UseWeaponAttackContext, WeaponAttackActionResult } from '@items/physical/weapon/actions/WeaponAttack/types.mjs';
import { type FormulaContext,WeaponAttackDataModel } from '@items/physical/weapon/actions/WeaponAttack/WeaponAttackDataModel.mjs';
import type { AttackRollDialogResult,WeaponAttackModifierToggle, WeaponAttackRollDialogData } from '@source/rollDialogs/WeaponAttackRollDialog/types.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@items/baseItem/actions/logic/actionParticipant.mjs', () => ({
  participantToken: (participant: TokenSrd35e) => participant,
  participantActor: (participant: TokenSrd35e) => participant.actor,
}));

vi.mock('@documents/token/logic/flankingDetection.mjs', () => ({
  isTokenFlanking: vi.fn(() => false),
}));

class TestWeaponAttack extends WeaponAttackDataModel {
  canExecute(context: UseWeaponAttackContext) {
    return this._canExecute(context);
  }
  protected override _getCombatModifiers(actor: ActionParticipant, targetToken: TokenSrd35e | undefined, weaponNonLethalDefault: boolean, nonLethalNoPenalty: boolean): WeaponAttackModifierToggle[] {
    return createMeleeCombatModifiers(actor, targetToken, weaponNonLethalDefault, nonLethalNoPenalty);
  }
  protected override _getRollDialogResult(_dialogData: WeaponAttackRollDialogData, _formulaContext: FormulaContext, _formulaContexts: FamiliarSchema): Promise<AttackRollDialogResult | null> {
    return Promise.resolve(null);
  }
  async postExecute(context: UseWeaponAttackContext, result: WeaponAttackActionResult): Promise<void> {
    await this._postExecute(context, result);
  }
}

const buildCharge = async (bab: number) => {
  const actor = { system: { bab, aooCount: 1, attacks: { proficiencies: [] } }, items: [], statuses: new Set([CHARGED_CONDITION_ID]) } as unknown as Creature;
  const flags: Record<string, unknown> = {};
  const tokenUuid = 'Scene.test.Token.attacker';
  const combatant = {
    combat: { started: true },
    token: { uuid: tokenUuid },
    initiative: 10,
    getFlag: (_scope: string, key: string) => flags[key],
    setFlag: async (_scope: string, key: string, value: unknown) => { flags[key] = value; },
  } as unknown as CombatantSrd35e;
  const token = { id: 'attacker', actor, document: { uuid: tokenUuid } } as unknown as TokenSrd35e;
  vi.stubGlobal('game', {
    ...game,
    combat: { started: true, getCombatantsByToken: () => [combatant], getFlag: () => undefined },
  });
  vi.stubGlobal('ui', { notifications: { warn: vi.fn() } });
  await resetActionEconomy(combatant, actor);
  await spendAction(combatant, ['move', 'standard']);
  await markChargedThisTurn(combatant);
  return { combatant, token };
};

afterEach(() => vi.unstubAllGlobals());

function attackContext(token: TokenSrd35e, isFree = false): UseWeaponAttackContext {
  return {
    actor: token, target: [], wieldedHand: MAIN_HAND_EQUIP_SLOT,
    isFree, isAoO: false, availableBab: 6, handBab: { mainHand: 6, offHand: 6, bothHands: 6 },
    attackAbility: 'str', damageAbility: 'str',
    attackSituationalModifier: '', damageSituationalModifier: '',
  };
}

describe('action availability', () => {
  it('rejects a second resolution until the previous card is undone', async () => {
    const warning = vi.fn();
    vi.stubGlobal('ui', { notifications: { warn: warning } });
    const flags = {
      attackAttemptId: 'attempt', replayAvailable: false,
      targets: [{ actorUuid: 'target', resolved: true, resolutionMessageId: 'old' }],
    };
    const message = { getFlag: () => flags } as unknown as ChatMessage;
    const result = await new TestWeaponAttack()._continue('damage', message, 'target');
    expect(result).toMatchObject({ cancelled: true, reason: 'resolutionNotUndone' });
    expect(flags.targets[0].resolutionMessageId).toBe('old');
    expect(warning).toHaveBeenCalled();
  });

  it('does not resolve a bonus attack until its GM settlement completes', async () => {
    vi.stubGlobal('ui', { notifications: { warn: vi.fn() } });
    const message = { getFlag: () => ({ bonusSettlement: { status: 'processing' } }) } as unknown as ChatMessage;
    const result = await new TestWeaponAttack()._continue('damage', message, 'target');
    expect(result).toMatchObject({ cancelled: true, reason: 'bonusAttackUnsettled' });
    expect(ui.notifications.warn).toHaveBeenCalled();
  });

  it('allows a generic move action to spend an available standard tier, blocks exhaustion, and bypasses inactive combat', async () => {
    const { ActionDataModel } = await import('@items/baseItem/actions/ActionDataModel.mjs');
    class TestGenericAction extends ActionDataModel {
      override isTargetRequired = false;
      override activationCost = 'move' as const;
      isAvailable(context: UseActionContext) {
        return this._isActionAvailable(context);
      }
      protected override async _executeCheck(): Promise<ActionResult> {
        return { cancelled: false, reason: 'success', warnings: [] };
      }
      protected override async _postExecute(): Promise<void> {}
      protected override async _continue(): Promise<ActionResult> {
        throw new Error('Not used by availability tests');
      }
    }
    const { combatant, token } = await buildCharge(6);
    await resetActionEconomy(combatant, token.actor as Creature);
    await spendAction(combatant, ['move']);
    const action = new TestGenericAction();
    const context = attackContext(token);
    expect(action.isAvailable(context)).toBe(true);
    await spendAction(combatant, ['standard']);
    expect(action.isAvailable(context)).toBe(false);
    vi.stubGlobal('game', { ...game, combat: null });
    expect(action.isAvailable(context)).toBe(true);
  });

  it('allows an available attack and blocks an exhausted hand', async () => {
    const { combatant, token } = await buildCharge(6);
    await resetActionEconomy(combatant, token.actor as Creature);
    const action = new TestWeaponAttack();
    const context = attackContext(token);
    expect(action.canExecute(context).cancelled).toBe(false);
    await action.postExecute(context, { cancelled: false, reason: '', warnings: [] });
    await action.postExecute(context, { cancelled: false, reason: '', warnings: [] });
    expect(action.canExecute(context)).toMatchObject({ cancelled: true, reason: 'noActionAvailable' });
  });

  it('allows the prepaid charge attack and free attacks even after it is spent', async () => {
    const { token } = await buildCharge(6);
    const action = new TestWeaponAttack();
    const context = attackContext(token);
    expect(action.canExecute(context).cancelled).toBe(false);
    await action.postExecute(context, { cancelled: false, reason: '', warnings: [] });
    expect(action.canExecute(context).cancelled).toBe(true);
    expect(action.canExecute(attackContext(token, true)).cancelled).toBe(false);
  });

  it.each(['noCombatant', 'notStarted', 'noInitiative'])('allows attacks when economy is inactive: %s', async mode => {
    const { combatant, token } = await buildCharge(6);
    if (mode === 'noCombatant') vi.stubGlobal('game', { ...game, combat: null });
    else if (mode === 'notStarted') Object.assign(combatant.combat!, { started: false });
    else Object.assign(combatant, { initiative: null });
    expect(new TestWeaponAttack().canExecute(attackContext(token)).cancelled).toBe(false);
  });

  it('uses the bonus attack budget even without initiative and rejects stale turns', async () => {
    const { combatant, token } = await buildCharge(6);
    const flags: Record<string, unknown> = {};
    Object.assign(combatant, {
      id: 'attacker',
      initiative: null,
      getFlag: (_scope: string, key: string) => key.split('.').reduce<unknown>((node, part) =>
        typeof node === 'object' && node !== null ? (node as Record<string, unknown>)[part] : undefined, flags),
      setFlag: async (_scope: string, key: string, value: unknown) => {
        const parts = key.split('.');
        const last = parts.pop()!;
        let node = flags;
        for (const part of parts) {
          node[part] ??= {};
          node = node[part] as Record<string, unknown>;
        }
        node[last] = structuredClone(value);
      },
    });
    await resetActionEconomy(combatant, token.actor as Creature);
    const round = { id: 'sequence', status: 'active', currentIndex: 0, currentRound: 0, participants: [{ combatantId: 'attacker' }], roundIds: ['round'], revision: 1 };
    const tokenDocument = { uuid: 'Scene.scene.Token.attacker' };
    Object.assign(token, { document: tokenDocument });
    Object.assign(combatant, { actor: token.actor, token: tokenDocument });
    const card = {
      actionChainId: 'attack-chain', attackerTokenUuid: tokenDocument.uuid, hand: MAIN_HAND_EQUIP_SLOT, actionEconomySpent: null,
      bonusSettlement: {
        combatUuid: 'Combat.original', combatantId: 'attacker', sequenceId: 'sequence', roundRevision: 1,
        budgetId: 'round', isFree: false, isAoO: false, twoWeaponFighting: null, charge: false, defensiveFighting: false, status: 'pending',
      },
    };
    const message = {
      id: 'attack', author: { id: 'gm' }, getFlag: () => card,
      update: async (data: Record<string, unknown>) => {
        for (const [path, value] of Object.entries(data)) foundry.utils.setProperty(card, path.replace('flags.srd35e.attackCard.', ''), value);
      },
    };
    const combatFlags: Record<string, unknown> = {};
    const combat = {
      started: true, uuid: 'Combat.original', combatants: new Map([['attacker', combatant]]),
      getCombatantsByToken: () => [combatant],
      getFlag: (_scope: string, key: string) => key === 'bonusRounds' ? [round] : foundry.utils.getProperty(combatFlags, key),
      setFlag: async (_scope: string, key: string, value: unknown) => foundry.utils.setProperty(combatFlags, key, structuredClone(value)),
    };
    Object.assign(combatant, { combat });
    foundry.utils.setProperty(combatFlags, 'bonusAttackReceipts.attack', {
      status: 'reserved', combatantId: 'attacker', budgetId: 'round', sequenceId: 'sequence',
      attackerTokenUuid: tokenDocument.uuid, attackerActorUuid: token.actor?.uuid, isAoO: false,
      actionChainId: card.actionChainId, targetTokenUuid: null, spent: null,
    });
    await initializeBonusRoundBudget(combatant, 'round', ['standard'], 6);
    const gm = { id: 'gm', isGM: true };
    vi.stubGlobal('game', {
      ...game, combat, user: gm, users: { activeGM: gm, get: () => gm }, messages: new Map([['attack', message]]),
    });
    vi.stubGlobal('foundry', { ...foundry, utils: { ...foundry.utils, fromUuidSync: () => combat } });
    const context = { ...attackContext(token), bonusRoundId: 'round', bonusCombatUuid: 'Combat.original', bonusSequenceId: 'sequence', bonusRoundRevision: 1 };
    const action = new TestWeaponAttack();
    expect(action.canExecute(context).cancelled).toBe(false);
    await action.postExecute(context, { cancelled: false, reason: '', warnings: [], attackMessage: message as unknown as ChatMessage });
    expect(getActionEconomy(combatant, 'round').actions.standard).toBe(0);
    expect(getActionEconomy(combatant).actions.standard).toBe(1);
    expect(action.canExecute(context).cancelled).toBe(true);

    round.revision++;
    await action.postExecute({ ...context, isFree: true }, { cancelled: false, reason: '', warnings: [] });
    expect(ui.notifications.warn).toHaveBeenCalled();
    expect(action.canExecute({ ...context, bonusRoundId: null, isFree: true }).cancelled).toBe(true);
  });
});

describe('shared defensive fighting', () => {
  it.each([
    ['melee', createMeleeCombatModifiers],
    ['ranged', createRangedCombatModifiers],
  ] as const)('offers and auto-detects the -4 penalty for %s attacks exactly once', async (_kind, createModifiers) => {
    const { token } = await buildCharge(6);
    const first = createModifiers(token, undefined, false).filter(mod => mod.id === 'defensiveFighting');
    expect(first).toHaveLength(1);
    expect(first[0].checked).toBe(false);
    token.actor!.statuses.add(DEFENSIVE_FIGHTING_CONDITION_ID);
    const toggle = createModifiers(token, undefined, false).find(mod => mod.id === 'defensiveFighting')!;
    expect(toggle.checked).toBe(true);
    expect(toggle.createRollModifiers(true, MAIN_HAND_EQUIP_SLOT).attackModifiers).toEqual([
      expect.objectContaining({ id: 'defensiveFighting', value: -4 }),
    ]);
    expect(toggle.createRollModifiers(false, MAIN_HAND_EQUIP_SLOT).attackModifiers).toEqual([]);
  });
});

describe('melee flanking detection (Story R)', () => {
  afterEach(() => vi.mocked(isTokenFlanking).mockReset().mockReturnValue(false));

  it('only auto-detects flanking once both an actor and target token are known', async () => {
    const { token } = await buildCharge(6);
    expect(createMeleeCombatModifiers(token, undefined, false).find(mod => mod.id === 'flanking')).toMatchObject({
      checked: false, wasAutoDetected: true,
    });
    expect(isTokenFlanking).not.toHaveBeenCalled();
  });

  it('pre-checks Flanking when live detection succeeds, and applies the +2 bonus when checked', async () => {
    const { token } = await buildCharge(6);
    const targetToken = { document: { uuid: 'Token.target' } } as unknown as TokenSrd35e;
    vi.mocked(isTokenFlanking).mockReturnValue(true);
    const toggle = createMeleeCombatModifiers(token, targetToken, false).find(mod => mod.id === 'flanking')!;
    expect(isTokenFlanking).toHaveBeenCalledWith(token, targetToken);
    expect(toggle).toMatchObject({ checked: true, wasAutoDetected: true });
    expect(toggle.createRollModifiers(true, MAIN_HAND_EQUIP_SLOT).attackModifiers).toEqual([
      expect.objectContaining({ id: 'flanking', value: 2 }),
    ]);
    expect(toggle.createRollModifiers(false, MAIN_HAND_EQUIP_SLOT).attackModifiers).toEqual([]);
  });
});


describe('charge attack spending', () => {
  it('promotes the second ordinary weapon attack to a full attack in post-execution', async () => {
    const { combatant, token } = await buildCharge(11);
    await resetActionEconomy(combatant, token.actor as Creature);
    const action = new TestWeaponAttack();
    await action.postExecute(
      { actor: token, wieldedHand: MAIN_HAND_EQUIP_SLOT, isFree: false } as UseWeaponAttackContext,
      { cancelled: false, reason: '', warnings: [] }
    );
    expect(getActionEconomy(combatant).actions).toMatchObject({ standard: 0, move: 1 });
    const attackMessage = { update: vi.fn() } as unknown as ChatMessage;
    await action.postExecute(
      { actor: token, wieldedHand: OFF_HAND_EQUIP_SLOT, isFree: false } as UseWeaponAttackContext,
      { cancelled: false, reason: '', warnings: [], attackMessage }
    );
    expect(getActionEconomy(combatant)).toMatchObject({
      actions: { standard: 0, move: 0 },
      used: { standardAttackUsed: true, fullAttackUsed: true, attackCount: 2 },
    });
    expect(attackMessage.update).toHaveBeenCalledWith({
      'flags.srd35e.attackCard.actionEconomySpent': expect.objectContaining({
        standardActionSpent: false, moveActionSpent: true, attackSequence: true, hand: BOTH_HANDS_EQUIP_SLOT, babSpent: 5,
      }),
    });
  });

  it('does not spend an extra granted standard action on the prepaid charge attack', async () => {
    const { combatant, token } = await buildCharge(16);
    await refundAction(combatant, ['standard']);
    await new TestWeaponAttack().postExecute(
      { actor: token, wieldedHand: MAIN_HAND_EQUIP_SLOT, isFree: false } as UseWeaponAttackContext,
      { cancelled: false, reason: '', warnings: [] }
    );
    expect(getActionEconomy(combatant).actions.standard).toBe(1);
    expect(canUseHandAttack(combatant, MAIN_HAND_EQUIP_SLOT)).toBe(false);
  });

  it('spends only five BAB from the selected hand when opting into TWF', async () => {
    const { combatant, token } = await buildCharge(16);
    await resetActionEconomy(combatant, token.actor as Creature);
    const attackMessage = { update: vi.fn() } as unknown as ChatMessage;
    await new TestWeaponAttack().postExecute(
      { actor: token, wieldedHand: MAIN_HAND_EQUIP_SLOT, isFree: false } as UseWeaponAttackContext,
      { cancelled: false, reason: '', warnings: [], attackMessage, twoWeaponFighting: true }
    );
    expect(getHandBab(combatant, MAIN_HAND_EQUIP_SLOT)).toBe(11);
    expect(getHandBab(combatant, OFF_HAND_EQUIP_SLOT)).toBe(16);
    expect(attackMessage.update).toHaveBeenCalledWith({
      'flags.srd35e.attackCard.actionEconomySpent': expect.objectContaining({ standardActionSpent: true, attackSequence: true, hand: MAIN_HAND_EQUIP_SLOT, babSpent: 5 }),
    });
  });

  it('shares the +6/+1 sequence between hands without TWF and records shared refunds', async () => {
    const { combatant, token } = await buildCharge(6);
    await resetActionEconomy(combatant, token.actor as Creature);
    const action = new TestWeaponAttack();
    const attackMessage = { update: vi.fn() } as unknown as ChatMessage;
    await action.postExecute(
        { actor: token, wieldedHand: MAIN_HAND_EQUIP_SLOT, isFree: false } as UseWeaponAttackContext,
        { cancelled: false, reason: '', warnings: [], twoWeaponFighting: false, attackMessage }
    );
    expect(getHandBab(combatant, MAIN_HAND_EQUIP_SLOT)).toBe(1);
    expect(getHandBab(combatant, OFF_HAND_EQUIP_SLOT)).toBe(1);
    await action.postExecute(
        { actor: token, wieldedHand: OFF_HAND_EQUIP_SLOT, isFree: false } as UseWeaponAttackContext,
        { cancelled: false, reason: '', warnings: [], twoWeaponFighting: false, attackMessage }
    );
    expect(canUseHandAttack(combatant, MAIN_HAND_EQUIP_SLOT)).toBe(false);
    expect(canUseHandAttack(combatant, OFF_HAND_EQUIP_SLOT)).toBe(false);
    expect(attackMessage.update).toHaveBeenLastCalledWith({
      'flags.srd35e.attackCard.actionEconomySpent': expect.objectContaining({
        standardActionSpent: false, moveActionSpent: true, attackSequence: true, hand: BOTH_HANDS_EQUIP_SLOT, babSpent: 5,
      }),
    });
  });

  it.each([false, true])('preserves nonlethal choice and penalty direction for default=%s', async (nonlethalDefault) => {
    const { token } = await buildCharge(6);
    const toggle = createMeleeCombatModifiers(token, undefined, nonlethalDefault, false).find(mod => mod.id === 'nonLethal')!;
    expect(toggle.createRollModifiers(nonlethalDefault, MAIN_HAND_EQUIP_SLOT).attackModifiers).toEqual([]);
    expect(toggle.createRollModifiers(!nonlethalDefault, MAIN_HAND_EQUIP_SLOT).attackModifiers).toEqual([
      expect.objectContaining({
        value: -4,
        label: nonlethalDefault ? 'srd35e.COMBAT.CombatModifiers.Lethal.Label' : 'srd35e.COMBAT.CombatModifiers.NonLethal.Label',
      }),
    ]);
    const noPenalty = createMeleeCombatModifiers(token, undefined, nonlethalDefault, true).find(mod => mod.id === 'nonLethal')!;
    expect(noPenalty.createRollModifiers(!nonlethalDefault, MAIN_HAND_EQUIP_SLOT).attackModifiers).toEqual([]);
  });

  it.each([MAIN_HAND_EQUIP_SLOT, OFF_HAND_EQUIP_SLOT, BOTH_HANDS_EQUIP_SLOT] as const)('spends both BAB pools after one %s attack at top BAB', async (hand) => {
    const { combatant, token } = await buildCharge(16);
    const action = new TestWeaponAttack();
    const context = { actor: token, wieldedHand: hand, isFree: false } as UseWeaponAttackContext;
    const attackMessage = { update: vi.fn() } as unknown as ChatMessage;

    expect(getHandBab(combatant, hand)).toBe(16);
    await action.postExecute(context, { cancelled: false, reason: '', warnings: [], finalHand: hand, attackMessage });

    for (const otherHand of [MAIN_HAND_EQUIP_SLOT, OFF_HAND_EQUIP_SLOT, BOTH_HANDS_EQUIP_SLOT] as const) {
      expect(getHandBab(combatant, otherHand)).toBe(0);
      expect(canUseHandAttack(combatant, otherHand)).toBe(false);
    }
    expect(attackMessage.update).toHaveBeenCalledWith({
      'flags.srd35e.attackCard.actionEconomySpent': expect.objectContaining({ standardActionSpent: false, hand: BOTH_HANDS_EQUIP_SLOT, babSpent: 16 }),
    });
  });

  it.each([{ cancelled: true, isFree: false }, { cancelled: false, isFree: true }])('does not consume the charge attack when %j', async ({ cancelled, isFree }) => {
    const { combatant, token } = await buildCharge(11);
    const action = new TestWeaponAttack();
    await action.postExecute(
      { actor: token, wieldedHand: MAIN_HAND_EQUIP_SLOT, isFree } as UseWeaponAttackContext,
      { cancelled, reason: '', warnings: [] }
    );
    expect(getHandBab(combatant, MAIN_HAND_EQUIP_SLOT)).toBe(11);
    expect(getHandBab(combatant, OFF_HAND_EQUIP_SLOT)).toBe(11);
    expect(getActionEconomy(combatant).used.movedAfterAttack).toBe(false);
  });

  it('detects the charged condition in the melee dialog even without the movement flag', async () => {
    const { combatant, token } = await buildCharge(6);
    await resetActionEconomy(combatant, token.actor as Creature);
    const charge = createMeleeCombatModifiers(token, undefined, false).find(mod => mod.id === 'charge')!;
    expect(charge).toMatchObject({ checked: true, wasAutoDetected: true });
    expect(charge.createRollModifiers(charge.checked, MAIN_HAND_EQUIP_SLOT).attackModifiers).toEqual([
      expect.objectContaining({ id: 'charge', value: 2 }),
    ]);
  });

  it('shows BAB 0 and disables every HUD weapon action after the charge attack', async () => {
    const { combatant, token } = await buildCharge(16);
    const actions = [MAIN_HAND_EQUIP_SLOT, OFF_HAND_EQUIP_SLOT].map((hand) => ({
      id: hand,
      itemId: hand,
      itemUuid: `Item.${hand}`,
      type: WEAPON_ACTION_TYPE.MELEE,
      name: hand,
      img: null,
      isTopLevel: true,
      wieldedHand: hand,
      isSystem: true,
      canBeUsedAsAoO: true,
    }));
    Object.assign(token.actor!.system, { actions: Object.fromEntries(actions.map(action => [action.id, action])) });

    expect(await getWeaponActionChoices(token.actor as Creature, token)).toEqual([
      expect.objectContaining({ label: `${MAIN_HAND_EQUIP_SLOT} (16)`, enabled: true }),
      expect.objectContaining({ label: `${OFF_HAND_EQUIP_SLOT} (16)`, enabled: true }),
    ]);

    await new TestWeaponAttack().postExecute(
      { actor: token, wieldedHand: MAIN_HAND_EQUIP_SLOT, isFree: false } as UseWeaponAttackContext,
      { cancelled: false, reason: '', warnings: [] }
    );

    expect(await getWeaponActionChoices(token.actor as Creature, token)).toEqual([
      expect.objectContaining({ label: `${MAIN_HAND_EQUIP_SLOT} (0)`, enabled: false }),
      expect.objectContaining({ label: `${OFF_HAND_EQUIP_SLOT} (0)`, enabled: false }),
    ]);
    expect(getActionEconomy(combatant).bab).toEqual({ [MAIN_HAND_EQUIP_SLOT]: 0, [OFF_HAND_EQUIP_SLOT]: 0 });
  });
});
