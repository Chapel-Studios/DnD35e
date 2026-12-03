import { advanceBonusRound, createBonusRound, endBonusRound, rewindBonusRound, startBonusRound } from '@documents/combat/bonusRounds.mjs';
import { describe, expect, it } from 'vitest';

describe('bonus rounds', () => {
  it('suspends recursively and resumes the exact parent position in LIFO order after reload', () => {
    let rounds = createBonusRound([], 'parent', [
      { combatantId: 'a', grants: ['move'] }, { combatantId: 'b', grants: ['standard'] },
    ], ['budget1', 'budget2']);
    rounds = startBonusRound(rounds, 'parent');
    for (let i = 0; i < 3; i++) rounds = advanceBonusRound(rounds, 'parent', false);
    const original = structuredClone(rounds[0]);
    rounds = createBonusRound(rounds, 'child', [{ combatantId: 'c', grants: ['aoo'] }]);
    rounds[1].aoo = { provocationId: 'provocation1', optedIn: ['c'] };
    rounds = startBonusRound(rounds, 'child');
    expect(rounds[0]).toEqual({ ...original, status: 'suspended', revision: original.revision + 1 });
    expect(() => advanceBonusRound(rounds, 'parent', false)).toThrow('no active participant');
    expect(() => rewindBonusRound(rounds, 'parent')).toThrow('not active');
    expect(() => endBonusRound(rounds, 'parent')).toThrow('not active');
    rounds = createBonusRound(rounds, 'grandchild', [{ combatantId: 'd', grants: ['aoo'] }]);
    rounds[2].aoo = { provocationId: 'provocation2', optedIn: ['d'] };
    rounds = startBonusRound(rounds, 'grandchild');
    expect(rounds.map(round => round.status)).toEqual(['suspended', 'suspended', 'active']);
    rounds = endBonusRound(structuredClone(rounds), 'grandchild');
    expect(rounds.map(round => round.status)).toEqual(['suspended', 'active', 'completed']);
    expect(rounds[1]).toMatchObject({ parentId: 'parent', currentIndex: 0, currentRound: 0, revision: 2 });
    rounds = endBonusRound(rounds, 'child');
    expect(rounds[0]).toEqual({ ...original, revision: original.revision + 2 });
    expect(() => endBonusRound(rounds, 'child')).toThrow('not active');
    rounds = endBonusRound(rounds, 'parent');
    expect(rounds.every(round => round.status === 'completed')).toBe(true);
  });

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

  it('waits for explicit completion after the last participant', () => {
    let rounds = createBonusRound([], 'one', [
      { combatantId: 'a', grants: ['standard'] },
      { combatantId: 'b', grants: ['aoo'] },
    ]);
    rounds = createBonusRound(rounds, 'two', [{ combatantId: 'a', grants: ['move'] }]);
    rounds = startBonusRound(rounds, 'one');
    rounds = advanceBonusRound(rounds, 'one', false);
    expect(rounds[0]).toMatchObject({ status: 'active', currentIndex: 1, participants: [{ statuses: ['completed'] }, { statuses: ['pending'] }] });
    rounds = advanceBonusRound(rounds, 'one', true);
    expect(rounds[0]).toMatchObject({ status: 'active', currentIndex: null, participants: [{ statuses: ['completed'] }, { statuses: ['skipped'] }] });
    expect(rounds[1].status).toBe('pending');
    expect(() => advanceBonusRound(rounds, 'one', false)).toThrow();
    expect(endBonusRound(rounds, 'one')[0].status).toBe('completed');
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
      participants: [{ statuses: ['completed'] }, { statuses: ['skipped'] }],
    });
  });

  it('repeats turns for three rounds and rewinds across boundaries and from the end', () => {
    let rounds = createBonusRound([], 'sequence', [
      { combatantId: 'a', grants: ['standard'] },
      { combatantId: 'b', grants: ['move'] },
    ], ['r1', 'r2', 'r3']);
    rounds = startBonusRound(rounds, 'sequence');
    expect(() => rewindBonusRound(rounds, 'sequence')).toThrow('first turn');
    rounds = advanceBonusRound(rounds, 'sequence', false);
    rounds = advanceBonusRound(rounds, 'sequence', true);
    expect(rounds[0]).toMatchObject({ currentRound: 1, currentIndex: 0 });
    rounds = rewindBonusRound(rounds, 'sequence');
    expect(rounds[0]).toMatchObject({
      currentRound: 0, currentIndex: 1, participants: [{ statuses: ['completed', 'pending', 'pending'] }, { statuses: ['skipped', 'pending', 'pending'] }],
    });
    for (let i = 0; i < 5; i++) rounds = advanceBonusRound(rounds, 'sequence', false);
    expect(rounds[0]).toMatchObject({ status: 'active', currentRound: 2, currentIndex: null });
    rounds = rewindBonusRound(rounds, 'sequence');
    expect(rounds[0]).toMatchObject({ currentRound: 2, currentIndex: 1, participants: [{ statuses: ['completed', 'completed', 'completed'] }, { statuses: ['completed', 'completed', 'completed'] }] });
    expect(endBonusRound(rounds, 'sequence')[0].participants[1].statuses).toEqual(['completed', 'completed', 'completed']);
  });

  it('skips remaining participants on a round jump and rewinds to the prior round', () => {
    let rounds = startBonusRound(createBonusRound([], 'sequence', [
      { combatantId: 'a', grants: ['standard'] },
      { combatantId: 'b', grants: ['move'] },
      { combatantId: 'c', grants: ['move'] },
    ], ['r1', 'r2', 'r3']), 'sequence');
    rounds = advanceBonusRound(rounds, 'sequence', false);
    rounds = advanceBonusRound(rounds, 'sequence', true, true);
    expect(rounds[0]).toMatchObject({
      currentRound: 1, currentIndex: 0,
      participants: [{ statuses: ['completed', 'pending', 'pending'] }, { statuses: ['skipped', 'pending', 'pending'] }, { statuses: ['skipped', 'pending', 'pending'] }],
    });
    rounds = rewindBonusRound(rounds, 'sequence', true);
    expect(rounds[0]).toMatchObject({
      currentRound: 0, currentIndex: 2,
      participants: [{ statuses: ['completed', 'pending', 'pending'] }, { statuses: ['skipped', 'pending', 'pending'] }, { statuses: ['skipped', 'pending', 'pending'] }],
    });
  });

  it('rejects duplicate IDs, participants, or grants and empty selections', () => {
    const rounds = createBonusRound([], 'one', [{ combatantId: 'a', grants: ['move'] }]);
    expect(() => createBonusRound(rounds, 'one', [{ combatantId: 'b', grants: ['move'] }])).toThrow();
    expect(() => createBonusRound([], 'two', [])).toThrow();
    expect(() => createBonusRound([], 'two', [{ combatantId: 'a', grants: ['move'] }, { combatantId: 'a', grants: ['aoo'] }])).toThrow();
    expect(() => createBonusRound([], 'two', [{ combatantId: 'a', grants: ['move', 'move'] }])).toThrow();
    expect(() => createBonusRound([], 'two', [{ combatantId: 'a', grants: [] }])).toThrow();
    expect(() => createBonusRound([], 'two', [{ combatantId: 'a', grants: ['move'] }], [])).toThrow();
    expect(() => createBonusRound([], 'two', [{ combatantId: 'a', grants: ['move'] }], ['x', 'x'])).toThrow();
    expect(() => createBonusRound(rounds, 'two', [{ combatantId: 'a', grants: ['move'] }], ['one'])).toThrow();
    expect(() => createBonusRound([], 'two', [{ combatantId: 'a', grants: ['move'] }], ['bad.path'])).toThrow();
  });
});
