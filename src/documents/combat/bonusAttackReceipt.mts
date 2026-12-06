import type { WieldedHand } from '@constants/equipmentSlots.mjs';
import type { AttackActionSpend } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatSrd35e } from '@documents/combat/CombatSrd35e.mjs';
import type { CombatTurnSnapshot } from '@documents/combat/combatTurnSnapshot.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';

import type { AoOAttackSnapshot } from './aoo/attack.mjs';

interface BonusAttackReceipt {
  status: 'reserved' | 'settling' | 'settled' | 'refunding' | 'refunded' | 'unrefunded' | 'cancelled';
  attemptId: string;
  combatantId: string;
  budgetId: string;
  sequenceId: string;
  attackerTokenUuid: string;
  attackerActorUuid: string;
  isAoO: boolean;
  aoo?: AoOAttackSnapshot;
  aooOverrideTargetTokenUuid?: string;
  actionChainId: string;
  targetTokenUuid: string | null;
  targetActorUuid?: string;
  turnSnapshot: CombatTurnSnapshot;
  spent: (AttackActionSpend & { hand: WieldedHand; babSpent: number }) | null;
}

function receiptPath(messageId: string): string {
  if (!/^[a-zA-Z0-9]+$/.test(messageId)) throw new Error('Invalid bonus attack message ID.');
  return `bonusAttackReceipts.${messageId}`;
}

function getBonusAttackReceipt(combat: CombatSrd35e, messageId: string): BonusAttackReceipt | undefined {
  return combat.getFlag(SYSTEM_ID, receiptPath(messageId)) as BonusAttackReceipt | undefined;
}

function findBonusAttackReceipt(messageId: string): BonusAttackReceipt | undefined {
  const combats = [...(game.combats?.contents ?? [])];
  if (game.combat && !combats.includes(game.combat)) combats.push(game.combat);
  return combats.map(combat => getBonusAttackReceipt(combat, messageId)).find(receipt => receipt !== undefined);
}

async function setBonusAttackReceipt(combat: CombatSrd35e, messageId: string, receipt: BonusAttackReceipt): Promise<void> {
  await combat.setFlag(SYSTEM_ID, receiptPath(messageId), receipt);
}

export { findBonusAttackReceipt, getBonusAttackReceipt, setBonusAttackReceipt };
export type { BonusAttackReceipt };
