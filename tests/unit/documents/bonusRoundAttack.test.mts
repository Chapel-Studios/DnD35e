import { settleBonusAttack } from '@documents/combat/bonusRoundAttack.mjs';
import { initializeBonusRoundBudget } from '@documents/combat/combatant/bonusRoundBudget.mjs';
import { getActionEconomy } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatantDnd35e } from '@documents/combat/combatant/CombatantDnd35e.mjs';
import type { AttackCardFlags } from '@source/dice/chatCards/attackRollCard/attackRollCard.mjs';
import { undoBonusAttackResolution } from '@source/dice/chatCards/resolutionCard/resolutionCard.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@actors/creature/logic/combatConditionAEs.mjs', () => ({
  applyChargedAE: vi.fn(),
  applyDefensiveFightingAE: vi.fn(),
  applyTotalDefenseAE: vi.fn(),
}));
vi.mock('@source/dice/chatCards/moveActionCard/moveActionCard.mjs', () => ({ syncMovementCardSpend: vi.fn() }));

afterEach(() => vi.unstubAllGlobals());

function setup() {
  const stored: Record<string, unknown> = {};
  const actor = { uuid: 'Actor.attacker', system: { bab: 6 } };
  const target = { uuid: 'Actor.target', testUserPermission: (user: { id: string }) => user.id === 'targetOwner' };
  const token = { uuid: 'Scene.one.Token.one', testUserPermission: (user: { id: string }) => user.id === 'owner' };
  const combatant = {
    id: 'one', actor, token,
    getFlag: (_scope: string, key: string) => foundry.utils.getProperty(stored, key),
    setFlag: async (_scope: string, key: string, value: unknown) => foundry.utils.setProperty(stored, key, structuredClone(value)),
  } as unknown as CombatantDnd35e;
  const round = {
    id: 'sequence', status: 'active', currentRound: 0, currentIndex: 0, revision: 3,
    roundIds: ['budget'], participants: [{ combatantId: 'one' }],
  };
  const combatFlags: Record<string, unknown> = {};
  const combat = {
    started: true, uuid: 'Combat.original', combatants: new Map([['one', combatant]]),
    getFlag: (_scope: string, key: string) => key === 'bonusRounds' ? [round] : foundry.utils.getProperty(combatFlags, key),
    setFlag: async (_scope: string, key: string, value: unknown) => foundry.utils.setProperty(combatFlags, key, structuredClone(value)),
  };
  Object.assign(combatant, { combat });
  foundry.utils.setProperty(combatFlags, 'bonusAttackReceipts.card', {
    status: 'reserved', combatantId: 'one', budgetId: 'budget', sequenceId: 'sequence',
    attackerTokenUuid: token.uuid, attackerActorUuid: actor.uuid, spent: null,
  });
  const flags = {
    hand: 'mainHand', attackerTokenUuid: token.uuid, actionEconomySpent: null,
    targets: [{ actorUuid: target.uuid, resolved: true, hit: false }],
    bonusSettlement: {
      combatUuid: combat.uuid, combatantId: 'one', sequenceId: 'sequence', roundRevision: 3, budgetId: 'budget',
      isFree: false, twoWeaponFighting: false, charge: false, defensiveFighting: false, status: 'pending',
    },
  };
  const message = {
    id: 'card', author: { id: 'owner' }, getFlag: () => flags,
    update: vi.fn(async (data: Record<string, unknown>) => {
      for (const [path, value] of Object.entries(data)) foundry.utils.setProperty(flags, path.replace('flags.dnd35e.attackCard.', ''), value);
    }),
  };
  const gm = { id: 'gm', isGM: true };
  vi.stubGlobal('game', {
    ...game, user: gm, combats: new Map([['original', combat]]), messages: new Map([['card', message]]),
    users: { activeGM: gm, get: (id: string) => id === 'gm' ? gm : { id, isGM: false } },
  });
  vi.stubGlobal('foundry', { ...foundry, utils: {
    ...foundry.utils, fromUuidSync: (uuid: string) => uuid === combat.uuid ? combat : uuid === actor.uuid ? actor : uuid === target.uuid ? target : null,
  } });
  vi.stubGlobal('ui', { notifications: { error: vi.fn() } });
  return { actor, target, combatant, round, flags, message, combatFlags };
}

