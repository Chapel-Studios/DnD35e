import { beforeEach, describe, expect, it, vi } from 'vitest';

const { register, advance, request } = vi.hoisted(() => ({
  register: vi.fn(),
  advance: vi.fn(),
  request: vi.fn(),
}));

vi.mock('@helpers/gmRequests.mjs', () => ({ registerGmRequest: register, requestGm: request }));
vi.mock('@documents/combat/bonusRoundStore.mjs', () => ({ advanceOwnedBonusTurn: advance }));

import { registerBonusRoundRequests } from '@documents/combat/bonusRoundRequests.mjs';

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('game', { combats: new Map([['combat', { id: 'combat' }]]) });
});

describe('bonus turn GM requests', () => {
  it('passes the authenticated sender and validated turn revision to the authorized operation', async () => {
    registerBonusRoundRequests();
    const handler = register.mock.calls[0][1];
    await handler({ combatId: 'combat', roundId: 'round', revision: 3, senderId: 'forged' }, 'actual');
    expect(advance).toHaveBeenCalledWith({ id: 'combat' }, 'round', 3, 'actual');
  });

  it('rejects malformed or deleted-combat requests without advancing', async () => {
    registerBonusRoundRequests();
    const handler = register.mock.calls[0][1];
    await expect(handler({ combatId: 'combat', roundId: 'round', revision: 1.5 }, 'player')).rejects.toThrow('Invalid');
    await expect(handler({ combatId: 'missing', roundId: 'round', revision: 0 }, 'player')).rejects.toThrow('no longer exists');
    expect(advance).not.toHaveBeenCalled();
  });
});
