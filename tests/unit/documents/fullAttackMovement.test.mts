import type { ActorSrd35e } from '@actors/baseActor/index.mjs';
import type { Creature } from '@actors/creature/index.mjs';
import type { TokenMovementOperation } from '@client/documents/_types.mjs';
import type { DatabaseUpdateOperation } from '@common/abstract/_types.mjs';
import { MAIN_HAND_EQUIP_SLOT, OFF_HAND_EQUIP_SLOT, type WieldedHand } from '@constants/equipmentSlots.mjs';
import type { BonusRound } from '@documents/combat/bonusRounds.mjs';
import { initializeBonusRoundBudget } from '@documents/combat/combatant/bonusRoundBudget.mjs';
import { canUseHandAttack, getActionEconomy, refundAttackAction, resetActionEconomy, setActionEconomy, spendAction, spendAttackAction, spendHandBab } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatantSrd35e } from '@documents/combat/combatant/CombatantSrd35e.mjs';
import { getMovementSession, setMovementSession } from '@documents/combat/combatant/movementSession.mjs';
import type { SceneSrd35e } from '@scene/SceneSrd35e.mjs';
import { TokenDocumentSrd35e } from '@scene/tokenDocument/TokenDocumentSrd35e.mjs';
import { upsertMoveActionCard } from '@source/dice/index.mjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@settings/index.mjs', () => ({
  useSettingsStore: () => ({
    measurement: { convertToLocalizedDistance: (value: number) => value * 5 },
  }),
}));

vi.mock('@source/dice/index.mjs', () => ({
  buildMoveActionCard: vi.fn().mockResolvedValue('full-round-card'),
  buildMoveActionCardContent: vi.fn(),
  upsertMoveActionCard: vi.fn().mockResolvedValue('movement-card'),
}));

class TestTokenDocument extends TokenDocumentSrd35e {
  recordedIds: string[] = [];
  completeMovement(action: string, cost: number, isUndo = false, movementId = 'movement'): void {
    const operation: Partial<DatabaseUpdateOperation<SceneSrd35e | null>> & { isUndo: boolean } = { isUndo };
    const recorded = this.recordedIds.map(id => ({ movementId: id }));
    if (!isUndo && !this.recordedIds.includes(movementId)) this.recordedIds.push(movementId);
    this._onUpdateMovement({
      id: movementId,
      origin: { x: 0, y: 0, elevation: 0 },
      passed: { cost, waypoints: [{ action }] },
      history: { recorded: { waypoints: recorded } },
    } as unknown as DeepReadonly<TokenMovementOperation>, operation, { id: game.user?.id } as User);
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(TokenDocument.prototype, '_onUpdateMovement', { configurable: true, value: vi.fn() });
});

afterEach(() => {
  Reflect.deleteProperty(TokenDocument.prototype, '_onUpdateMovement');
  vi.unstubAllGlobals();
});

async function buildTurn(bab = 11) {
  const actor = { system: { bab, aooCount: 1, speed: { land: 6 } } } as unknown as Creature;
  const flags: Record<string, unknown> = {};
  const combatant = {
    getFlag: (_scope: string, key: string) => flags[key],
    setFlag: async (_scope: string, key: string, value: unknown) => { flags[key] = value; },
  } as unknown as CombatantSrd35e;
  const token = new TestTokenDocument();
  Object.assign(token, { id: 'attacker', actor: actor as ActorSrd35e, movementHistory: [] });
  vi.stubGlobal('game', { ...game, combat: { started: true, getFlag: () => undefined, getCombatantsByToken: () => [combatant] } });
  await resetActionEconomy(combatant, actor);

  async function move(cost: number, action = 'walk', movementId = 'movement') {
    const expectedCost = getMovementSession(combatant).cumulativeCost + cost;
    token.completeMovement(action, cost, false, movementId);
    await vi.waitFor(() => expect(getMovementSession(combatant).cumulativeCost).toBe(expectedCost));
  }

  async function attack(hand: WieldedHand = MAIN_HAND_EQUIP_SLOT) {
    expect(canUseHandAttack(combatant, hand)).toBe(true);
    const spent = await spendAttackAction(combatant);
    expect(spent).not.toBeNull();
    await spendHandBab(combatant, hand, 5);
    return spent!;
  }

  return { actor, combatant, token, move, attack };
}

