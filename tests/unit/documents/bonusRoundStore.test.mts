import { activateBonusRound, advanceActiveBonusRound, createPendingBonusRound, getBonusRounds } from '@documents/combat/bonusRoundStore.mjs';
import type { CombatDnd35e } from '@documents/combat/CombatDnd35e.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

function setup(): CombatDnd35e {
  let nextId = 0;
  vi.stubGlobal('game', { user: { id: 'gm', isGM: true }, users: { activeGM: { id: 'gm' } } });
  vi.stubGlobal('foundry', { utils: { randomID: () => `round${++nextId}` } });
  const flags: Record<string, unknown> = {};
  return {
    started: true,
    combatants: new Map([['a', {}], ['b', {}]]),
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
});
