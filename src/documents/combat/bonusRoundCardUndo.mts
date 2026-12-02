import { getBonusRoundBudget } from '@documents/combat/combatant/bonusRoundBudget.mjs';
import type { CombatantDnd35e } from '@documents/combat/combatant/CombatantDnd35e.mjs';
import type { CombatDnd35e } from '@documents/combat/CombatDnd35e.mjs';
import { requestGm } from '@helpers/gmRequests.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';

import { runBonusRoundTask } from './bonusRoundStore.mjs';

const BONUS_CARD_UNDO_REQUEST = 'undoBonusCard';
type BonusCardKind = 'prone' | 'item';

interface BonusCardUndoFlags {
  combatUuid: string;
  combatantId: string;
  bonusRoundId?: string;
  undone: boolean;
  undoPending?: boolean;
}

async function runBonusCardUndo<T extends BonusCardUndoFlags>(
  messageId: string,
  flagName: string,
  userId: string,
  execute: (message: ChatMessage, flags: T, combatant: CombatantDnd35e) => Promise<void>
): Promise<void> {
  const message = game.messages.get(messageId);
  const stored = message?.getFlag(SYSTEM_ID, flagName) as T | undefined;
  const initial = stored ? { ...stored } : undefined;
  const combat = initial?.combatUuid ? foundry.utils.fromUuidSync<CombatDnd35e>(initial.combatUuid) : null;
  if (!message || !initial?.bonusRoundId || !combat) throw new Error('Original bonus action is unavailable.');

  await runBonusRoundTask(combat, async () => {
    const flags = message.getFlag(SYSTEM_ID, flagName) as T | undefined;
    if (!flags || flags.combatUuid !== initial.combatUuid || flags.combatantId !== initial.combatantId
      || flags.bonusRoundId !== initial.bonusRoundId) throw new Error('Original bonus action has changed.');
    const combatant = combat.combatants.get(flags.combatantId) as CombatantDnd35e | undefined;
    const user = game.users.get(userId);
    if (!combatant || !user || !message.author?.isGM || (!user.isGM && !combatant.testUserPermission(user, 'OWNER'))) {
      throw new Error('User cannot undo this bonus action.');
    }
    if (flags.undone) return;
    if (flags.undoPending) throw new Error(game.i18n.localize('dnd35e.COMBAT.BONUS_ROUND.UndoRecoveryRequired'));
    getBonusRoundBudget(combatant, flags.bonusRoundId!);

    const pending = { ...flags, undoPending: true };
    try {
      await message.update({ [`flags.${SYSTEM_ID}.${flagName}`]: pending });
      await execute(message, pending, combatant);
    } catch (error) {
      ui.notifications.error(game.i18n.localize('dnd35e.COMBAT.BONUS_ROUND.UndoRecoveryRequired'));
      throw error;
    }
  });
}

async function requestBonusCardUndo(
  kind: BonusCardKind,
  message: ChatMessage,
  execute: (messageId: string, userId: string) => Promise<void>
): Promise<void> {
  if (!message.id || !game.user?.id) throw new Error('Cannot undo a bonus action without a message and user ID.');
  if (game.user.isGM && game.users.activeGM?.id === game.user.id) {
    await execute(message.id, game.user.id);
  } else {
    await requestGm(BONUS_CARD_UNDO_REQUEST, { kind, messageId: message.id });
  }
}

export { BONUS_CARD_UNDO_REQUEST, requestBonusCardUndo, runBonusCardUndo };
