import { getPendingBonusOperations, reconcileBonusOperation } from '@documents/combat/bonusRoundPending.mjs';
import { activateBonusRound, advanceActiveBonusRound, advanceOwnedBonusTurn, createPendingBonusRound, discardPendingBonusRound, editPendingBonusRound, endActiveBonusRound, getActiveBonusRound, getBonusRounds, rewindActiveBonusRound, runBonusRoundTask, saveAndStartBonusRound, skipActiveBonusTurn } from '@documents/combat/bonusRoundStore.mjs';
import { getBonusRoundBudget } from '@documents/combat/combatant/bonusRoundBudget.mjs';
import { getActionEconomy, spendAction, toggleActionAvailability } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatantSrd35e } from '@documents/combat/combatant/CombatantSrd35e.mjs';
import type { CombatSrd35e } from '@documents/combat/CombatSrd35e.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

function buildCombatant(id: string, bab: number): CombatantSrd35e {
  const flags: Record<string, unknown> = {};
  return {
    id,
    actor: { system: { bab } },
    getFlag: (_scope: string, key: string) => key.split('.').reduce<unknown>((value, part) => (
      typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[part] : undefined
    ), flags),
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
  } as unknown as CombatantSrd35e;
}

function setup(failSecondWrite = false): CombatSrd35e {
  let nextId = 0;
  vi.stubGlobal('game', { user: { id: 'gm', isGM: true }, users: { activeGM: { id: 'gm' } } });
  vi.stubGlobal('foundry', { utils: { randomID: () => `round${++nextId}` } });
  const flags: Record<string, unknown> = {};
  const combatants = new Map([['a', buildCombatant('a', 4)], ['b', buildCombatant('b', 6)]]);
  const combat = {
    started: true,
    combatants,
    getFlag: (_scope: string, key: string) => key.split('.').reduce<unknown>((node, part) =>
      node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined, flags),
    setFlag: async (_scope: string, key: string, value: unknown) => {
      if (failSecondWrite && key.startsWith('bonusRoundBudgets.b.')) {
        failSecondWrite = false;
        throw new Error('write failed');
      }
      await Promise.resolve();
      const parts = key.split('.');
      const last = parts.pop()!;
      let node = flags;
      for (const part of parts) {
        node[part] ??= {};
        node = node[part] as Record<string, unknown>;
      }
      node[last] = structuredClone(value);
    },
  } as unknown as CombatSrd35e;
  for (const combatant of combatants.values()) Object.assign(combatant, { combat });
  return combat;
}

afterEach(() => vi.unstubAllGlobals());

