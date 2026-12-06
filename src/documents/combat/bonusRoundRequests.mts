import { BONUS_STAND_UP_REQUEST, performBonusStandUp } from '@actors/creature/Actions/ChangeProneStatus.mjs';
import { registerGmRequest, requestGm } from '@helpers/gmRequests.mjs';
import { AMMO_EXPENDITURE_REQUEST, settleProjectileAmmo } from '@items/physical/ammo/logic/ammoExpenditure.mjs';
import { undoBonusItemAction } from '@source/dice/chatCards/actionSpentCard/actionSpentCard.mjs';
import { AOO_RETARGET_REQUEST, ATTACK_RETARGET_REQUEST, retargetAoOAttack, retargetAttack } from '@source/dice/chatCards/attackRollCard/attackRollCard.mjs';
import { undoBonusProneToggle } from '@source/dice/chatCards/proneToggleCard/proneToggleCard.mjs';
import {
  APPLY_DAMAGE_REQUEST,
  applyAttackResolutionDamage,
  UNDO_RESOLUTION_REQUEST,
  undoBonusAttackResolution,
} from '@source/dice/chatCards/resolutionCard/resolutionCard.mjs';

import { ATTACK_RESOLUTION_LOCK_REQUEST, changeResolutionClaim } from './attackResolutionLock.mjs';
import { BONUS_TOTAL_DEFENSE_REQUEST, performBonusTotalDefense } from './bonusRoundActions.mjs';
import { BONUS_ATTACK_REPLAY_REQUEST, BONUS_ATTACK_REQUEST, BONUS_ATTACK_RESERVATION_REQUEST, isBonusAttackReservation, replayAttack, reserveBonusAttack, settleBonusAttack } from './bonusRoundAttack.mjs';
import { BONUS_CARD_UNDO_REQUEST } from './bonusRoundCardUndo.mjs';
import { BONUS_ITEM_ACTION_REQUEST, BONUS_ITEM_RESERVATION_REQUEST, isBonusItemRequest, reserveBonusItemAction, settleBonusItemAction } from './bonusRoundItems.mjs';
import { BONUS_MOVEMENT_REQUEST, isBonusMovementRequest, reserveBonusMovement } from './bonusRoundMovement.mjs';
import type { BonusRound } from './bonusRounds.mjs';
import { advanceOwnedBonusTurn } from './bonusRoundStore.mjs';
import type { CombatSrd35e } from './CombatSrd35e.mjs';

const ADVANCE_BONUS_TURN = 'advanceBonusTurn';

