import { SYSTEM_ID } from '@settings/shared.mjs';

import type { BonusRound } from './bonusRounds.mjs';
import type { CombatDnd35e } from './CombatDnd35e.mjs';

const RECEIPT_FLAGS = ['bonusAttackReceipts', 'bonusItemReceipts', 'bonusMovementReceipts'] as const;
type ReceiptFlag = (typeof RECEIPT_FLAGS)[number];

interface PendingBonusOperation {
  flag: ReceiptFlag;
  id: string;
  status: string;
}

function getPendingBonusOperations(combat: CombatDnd35e, round: BonusRound): PendingBonusOperation[] {
  if (round.currentRound === null) return [];
  const budgetId = round.roundIds[round.currentRound];
  return RECEIPT_FLAGS.flatMap(flag => {
    const records = combat.getFlag(SYSTEM_ID, flag);
    if (!records || typeof records !== 'object' || Array.isArray(records)) return [];
    return Object.entries(records).flatMap(([id, value]) => {
      if (!value || typeof value !== 'object') return [];
      const receipt = value as { status?: unknown; budgetId?: unknown };
      return receipt.budgetId === budgetId
        && typeof receipt.status === 'string'
        && ['reserved', 'settling', 'processing', 'refunding'].includes(receipt.status)
        ? [{ flag, id, status: receipt.status }]
        : [];
    });
  });
}

function requireNoPendingBonusOperations(combat: CombatDnd35e, round: BonusRound): void {
  if (getPendingBonusOperations(combat, round).length) {
    throw new Error(game.i18n.localize('dnd35e.COMBAT.BONUS_ROUND.PendingActions'));
  }
}

async function reconcileBonusOperation(combat: CombatDnd35e, round: BonusRound, flag: string, id: string): Promise<void> {
  const pending = getPendingBonusOperations(combat, round).find(operation => operation.flag === flag && operation.id === id);
  if (!pending) throw new Error('The bonus operation is no longer pending.');
  const status = pending.flag === 'bonusAttackReceipts' ? 'cancelled' : 'settled';
  await combat.setFlag(SYSTEM_ID, `${pending.flag}.${pending.id}.status`, status);
}

export { getPendingBonusOperations, reconcileBonusOperation, requireNoPendingBonusOperations };
export type { PendingBonusOperation };
