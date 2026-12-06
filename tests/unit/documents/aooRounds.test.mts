import { Creature } from '@actors/creature/Creature.mjs';
import { isAoOOpportunityAvailable } from '@documents/combat/aoo/eligibility.mjs';
import type { AoOProvocation } from '@documents/combat/aoo/provocations.mjs';
import { persistAoOProvocations, reconcileStandingProvocations, respondToAoOCard } from '@documents/combat/aoo/rounds.mjs';
import { activateBonusRound, advanceActiveBonusRound, createPendingBonusRound, editPendingBonusRound, endActiveBonusRound, getActiveBonusBudgetId, getActiveBonusRound, getBonusRounds, rewindActiveBonusRound, runBonusRoundTask, skipActiveBonusTurn } from '@documents/combat/bonusRoundStore.mjs';
import { getBonusRoundBudget } from '@documents/combat/combatant/bonusRoundBudget.mjs';
import { spendAction } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatantSrd35e } from '@documents/combat/combatant/CombatantSrd35e.mjs';
import { getMovementSession, setMovementSession } from '@documents/combat/combatant/movementSession.mjs';
import type { CombatSrd35e } from '@documents/combat/CombatSrd35e.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@source/dice/chatCards/aooCard/aooCard.mjs', () => ({ createAoOCard: vi.fn(async () => {}) }));

function setup() {
  const scene = { id: 'scene' };
  const flags: Record<string, unknown> = {};
  const pools = { first: 1, second: 1, mover: 1 };
  const combatants = new Map<string, CombatantSrd35e>();
  const combat = {
    id: 'combat', started: true, scene,
    combatants,
    getFlag: (_scope: string, key: string) => foundry.utils.getProperty(flags, key),
    setFlag: async (_scope: string, key: string, value: unknown) => { foundry.utils.setProperty(flags, key, structuredClone(value)); },
    update: async (changes: Record<string, unknown>) => {
      for (const [path, value] of Object.entries(changes)) {
        foundry.utils.setProperty(flags, path.replace('flags.srd35e.', ''), structuredClone(value));
      }
    },
  } as unknown as CombatSrd35e;
  for (const id of ['first', 'second', 'mover'] as const) {
    const actor = Object.defineProperties(Object.create(Creature.prototype), {
      system: { value: { bab: 4, aooCount: 1, actions: { attack: { isTopLevel: true, canBeUsedAsAoO: true } } } },
      statuses: { value: new Set<string>() },
    });
    combatants.set(id, {
      id, combat, actor,
      token: { uuid: `Scene.scene.Token.${id}`, parent: scene, disposition: id === 'mover' ? 1 : -1 },
      testUserPermission: (user: { id: string }) => user.id === id,
      getFlag: () => ({ actions: { aoo: pools[id] } }),
    } as unknown as CombatantSrd35e);
  }
  const position = { x: 0, y: 0, elevation: 0, width: 1, height: 1 };
  const record: AoOProvocation = {
    id: 'move', kind: 'movement', round: 1, state: 'pending', provokerCombatantId: 'mover',
    provokerTokenUuid: 'Scene.scene.Token.mover', bonusBudgetId: null, segments: [],
    opportunities: ['second', 'first'].map((id, index) => ({
      combatantId: id, tokenUuid: `Scene.scene.Token.${id}`, pathIndex: index, initiativeOrder: index,
      movementId: 'move', position, reactorPosition: position,
    })),
  };
  let nextId = 0;
  const identity = { combatId: combat.id, roundId: 'round1' };
  const message = { author: { isGM: true }, getFlag: () => identity };
  const standingFlags = { undone: false };
  const standingMessage = { getFlag: () => standingFlags };
  vi.stubGlobal('game', {
    ...game, user: { id: 'gm', isGM: true }, combats: new Map([[combat.id, combat]]),
    users: { activeGM: { id: 'gm' }, get: (id: string) => ({ id, isGM: id === 'gm' }) },
    messages: { get: (id: string) => id === record.id ? standingMessage : message },
  });
  vi.stubGlobal('foundry', { ...foundry, utils: { ...foundry.utils, randomID: () => `round${++nextId}` } });
  vi.stubGlobal('CONST', { ...CONST, TOKEN_DISPOSITIONS: { FRIENDLY: 1, HOSTILE: -1 } });
  const persist = () => runBonusRoundTask(combat, () => persistAoOProvocations(combat, [record]));
  return { combat, combatants, pools, record, persist, identity, message, standingFlags };
}

