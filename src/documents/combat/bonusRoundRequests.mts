import { registerGmRequest, requestGm } from '@helpers/gmRequests.mjs';

import type { BonusRound } from './bonusRounds.mjs';
import { advanceOwnedBonusTurn } from './bonusRoundStore.mjs';
import type { CombatDnd35e } from './CombatDnd35e.mjs';

const ADVANCE_BONUS_TURN = 'advanceBonusTurn';

function registerBonusRoundRequests(): void {
  registerGmRequest(ADVANCE_BONUS_TURN, async (payload, senderId) => {
    if (typeof payload !== 'object' || payload === null) throw new Error('Invalid bonus-turn request.');
    const data = payload as Record<string, unknown>;
    if (typeof data.combatId !== 'string' || typeof data.roundId !== 'string'
      || typeof data.revision !== 'number' || !Number.isSafeInteger(data.revision)) {
      throw new Error('Invalid bonus-turn request.');
    }
    const combat = game.combats.get(data.combatId);
    if (!combat) throw new Error('Combat no longer exists.');
    await advanceOwnedBonusTurn(combat, data.roundId, data.revision, senderId);
  });
}

function requestBonusTurn(combat: CombatDnd35e, round: BonusRound): Promise<void> {
  return requestGm(ADVANCE_BONUS_TURN, { combatId: combat.id, roundId: round.id, revision: round.revision });
}

export { registerBonusRoundRequests, requestBonusTurn };