describe('bonus round persistence', () => {
  it('rejects orphaned and cyclic persisted stacks instead of exposing normal combat', async () => {
    const combat = setup();
    const id = await createPendingBonusRound(combat, [{ combatantId: 'a', grants: ['move'] }]);
    await activateBonusRound(combat, id);
    const original = getBonusRounds(combat)[0];
    await combat.setFlag('srd35e', 'bonusRounds', [{ ...original, status: 'suspended' }]);
    expect(() => getActiveBonusRound(combat)).toThrow('suspension stack');
    await combat.setFlag('srd35e', 'bonusRounds', [
      { ...original, parentId: 'suspended' },
      { ...original, id: 'suspended', status: 'suspended', parentId: 'suspended' },
    ]);
    expect(() => getActiveBonusRound(combat)).toThrow('suspension stack');
    await combat.setFlag('srd35e', 'bonusRounds', [{ ...original, parentId: 'missing' }]);
    expect(() => getActiveBonusRound(combat)).toThrow('suspension stack');
  });

  it('saves and starts new and edited plans with isolated budgets', async () => {
    const combat = setup();
    const created = await saveAndStartBonusRound(combat, [{ combatantId: 'a', grants: ['move'] }], 1);
    expect(created.started).toBe(true);
    expect(getBonusRounds(combat)[0].status).toBe('active');
    await endActiveBonusRound(combat, created.id);
    const id = await createPendingBonusRound(combat, [{ combatantId: 'a', grants: ['move'] }]);
    const edited = await saveAndStartBonusRound(combat, [{ combatantId: 'b', grants: ['standard'] }], 1, { id, revision: 0 });
    expect(edited).toEqual({ id, started: true });
    expect(getBonusRoundBudget(combat.combatants.get('b')!, id).economy.actions.standard).toBe(1);
  });

  it('rejects create or edit and start without modifying plans when a round becomes active', async () => {
    const combat = setup();
    const active = await createPendingBonusRound(combat, [{ combatantId: 'a', grants: ['move'] }]);
    const pending = await createPendingBonusRound(combat, [{ combatantId: 'a', grants: ['move'] }]);
    const activation = activateBonusRound(combat, active);
    const create = saveAndStartBonusRound(combat, [{ combatantId: 'b', grants: ['move'] }], 1);
    const edit = saveAndStartBonusRound(combat, [{ combatantId: 'b', grants: ['standard'] }], 1, { id: pending, revision: 0 });
    await activation;
    await expect(create).rejects.toThrow('already active');
    await expect(edit).rejects.toThrow('already active');
    expect(getBonusRounds(combat)).toMatchObject([
      { id: active, status: 'active' },
      { id: pending, status: 'pending', revision: 0, participants: [{ combatantId: 'a', grants: ['move'] }] },
    ]);
    await createPendingBonusRound(combat, [{ combatantId: 'b', grants: ['move'] }]);
    expect(getBonusRounds(combat)).toHaveLength(3);
  });

  it('retains the saved plan when budget initialization fails', async () => {
    const combat = setup(true);
    const result = await saveAndStartBonusRound(combat, [
      { combatantId: 'a', grants: ['move'] }, { combatantId: 'b', grants: ['move'] },
    ], 1);
    expect(result).toMatchObject({ started: false, error: expect.any(Error) });
    expect(getBonusRounds(combat)).toMatchObject([{ id: result.id, status: 'pending' }]);
    await activateBonusRound(combat, result.id);
    expect(getBonusRounds(combat)[0].status).toBe('active');
  });

  it('toggles bonus action pips without changing the normal economy', async () => {
    const combat = setup();
    const combatant = combat.combatants.get('a')!;
    const id = await createPendingBonusRound(combat, [{ combatantId: 'a', grants: ['move', 'aoo'] }]);
    await activateBonusRound(combat, id);
    const normal = getActionEconomy(combatant);
    await toggleActionAvailability(combatant, 'move', id);
    expect(getActionEconomy(combatant, id).actions.move).toBe(0);
    expect(getActionEconomy(combatant)).toEqual(normal);
    await toggleActionAvailability(combatant, 'move', id);
    expect(getActionEconomy(combatant, id).actions.move).toBe(1);
    await expect(toggleActionAvailability(combatant, 'aoo', id)).rejects.toThrow('shared AoO pool');
  });

  it('edits a pending sequence while preserving identity, retained budget IDs and other sequences', async () => {
    const combat = setup();
    const id = await createPendingBonusRound(combat, [{ combatantId: 'a', grants: ['move'] }], 2);
    const other = await createPendingBonusRound(combat, [{ combatantId: 'b', grants: ['move'] }]);
    const originalIds = [...getBonusRounds(combat)[0].roundIds];
    await editPendingBonusRound(combat, id, 0, [
      { combatantId: 'b', grants: ['standard', 'move'] },
      { combatantId: 'a', grants: ['fullRound'] },
    ], 3);
    expect(getBonusRounds(combat)).toMatchObject([
      { id, revision: 1, participants: [
        { combatantId: 'b', grants: ['standard', 'move'], statuses: ['pending', 'pending', 'pending'] },
        { combatantId: 'a', grants: ['fullRound'] },
      ] },
      { id: other, revision: 0 },
    ]);
    expect(getBonusRounds(combat)[0].roundIds.slice(0, 2)).toEqual(originalIds);
    await editPendingBonusRound(combat, id, 1, [{ combatantId: 'b', grants: ['move'] }], 1);
    expect(getBonusRounds(combat)[0].roundIds).toEqual([originalIds[0]]);
    await activateBonusRound(combat, id);
    expect(getBonusRoundBudget(combat.combatants.get('b')!, id).economy.actions.move).toBe(1);
  });

  it('rejects stale, invalid, started and discarded edits without changing state', async () => {
    const combat = setup();
    const id = await createPendingBonusRound(combat, [{ combatantId: 'a', grants: ['move'] }]);
    await editPendingBonusRound(combat, id, 0, [{ combatantId: 'b', grants: ['standard'] }], 1);
    const snapshot = structuredClone(getBonusRounds(combat));
    await expect(editPendingBonusRound(combat, id, 0, [{ combatantId: 'a', grants: ['move'] }], 1)).rejects.toThrow('changed');
    await expect(editPendingBonusRound(combat, id, 1, [{ combatantId: 'missing', grants: ['move'] }], 1)).rejects.toThrow('participant');
    await expect(editPendingBonusRound(combat, id, 1, [{ combatantId: 'a', grants: ['fullRound', 'move'] }], 1)).rejects.toThrow('full-round');
    await expect(editPendingBonusRound(combat, id, 1, [{ combatantId: 'a', grants: ['move'] }], 0)).rejects.toThrow('count');
    expect(getBonusRounds(combat)).toEqual(snapshot);
    await activateBonusRound(combat, id);
    await expect(editPendingBonusRound(combat, id, 1, [{ combatantId: 'a', grants: ['move'] }], 1)).rejects.toThrow('changed');
    const pending = await createPendingBonusRound(combat, [{ combatantId: 'a', grants: ['move'] }]);
    await discardPendingBonusRound(combat, pending);
    await expect(editPendingBonusRound(combat, pending, 0, [{ combatantId: 'a', grants: ['move'] }], 1)).rejects.toThrow('changed');
  });

  it('blocks navigation until a pending operation is explicitly reconciled', async () => {
    const combat = setup();
    vi.stubGlobal('game', { user: { id: 'gm', isGM: true }, users: { activeGM: { id: 'gm' } }, i18n: { localize: (key: string) => key } });
    const id = await createPendingBonusRound(combat, [{ combatantId: 'a', grants: ['move'] }]);
    await activateBonusRound(combat, id);
    await combat.setFlag('srd35e', 'bonusAttackReceipts.card', { status: 'reserved', budgetId: id });
    await expect(advanceActiveBonusRound(combat, id)).rejects.toThrow('PendingActions');
    const round = getBonusRounds(combat)[0];
    expect(getPendingBonusOperations(combat, round)).toMatchObject([{ id: 'card', status: 'reserved' }]);
    await runBonusRoundTask(combat, () => reconcileBonusOperation(combat, round, 'bonusAttackReceipts', 'card'));
    expect(combat.getFlag('srd35e', 'bonusAttackReceipts.card.status')).toBe('cancelled');
    await advanceActiveBonusRound(combat, id);
    expect(getBonusRounds(combat)[0].currentIndex).toBeNull();
  });

  it('creates and starts a sequence with a hidden participant', async () => {
    const combat = setup();
    const participant = combat.combatants.get('a')!;
    Object.assign(participant, { hidden: true });
    const id = await createPendingBonusRound(combat, [{ combatantId: 'a', grants: ['move'] }]);
    await activateBonusRound(combat, id);
    expect(getBonusRounds(combat)[0]).toMatchObject({ status: 'active', participants: [{ combatantId: 'a' }] });
    expect(getBonusRoundBudget(participant, id).economy.actions.move).toBe(1);
  });
  it('orders action tasks and navigation on the same queue and recovers after failure', async () => {
    const combat = setup();
    const id = await createPendingBonusRound(combat, [
      { combatantId: 'a', grants: ['move'] }, { combatantId: 'b', grants: ['move'] },
    ]);
    await activateBonusRound(combat, id);
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const action = runBonusRoundTask(combat, async () => {
      await gate;
      expect(getBonusRounds(combat)[0].currentIndex).toBe(0);
      throw new Error('action failed');
    });
    const advance = advanceActiveBonusRound(combat, id);
    await Promise.resolve();
    expect(getBonusRounds(combat)[0].currentIndex).toBe(0);
    release();
    await expect(action).rejects.toThrow('action failed');
    await advance;
    expect(getBonusRounds(combat)[0].currentIndex).toBe(1);
  });

  it('skips only the displayed bonus turn and rejects a duplicate queued skip', async () => {
    const combat = setup();
    const id = await createPendingBonusRound(combat, [
      { combatantId: 'a', grants: ['move'] }, { combatantId: 'b', grants: ['standard'] },
    ]);
    await activateBonusRound(combat, id);
    const results = await Promise.allSettled([
      skipActiveBonusTurn(combat, id, 0), skipActiveBonusTurn(combat, id, 0),
    ]);
    expect(results.map(result => result.status)).toEqual(['fulfilled', 'rejected']);
    expect(getBonusRounds(combat)[0]).toMatchObject({
      currentIndex: 1, participants: [{ statuses: ['skipped'] }, { statuses: ['pending'] }],
    });
    await rewindActiveBonusRound(combat, id);
    await expect(skipActiveBonusTurn(combat, id, 0)).rejects.toThrow('changed');
    expect(getBonusRounds(combat)[0].currentIndex).toBe(0);
  });

  it('authorizes the current owner inside the queue and rejects duplicate and rewound requests', async () => {
    const combat = setup();
    const owner = { id: 'player', isGM: false };
    const other = { id: 'other', isGM: false };
    Object.defineProperty(combat.combatants.get('a')!, 'players', { value: [owner] });
    Object.assign(combat, { turn: 1, turns: [1, 2, 3], canUserModify: (_user: unknown, _action: unknown, data: object) => 'turn' in data });
    vi.stubGlobal('game', {
      user: { id: 'gm', isGM: true },
      users: { activeGM: { id: 'gm' }, get: (id: string) => id === 'player' ? owner : other },
    });
    const id = await createPendingBonusRound(combat, [
      { combatantId: 'a', grants: ['move'] }, { combatantId: 'b', grants: ['move'] },
    ]);
    await activateBonusRound(combat, id);
    await expect(advanceOwnedBonusTurn(combat, id, 0, 'other')).rejects.toThrow('cannot end');
    const results = await Promise.allSettled([
      advanceOwnedBonusTurn(combat, id, 0, 'player'),
      advanceOwnedBonusTurn(combat, id, 0, 'player'),
    ]);
    expect(results.map(result => result.status)).toEqual(['fulfilled', 'rejected']);
    await rewindActiveBonusRound(combat, id);
    await expect(advanceOwnedBonusTurn(combat, id, 0, 'player')).rejects.toThrow('changed');
    expect(getBonusRounds(combat)[0]).toMatchObject({ currentIndex: 0, revision: 2 });
  });

  it('checks normal round-change permissions at a native round boundary', async () => {
    const combat = setup();
    const owner = { id: 'player', isGM: false };
    Object.defineProperty(combat.combatants.get('a')!, 'players', { value: [owner] });
    Object.assign(combat, { turn: 0, turns: [1, 2, 3], canUserModify: (_user: unknown, _action: unknown, data: object) => 'turn' in data });
    vi.stubGlobal('game', {
      user: { id: 'gm', isGM: true },
      users: { activeGM: { id: 'gm' }, get: () => owner },
    });
    const id = await createPendingBonusRound(combat, [{ combatantId: 'a', grants: ['move'] }]);
    await activateBonusRound(combat, id);
    await expect(advanceOwnedBonusTurn(combat, id, 0, 'player')).rejects.toThrow('cannot end');
    expect(getBonusRounds(combat)[0].currentIndex).toBe(0);
  });
  it('serializes overlapping requests and retains pending rounds after a sequence completes', async () => {
    const combat = setup();
    const [first, second] = await Promise.all([
      createPendingBonusRound(combat, [{ combatantId: 'a', grants: ['standard'] }]),
      createPendingBonusRound(combat, [{ combatantId: 'b', grants: ['aoo'] }]),
    ]);
    expect(getBonusRounds(combat).map(round => round.id)).toEqual([first, second]);
    await activateBonusRound(combat, second);
    await advanceActiveBonusRound(combat, second);
    expect(getBonusRounds(combat).map(round => round.status)).toEqual(['pending', 'active']);
    await endActiveBonusRound(combat, second);
    expect(getBonusRounds(combat).map(round => round.status)).toEqual(['pending', 'completed']);
  });

  it('keeps independent per-round budgets spent when rewinding', async () => {
    const combat = setup();
    const combatant = combat.combatants.get('a')!;
    const id = await createPendingBonusRound(combat, [{ combatantId: 'a', grants: ['standard'] }], 3);
    await activateBonusRound(combat, id);
    const roundIds = getBonusRounds(combat)[0].roundIds;
    expect(new Set(roundIds).size).toBe(3);
    await spendAction(combatant, ['standard'], roundIds[0]);
    await advanceActiveBonusRound(combat, id);
    expect(getActionEconomy(combatant, roundIds[1]).actions.standard).toBe(1);
    await spendAction(combatant, ['standard'], roundIds[1]);
    await rewindActiveBonusRound(combat, id);
    expect(getBonusRounds(combat)[0]).toMatchObject({ currentRound: 0, currentIndex: 0 });
    expect(getActionEconomy(combatant, roundIds[0]).actions.standard).toBe(0);
    expect(getActionEconomy(combatant, roundIds[1]).actions.standard).toBe(0);
    expect(getActionEconomy(combatant, roundIds[2]).actions.standard).toBe(1);
  });

  it('rejects unauthorized updates and removed participants without writing', async () => {
    const combat = setup();
    await expect(createPendingBonusRound(combat, [{ combatantId: 'missing', grants: ['move'] }])).rejects.toThrow();
    expect(getBonusRounds(combat)).toEqual([]);
    await expect(createPendingBonusRound(combat, [{ combatantId: 'a', grants: ['move'] }], 0)).rejects.toThrow('count');
    vi.stubGlobal('game', { user: { id: 'player', isGM: false }, users: { activeGM: { id: 'gm' } } });
    await expect(createPendingBonusRound(combat, [{ combatantId: 'a', grants: ['move'] }])).rejects.toThrow();
    expect(getBonusRounds(combat)).toEqual([]);
  });

  it('only lets the active GM end a sequence after its last turn', async () => {
    const combat = setup();
    const id = await createPendingBonusRound(combat, [{ combatantId: 'a', grants: ['move'] }]);
    await activateBonusRound(combat, id);
    await advanceActiveBonusRound(combat, id);
    vi.stubGlobal('game', { user: { id: 'player', isGM: false }, users: { activeGM: { id: 'gm' } } });
    await expect(endActiveBonusRound(combat, id)).rejects.toThrow('active GM');
    expect(getBonusRounds(combat)[0]).toMatchObject({ status: 'active', currentIndex: null });
    vi.stubGlobal('game', { user: { id: 'gm', isGM: true }, users: { activeGM: { id: 'gm' } } });
    await endActiveBonusRound(combat, id);
    expect(getBonusRounds(combat)[0].status).toBe('completed');
  });

  it('rechecks participants at start and permits later updates after an error', async () => {
    const combat = setup();
    const id = await createPendingBonusRound(combat, [{ combatantId: 'a', grants: ['move'] }]);
    combat.combatants.delete('a');
    await expect(activateBonusRound(combat, id)).rejects.toThrow('participant');
    const next = await createPendingBonusRound(combat, [{ combatantId: 'b', grants: ['standard'] }]);
    await activateBonusRound(combat, next);
    expect(getBonusRounds(combat).map(round => round.status)).toEqual(['pending', 'active']);
  });

  it('initializes each participant from their grants and current BAB at delayed start', async () => {
    const combat = setup();
    const first = combat.combatants.get('a')!;
    const second = combat.combatants.get('b')!;
    const id = await createPendingBonusRound(combat, [
      { combatantId: 'a', grants: ['standard'] },
      { combatantId: 'b', grants: ['move', 'aoo'] },
    ]);
    const system = first.actor!.system;
    if (!('bab' in system)) throw new Error('Test actor has no BAB.');
    system.bab = 9;
    await activateBonusRound(combat, id);
    expect(getBonusRoundBudget(first, id).economy).toMatchObject({
      actions: { standard: 1, move: 0, swift: 0, aoo: 0 },
      bab: { mainHand: 9, offHand: 9 },
    });
    expect(getBonusRoundBudget(second, id)).toMatchObject({
      economy: { actions: { standard: 0, move: 1, swift: 0, aoo: 0 } },
      aooAvailable: true,
    });
    await expect(activateBonusRound(combat, id)).rejects.toThrow();
    expect(getBonusRoundBudget(first, id).economy.bab.mainHand).toBe(9);
  });

  it('leaves the round pending after a budget write fails and refreshes budgets on retry', async () => {
    const combat = setup(true);
    const first = combat.combatants.get('a')!;
    const id = await createPendingBonusRound(combat, [
      { combatantId: 'a', grants: ['standard'] },
      { combatantId: 'b', grants: ['move'] },
    ]);
    await expect(activateBonusRound(combat, id)).rejects.toThrow('write failed');
    expect(getBonusRounds(combat)[0].status).toBe('pending');
    expect(getBonusRoundBudget(first, id).economy.bab.mainHand).toBe(4);
    const system = first.actor!.system;
    if (!('bab' in system)) throw new Error('Test actor has no BAB.');
    system.bab = 7;
    await activateBonusRound(combat, id);
    expect(getBonusRounds(combat)[0].status).toBe('active');
    expect(getBonusRoundBudget(first, id).economy.bab.mainHand).toBe(7);
  });

  it('retries partially initialized multi-round budgets without losing round isolation', async () => {
    const combat = setup(true);
    const first = combat.combatants.get('a')!;
    const id = await createPendingBonusRound(combat, [
      { combatantId: 'a', grants: ['standard'] },
      { combatantId: 'b', grants: ['move'] },
    ], 3);
    const roundIds = getBonusRounds(combat)[0].roundIds;
    await expect(activateBonusRound(combat, id)).rejects.toThrow('write failed');
    expect(getBonusRounds(combat)[0].status).toBe('pending');
    const system = first.actor!.system;
    if (!('bab' in system)) throw new Error('Test actor has no BAB.');
    system.bab = 8;
    await activateBonusRound(combat, id);
    expect(roundIds.map(roundId => getBonusRoundBudget(first, roundId).economy.bab.mainHand)).toEqual([8, 8, 8]);
  });

  it('checks every participant before writing any budget', async () => {
    const combat = setup();
    const first = combat.combatants.get('a')!;
    const second = combat.combatants.get('b')!;
    const id = await createPendingBonusRound(combat, [
      { combatantId: 'a', grants: ['standard'] },
      { combatantId: 'b', grants: ['move'] },
    ]);
    const system = second.actor!.system;
    if (!('bab' in system)) throw new Error('Test actor has no BAB.');
    system.bab = Number.NaN;
    await expect(activateBonusRound(combat, id)).rejects.toThrow('base attack bonus');
    expect(getBonusRounds(combat)[0].status).toBe('pending');
    expect(() => getBonusRoundBudget(first, id)).toThrow('Missing bonus-round budget');
  });
});
