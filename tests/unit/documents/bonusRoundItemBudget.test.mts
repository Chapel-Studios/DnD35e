import type { ActorDnd35e } from '@actors/baseActor/index.mjs';
import { getItemActionBudget } from '@items/physical/physicalItem/events/itemActionBudget.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllGlobals());

describe('item action bonus budget selection', () => {
  it('selects the current linked-token combatant rather than the first actor match', () => {
    const actor = { id: 'actor', uuid: 'Actor.actor' } as unknown as ActorDnd35e;
    const first = { id: 'first', actor };
    const second = { id: 'second', actor };
    const round = { status: 'active', currentIndex: 1, currentRound: 0, participants: [{ combatantId: 'first' }, { combatantId: 'second' }], roundIds: ['round'] };
    vi.stubGlobal('game', {
      combat: { started: true, uuid: 'Combat.original', getCombatantsByActor: () => [first, second], getFlag: () => [round] },
    });
    expect(getItemActionBudget(actor)).toEqual({ combatant: second, bonusRoundId: 'round', combatUuid: 'Combat.original' });
  });

  it('does not charge a different synthetic actor sharing the same actor id', () => {
    const actor = { id: 'actor', uuid: 'Scene.one.Token.one.Actor.actor' } as unknown as ActorDnd35e;
    const otherActor = { id: 'actor', uuid: 'Scene.one.Token.two.Actor.actor' };
    const combatant = { id: 'other', actor: otherActor };
    const round = { status: 'active', currentIndex: 0, currentRound: 0, participants: [{ combatantId: 'other' }], roundIds: ['round'] };
    const warn = vi.fn();
    vi.stubGlobal('game', {
      combat: { started: true, uuid: 'Combat.original', getCombatantsByActor: () => [combatant], getFlag: () => [round] },
      i18n: { localize: (key: string) => key },
    });
    vi.stubGlobal('ui', { notifications: { warn } });
    expect(getItemActionBudget(actor)).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
  });
});
