import { requestGm } from '@helpers/gmRequests.mjs';
import type { TokenDocumentDnd35e } from '@scene/index.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';

import { requireBonusTurnParticipant } from './bonusRoundActions.mjs';
import { getActiveBonusRound, runBonusRoundTask } from './bonusRoundStore.mjs';
import type { CombatDnd35e } from './CombatDnd35e.mjs';

const BONUS_MOVEMENT_REQUEST = 'reserveBonusMovement';

interface BonusMovementRequest {
  combatId: string;
  combatantId: string;
  roundId: string;
  revision: number;
  movementId: string;
}

interface BonusMovementReceipt {
  status: 'reserved' | 'processing' | 'settled';
  combatantId: string;
  budgetId: string;
  tokenUuid: string;
  userId: string;
}

function isBonusMovementRequest(value: unknown): value is BonusMovementRequest {
  if (!value || typeof value !== 'object') return false;
  const data = value as Record<string, unknown>;
  return typeof data.combatId === 'string' && typeof data.combatantId === 'string'
    && typeof data.roundId === 'string' && Number.isSafeInteger(data.revision)
    && typeof data.movementId === 'string' && /^[a-zA-Z0-9]+$/.test(data.movementId);
}

function movementReceiptPath(movementId: string): string {
  if (!/^[a-zA-Z0-9]+$/.test(movementId)) throw new Error('Invalid bonus movement ID.');
  return `bonusMovementReceipts.${movementId}`;
}

async function reserveBonusMovement(data: BonusMovementRequest, userId: string): Promise<void> {
  const combat = game.combats.get(data.combatId) as CombatDnd35e | undefined;
  if (!combat) throw new Error('Bonus movement combat is unavailable.');
  await runBonusRoundTask(combat, async () => {
    const { combatant, token, budgetId } = requireBonusTurnParticipant(
      combat, data.combatantId, data.roundId, data.revision, userId
    );
    const round = getActiveBonusRound(combat)!;
    const participant = round.currentIndex === null ? undefined : round.participants[round.currentIndex];
    if (!participant?.grants.some(grant => grant === 'move' || grant === 'standard' || grant === 'fullRound')) {
      throw new Error(game.i18n.localize('dnd35e.COMBAT.BONUS_ROUND.NoMovementGrant'));
    }
    const path = movementReceiptPath(data.movementId);
    const prior = combat.getFlag(SYSTEM_ID, path) as BonusMovementReceipt | undefined;
    if (prior) {
      if (prior.status === 'reserved' && prior.userId === userId && prior.tokenUuid === token.uuid
        && prior.budgetId === budgetId) return;
      throw new Error('Duplicate bonus movement ID.');
    }
    const receipt: BonusMovementReceipt = {
      status: 'reserved', combatantId: combatant.id, budgetId, tokenUuid: token.uuid, userId,
    };
    await combat.setFlag(SYSTEM_ID, path, receipt);
  });
}

async function requestBonusMovement(combat: CombatDnd35e, combatantId: string, movementId: string): Promise<void> {
  const round = getActiveBonusRound(combat);
  if (!combat.id || !round || !game.user?.id) throw new Error('Bonus movement turn is unavailable.');
  const data = { combatId: combat.id, combatantId, roundId: round.id, revision: round.revision, movementId };
  if (game.user.isGM && game.users.activeGM?.id === game.user.id) await reserveBonusMovement(data, game.user.id);
  else await requestGm(BONUS_MOVEMENT_REQUEST, data);
}

function findBonusMovementCombat(token: TokenDocumentDnd35e, movementId: string): CombatDnd35e | undefined {
  const path = movementReceiptPath(movementId);
  const combats = [...(game.combats?.contents ?? [])];
  if (game.combat && !combats.includes(game.combat)) combats.push(game.combat);
  return combats.find(candidate => {
    const receipt = candidate.getFlag(SYSTEM_ID, path) as BonusMovementReceipt | undefined;
    return !!receipt && receipt.tokenUuid === token.uuid;
  }) as CombatDnd35e | undefined;
}

async function settleBonusMovement(
  token: TokenDocumentDnd35e,
  movementId: string,
  userId: string,
  settle: (combat: CombatDnd35e, budgetId: string) => Promise<void>
): Promise<boolean> {
  const combat = findBonusMovementCombat(token, movementId);
  if (!combat) return false;
  const path = movementReceiptPath(movementId);
  await runBonusRoundTask(combat, async () => {
    const receipt = combat.getFlag(SYSTEM_ID, path) as BonusMovementReceipt | undefined;
    if (!receipt || receipt.tokenUuid !== token.uuid || receipt.userId !== userId) {
      throw new Error('Bonus movement identity does not match its reservation.');
    }
    if (receipt.status === 'settled') return;
    if (receipt.status !== 'reserved') throw new Error('Bonus movement requires GM recovery.');
    await combat.setFlag(SYSTEM_ID, path, { ...receipt, status: 'processing' });
    try {
      await settle(combat, receipt.budgetId);
      await combat.setFlag(SYSTEM_ID, path, { ...receipt, status: 'settled' });
    } catch (error) {
      ui.notifications.error(game.i18n.localize('dnd35e.COMBAT.BONUS_ROUND.MovementRecoveryRequired'));
      throw error;
    }
  });
  return true;
}

export {
  BONUS_MOVEMENT_REQUEST,
  findBonusMovementCombat,
  isBonusMovementRequest,
  requestBonusMovement,
  reserveBonusMovement,
  settleBonusMovement,
};
