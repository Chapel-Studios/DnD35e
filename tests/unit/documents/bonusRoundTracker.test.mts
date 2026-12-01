import { createBonusRound, startBonusRound } from '@documents/combat/bonusRounds.mjs';
import { prepareBonusRoundTracker } from '@documents/combat/bonusRoundTracker.mjs';
import { describe, expect, it } from 'vitest';

describe('bonus-round tracker context', () => {
  it('keeps participant order and previous status when revisiting a turn', () => {
    const round = startBonusRound(createBonusRound([], 'one', [
      { combatantId: 'b', grants: ['standard'] },
      { combatantId: 'a', grants: ['move', 'aoo'] },
    ], ['one', 'two']), 'one')[0];
    round.currentRound = 1;
    round.currentIndex = 0;
    round.participants[0].statuses[1] = 'completed';
    const view = prepareBonusRoundTracker(round, [{ id: 'a', name: 'A', hidden: false }, { id: 'b', name: 'B', hidden: false }], false);
    expect(view).toMatchObject({
      round: 2, total: 2, awaitingEnd: false,
      participants: [
        { id: 'b', name: 'B', status: 'completed', active: true, grants: ['standard'] },
        { id: 'a', name: 'A', status: 'pending', active: false, grants: ['move', 'aoo'] },
      ],
    });
  });

  it('does not disclose invisible participants to players and identifies unavailable entries to GMs', () => {
    const round = startBonusRound(createBonusRound([], 'one', [
      { combatantId: 'hidden', grants: ['aoo'] },
      { combatantId: 'visible', grants: ['move'] },
    ]), 'one')[0];
    round.currentIndex = null;
    const turns = [
      { id: 'hidden', name: 'Hidden', hidden: true },
      { id: 'visible', name: 'Visible', hidden: false },
    ];
    expect(prepareBonusRoundTracker(round, turns, false)).toMatchObject({
      awaitingEnd: true, participants: [{ id: 'visible' }],
    });
    expect(prepareBonusRoundTracker(round, turns, true).participants).toMatchObject([
      { id: 'hidden', name: 'Hidden' }, { id: 'visible', name: 'Visible' },
    ]);
  });
});