afterEach(() => vi.unstubAllGlobals());

describe('AoO invitation rounds', () => {
  it('serializes multiple owners with simultaneous start clicks against one original invitation', async () => {
    const { combat, persist } = setup();
    await persist();
    const responses = await Promise.allSettled([
      respondToAoOCard('card', 'first', true, 'first'),
      respondToAoOCard('card', 'second', true, 'second'),
      respondToAoOCard('card', null, false, 'gm'),
      respondToAoOCard('card', null, false, 'gm'),
    ]);
    expect(responses.map(response => response.status)).toEqual(['fulfilled', 'fulfilled', 'fulfilled', 'rejected']);
    expect(getBonusRounds(combat)).toMatchObject([{
      id: 'round1', status: 'active', participants: [{ combatantId: 'second' }, { combatantId: 'first' }],
    }]);
  });

  it('rechecks ownership after a response waits in the combat queue', async () => {
    const { combat, combatants, persist } = setup();
    await persist();
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const blocker = runBonusRoundTask(combat, async () => { await gate; });
    const response = respondToAoOCard('card', 'first', true, 'first');
    Object.assign(combatants.get('first')!, { testUserPermission: () => false });
    release();
    await blocker;
    await expect(response).rejects.toThrow('cannot respond');
    expect(getBonusRounds(combat)[0].aoo?.optedIn).toEqual([]);
  });

  it('invalidates an undone standing action immediately and persists cancellation idempotently', async () => {
    const { combat, record, persist, standingFlags } = setup();
    record.kind = 'standUp';
    await persist();
    await respondToAoOCard('card', 'first', true, 'first');
    standingFlags.undone = true;
    await expect(respondToAoOCard('card', 'second', true, 'second')).rejects.toThrow('cannot respond');
    await expect(respondToAoOCard('card', null, false, 'gm')).rejects.toThrow('no longer available');
    await runBonusRoundTask(combat, () => reconcileStandingProvocations(combat));
    await runBonusRoundTask(combat, () => reconcileStandingProvocations(combat));
    expect(combat.getFlag('srd35e', 'aooProvocations')).toMatchObject([{ id: record.id, state: 'cancelled' }]);
    expect(getBonusRounds(combat)[0]).toMatchObject({ status: 'pending', aoo: { optedIn: ['first'] } });
  });

  it('blocks an undone ranged attack before cleanup and persists its cancellation', async () => {
    const { combat, record, persist } = setup();
    record.kind = 'ranged';
    record.attackMessageId = 'attack';
    record.attackAttemptId = 'attempt1';
    const attack = { attackAttemptId: 'attempt1', replayAvailable: false, lastResolutionMessageId: 'resolution' };
    const resolution = { attackAttemptId: 'attempt1', undone: false, operationStatus: 'idle' };
    const originalMessages = game.messages;
    vi.stubGlobal('game', { ...game, messages: { get: (id: string) =>
      id === 'attack' ? { getFlag: () => attack }
        : id === 'resolution' ? { getFlag: () => resolution }
          : originalMessages.get(id) } });
    await persist();
    await respondToAoOCard('card', 'first', true, 'first');
    resolution.operationStatus = 'undoing';
    await expect(respondToAoOCard('card', 'second', true, 'second')).rejects.toThrow('cannot respond');
    resolution.undone = true;
    await runBonusRoundTask(combat, () => reconcileStandingProvocations(combat));
    expect(combat.getFlag('srd35e', 'aooProvocations')).toMatchObject([{ state: 'cancelled' }]);
  });

  it.each(['removed', 'replaced', 'provoker', 'disposition', 'scene', 'index'] as const)(
    'rejects a stale %s opportunity at start without spending or activating',
    async change => {
      const { combat, combatants, pools, persist } = setup();
      await persist();
      await respondToAoOCard('card', 'first', true, 'first');
      const first = combatants.get('first')!;
      if (change === 'removed') combatants.delete('first');
      if (change === 'replaced') Object.assign(first.token!, { uuid: 'Scene.scene.Token.replacement' });
      if (change === 'provoker') combatants.delete('mover');
      if (change === 'disposition') Object.assign(first.token!, { disposition: 1 });
      if (change === 'scene') Object.assign(first.token!, { parent: { id: 'other' } });
      if (change === 'index' && first.actor instanceof Creature) first.actor.system.actions = {};
      await expect(respondToAoOCard('card', null, false, 'gm')).rejects.toThrow('No opted-in combatants');
      expect(getBonusRounds(combat)[0].status).toBe('pending');
      expect(pools.first).toBe(1);
    }
  );

  it('starts a source-bound child and resumes its parent without resetting spent budgets or movement', async () => {
    const { combat, record, persist, identity } = setup();
    const parentId = await createPendingBonusRound(combat, [{ combatantId: 'mover', grants: ['move'] }], 2);
    await activateBonusRound(combat, parentId);
    await advanceActiveBonusRound(combat, parentId);
    const parent = structuredClone(getActiveBonusRound(combat)!);
    const budgetId = parent.roundIds[1];
    const mover = combat.combatants.get('mover')!;
    await spendAction(mover, ['move'], budgetId);
    await setMovementSession(mover, {
      ...getMovementSession(mover, budgetId), category: 'normal', cumulativeCost: 15, movementIds: ['move'], spentTiers: ['move'],
    }, budgetId);
    const spentBudget = structuredClone(getBonusRoundBudget(mover, budgetId));
    record.bonusBudgetId = budgetId;
    await persist();
    const child = getBonusRounds(combat).find(round => round.aoo)!;
    identity.roundId = child.id;
    await respondToAoOCard('card', 'first', true, 'gm');
    await respondToAoOCard('card', null, false, 'gm');
    expect(getActiveBonusRound(combat)).toMatchObject({ id: child.id, parentId });
    expect(getActiveBonusBudgetId(combat, 'mover')).toBeNull();
    expect(getBonusRounds(combat)[0]).toEqual({ ...parent, status: 'suspended', revision: parent.revision + 1 });
    await expect(advanceActiveBonusRound(combat, parentId)).rejects.toThrow('no active participant');
    await expect(rewindActiveBonusRound(combat, parentId)).rejects.toThrow('not active');
    await expect(endActiveBonusRound(combat, parentId)).rejects.toThrow('ActionTurnChanged');
    await expect(editPendingBonusRound(combat, parentId, parent.revision, [{ combatantId: 'mover', grants: ['standard'] }], 1))
      .rejects.toThrow('changed');
    await combat.setFlag('srd35e', 'bonusRounds', structuredClone(getBonusRounds(combat)));
    const childRevision = getActiveBonusRound(combat)!.revision;
    const results = await Promise.allSettled([
      endActiveBonusRound(combat, child.id, childRevision), endActiveBonusRound(combat, child.id, childRevision),
    ]);
    expect(results.map(result => result.status)).toEqual(['fulfilled', 'rejected']);
    expect(getActiveBonusRound(combat)).toEqual({ ...parent, revision: parent.revision + 2 });
    expect(getActiveBonusBudgetId(combat, 'mover')).toBe(budgetId);
    expect(getBonusRoundBudget(mover, budgetId)).toEqual(spentBudget);
    await expect(skipActiveBonusTurn(combat, parentId, parent.revision)).rejects.toThrow('changed');
    await expect(endActiveBonusRound(combat, parentId, parent.revision)).rejects.toThrow('ActionTurnChanged');
  });

  it('rejects unrelated reactions and pending parent operations without suspending or initializing the child', async () => {
    const { combat, record, persist, identity } = setup();
    const parentId = await createPendingBonusRound(combat, [{ combatantId: 'mover', grants: ['move'] }]);
    await activateBonusRound(combat, parentId);
    await persist();
    identity.roundId = getBonusRounds(combat).find(round => round.aoo)!.id;
    await respondToAoOCard('card', 'first', true, 'gm');
    await expect(respondToAoOCard('card', null, false, 'gm')).rejects.toThrow('UnrelatedReaction');
    record.bonusBudgetId = parentId;
    await persist();
    await combat.setFlag('srd35e', 'bonusMovementReceipts.move', { budgetId: parentId, status: 'processing' });
    await expect(respondToAoOCard('card', null, false, 'gm')).rejects.toThrow('PendingActions');
    expect(getActiveBonusRound(combat)?.id).toBe(parentId);
    expect(getBonusRounds(combat).find(round => round.aoo)?.status).toBe('pending');
    expect(combat.getFlag('srd35e', `bonusRoundBudgets.first.${identity.roundId}`)).toBeUndefined();
    await combat.setFlag('srd35e', 'bonusMovementReceipts.move.status', 'settled');
    await respondToAoOCard('card', null, false, 'gm');
    expect(getActiveBonusRound(combat)?.parentId).toBe(parentId);
  });

  it('creates one stable round only after protection is lost and keeps later actions separate', async () => {
    const { combat, record, persist } = setup();
    record.state = 'protected';
    await persist();
    expect(getBonusRounds(combat)).toEqual([]);
    record.state = 'pending';
    await persist();
    await persist();
    expect(getBonusRounds(combat)).toMatchObject([{ id: 'round1', aoo: { provocationId: 'move', optedIn: [] } }]);
    await runBonusRoundTask(combat, () => persistAoOProvocations(combat, [record, { ...record, id: 'stand', kind: 'standUp' }]));
    expect(getBonusRounds(combat).map(round => round.id)).toEqual(['round1', 'round2']);
  });

  it('limits movement opportunities per reactor and combat round without suppressing new reactors or stationary actions', async () => {
    const { combat, record } = setup();
    const first = { ...record, opportunities: [record.opportunities[0]] };
    const later = { ...record, id: 'later', bonusBudgetId: 'other-budget' };
    await runBonusRoundTask(combat, () => persistAoOProvocations(combat, [first, later]));
    expect(getBonusRounds(combat).map(round => round.aoo?.provocationId)).toEqual(['move', 'later']);
    expect(isAoOOpportunityAvailable(combat, later, later.opportunities[0])).toBe(false);
    expect(isAoOOpportunityAvailable(combat, later, later.opportunities[1])).toBe(true);
    expect(isAoOOpportunityAvailable(combat, { ...later, kind: 'ranged' }, later.opportunities[0])).toBe(true);
    expect(isAoOOpportunityAvailable(combat, { ...later, round: 2 }, later.opportunities[0])).toBe(true);
  });

  it('restores a later opportunity after movement Undo unless the earlier reaction was committed', async () => {
    const { combat, record } = setup();
    const later = { ...record, id: 'later' };
    const cancelled = { ...record, state: 'cancelled' as const, opportunities: [] };
    await runBonusRoundTask(combat, () => persistAoOProvocations(combat, [record, later]));
    expect(getBonusRounds(combat)).toHaveLength(1);
    await runBonusRoundTask(combat, () => persistAoOProvocations(combat, [cancelled, later]));
    expect(getBonusRounds(combat)).toHaveLength(2);
    expect(isAoOOpportunityAvailable(combat, later, later.opportunities[0])).toBe(true);
    await combat.setFlag('srd35e', 'bonusAttackReceipts', {
      attack: { isAoO: true, combatantId: 'second', status: 'settled', aoo: { provocationId: record.id } },
    });
    expect(isAoOOpportunityAvailable(combat, later, later.opportunities[0])).toBe(false);
    expect(isAoOOpportunityAvailable(combat, later, later.opportunities[1])).toBe(true);
  });

  it('serializes multiple owners and duplicate opt-ins without allowing another owner or player start', async () => {
    const { combat, persist } = setup();
    await persist();
    await expect(respondToAoOCard('card', 'first', true, 'second')).rejects.toThrow('cannot respond');
    await expect(respondToAoOCard('card', null, false, 'first')).rejects.toThrow('Only a GM');
    await Promise.all([
      respondToAoOCard('card', 'first', true, 'first'),
      respondToAoOCard('card', 'second', true, 'second'),
      respondToAoOCard('card', 'first', true, 'first'),
    ]);
    expect(getBonusRounds(combat)[0].aoo?.optedIn).toEqual(['first', 'second']);
    await respondToAoOCard('card', 'first', false, 'gm');
    expect(getBonusRounds(combat)[0].aoo?.optedIn).toEqual(['second']);
    await respondToAoOCard('card', 'first', true, 'first');
    await respondToAoOCard('card', null, false, 'gm');
    expect(getBonusRounds(combat)[0].participants.map(participant => participant.combatantId)).toEqual(['second', 'first']);
  });

  it('starts only the original card round in path order, filtering exhausted opt-ins without spending pools', async () => {
    const { combat, pools, persist } = setup();
    await persist();
    const other = await createPendingBonusRound(combat, [{ combatantId: 'mover', grants: ['move'] }]);
    await respondToAoOCard('card', 'first', true, 'gm');
    await respondToAoOCard('card', 'second', true, 'gm');
    pools.first = 0;
    await respondToAoOCard('card', null, false, 'gm');
    expect(getBonusRounds(combat)).toMatchObject([
      { id: 'round1', status: 'active', participants: [{ combatantId: 'second', grants: ['aoo'] }] },
      { id: other, status: 'pending' },
    ]);
    expect(getBonusRounds(combat)[0].participants).toHaveLength(1);
    expect(getBonusRoundBudget(combat.combatants.get('second')!, 'round1').aooAvailable).toBe(true);
    expect(pools.second).toBe(1);
    await expect(respondToAoOCard('card', null, false, 'gm')).rejects.toThrow('not pending');
  });

  it('rejects stale, forged and ineffective responses and does not allow generic editing to bypass opt-in', async () => {
    const { combat, combatants, record, persist, message } = setup();
    await persist();
    await expect(editPendingBonusRound(combat, 'round1', 0, [{ combatantId: 'first', grants: ['fullRound'] }], 1))
      .rejects.toThrow('opportunity card');
    combatants.get('first')!.actor!.statuses.add('totalDefense');
    await expect(respondToAoOCard('card', 'first', true, 'first')).rejects.toThrow('cannot respond');
    combatants.get('first')!.actor!.statuses.clear();
    const firstActor = combatants.get('first')!.actor;
    if (!(firstActor instanceof Creature)) throw new Error('Missing fixture creature');
    firstActor.system.actions = {};
    await expect(respondToAoOCard('card', 'first', true, 'first')).rejects.toThrow('cannot respond');
    await respondToAoOCard('card', 'second', true, 'second');
    record.state = 'cancelled';
    await persist();
    await expect(respondToAoOCard('card', null, false, 'gm')).rejects.toThrow('no longer available');
    message.author.isGM = false;
    await expect(respondToAoOCard('card', 'second', true, 'gm')).rejects.toThrow('Invalid AoO card');
  });
});