describe('automatic five-foot steps', () => {
  it('reserves the move action for an ordinary 5-foot walk without provoking', async () => {
    const { combatant, move } = await buildTurn();
    await move(5);
    expect(getMovementSession(combatant)).toMatchObject({ category: 'step', spentTiers: ['move'] });
    expect(getActionEconomy(combatant).actions).toMatchObject({ move: 0, standard: 1 });
    expect(upsertMoveActionCard).toHaveBeenLastCalledWith(combatant, expect.anything(), 'fiveFootStep',
      expect.objectContaining({ provokes: false, budget: 5, cost: 5 }), expect.anything(), null);
  });

  describe('bonus movement accounting', () => {
    async function setup() {
      const actor = { system: { bab: 3, aooCount: 1, speed: { land: 6 }, size: 'medium' } } as unknown as Creature;
      const flags: Record<string, unknown> = {};
      const nestedFlag = (store: Record<string, unknown>) => ({
        getFlag: (_scope: string, key: string) => key.split('.').reduce<unknown>((node, part) =>
          node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined, store),
        setFlag: async (_scope: string, key: string, value: unknown) => {
          const parts = key.split('.');
          const last = parts.pop()!;
          let node = store;
          for (const part of parts) {
            node[part] ??= {};
            node = node[part] as Record<string, unknown>;
          }
          node[last] = structuredClone(value);
        },
      });
      const token = new TestTokenDocument();
      Object.assign(token, { id: 'attacker', uuid: 'Scene.scene.Token.attacker', actor, movementHistory: [] });
      const combatant = { id: 'combatant', token, actor, ...nestedFlag(flags) } as unknown as CombatantSrd35e;
      const round: BonusRound = {
        id: 'first', status: 'active', currentRound: 0, currentIndex: 0, revision: 0,
        roundIds: ['first', 'second'],
        participants: [{ combatantId: combatant.id, grants: ['move'], statuses: ['pending', 'pending'] }],
      };
      const combatFlags = nestedFlag({});
      const combat = {
        uuid: 'Combat.original', started: true,
        getFlag: (scope: string, key: string) => key === 'bonusRounds' ? [round] : combatFlags.getFlag(scope, key),
        setFlag: combatFlags.setFlag,
        getCombatantsByToken: (id: string) => id === token.id ? [combatant] : [],
      };
      Object.assign(combatant, { combat });
      vi.stubGlobal('game', {
        ...game, combat, combats: { contents: [combat] },
        user: { id: 'gm', isGM: true }, users: { activeGM: { id: 'gm' } },
      });
      vi.stubGlobal('ui', { notifications: { warn: vi.fn() } });
      await resetActionEconomy(combatant, actor);
      return { actor, combatant, token, round, combat };
    }

    it.each(['move', 'standard'] as const)('spends a %s grant without changing the normal turn', async grant => {
      const { combatant, token, round } = await setup();
      round.participants[0].grants = [grant];
      await initializeBonusRoundBudget(combatant, 'first', [grant], 3);
      const normal = getActionEconomy(combatant);
      token.completeMovement('walk', 10, false, 'bonusMove');
      await vi.waitFor(() => expect(getMovementSession(combatant, 'first').cumulativeCost).toBe(10));
      expect(getActionEconomy(combatant, 'first').actions[grant]).toBe(0);
      expect(getActionEconomy(combatant)).toEqual(normal);
      expect(getMovementSession(combatant).cumulativeCost).toBe(0);
    });

    it('does not spend a normal action for a non-current participant or AoO-only grant', async () => {
      const { combatant, token, round } = await setup();
      await initializeBonusRoundBudget(combatant, 'first', ['aoo'], 3);
      round.participants[0].grants = ['aoo'];
      token.completeMovement('walk', 10);
      await vi.waitFor(() => expect(ui.notifications.warn).toHaveBeenCalledWith('srd35e.COMBAT.BONUS_ROUND.NoMovementGrant'));
      round.currentIndex = null;
      token.completeMovement('walk', 10);
      await vi.waitFor(() => expect(ui.notifications.warn).toHaveBeenCalledWith('srd35e.COMBAT.BONUS_ROUND.NotCurrentParticipant'));
      expect(getActionEconomy(combatant).actions.move).toBe(1);
      expect(getMovementSession(combatant, 'first').cumulativeCost).toBe(0);
    });

    it('reconciles multiple budgets after the sequence ends and another combat is selected', async () => {
      const { combatant, token, round } = await setup();
      await initializeBonusRoundBudget(combatant, 'first', ['move'], 3);
      await initializeBonusRoundBudget(combatant, 'second', ['move'], 3);
      token.completeMovement('walk', 10, false, 'one');
      await vi.waitFor(() => expect(getMovementSession(combatant, 'first').cumulativeCost).toBe(10));
      round.currentRound = 1;
      token.completeMovement('walk', 10, false, 'two');
      await vi.waitFor(() => expect(getMovementSession(combatant, 'second').cumulativeCost).toBe(10));
      round.status = 'completed';
      Object.assign(token, { movementHistory: [] });
      vi.stubGlobal('game', { ...game, combat: { started: true, getFlag: () => undefined, getCombatantsByToken: () => [] } });
      token.completeMovement('walk', 0, true);
      await vi.waitFor(() => expect(getMovementSession(combatant, 'second').cumulativeCost).toBe(0));
      expect(getMovementSession(combatant, 'first').cumulativeCost).toBe(0);
      expect(getActionEconomy(combatant, 'first').actions.move).toBe(1);
      expect(getActionEconomy(combatant, 'second').actions.move).toBe(1);
      expect(getActionEconomy(combatant).actions.move).toBe(1);
    });

    it('tracks and refunds each of two full-round grants independently', async () => {
      const { combatant, token, round } = await setup();
      round.participants[0].grants = ['fullRound', 'standard', 'move'];
      await initializeBonusRoundBudget(combatant, 'first', round.participants[0].grants, 3);
      await initializeBonusRoundBudget(combatant, 'second', round.participants[0].grants, 3);
      token.completeMovement('withdraw', 10, false, 'one');
      await vi.waitFor(() => expect(getMovementSession(combatant, 'first').fullRoundMoves.length).toBe(1));
      token.completeMovement('withdraw', 10, false, 'two');
      await vi.waitFor(() => expect(getMovementSession(combatant, 'first').fullRoundMoves.length).toBe(2));
      Object.assign(token, { movementHistory: [{ movementId: 'one', action: 'withdraw', cost: 10 }] });
      token.completeMovement('walk', 0, true);
      await vi.waitFor(() => expect(getMovementSession(combatant, 'first').fullRoundMoves.length).toBe(1));
      expect(getActionEconomy(combatant, 'first').actions).toMatchObject({ move: 1, standard: 1 });
      expect(getMovementSession(combatant, 'first').fullRoundMoves[0].movementId).toBe('one');
    });

    it('does not remove the actor charge while another budget still owns it', async () => {
      const { actor, combatant, token } = await setup();
      await initializeBonusRoundBudget(combatant, 'first', ['fullRound'], 3);
      await initializeBonusRoundBudget(combatant, 'second', ['fullRound'], 3);
      const toggleStatusEffect = vi.fn();
      Object.assign(actor, { toggleStatusEffect });
      const normal = getActionEconomy(combatant);
      normal.used.chargedThisTurn = true;
      await setActionEconomy(combatant, normal);
      const bonus = getActionEconomy(combatant, 'first');
      bonus.used.chargedThisTurn = true;
      await setActionEconomy(combatant, bonus, 'first');
      await setMovementSession(combatant, {
        ...getMovementSession(combatant, 'first'),
        fullRoundMoves: [{ movementId: 'charge', spentTiers: [], messageId: null, charged: true }],
      }, 'first');
      token.recordedIds = ['charge'];
      token.completeMovement('walk', 0, true);
      await vi.waitFor(() => expect(getActionEconomy(combatant, 'first').used.chargedThisTurn).toBe(false));
      expect(getActionEconomy(combatant).used.chargedThisTurn).toBe(true);
      expect(toggleStatusEffect).not.toHaveBeenCalled();
    });
  });

  it('upgrades additional walking to normal movement and removes protection for the initial step', async () => {
    const { combatant, move } = await buildTurn();
    await move(5);
    await move(5);
    expect(getMovementSession(combatant)).toMatchObject({ category: 'normal', spentTiers: ['move'], stepProtectionLost: true });
    expect(getActionEconomy(combatant).actions).toMatchObject({ move: 0, standard: 1 });
    expect(upsertMoveActionCard).toHaveBeenLastCalledWith(combatant, expect.anything(), 'walk',
      expect.objectContaining({ provokes: true, stepProtectionLost: true, overBudget: false }), expect.anything(), 'movement-card');
    await move(25);
    expect(getActionEconomy(combatant).actions).toMatchObject({ move: 0, standard: 0 });
    expect(upsertMoveActionCard).toHaveBeenLastCalledWith(combatant, expect.anything(), 'doubleMove',
      expect.objectContaining({ provokes: true, stepProtectionLost: true, budget: 60 }), expect.anything(), 'movement-card');
  });

  it('does not extend the explicit five-foot-step mode', async () => {
    const { move } = await buildTurn();
    await move(5, 'fiveFootStep');
    await move(5, 'fiveFootStep');
    expect(upsertMoveActionCard).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), 'fiveFootStep',
      expect.objectContaining({ overBudget: true, overBudgetReason: 'fiveFootStep', budget: 5 }), expect.anything(), 'movement-card');
  });

  it('does not classify crawling as a protected step', async () => {
    const { combatant, move } = await buildTurn();
    await move(5, 'crawl');
    expect(getMovementSession(combatant).category).toBe('normal');
    expect(upsertMoveActionCard).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), 'crawl',
      expect.objectContaining({ provokes: true }), expect.anything(), null);
  });

  it('reclassifies a native Undo back to 5 feet as a protected step', async () => {
    const { combatant, token, move } = await buildTurn();
    await move(5, 'walk', 'first');
    await move(5, 'walk', 'second');
    Object.assign(token, { movementHistory: [{ movementId: 'first', action: 'walk', cost: 5 }] });
    token.completeMovement('walk', 0, true);
    await vi.waitFor(() => expect(getMovementSession(combatant).cumulativeCost).toBe(5));
    expect(getMovementSession(combatant)).toMatchObject({ category: 'step', stepProtectionLost: false, spentTiers: ['move'] });
  });

  it('reconciles only movement belonging to this session after native Undo', async () => {
    const { combatant, token, move } = await buildTurn();
    await move(20, 'walk', 'first');
    await move(20, 'walk', 'second');
    expect(getActionEconomy(combatant).actions).toMatchObject({ move: 0, standard: 0 });

    Object.assign(token, { movementHistory: [
      { movementId: 'first', action: 'walk', cost: 20 },
      { movementId: 'otherBudget', action: 'walk', cost: 30 },
    ] });
    token.completeMovement('walk', 0, true);
    await vi.waitFor(() => expect(getMovementSession(combatant).cumulativeCost).toBe(20));
    expect(getMovementSession(combatant).movementIds).toEqual(['first']);
    expect(getActionEconomy(combatant).actions).toMatchObject({ move: 0, standard: 1 });
  });

  it('refunds the session when only another budget has recorded movement remaining', async () => {
    const { combatant, token, move } = await buildTurn();
    await move(20, 'walk', 'owned');
    Object.assign(token, { movementHistory: [{ movementId: 'otherBudget', action: 'walk', cost: 20 }] });
    token.completeMovement('walk', 0, true);
    await vi.waitFor(() => expect(getMovementSession(combatant).cumulativeCost).toBe(0));
    expect(getActionEconomy(combatant).actions).toMatchObject({ move: 1, standard: 1 });
  });

  it('retains a surviving full-round move when the ordinary session is undone', async () => {
    const { combatant, token, move } = await buildTurn();
    await move(20, 'walk', 'ordinary');
    const fullRoundMove = { movementId: 'charge', spentTiers: ['move', 'standard'] as const, messageId: null, charged: true };
    await setMovementSession(combatant, {
      ...getMovementSession(combatant),
      fullRoundMoves: [{ ...fullRoundMove, spentTiers: [...fullRoundMove.spentTiers] }],
    });
    Object.assign(token, { movementHistory: [{ movementId: 'charge', action: 'charge', cost: 30 }] });
    token.completeMovement('walk', 0, true);
    await vi.waitFor(() => expect(getMovementSession(combatant).cumulativeCost).toBe(0));
    expect(getMovementSession(combatant).fullRoundMoves).toEqual([fullRoundMove]);
  });
});

