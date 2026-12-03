import type { CombatDnd35e } from '@documents/combat/CombatDnd35e.mjs';
import { getCombatTurnSnapshot, isSameCombatTurn } from '@documents/combat/combatTurnSnapshot.mjs';
import { captureHpChanges, reverseHpChanges } from '@source/dice/chatCards/resolutionCard/resolutionCard.mjs';
import { describe, expect, it } from 'vitest';

describe('attack correction snapshots', () => {
  it('reverses the actual lethal HP and temporary HP deltas while preserving later damage', () => {
    const changes = captureHpChanges(
      { current: 12, temp: 4, nonlethal: 0 },
      { current: 6, temp: 0, nonlethal: 0 }
    );

    expect(changes).toEqual({ current: -6, temp: -4, nonlethal: 0 });
    expect(reverseHpChanges(
      { current: 3, max: 20, temp: 2, nonlethal: 0 },
      changes
    )).toEqual({ current: 9, temp: 6, nonlethal: 0 });
  });

  it('reverses only the nonlethal increase and respects the HP maximum', () => {
    const nonlethal = captureHpChanges(
      { current: 8, temp: 0, nonlethal: 2 },
      { current: 8, temp: 0, nonlethal: 11 }
    );

    expect(reverseHpChanges(
      { current: 10, max: 10, temp: 0, nonlethal: 14 },
      nonlethal
    )).toEqual({ current: 10, temp: 0, nonlethal: 5 });
  });

  it('identifies a combat turn by round, turn index, and active combatant', () => {
    const combat = {
      round: 2,
      turn: 1,
      turns: [{ id: 'one' }, { id: 'two' }],
    } as unknown as CombatDnd35e;
    const snapshot = getCombatTurnSnapshot(combat);

    expect(isSameCombatTurn(combat, snapshot)).toBe(true);
    combat.turn = 0;
    expect(isSameCombatTurn(combat, snapshot)).toBe(false);
    combat.turn = 1;
    combat.round = 3;
    expect(isSameCombatTurn(combat, snapshot)).toBe(false);
  });
});
