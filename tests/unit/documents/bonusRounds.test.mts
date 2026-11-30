import { advanceBonusRound, createBonusRound, endBonusRound, startBonusRound } from '@documents/combat/bonusRounds.mjs';
import { describe, expect, it } from 'vitest';

describe('bonus rounds', () => {
  it('keeps independently granted participants and multiple pending rounds in order', () => {
    const first = createBonusRound([], 'first', [
      { combatantId: 'a', grants: ['standard'] },
      { combatantId: 'b', grants: ['move', 'aoo'] },
    ]);
    const rounds = createBonusRound(first, 'second', [{ combatantId: 'a', grants: ['fullRound'] }]);
    const active = startBonusRound(rounds, 'second');
    expect(active[0]).toEqual(rounds[0]);
    expect(active[1]).toMatchObject({ status: 'active', currentIndex: 0, participants: [{ combatantId: 'a', grants: ['fullRound'] }] });
    expect(rounds[1].status).toBe('pending');
    expect(() => startBonusRound(active, 'first')).toThrow();
  });

  it('advances, skips, and completes without advancing another pending round', () => {
    let rounds = createBonusRound([], 'one', [
      { combatantId: 'a', grants: ['standard'] },
      { combatantId: 'b', grants: ['aoo'] },
    ]);
    rounds = createBonusRound(rounds, 'two', [{ combatantId: 'a', grants: ['move'] }]);
    rounds = startBonusRound(rounds, 'one');
    rounds = advanceBonusRound(rounds, 'one', false);
    expect(rounds[0]).toMatchObject({ status: 'active', currentIndex: 1, participants: [{ status: 'completed' }, { status: 'pending' }] });
    rounds = advanceBonusRound(rounds, 'one', true);
    expect(rounds[0]).toMatchObject({ status: 'completed', currentIndex: null, participants: [{ status: 'completed' }, { status: 'skipped' }] });
    expect(rounds[1].status).toBe('pending');
    expect(() => advanceBonusRound(rounds, 'one', false)).toThrow();
  });

  it('marks remaining participants skipped when ended early', () => {
    let rounds = createBonusRound([], 'one', [
      { combatantId: 'a', grants: ['move'] },
      { combatantId: 'b', grants: ['aoo'] },
    ]);
    rounds = advanceBonusRound(startBonusRound(rounds, 'one'), 'one', false);
    expect(endBonusRound(rounds, 'one')[0]).toMatchObject({
      status: 'completed',
      currentIndex: null,
      participants: [{ status: 'completed' }, { status: 'skipped' }],
    });
  });

  it('rejects duplicate IDs, participants, or grants and empty selections', () => {
    const rounds = createBonusRound([], 'one', [{ combatantId: 'a', grants: ['move'] }]);
    expect(() => createBonusRound(rounds, 'one', [{ combatantId: 'b', grants: ['move'] }])).toThrow();
    expect(() => createBonusRound([], 'two', [])).toThrow();
    expect(() => createBonusRound([], 'two', [{ combatantId: 'a', grants: ['move'] }, { combatantId: 'a', grants: ['aoo'] }])).toThrow();
    expect(() => createBonusRound([], 'two', [{ combatantId: 'a', grants: ['move', 'move'] }])).toThrow();
    expect(() => createBonusRound([], 'two', [{ combatantId: 'a', grants: [] }])).toThrow();
  });
});