function registerBonusRoundRequests(): void {
  registerGmRequest(AMMO_EXPENDITURE_REQUEST, async (payload, senderId) => {
    if (!payload || typeof payload !== 'object' || !('messageId' in payload) || typeof payload.messageId !== 'string') {
      throw new Error('Invalid ammunition expenditure request.');
    }
    await settleProjectileAmmo(payload.messageId, senderId);
  });
  registerGmRequest(ATTACK_RESOLUTION_LOCK_REQUEST, async (payload, senderId) => {
    if (!payload || typeof payload !== 'object') throw new Error('Invalid attack resolution claim.');
    const data = payload as Record<string, unknown>;
    if (typeof data.messageId !== 'string' || typeof data.targetUuid !== 'string' || typeof data.claimId !== 'string'
      || typeof data.release !== 'boolean' || typeof data.snapshot !== 'string') throw new Error('Invalid attack resolution claim.');
    await changeResolutionClaim(data.messageId, data.targetUuid, data.claimId, senderId, data.release, data.snapshot);
  });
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
  registerGmRequest(BONUS_STAND_UP_REQUEST, async (payload, senderId) => {
    if (typeof payload !== 'object' || payload === null) throw new Error('Invalid bonus stand-up request.');
    const data = payload as Record<string, unknown>;
    if (typeof data.combatId !== 'string' || typeof data.combatantId !== 'string' || typeof data.roundId !== 'string'
      || typeof data.revision !== 'number' || !Number.isSafeInteger(data.revision)) {
      throw new Error('Invalid bonus stand-up request.');
    }
    const combat = game.combats.get(data.combatId);
    if (!combat) throw new Error('Combat no longer exists.');
    await performBonusStandUp(combat, data.combatantId, data.roundId, data.revision, senderId);
  });
  registerGmRequest(BONUS_CARD_UNDO_REQUEST, async (payload, senderId) => {
    if (typeof payload !== 'object' || payload === null) throw new Error('Invalid bonus Undo request.');
    const data = payload as Record<string, unknown>;
    if (typeof data.messageId !== 'string' || (data.kind !== 'item' && data.kind !== 'prone')) {
      throw new Error('Invalid bonus Undo request.');
    }
    if (data.kind === 'item') await undoBonusItemAction(data.messageId, senderId);
    else await undoBonusProneToggle(data.messageId, senderId);
  });
  registerGmRequest(BONUS_TOTAL_DEFENSE_REQUEST, async (payload, senderId) => {
    if (typeof payload !== 'object' || payload === null) throw new Error('Invalid bonus Total Defense request.');
    const data = payload as Record<string, unknown>;
    if (typeof data.combatId !== 'string' || typeof data.combatantId !== 'string' || typeof data.roundId !== 'string'
      || typeof data.revision !== 'number' || !Number.isSafeInteger(data.revision)) {
      throw new Error('Invalid bonus Total Defense request.');
    }
    const combat = game.combats.get(data.combatId);
    if (!combat) throw new Error('Combat no longer exists.');
    await performBonusTotalDefense(combat, data.combatantId, data.roundId, data.revision, senderId);
  });
  registerGmRequest(BONUS_ATTACK_REQUEST, async (payload, senderId) => {
    if (typeof payload !== 'object' || payload === null || typeof (payload as Record<string, unknown>).messageId !== 'string') {
      throw new Error('Invalid bonus attack request.');
    }
    await settleBonusAttack((payload as { messageId: string }).messageId, senderId);
  });
  registerGmRequest(BONUS_ATTACK_RESERVATION_REQUEST, async (payload, senderId) => {
    if (!isBonusAttackReservation(payload)) throw new Error('Invalid bonus attack reservation.');
    await reserveBonusAttack(payload, senderId);
  });
  registerGmRequest(BONUS_ATTACK_REPLAY_REQUEST, async (payload, senderId) => {
    if (typeof payload !== 'object' || payload === null || typeof (payload as Record<string, unknown>).messageId !== 'string'
      || typeof (payload as Record<string, unknown>).targetUuid !== 'string') {
      throw new Error('Invalid attack replay request.');
    }
    const data = payload as { messageId: string; targetUuid: string };
    await replayAttack(data.messageId, senderId, data.targetUuid);
  });
  registerGmRequest(AOO_RETARGET_REQUEST, async (payload, senderId) => {
    if (typeof payload !== 'object' || payload === null || typeof (payload as Record<string, unknown>).messageId !== 'string'
      || typeof (payload as Record<string, unknown>).targetTokenUuid !== 'string') throw new Error('Invalid AoO retarget request.');
    const data = payload as { messageId: string; targetTokenUuid: string };
    await retargetAoOAttack(data.messageId, data.targetTokenUuid, senderId);
  });
  registerGmRequest(ATTACK_RETARGET_REQUEST, async (payload, senderId) => {
    if (typeof payload !== 'object' || payload === null) throw new Error('Invalid attack retarget request.');
    const data = payload as Record<string, unknown>;
    if (typeof data.messageId !== 'string' || !Array.isArray(data.targetTokenUuids)
      || !data.targetTokenUuids.every(uuid => typeof uuid === 'string')) throw new Error('Invalid attack retarget request.');
    await retargetAttack(data.messageId, data.targetTokenUuids, senderId);
  });
  registerGmRequest(BONUS_ITEM_ACTION_REQUEST, async (payload, senderId) => {
    if (!payload || typeof payload !== 'object') throw new Error('Invalid bonus item action request.');
    const data = payload as Record<string, unknown>;
    if (typeof data.combatId !== 'string' || typeof data.actionId !== 'string') throw new Error('Invalid bonus item action request.');
    await settleBonusItemAction(data.combatId, data.actionId, senderId);
  });
  registerGmRequest(BONUS_ITEM_RESERVATION_REQUEST, async (payload, senderId) => {
    if (!isBonusItemRequest(payload)) throw new Error('Invalid bonus item reservation.');
    await reserveBonusItemAction(payload, senderId);
  });
  registerGmRequest(BONUS_MOVEMENT_REQUEST, async (payload, senderId) => {
    if (!isBonusMovementRequest(payload)) throw new Error('Invalid bonus movement request.');
    await reserveBonusMovement(payload, senderId);
  });
  registerGmRequest(APPLY_DAMAGE_REQUEST, async (payload, senderId) => {
    if (typeof payload !== 'object' || payload === null || typeof (payload as Record<string, unknown>).messageId !== 'string') {
      throw new Error('Invalid attack damage request.');
    }
    await applyAttackResolutionDamage((payload as { messageId: string }).messageId, senderId);
  });
  registerGmRequest(UNDO_RESOLUTION_REQUEST, async (payload, senderId) => {
    if (typeof payload !== 'object' || payload === null || typeof (payload as Record<string, unknown>).messageId !== 'string') {
      throw new Error('Invalid attack resolution Undo request.');
    }
    await undoBonusAttackResolution((payload as { messageId: string }).messageId, senderId);
  });
}

function requestBonusTurn(combat: CombatSrd35e, round: BonusRound): Promise<void> {
  return requestGm(ADVANCE_BONUS_TURN, { combatId: combat.id, roundId: round.id, revision: round.revision });
}

export { registerBonusRoundRequests, requestBonusTurn };
