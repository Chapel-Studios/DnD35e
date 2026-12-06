import { beforeEach, describe, expect, it, vi } from 'vitest';

const { register, advance, request, stand, defense, itemUndo, proneUndo, attack, replay, attackUndo, applyDamage } = vi.hoisted(() => ({
  register: vi.fn(),
  advance: vi.fn(),
  request: vi.fn(),
  stand: vi.fn(),
  defense: vi.fn(),
  itemUndo: vi.fn(),
  proneUndo: vi.fn(),
  attack: vi.fn(),
  replay: vi.fn(),
  attackUndo: vi.fn(),
  applyDamage: vi.fn(),
}));

vi.mock('@helpers/gmRequests.mjs', () => ({ registerGmRequest: register, requestGm: request }));
vi.mock('@documents/combat/bonusRoundStore.mjs', () => ({ advanceOwnedBonusTurn: advance }));
vi.mock('@actors/creature/Actions/ChangeProneStatus.mjs', () => ({
  BONUS_STAND_UP_REQUEST: 'bonusStandUp',
  performBonusStandUp: stand,
}));
vi.mock('@documents/combat/bonusRoundActions.mjs', () => ({
  BONUS_TOTAL_DEFENSE_REQUEST: 'bonusTotalDefense',
  performBonusTotalDefense: defense,
}));
vi.mock('@source/dice/chatCards/actionSpentCard/actionSpentCard.mjs', () => ({ undoBonusItemAction: itemUndo }));
vi.mock('@source/dice/chatCards/proneToggleCard/proneToggleCard.mjs', () => ({ undoBonusProneToggle: proneUndo }));
vi.mock('@documents/combat/bonusRoundAttack.mjs', () => ({
  BONUS_ATTACK_REQUEST: 'settleBonusAttack', settleBonusAttack: attack,
  BONUS_ATTACK_RESERVATION_REQUEST: 'reserveBonusAttack', isBonusAttackReservation: vi.fn(), reserveBonusAttack: vi.fn(),
  BONUS_ATTACK_REPLAY_REQUEST: 'replayAttack', replayAttack: replay,
}));
vi.mock('@source/dice/chatCards/resolutionCard/resolutionCard.mjs', () => ({
  APPLY_DAMAGE_REQUEST: 'applyAttackResolutionDamage',
  applyAttackResolutionDamage: applyDamage,
  UNDO_RESOLUTION_REQUEST: 'undoAttackResolution',
  undoBonusAttackResolution: attackUndo,
}));

import { registerBonusRoundRequests } from '@documents/combat/bonusRoundRequests.mjs';

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('game', { combats: new Map([['combat', { id: 'combat' }]]) });
});

describe('bonus turn GM requests', () => {
  it('passes the authenticated sender and validated turn revision to the authorized operation', async () => {
    registerBonusRoundRequests();
    const handler = register.mock.calls.find(([type]) => type === 'advanceBonusTurn')![1];
    await handler({ combatId: 'combat', roundId: 'round', revision: 3, senderId: 'forged' }, 'actual');
    expect(advance).toHaveBeenCalledWith({ id: 'combat' }, 'round', 3, 'actual');
  });

  it('rejects malformed or deleted-combat requests without advancing', async () => {
    registerBonusRoundRequests();
    const handler = register.mock.calls.find(([type]) => type === 'advanceBonusTurn')![1];
    await expect(handler({ combatId: 'combat', roundId: 'round', revision: 1.5 }, 'player')).rejects.toThrow('Invalid');
    await expect(handler({ combatId: 'missing', roundId: 'round', revision: 0 }, 'player')).rejects.toThrow('no longer exists');
    expect(advance).not.toHaveBeenCalled();
  });

  it('validates stand-up requests and uses the server-authenticated sender', async () => {
    registerBonusRoundRequests();
    const handler = register.mock.calls.find(([type]) => type === 'bonusStandUp')![1];
    await handler({ combatId: 'combat', combatantId: 'fighter', roundId: 'round', revision: 3, senderId: 'forged' }, 'actual');
    expect(stand).toHaveBeenCalledWith({ id: 'combat' }, 'fighter', 'round', 3, 'actual');
    await expect(handler({ combatId: 'combat', combatantId: 'fighter', roundId: 'round', revision: 1.5 }, 'actual')).rejects.toThrow('Invalid');
    await expect(handler({ combatId: 'missing', combatantId: 'fighter', roundId: 'round', revision: 3 }, 'actual')).rejects.toThrow('no longer exists');
    expect(stand).toHaveBeenCalledOnce();
  });

  it('routes valid defense and Undo requests with the authenticated sender', async () => {
    registerBonusRoundRequests();
    const defenseHandler = register.mock.calls.find(([type]) => type === 'bonusTotalDefense')![1];
    const undoHandler = register.mock.calls.find(([type]) => type === 'undoBonusCard')![1];
    await defenseHandler({ combatId: 'combat', combatantId: 'fighter', roundId: 'round', revision: 3 }, 'actual');
    expect(defense).toHaveBeenCalledWith({ id: 'combat' }, 'fighter', 'round', 3, 'actual');
    await undoHandler({ kind: 'item', messageId: 'card', senderId: 'forged' }, 'actual');
    await undoHandler({ kind: 'prone', messageId: 'card' }, 'actual');
    expect(itemUndo).toHaveBeenCalledWith('card', 'actual');
    expect(proneUndo).toHaveBeenCalledWith('card', 'actual');
    await expect(undoHandler({ kind: 'other', messageId: 'card' }, 'actual')).rejects.toThrow('Invalid');
    const attackHandler = register.mock.calls.find(([type]) => type === 'settleBonusAttack')![1];
    const attackUndoHandler = register.mock.calls.find(([type]) => type === 'undoAttackResolution')![1];
    await attackHandler({ messageId: 'attack', senderId: 'forged' }, 'actual');
    await attackUndoHandler({ messageId: 'resolution', senderId: 'forged' }, 'actual');
    expect(attack).toHaveBeenCalledWith('attack', 'actual');
    expect(attackUndo).toHaveBeenCalledWith('resolution', 'actual');
  });
});