describe('full attack promotion', () => {
  it('spends standard on the first attack, move on the second, and nothing on later iteratives', async () => {
    const { combatant, attack } = await buildTurn(16);
    const first = await attack();
    expect(first).toMatchObject({ standardActionSpent: true });
    expect(getActionEconomy(combatant).actions).toMatchObject({ standard: 0, move: 1 });
    const second = await attack();
    expect(second).toMatchObject({ standardActionSpent: false, moveActionSpent: true });
    expect(getActionEconomy(combatant).used.fullAttackUsed).toBe(true);
    expect(getActionEconomy(combatant).actions).toMatchObject({ standard: 0, move: 0 });
    expect(await attack()).toEqual({ standardActionSpent: false, attackSequence: true });
    expect(getActionEconomy(combatant).bab[MAIN_HAND_EQUIP_SLOT]).toBe(1);
  });

  it('requires full attack promotion even for the other hand at BAB +1', async () => {
    const { combatant, attack } = await buildTurn(1);
    await attack();
    expect(getActionEconomy(combatant).bab).toEqual({ [MAIN_HAND_EQUIP_SLOT]: 0, [OFF_HAND_EQUIP_SLOT]: 1 });
    await attack(OFF_HAND_EQUIP_SLOT);
    expect(getActionEconomy(combatant).actions).toMatchObject({ standard: 0, move: 0 });
    expect(getActionEconomy(combatant).used.fullAttackUsed).toBe(true);
  });

  it('cannot promote after ordinary movement or a non-movement move-action spend', async () => {
    const turn = await buildTurn();
    await turn.move(10);
    await turn.attack();
    expect(canUseHandAttack(turn.combatant, MAIN_HAND_EQUIP_SLOT)).toBe(false);
    expect(canUseHandAttack(turn.combatant, OFF_HAND_EQUIP_SLOT)).toBe(false);
    expect(await spendAttackAction(turn.combatant)).toBeNull();

    const other = await buildTurn();
    await spendAction(other.combatant, ['move']);
    await other.attack();
    expect(canUseHandAttack(other.combatant, OFF_HAND_EQUIP_SLOT)).toBe(false);
  });

  it.each(['walk', 'fiveFootStep'])('reassigns a %s step reservation to the full attack', async (action) => {
    const { combatant, move, attack } = await buildTurn();
    await move(5, action);
    await attack();
    const second = await attack(OFF_HAND_EQUIP_SLOT);
    expect(second).toMatchObject({ moveActionSpent: true, attackSequence: true });
    expect(getMovementSession(combatant)).toMatchObject({ category: 'step', spentTiers: [] });
    expect(getActionEconomy(combatant).actions).toMatchObject({ standard: 0, move: 0 });
    await refundAttackAction(combatant, second);
    expect(getMovementSession(combatant).spentTiers).toEqual(['move']);
    expect(getActionEconomy(combatant).used.fullAttackUsed).toBe(false);
    expect(getActionEconomy(combatant).actions.move).toBe(0);
  });

  it('allows one protected step after a full attack, but flags extending it as unaffordable', async () => {
    const { combatant, move, attack } = await buildTurn();
    await attack();
    const second = await attack(OFF_HAND_EQUIP_SLOT);
    await move(5);
    expect(getMovementSession(combatant)).toMatchObject({ category: 'step', spentTiers: [] });
    expect(upsertMoveActionCard).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), 'fiveFootStep',
      expect.objectContaining({ provokes: false, overBudget: false }), expect.anything(), null);
    await refundAttackAction(combatant, second);
    expect(getMovementSession(combatant).spentTiers).toEqual(['move']);
    expect(getActionEconomy(combatant).actions.move).toBe(0);
    await attack(OFF_HAND_EQUIP_SLOT);
    await move(5);
    expect(upsertMoveActionCard).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), 'walk',
      expect.objectContaining({ overBudget: true, overBudgetReason: 'insufficientActions', provokes: true, stepProtectionLost: true }),
      expect.anything(), 'movement-card');
  });

  it('native Undo of a step after a full attack does not refund its move action', async () => {
    const { combatant, token, move, attack } = await buildTurn();
    await attack();
    await attack(OFF_HAND_EQUIP_SLOT);
    await move(5);
    token.completeMovement('walk', 0, true);
    await vi.waitFor(() => expect(getMovementSession(combatant).category).toBeNull());
    expect(getActionEconomy(combatant).actions).toMatchObject({ standard: 0, move: 0 });
  });

  it('does not unlock BAB-funded attacks after spending standard on something else', async () => {
    const { combatant } = await buildTurn();
    await spendAction(combatant, ['standard']);
    expect(canUseHandAttack(combatant, MAIN_HAND_EQUIP_SLOT)).toBe(false);
    expect(await spendAttackAction(combatant)).toBeNull();
  });

  it('refunds sequence costs correctly even when an earlier attack is undone first', async () => {
    const { combatant, attack } = await buildTurn(16);
    const first = await attack();
    const second = await attack(OFF_HAND_EQUIP_SLOT);
    const third = await attack();
    await refundAttackAction(combatant, first);
    expect(getActionEconomy(combatant)).toMatchObject({
      actions: { standard: 0, move: 0 }, used: { attackCount: 2, fullAttackUsed: true },
    });
    await refundAttackAction(combatant, second);
    expect(getActionEconomy(combatant)).toMatchObject({
      actions: { standard: 0, move: 1 }, used: { attackCount: 1, fullAttackUsed: false },
    });
    await refundAttackAction(combatant, third);
    expect(getActionEconomy(combatant)).toMatchObject({
      actions: { standard: 1, move: 1 }, used: { attackCount: 0, standardAttackUsed: false },
    });
  });

  it('refunds the move after undoing the step before undoing the promoted attack', async () => {
    const { combatant, token, move, attack } = await buildTurn();
    await move(5);
    await attack();
    const second = await attack(OFF_HAND_EQUIP_SLOT);
    token.completeMovement('walk', 0, true);
    await vi.waitFor(() => expect(getMovementSession(combatant).category).toBeNull());
    await refundAttackAction(combatant, second);
    expect(getActionEconomy(combatant).actions).toMatchObject({ standard: 0, move: 1 });
  });
});
