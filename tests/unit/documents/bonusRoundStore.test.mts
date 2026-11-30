import { activateBonusRound, advanceActiveBonusRound, createPendingBonusRound, getBonusRounds } from '@documents/combat/bonusRoundStore.mjs';
import { getBonusRoundBudget } from '@documents/combat/combatant/bonusRoundBudget.mjs';
import type { CombatantDnd35e } from '@documents/combat/combatant/CombatantDnd35e.mjs';
import type { CombatDnd35e } from '@documents/combat/CombatDnd35e.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

function buildCombatant(id: string, bab: number, failFirstWrite = false): CombatantDnd35e {
  const flags: Record<string, unknown> = {};
  return {
    id,
    actor: { system: { bab } },
    getFlag: (_scope: string, key: string) => flags[key],
    setFlag: async (_scope: string, key: string, value: unknown) => {
      if (failFirstWrite) {
        failFirstWrite = false;
        throw new Error('write failed');
      }
      flags[key] = structuredClone(value);
    },
  } as unknown as CombatantDnd35e;
}

function setup(failSecondWrite = false): CombatDnd35e {
  let nextId = 0;
  vi.stubGlobal('game', { user: { id: 'gm', isGM: true }, users: { activeGM: { id: 'gm' } } });
  vi.stubGlobal('foundry', { utils: { randomID: () => `round${++nextId}` } });
  const flags: Record<string, unknown> = {};
  return {
    started: true,
    combatants: new Map([['a', buildCombatant('a', 4)], ['b', buildCombatant('b', 6, failSecondWrite)]]),
    getFlag: (_scope: string, key: string) => flags[key],
    setFlag: async (_scope: string, key: string, value: unknown) => {
      await Promise.resolve();
      flags[key] = structuredClone(value);
    },
  } as unknown as CombatDnd35e;
}

afterEach(() => vi.unstubAllGlobals());

describe('bonus round persistence', () => {
  it('serializes overlapping requests and retains pending rounds after a sequence completes', async () => {
    const combat = setup();
    const [first, second] = await Promise.all([
      createPendingBonusRound(combat, [{ combatantId: 'a', grants: ['standard'] }]),
      createPendingBonusRound(combat, [{ combatantId: 'b', grants: ['aoo'] }]),
    ]);
    expect(getBonusRounds(combat).map(round => round.id)).toEqual([first, second]);
    await activateBonusRound(combat, second);
    await advanceActiveBonusRound(combat, second);
    expect(getBonusRounds(combat).map(round => round.status)).toEqual(['pending', 'completed']);
  });

  it('rejects unauthorized updates and removed participants without writing', async () => {
    const combat = setup();
    await expect(createPendingBonusRound(combat, [{ combatantId: 'missing', grants: ['move'] }])).rejects.toThrow();
    expect(getBonusRounds(combat)).toEqual([]);
    vi.stubGlobal('game', { user: { id: 'player', isGM: false }, users: { activeGM: { id: 'gm' } } });
    await expect(createPendingBonusRound(combat, [{ combatantId: 'a', grants: ['move'] }])).rejects.toThrow();
    expect(getBonusRounds(combat)).toEqual([]);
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