describe('GM-authoritative bonus attack settlement', () => {
  it('settles competing requests once without spending the normal turn', async () => {
    const { combatant, flags } = setup();
    await initializeBonusRoundBudget(combatant, 'budget', ['standard'], 6);
    await Promise.all([settleBonusAttack('card', 'owner'), settleBonusAttack('card', 'owner')]);
    expect(flags.bonusSettlement.status).toBe('settled');
    expect(flags.actionEconomySpent).toMatchObject({
      standardActionSpent: true, hand: 'bothHands', babSpent: 5, bonusRoundId: 'budget', combatantId: 'one',
    });
    expect(getActionEconomy(combatant, 'budget').actions.standard).toBe(0);
    expect(getActionEconomy(combatant, 'budget').bab.mainHand).toBe(1);
    expect(getActionEconomy(combatant).actions.standard).toBe(1);
  });

  it('rejects non-owners, forged authors, and stale turn revisions', async () => {
    const { combatant, message, round } = setup();
    await initializeBonusRoundBudget(combatant, 'budget', ['standard'], 6);
    await expect(settleBonusAttack('card', 'intruder')).rejects.toThrow('ActionNotAuthorized');
    message.author.id = 'other';
    await expect(settleBonusAttack('card', 'owner')).rejects.toThrow('ActionNotAuthorized');
    message.author.id = 'owner';
    round.revision++;
    await expect(settleBonusAttack('card', 'owner')).rejects.toThrow('ActionTurnChanged');
    expect(getActionEconomy(combatant, 'budget').actions.standard).toBe(1);
    expect(message.update).not.toHaveBeenCalled();
  });

  it('does not trust a player-authored free attack without an authorized grant', async () => {
    const { combatant, flags } = setup();
    await initializeBonusRoundBudget(combatant, 'budget', ['standard'], 6);
    flags.bonusSettlement.isFree = true;
    await expect(settleBonusAttack('card', 'owner')).rejects.toThrow('ActionNotAuthorized');
    await settleBonusAttack('card', 'gm');
    expect(flags.bonusSettlement.status).toBe('settled');
    expect(getActionEconomy(combatant, 'budget').actions.standard).toBe(1);
  });

  it('rejects a new attack after the bonus attack budget is exhausted', async () => {
    const { combatant, flags, combatFlags } = setup();
    await initializeBonusRoundBudget(combatant, 'budget', ['standard', 'move'], 6);
    await settleBonusAttack('card', 'owner');
    flags.bonusSettlement.status = 'pending';
    flags.actionEconomySpent = null;
    const makeMessage = (id: string) => ({
      id, author: { id: 'owner' }, getFlag: () => flags,
      update: async (data: Record<string, unknown>) => {
        for (const [path, value] of Object.entries(data)) foundry.utils.setProperty(flags, path.replace('flags.dnd35e.attackCard.', ''), value);
      },
    });
    (game.messages as unknown as Map<string, unknown>).set('second', makeMessage('second'));
    foundry.utils.setProperty(combatFlags, 'bonusAttackReceipts.second', {
      status: 'reserved', combatantId: 'one', budgetId: 'budget', sequenceId: 'sequence',
      attackerTokenUuid: flags.attackerTokenUuid, attackerActorUuid: 'Actor.attacker', spent: null,
    });
    await settleBonusAttack('second', 'owner');
    flags.bonusSettlement.status = 'pending';
    flags.actionEconomySpent = null;
    (game.messages as unknown as Map<string, unknown>).set('third', makeMessage('third'));
    foundry.utils.setProperty(combatFlags, 'bonusAttackReceipts.third', {
      status: 'reserved', combatantId: 'one', budgetId: 'budget', sequenceId: 'sequence',
      attackerTokenUuid: flags.attackerTokenUuid, attackerActorUuid: 'Actor.attacker', spent: null,
    });
    await expect(settleBonusAttack('third', 'owner')).rejects.toThrow('NoActionAvailable');
    expect(getActionEconomy(combatant, 'budget').bab.mainHand).toBe(0);
  });

  it('leaves interrupted settlement locked against double spending', async () => {
    const { combatant, flags, message } = setup();
    await initializeBonusRoundBudget(combatant, 'budget', ['standard'], 6);
    const update = message.update.getMockImplementation()!;
    message.update.mockImplementation(async data => {
      if (data['flags.dnd35e.attackCard.bonusSettlement.status'] === 'settled') throw new Error('card update failed');
      await update(data);
    });

    await expect(settleBonusAttack('card', 'owner')).rejects.toThrow('card update failed');
    expect(flags.bonusSettlement.status).toBe('processing');
    await expect(settleBonusAttack('card', 'owner')).rejects.toThrow('AttackRecoveryRequired');
    expect(getActionEconomy(combatant, 'budget').actions.standard).toBe(0);
    expect(ui.notifications.error).toHaveBeenCalled();
  });

  it('rejects a forged settled card and a forged spend on a genuine receipt', async () => {
    const { actor, target, combatant, flags, message } = setup();
    await initializeBonusRoundBudget(combatant, 'budget', ['standard'], 6);
    flags.bonusSettlement.status = 'settled';
    await expect(settleBonusAttack('card', 'owner')).rejects.toThrow('AttackRecoveryRequired');
    flags.bonusSettlement.status = 'pending';
    await settleBonusAttack('card', 'owner');
    const source = message.getFlag() as unknown as AttackCardFlags;
    const forgedSpend = { ...source.actionEconomySpent!, babSpent: 20 };
    source.actionEconomySpent = forgedSpend;
    const data = {
      attackerUuid: actor.uuid, attackerTokenUuid: flags.attackerTokenUuid, targetUuid: target.uuid,
      hit: false, applied: false, appliedAmount: 0, undone: false, attackMessageId: message.id,
      actionEconomySpent: forgedSpend,
    };
    (game.messages as unknown as Map<string, unknown>).set('resolution', { getFlag: () => data });
    await expect(undoBonusAttackResolution('resolution', 'targetOwner')).rejects.toThrow('ActionNotAuthorized');
    expect(getActionEconomy(combatant, 'budget').actions.standard).toBe(0);
  });

  it('refunds the source attack only once across multiple resolution cards', async () => {
    const { actor, target, combatant, flags } = setup();
    await initializeBonusRoundBudget(combatant, 'budget', ['standard'], 6);
    await settleBonusAttack('card', 'owner');
    function resolution(id: string) {
      const data: Record<string, unknown> = {
        attackerUuid: actor.uuid, attackerTokenUuid: flags.attackerTokenUuid, targetUuid: target.uuid,
        hit: false, applied: false, appliedAmount: 0, undone: false, acBreakdown: [],
        damageTotal: null, damageModifierList: [], attackMessageId: 'card', actionEconomySpent: flags.actionEconomySpent,
      };
      return {
        id, rolls: [], getFlag: () => data,
        update: vi.fn(async (update: Record<string, unknown>) => {
          Object.assign(data, update['flags.dnd35e.resolutionCard']);
        }),
      };
    }
    const first = resolution('resolution1');
    const second = resolution('resolution2');
    (game.messages as unknown as Map<string, unknown>).set(first.id, first);
    (game.messages as unknown as Map<string, unknown>).set(second.id, second);
    await expect(undoBonusAttackResolution(first.id, 'intruder')).rejects.toThrow('ActionNotAuthorized');
    const outcomes = await Promise.allSettled([
      undoBonusAttackResolution(first.id, 'targetOwner'),
      undoBonusAttackResolution(second.id, 'targetOwner'),
    ]);
    expect(outcomes.map(outcome => outcome.status)).toEqual(['fulfilled', 'rejected']);
    expect(getActionEconomy(combatant, 'budget').actions.standard).toBe(1);
    expect(getActionEconomy(combatant, 'budget').bab.mainHand).toBe(6);
    expect(flags).toMatchObject({ bonusRefundStatus: 'completed' });
    Object.assign(flags, { bonusRefundStatus: null });
    await expect(undoBonusAttackResolution(second.id, 'targetOwner')).rejects.toThrow('ActionNotAuthorized');
    expect(getActionEconomy(combatant, 'budget').actions.standard).toBe(1);
  });
});
