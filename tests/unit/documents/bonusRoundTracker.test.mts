import { createBonusRound, startBonusRound } from '@documents/combat/bonusRounds.mjs';
import { prepareBonusRoundTracker, prepareBonusRoundTurns } from '@documents/combat/bonusRoundTracker.mjs';
import type { CombatTrackerTurn } from '@documents/combat/combatTrackerTypes.mjs';
import { describe, expect, it } from 'vitest';

describe('bonus-round tracker context', () => {
  it('projects bonus budgets and active ordering without retaining the normal active row', () => {
    const round = startBonusRound(createBonusRound([], 'one', [
      { combatantId: 'b', grants: ['aoo'] },
      { combatantId: 'a', grants: ['move'] },
    ]), 'one')[0];
    const makeTurn = (id: string, css: string): CombatTrackerTurn => ({
      id, name: id, css, hidden: false, img: '', isDefeated: false, isOwner: true, canPing: false,
      initiative: 1, resource: null, effects: { icons: [], tooltip: '' }, actionEconomy: null,
    });
    const turns = [makeTurn('a', 'active'), makeTurn('b', ''), makeTurn('other', '')];
    const view = prepareBonusRoundTracker(round, turns, true);
    const projected = prepareBonusRoundTurns(round, view, turns, id => ({
      budget: {
        aooAvailable: id === 'b',
        economy: {
          actions: { standard: 0, move: 0, swift: 0, aoo: 0 },
          bab: { mainHand: 5, offHand: 5 },
          used: { standard: true, move: true, swift: true, standardAttackUsed: false, movedAfterAttack: false, chargedThisTurn: false },
        },
      },
      sharedAoO: 1,
    }));
    expect(projected.map(turn => turn.id)).toEqual(['b', 'a']);
    expect(projected[0].css).toContain('active');
    expect(projected[1].css).not.toContain('active');
    expect(projected[0].actionEconomy?.actions.aoo).toBe(1);
    expect(projected[1].actionEconomy?.actions.move).toBe(0);
    expect(turns[0].css).toBe('active');
    expect(prepareBonusRoundTurns(round, view, turns, () => null)[0].actionEconomy).toBeNull();
  });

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
