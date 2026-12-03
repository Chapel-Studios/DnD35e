import type { Creature } from '@actors/creature/Creature.mjs';
import { requestGm } from '@helpers/gmRequests.mjs';
import { COMBAT_KEYS } from '@settings/combat/constants.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';
import type { AttackCardFlags } from '@source/dice/chatCards/attackRollCard/attackRollCard.mjs';

import { runBonusRoundTask } from './bonusRoundStore.mjs';
import type { CombatDnd35e } from './CombatDnd35e.mjs';

const ATTACK_RESOLUTION_LOCK_REQUEST = 'attackResolutionLock';
const pending = new Map<string, Promise<void>>();
const activeClaims = new Map<string, ResolutionClaim>();

interface ResolutionClaim {
  id: string;
  userId: string;
  targetUuid: string;
  attemptId: string;
}

async function runTask(messageId: string, flags: AttackCardFlags, task: () => Promise<void>): Promise<void> {
  const combatUuid = flags.actionEconomySpent?.combatUuid ?? flags.bonusSettlement?.combatUuid;
  const combat = combatUuid ? foundry.utils.fromUuidSync<CombatDnd35e>(combatUuid) : null;
  if (combatUuid && !combat) throw new Error('Attack combat is unavailable.');
  if (combat) return runBonusRoundTask(combat, task);
  if (!game.user?.isGM || game.users.activeGM?.id !== game.user.id) throw new Error('Only the active GM can resolve attacks.');
  const operation = (pending.get(messageId) ?? Promise.resolve()).then(task);
  const completion = operation.then(() => {}, () => {});
  pending.set(messageId, completion);
  try { await operation; } finally {
    if (pending.get(messageId) === completion) pending.delete(messageId);
  }
}

async function changeResolutionClaim(
  messageId: string, targetUuid: string, claimId: string, userId: string, release: boolean
): Promise<void> {
  const message = game.messages.get(messageId);
  const initial = message?.getFlag(SYSTEM_ID, 'attackCard') as AttackCardFlags | undefined;
  if (!message || !initial || !claimId) throw new Error('Attack card is unavailable.');
  await runTask(messageId, initial, async () => {
    const flags = message.getFlag(SYSTEM_ID, 'attackCard') as AttackCardFlags | undefined;
    const user = game.users.get(userId);
    if (!flags || !user) throw new Error('Attack card is unavailable.');
    const claim = activeClaims.get(messageId) ?? flags.resolutionClaim;
    if (release) {
      if (!claim || claim.id !== claimId || claim.userId !== userId || claim.targetUuid !== targetUuid) {
        throw new Error('Attack resolution claim is stale.');
      }
      if (flags.replayStatus === 'processing') throw new Error('Attack replay requires GM recovery.');
      await message.update({ 'flags.dnd35e.attackCard.resolutionClaim': null });
      activeClaims.delete(messageId);
      return;
    }
    const row = flags.targets.find(candidate => candidate.actorUuid === targetUuid);
    const target = row && foundry.utils.fromUuidSync<Creature>(targetUuid);
    if (!target || (!user.isGM && !(game.settings.get(SYSTEM_ID, COMBAT_KEYS.PLAYER_SELF_DEFENSE)
      && target.testUserPermission(user, 'OWNER')))) throw new Error('Attack defense is not authorized.');
    if (claim) throw new Error('Attack resolution is already in progress or requires recovery.');
    if (row.resolved) {
      const previous = row.resolutionMessageId
        ? game.messages.get(row.resolutionMessageId)?.getFlag(SYSTEM_ID, 'resolutionCard') as { undone?: boolean; attackAttemptId?: string } | undefined
        : undefined;
      if (!flags.replayAvailable || !previous?.undone || previous.attackAttemptId !== flags.attackAttemptId) {
        throw new Error(game.i18n.localize('dnd35e.ROLL.ATTACK_CARD.UndoFirst'));
      }
    }
    if (flags.replayAvailable && flags.targets.filter(candidate => candidate.resolved).length > 1) {
      throw new Error('Cannot replay an attack with multiple resolved targets.');
    }
    const newClaim: ResolutionClaim = { id: claimId, userId, targetUuid, attemptId: flags.attackAttemptId };
    activeClaims.set(messageId, newClaim);
    await message.update({ 'flags.dnd35e.attackCard.resolutionClaim': newClaim });
  });
}

async function requestResolutionClaim(message: ChatMessage, targetUuid: string, claimId: string, release: boolean): Promise<void> {
  if (!message.id || !game.user?.id) throw new Error('Attack card is unavailable.');
  if (game.user.isGM && game.users.activeGM?.id === game.user.id) {
    await changeResolutionClaim(message.id, targetUuid, claimId, game.user.id, release);
  } else {
    await requestGm(ATTACK_RESOLUTION_LOCK_REQUEST, { messageId: message.id, targetUuid, claimId, release });
  }
}

export { ATTACK_RESOLUTION_LOCK_REQUEST, changeResolutionClaim, requestResolutionClaim };
export type { ResolutionClaim };
