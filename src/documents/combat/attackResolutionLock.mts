import type { Creature } from '@actors/creature/Creature.mjs';
import { requestGm } from '@helpers/gmRequests.mjs';
import { removeTrackedProjectileAmmo } from '@items/physical/ammo/logic/ammoExpenditure.mjs';
import { COMBAT_KEYS } from '@settings/combat/constants.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';
import type { AttackCardFlags } from '@source/dice/chatCards/attackRollCard/attackRollCard.mjs';

import { runBonusRoundTask } from './bonusRoundStore.mjs';
import type { CombatSrd35e } from './CombatSrd35e.mjs';

const ATTACK_RESOLUTION_LOCK_REQUEST = 'attackResolutionLock';
const pending = new Map<string, Promise<void>>();
const activeClaims = new Map<string, ResolutionClaim>();

interface ResolutionClaim {
  id: string;
  userId: string;
  targetUuid: string;
  attemptId: string;
  previousResolutionMessageId: string | null;
}

function resolutionSnapshot(flags: AttackCardFlags): string {
  return JSON.stringify([
    flags.attackAttemptId, flags.replayAvailable, flags.lastResolutionMessageId ?? null,
    flags.attackerTokenUuid, flags.aooProvocationId ?? null, flags.aooOverrideTargetTokenUuid ?? null,
    flags.actionEconomySpent, flags.bonusSettlement ?? null, flags.ammoSpend ?? null,
    flags.targets.map(row => [
      row.actorUuid, row.tokenUuid, row.targetImage, row.resolved, row.hit, row.resolutionMessageId ?? null,
    ]),
  ]);
}

function hasResolutionClaim(messageId: string, flags: AttackCardFlags): boolean {
  return !!(activeClaims.get(messageId) ?? flags.resolutionClaim);
}

async function runTask(messageId: string, task: () => Promise<void>): Promise<void> {
  if (!game.user?.isGM || game.users.activeGM?.id !== game.user.id) throw new Error('Only the active GM can resolve attacks.');
  const operation = (pending.get(messageId) ?? Promise.resolve()).then(() => {
    if (!game.user?.isGM || game.users.activeGM?.id !== game.user.id) throw new Error('Only the active GM can resolve attacks.');
    const flags = game.messages.get(messageId)?.getFlag(SYSTEM_ID, 'attackCard') as AttackCardFlags | undefined;
    if (!flags) throw new Error('Attack card is unavailable.');
    const combatUuid = flags.actionEconomySpent?.combatUuid ?? flags.bonusSettlement?.combatUuid;
    const combat = combatUuid ? foundry.utils.fromUuidSync<CombatSrd35e>(combatUuid) : null;
    if (combatUuid && !combat) throw new Error('Attack combat is unavailable.');
    return combat ? runBonusRoundTask(combat, task) : task();
  });
  const completion = operation.then(() => {}, () => {});
  pending.set(messageId, completion);
  try { await operation; } finally {
    if (pending.get(messageId) === completion) pending.delete(messageId);
  }
}

async function changeResolutionClaim(
  messageId: string, targetUuid: string, claimId: string, userId: string, release: boolean, snapshot: string
): Promise<void> {
  const message = game.messages.get(messageId);
  const initial = message?.getFlag(SYSTEM_ID, 'attackCard') as AttackCardFlags | undefined;
  if (!message || !initial || !claimId) throw new Error('Attack card is unavailable.');
  await runTask(messageId, async () => {
    const flags = message.getFlag(SYSTEM_ID, 'attackCard') as AttackCardFlags | undefined;
    const user = game.users.get(userId);
    if (!flags || !user) throw new Error('Attack card is unavailable.');
    const claim = activeClaims.get(messageId) ?? flags.resolutionClaim;
    if (release) {
      if (!claim || claim.id !== claimId || claim.userId !== userId || claim.targetUuid !== targetUuid) {
        throw new Error('Attack resolution claim is stale.');
      }
      if (flags.replayStatus === 'processing') throw new Error('Attack replay requires GM recovery.');
      const row = flags.targets.find(candidate => candidate.actorUuid === targetUuid);
      if (row?.resolved && row.hit && row.resolutionMessageId
        && row.resolutionMessageId !== claim.previousResolutionMessageId
        && flags.ammoSpend?.status === 'spent' && flags.ammoSpend.recovery
        && flags.ammoSpend.recovery.recoveryChance !== 100) {
        await removeTrackedProjectileAmmo(flags);
      }
      await message.update({ 'flags.srd35e.attackCard.resolutionClaim': null });
      activeClaims.delete(messageId);
      return;
    }
    if (snapshot !== resolutionSnapshot(flags)) throw new Error('Attack targets changed; try again.');
    if (flags.ammoSpend?.status === 'pending') throw new Error('Ammunition expenditure requires recovery.');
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
        throw new Error(game.i18n.localize('srd35e.ROLL.ATTACK_CARD.UndoFirst'));
      }
    }
    if (flags.replayAvailable && flags.targets.filter(candidate => candidate.resolved).length > 1) {
      throw new Error('Cannot replay an attack with multiple resolved targets.');
    }
    const newClaim: ResolutionClaim = {
      id: claimId, userId, targetUuid, attemptId: flags.attackAttemptId,
      previousResolutionMessageId: row.resolutionMessageId ?? null,
    };
    activeClaims.set(messageId, newClaim);
    await message.update({ 'flags.srd35e.attackCard.resolutionClaim': newClaim });
  });
}

async function requestResolutionClaim(
  message: ChatMessage, targetUuid: string, claimId: string, release: boolean, snapshot: string
): Promise<void> {
  if (!message.id || !game.user?.id) throw new Error('Attack card is unavailable.');
  if (game.user.isGM && game.users.activeGM?.id === game.user.id) {
    await changeResolutionClaim(message.id, targetUuid, claimId, game.user.id, release, snapshot);
  } else {
    await requestGm(ATTACK_RESOLUTION_LOCK_REQUEST, { messageId: message.id, targetUuid, claimId, release, snapshot });
  }
}

export { ATTACK_RESOLUTION_LOCK_REQUEST, changeResolutionClaim, hasResolutionClaim, requestResolutionClaim, resolutionSnapshot, runTask };
export type { ResolutionClaim };
