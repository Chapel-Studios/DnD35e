import type { Creature } from '@actors/creature/Creature.mjs';
import { applyChargedAE, applyDefensiveFightingAE } from '@actors/creature/logic/combatConditionAEs.mjs';
import { BOTH_HANDS_EQUIP_SLOT, WIELD_HANDS } from '@constants/equipmentSlots.mjs';
import { getBonusRoundBudget } from '@documents/combat/combatant/bonusRoundBudget.mjs';
import { canUseAoO, canUseHandAttack, getActionEconomy, markMovedAfterAttack, setTwoWeaponFightingChoice, spendAoO, spendAttackAction, spendHandBab } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatantSrd35e } from '@documents/combat/combatant/CombatantSrd35e.mjs';
import type { CombatSrd35e } from '@documents/combat/CombatSrd35e.mjs';
import type { TokenDocumentSrd35e } from '@documents/scene/tokenDocument/TokenDocumentSrd35e.mjs';
import { requestGm } from '@helpers/gmRequests.mjs';
import { settleProjectileAmmo } from '@items/physical/ammo/logic/ammoExpenditure.mjs';
import { COMBAT_KEYS } from '@settings/combat/constants.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';
import { parseActionChainId } from '@source/dice/chatCards/attackRollCard/actionChainSteps.mjs';
import type { AttackCardFlags } from '@source/dice/chatCards/attackRollCard/attackRollCard.mjs';
import { syncMovementCardSpend } from '@source/dice/chatCards/moveActionCard/moveActionCard.mjs';

import { getDetectedAoOAttack, getIndexedAoOAction, hasAoOAttack, isCurrentAoOTargetInReach, isSameAoOAttack } from './aoo/attack.mjs';
import { consumeRangedProvocation, reportProvocationError } from './aoo/detection.mjs';
import { getBonusAttackReceipt, setBonusAttackReceipt } from './bonusAttackReceipt.mjs';
import { requireBonusTurnParticipant } from './bonusRoundActions.mjs';
import { getActiveBonusRound, runBonusRoundTask } from './bonusRoundStore.mjs';
import { getCombatTurnSnapshot, isSameCombatTurn } from './combatTurnSnapshot.mjs';

const BONUS_ATTACK_REQUEST = 'settleBonusAttack';
const BONUS_ATTACK_RESERVATION_REQUEST = 'reserveBonusAttack';
const BONUS_ATTACK_REPLAY_REQUEST = 'replayAttack';
const pendingUnbudgetedReplays = new Map<string, Promise<void>>();

async function runUnbudgetedReplayTask(messageId: string, task: () => Promise<void>): Promise<void> {
  const previous = pendingUnbudgetedReplays.get(messageId) ?? Promise.resolve();
  const operation = previous.then(task);
  const completion = operation.then(() => {}, () => {});
  pendingUnbudgetedReplays.set(messageId, completion);
  try {
    await operation;
  } finally {
    if (pendingUnbudgetedReplays.get(messageId) === completion) pendingUnbudgetedReplays.delete(messageId);
  }
}

interface BonusAttackReservation {
  messageId: string;
  attemptId?: string;
  combatId: string;
  combatantId: string;
  roundId: string;
  revision: number;
  budgetId: string;
  tokenUuid: string;
  isFree: boolean;
  isAoO: boolean;
  actionChainId: string;
  targetTokenUuid: string | null;
  aooProvocationId?: string;
}

function isBonusAttackReservation(value: unknown): value is BonusAttackReservation {
  if (!value || typeof value !== 'object') return false;
  const data = value as Record<string, unknown>;
  return typeof data.messageId === 'string'
    && /^[a-zA-Z0-9]+$/.test(data.messageId)
    && (data.attemptId === undefined || (typeof data.attemptId === 'string' && /^[a-zA-Z0-9]+$/.test(data.attemptId)))
    && typeof data.combatId === 'string'
    && typeof data.combatantId === 'string'
    && typeof data.roundId === 'string'
    && Number.isSafeInteger(data.revision)
    && typeof data.budgetId === 'string'
    && typeof data.tokenUuid === 'string'
    && typeof data.isFree === 'boolean'
    && typeof data.isAoO === 'boolean'
    && typeof data.actionChainId === 'string'
    && (data.aooProvocationId === undefined || typeof data.aooProvocationId === 'string')
    && (data.targetTokenUuid === null || typeof data.targetTokenUuid === 'string');
}

async function reserveBonusAttack(data: BonusAttackReservation, userId: string): Promise<void> {
  const combat = game.combats.get(data.combatId) as CombatSrd35e | undefined;
  if (!combat) throw new Error('Bonus attack combat is unavailable.');
  await runBonusRoundTask(combat, async () => {
    const { combatant, actor, token, budgetId } = requireBonusTurnParticipant(
      combat, data.combatantId, data.roundId, data.revision, userId
    );
    const user = game.users.get(userId);
    const round = getActiveBonusRound(combat)!;
    const detected = round.aoo ? getDetectedAoOAttack(combat, round, combatant.id, data.actionChainId) : undefined;
    const target = data.targetTokenUuid
      ? foundry.utils.fromUuidSync<TokenDocumentSrd35e>(data.targetTokenUuid)
      : null;
    if (!user || (!user.isGM && data.isFree) || token.uuid !== data.tokenUuid || budgetId !== data.budgetId
      || data.aooProvocationId !== round.aoo?.provocationId
      || (round.aoo && (!data.isAoO || !detected || detected.target.uuid !== data.targetTokenUuid))) {
      throw new Error(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.ActionNotAuthorized'));
    }
    if (data.isAoO) {
      if (
        data.isFree
        || !getBonusRoundBudget(combatant, budgetId).aooAvailable
        || !canUseAoO(combatant)
        || !getIndexedAoOAction(actor, data.actionChainId)
        || !target || target.uuid !== data.targetTokenUuid
        || !target.actor
        || target.uuid === token.uuid
        || hasAoOAttack(combat, combatant.id, budgetId, round.aoo?.provocationId)
      ) {
        throw new Error(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.ActionNotAuthorized'));
      }
    }
    if (getBonusAttackReceipt(combat, data.messageId)) throw new Error('Duplicate bonus attack message ID.');
    await setBonusAttackReceipt(combat, data.messageId, {
      status: 'reserved', attemptId: data.attemptId ?? data.messageId, combatantId: combatant.id, budgetId, sequenceId: data.roundId,
      attackerTokenUuid: token.uuid, attackerActorUuid: actor.uuid, isAoO: data.isAoO,
      actionChainId: data.actionChainId, targetTokenUuid: data.targetTokenUuid, spent: null,
      turnSnapshot: getCombatTurnSnapshot(combat),
      ...(data.isAoO && target?.actor ? { targetActorUuid: target.actor.uuid } : {}),
      ...(detected ? { aoo: detected.snapshot } : {}),
    });
  });
}

async function requestBonusAttackReservation(messageId: string, flags: AttackCardFlags): Promise<void> {
  const bonus = flags.bonusSettlement;
  const combat = bonus && foundry.utils.fromUuidSync<CombatSrd35e>(bonus.combatUuid);
  if (!bonus || !combat?.id || !flags.attackerTokenUuid || !game.user?.id) {
    throw new Error('Bonus attack reservation is unavailable.');
  }
  const data: BonusAttackReservation = {
    messageId, attemptId: flags.attackAttemptId, combatId: combat.id, combatantId: bonus.combatantId, roundId: bonus.sequenceId,
    revision: bonus.roundRevision, budgetId: bonus.budgetId, tokenUuid: flags.attackerTokenUuid, isFree: bonus.isFree,
    isAoO: bonus.isAoO, actionChainId: flags.actionChainId,
    targetTokenUuid: flags.targets.length === 1 ? flags.targets[0].tokenUuid : null,
    ...(flags.aooProvocationId ? { aooProvocationId: flags.aooProvocationId } : {}),
  };
  if (game.user.isGM && game.users.activeGM?.id === game.user.id) await reserveBonusAttack(data, game.user.id);
  else await requestGm(BONUS_ATTACK_RESERVATION_REQUEST, data);
}

async function settleBonusAttack(messageId: string, userId: string): Promise<void> {
  const message = game.messages.get(messageId);
  const initial = message?.getFlag(SYSTEM_ID, 'attackCard') as AttackCardFlags | undefined;
  const settlement = initial?.bonusSettlement ? { ...initial.bonusSettlement } : undefined;
  const combat = settlement?.combatUuid ? foundry.utils.fromUuidSync<CombatSrd35e>(settlement.combatUuid) : null;
  if (!message || !settlement || !combat) throw new Error('Original bonus attack is unavailable.');

  await runBonusRoundTask(combat, async () => {
    const flags = message.getFlag(SYSTEM_ID, 'attackCard') as AttackCardFlags | undefined;
    const current = flags?.bonusSettlement;
    if (!flags || !current || current.combatUuid !== settlement.combatUuid
      || current.combatantId !== settlement.combatantId || current.sequenceId !== settlement.sequenceId
      || current.roundRevision !== settlement.roundRevision || current.budgetId !== settlement.budgetId) {
      throw new Error('Original bonus attack has changed.');
    }
    const { combatant, actor, token, budgetId } = requireBonusTurnParticipant(
      combat, current.combatantId, current.sequenceId, current.roundRevision, userId
    );
    const user = game.users.get(userId);
    if (!user || (!user.isGM && (message.author?.id !== userId || current.isFree)) || token.uuid !== flags.attackerTokenUuid
      || budgetId !== current.budgetId || !WIELD_HANDS.includes(flags.hand)
      || typeof current.isFree !== 'boolean' || typeof current.charge !== 'boolean' || typeof current.defensiveFighting !== 'boolean'
      || typeof current.isAoO !== 'boolean'
      || (current.twoWeaponFighting !== null && typeof current.twoWeaponFighting !== 'boolean')) {
      throw new Error(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.ActionNotAuthorized'));
    }
    const receipt = getBonusAttackReceipt(combat, messageId);
    if (receipt?.status === 'settled' && current.status === 'settled') return;
    if (
      !receipt
      || receipt.status !== 'reserved'
      || receipt.combatantId !== combatant.id
      || receipt.budgetId !== budgetId
      || receipt.sequenceId !== current.sequenceId
      || receipt.attackerTokenUuid !== token.uuid
      || receipt.attackerActorUuid !== actor.uuid
      || receipt.isAoO !== current.isAoO
      || receipt.actionChainId !== flags.actionChainId
      || receipt.attemptId !== flags.attackAttemptId
      || current.status !== 'pending'
      || flags.actionEconomySpent
    ) {
      throw new Error(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.AttackRecoveryRequired'));
    }
    const round = getActiveBonusRound(combat)!;
    const detected = round.aoo ? getDetectedAoOAttack(combat, round, combatant.id, flags.actionChainId) : undefined;
    if (flags.aooProvocationId !== round.aoo?.provocationId
      || !isSameAoOAttack(receipt.aoo, detected?.snapshot)
      || (round.aoo && (!current.isAoO || !detected || detected.target.uuid !== receipt.targetTokenUuid))) {
      throw new Error(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.AoOUnavailable'));
    }
    if (current.isAoO) {
      const targetTokenUuid = flags.targets.length === 1 ? flags.targets[0].tokenUuid : null;
      const overridden = !!flags.aooOverrideTargetTokenUuid;
      const target = targetTokenUuid
        ? foundry.utils.fromUuidSync<TokenDocumentSrd35e>(targetTokenUuid)
        : null;
      if (
        current.isFree
        || current.charge
        || current.twoWeaponFighting
        || !getBonusRoundBudget(combatant, budgetId).aooAvailable
        || !canUseAoO(combatant)
        || !getIndexedAoOAction(actor, flags.actionChainId)
        || !receipt.targetTokenUuid
        || (overridden
          ? (flags.aooOverrideTargetTokenUuid !== targetTokenUuid
            || receipt.aooOverrideTargetTokenUuid !== targetTokenUuid
            || !isCurrentAoOTargetInReach(combat, combatant.id, flags.actionChainId, targetTokenUuid!))
          : receipt.targetTokenUuid !== targetTokenUuid)
        || !target
        || target.uuid !== targetTokenUuid
        || !target.actor
        || (!overridden && target.actor.uuid !== receipt.targetActorUuid)
        || target.actor.uuid !== flags.targets[0].actorUuid
        || target.uuid === token.uuid
      ) {
        throw new Error(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.ActionNotAuthorized'));
      }
    }
    const system = actor.system;
    if (!('bab' in system) || typeof system.bab !== 'number' || !Number.isFinite(system.bab)) {
      throw new Error('Bonus attack has no valid base attack bonus.');
    }
    if (!current.isAoO && !current.isFree && !canUseHandAttack(combatant, flags.hand, budgetId)) {
      throw new Error(game.i18n.localize('srd35e.COMBAT.NoActionAvailable'));
    }
    try {
      const newReceipt = { ...receipt, status: 'settling' as const };
      await setBonusAttackReceipt(combat, messageId, newReceipt);
      await message.update({ 'flags.srd35e.attackCard.bonusSettlement.status': 'processing' });
      if (current.isAoO) {
        if (current.defensiveFighting) await applyDefensiveFightingAE(actor);
        if (!await spendAoO(combatant)) throw new Error(game.i18n.localize('srd35e.COMBAT.NoActionAvailable'));
        await setBonusAttackReceipt(combat, messageId, {
          ...newReceipt, status: 'settled', spent: null, turnSnapshot: getCombatTurnSnapshot(combat),
        });
        await message.update({
          'flags.srd35e.attackCard.actionEconomySpent': null,
          'flags.srd35e.attackCard.bonusSettlement.status': 'settled',
        });
        return;
      }
      if (current.charge) await applyChargedAE(actor);
      if (current.defensiveFighting) await applyDefensiveFightingAE(actor);
      if (current.twoWeaponFighting !== null) await setTwoWeaponFightingChoice(combatant, current.twoWeaponFighting, budgetId);
      let actionEconomySpent: AttackCardFlags['actionEconomySpent'] = null;
      if (!current.isFree) {
        const economy = getActionEconomy(combatant, budgetId);
        const charged = economy.used.chargedThisTurn;
        if (charged && economy.used.movedAfterAttack) throw new Error(game.i18n.localize('srd35e.COMBAT.NoActionAvailable'));
        const actionSpent = charged ? { standardActionSpent: false } : await spendAttackAction(combatant, budgetId);
        if (!actionSpent) throw new Error(game.i18n.localize('srd35e.COMBAT.NoActionAvailable'));
        await syncMovementCardSpend(combatant, budgetId);
        const hand = charged || !current.twoWeaponFighting ? BOTH_HANDS_EQUIP_SLOT : flags.hand;
        const babSpent = charged ? system.bab : 5;
        await spendHandBab(combatant, hand, babSpent, budgetId);
        actionEconomySpent = { ...actionSpent, hand, babSpent, bonusRoundId: budgetId, combatUuid: current.combatUuid, combatantId: combatant.id };
        if (charged) await markMovedAfterAttack(combatant, budgetId);
      }
      await setBonusAttackReceipt(combat, messageId, {
        ...newReceipt, status: 'settled', spent: actionEconomySpent, turnSnapshot: getCombatTurnSnapshot(combat),
      });
      await message.update({
        'flags.srd35e.attackCard.actionEconomySpent': actionEconomySpent,
        'flags.srd35e.attackCard.bonusSettlement.status': 'settled',
      });
    } catch (error) {
      ui.notifications.error(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.AttackRecoveryRequired'));
      throw error;
    }
  });
}

async function replayAttack(messageId: string, userId: string, targetUuid: string): Promise<void> {
  const message = game.messages.get(messageId);
  let flags = message?.getFlag(SYSTEM_ID, 'attackCard') as AttackCardFlags | undefined;
  if (!message || !flags?.replayAvailable || !flags.lastResolutionMessageId) {
    throw new Error('Attack replay is no longer available.');
  }
  const previousResolution = game.messages.get(flags.lastResolutionMessageId);
  const previous = previousResolution?.getFlag(SYSTEM_ID, 'resolutionCard') as {
    attackAttemptId?: string; attackMessageId?: string; undone?: boolean; actionRefunded?: boolean; operationStatus?: string;
  } | undefined;
  if (!previous?.undone || previous.attackAttemptId !== flags.attackAttemptId) {
    throw new Error('The previous attack resolution must be undone before replaying.');
  }
  const parsedActorUuid = parseActionChainId(flags.actionChainId)?.actorUuid;
  const actor = parsedActorUuid ? foundry.utils.fromUuidSync(parsedActorUuid) as Creature | null : null;
  const user = game.users.get(userId);
  function authorizeTarget(current: AttackCardFlags): void {
    const row = current.targets.find(candidate => candidate.actorUuid === targetUuid);
    const target = row ? foundry.utils.fromUuidSync<Creature>(row.actorUuid) : null;
    const selfDefense = !!game.settings.get(SYSTEM_ID, COMBAT_KEYS.PLAYER_SELF_DEFENSE);
    if (!user || !row || !target || (!user.isGM && !(selfDefense && target.testUserPermission(user, 'OWNER')))) {
      throw new Error(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.ActionNotAuthorized'));
    }
  }
  if (!actor || !user) {
    throw new Error(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.ActionNotAuthorized'));
  }
  authorizeTarget(flags);
  const settleReplayAmmo = async (): Promise<void> => {
    const current = message.getFlag(SYSTEM_ID, 'attackCard') as AttackCardFlags | undefined;
    if (!current?.ammoSpend) return;
    if (!message.author?.id) throw new Error('Original attack author is unavailable.');
    await settleProjectileAmmo(messageId, message.author.id);
  };
  const signalReplayProvocation = async (): Promise<void> => {
    const current = message.getFlag(SYSTEM_ID, 'attackCard') as AttackCardFlags | undefined;
    if (!game.combat?.started || !current?.provokesRanged || !current.attackerTokenUuid) return;
    try {
      await consumeRangedProvocation(messageId, game.user.id, current.attackAttemptId);
    } catch (error) {
      reportProvocationError(error);
      throw error;
    }
  };

  if (flags.bonusSettlement) {
    const combat = foundry.utils.fromUuidSync<CombatSrd35e>(flags.bonusSettlement.combatUuid);
    if (!combat || !message.id) throw new Error('Original bonus attack is unavailable.');
    const attemptId = foundry.utils.randomID();
    await runBonusRoundTask(combat, async () => {
      const current = message.getFlag(SYSTEM_ID, 'attackCard') as AttackCardFlags | undefined;
      const receipt = getBonusAttackReceipt(combat, messageId);
      if (current) authorizeTarget(current);
      if (receipt?.isAoO) {
        const oldResolution = current?.lastResolutionMessageId
          ? game.messages.get(current.lastResolutionMessageId)?.getFlag(SYSTEM_ID, 'resolutionCard') as typeof previous
          : undefined;
        const settlement = current?.bonusSettlement;
        const combatant = combat.combatants.get(receipt.combatantId) as CombatantSrd35e | undefined;
        const targetRow = current?.targets.length === 1 ? current.targets[0] : undefined;
        const target = targetRow?.tokenUuid
          ? foundry.utils.fromUuidSync<TokenDocumentSrd35e>(targetRow.tokenUuid)
          : null;
        const turnSnapshot = getCombatTurnSnapshot(combat);
        const laterUnrefunded = receipt.status === 'unrefunded' && oldResolution?.actionRefunded === false
          && !isSameCombatTurn(combat, receipt.turnSnapshot);
        if (!combat.started || !isSameCombatTurn(combat, turnSnapshot)
          || !current?.replayAvailable || current.replayStatus === 'processing'
          || current.attackAttemptId !== flags!.attackAttemptId || current.bonusRefundStatus !== 'completed'
          || receipt.attemptId !== current.attackAttemptId || receipt.spent !== null
          || !oldResolution?.undone || oldResolution.operationStatus !== 'completed'
          || oldResolution.attackMessageId !== messageId || oldResolution.attackAttemptId !== receipt.attemptId
          || (receipt.status !== 'refunded' && !laterUnrefunded)
          || !settlement || settlement.status !== 'settled' || !settlement.isAoO || settlement.isFree
          || settlement.charge || settlement.twoWeaponFighting || current.actionEconomySpent
          || settlement.combatUuid !== combat.uuid || settlement.combatantId !== receipt.combatantId
          || settlement.sequenceId !== receipt.sequenceId || settlement.budgetId !== receipt.budgetId
          || receipt.attackerActorUuid !== actor.uuid || receipt.actionChainId !== current.actionChainId
          || receipt.attackerTokenUuid !== current.attackerTokenUuid
          || combatant?.actor?.uuid !== receipt.attackerActorUuid || combatant.token?.uuid !== receipt.attackerTokenUuid
          || !getIndexedAoOAction(actor, receipt.actionChainId) || !canUseAoO(combatant)
          || current.aooProvocationId !== receipt.aoo?.provocationId
          || (receipt.aoo && (receipt.aoo.targetTokenUuid !== receipt.targetTokenUuid
            || receipt.aoo.opportunity.combatantId !== receipt.combatantId
            || receipt.aoo.opportunity.tokenUuid !== receipt.attackerTokenUuid))
          || !targetRow || targetRow.actorUuid !== targetUuid || !target || !target.actor
          || target.actor.uuid !== targetRow.actorUuid || target.uuid === combatant.token.uuid
          || target.parent?.id !== combatant.token.parent?.id
          || (current.aooOverrideTargetTokenUuid
            ? (current.aooOverrideTargetTokenUuid !== target.uuid
              || receipt.aooOverrideTargetTokenUuid !== target.uuid
              || !isCurrentAoOTargetInReach(combat, receipt.combatantId, receipt.actionChainId, target.uuid))
            : (receipt.targetTokenUuid !== target.uuid || receipt.targetActorUuid !== target.actor.uuid
              || !!receipt.aooOverrideTargetTokenUuid))) {
          throw new Error(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.ActionNotAuthorized'));
        }
        try {
          await message.update({ 'flags.srd35e.attackCard.replayStatus': 'processing' });
          await setBonusAttackReceipt(combat, messageId, {
            ...receipt, status: 'settling', attemptId, spent: null, turnSnapshot,
          });
          if (!isSameCombatTurn(combat, turnSnapshot) || !await spendAoO(combatant)) {
            throw new Error(game.i18n.localize('srd35e.COMBAT.NoActionAvailable'));
          }
          if (!isSameCombatTurn(combat, turnSnapshot)) {
            throw new Error(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.ActionTurnChanged'));
          }
          await setBonusAttackReceipt(combat, messageId, {
            ...receipt, status: 'settled', attemptId, spent: null, turnSnapshot,
          });
          await message.update({
            'flags.srd35e.attackCard.attackAttemptId': attemptId,
            'flags.srd35e.attackCard.replayAvailable': false,
            'flags.srd35e.attackCard.replayStatus': null,
            'flags.srd35e.attackCard.actionEconomySpent': null,
            'flags.srd35e.attackCard.bonusRefundStatus': null,
          });
        } catch (error) {
          ui.notifications.error(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.AttackRecoveryRequired'));
          throw error;
        }
        return;
      }
      if (receipt && !isSameCombatTurn(combat, receipt.turnSnapshot)) {
        throw new Error(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.ActionTurnChanged'));
      }
      if (!current?.replayAvailable || current.attackAttemptId !== flags!.attackAttemptId
        || current.bonusSettlement?.status !== 'settled' || !receipt || receipt.status !== 'refunded'
        || receipt.attemptId !== current.attackAttemptId || current.bonusRefundStatus !== 'completed') {
        throw new Error('Original bonus attack receipt is stale.');
      }
      requireBonusTurnParticipant(combat, current.bonusSettlement.combatantId, current.bonusSettlement.sequenceId,
        current.bonusSettlement.roundRevision, game.user.id);
      await message.update({ 'flags.srd35e.attackCard.replayStatus': 'processing' });
      await setBonusAttackReceipt(combat, messageId, {
        ...receipt, status: 'reserved', attemptId, spent: null, turnSnapshot: getCombatTurnSnapshot(combat),
      });
      await message.update({
        'flags.srd35e.attackCard.attackAttemptId': attemptId,
        'flags.srd35e.attackCard.replayAvailable': false,
        'flags.srd35e.attackCard.actionEconomySpent': null,
        'flags.srd35e.attackCard.bonusSettlement.status': 'pending',
        'flags.srd35e.attackCard.bonusRefundStatus': null,
        ...(current.ammoSpend ? { 'flags.srd35e.attackCard.ammoSpend.status': 'pending' } : {}),
      });
    });
    const receipt = getBonusAttackReceipt(combat, messageId);
    if (!receipt?.isAoO) {
      await settleBonusAttack(messageId, game.user.id);
      await settleReplayAmmo();
      await message.update({ 'flags.srd35e.attackCard.replayStatus': null });
      await signalReplayProvocation();
    }
    return;
  }

  const spent = flags.actionEconomySpent;
  if (!spent) {
    if (flags.bonusSettlement) throw new Error('Bonus attack action receipt is unavailable.');
    if (!game.user?.isGM || game.users.activeGM?.id !== game.user.id) {
      throw new Error('Only the active GM can replay an attack without a combat budget.');
    }
    await runUnbudgetedReplayTask(messageId, async () => {
      const current = message!.getFlag(SYSTEM_ID, 'attackCard') as AttackCardFlags | undefined;
      if (current) authorizeTarget(current);
      const currentResolution = current?.lastResolutionMessageId
        ? game.messages.get(current.lastResolutionMessageId)?.getFlag(SYSTEM_ID, 'resolutionCard') as { attackAttemptId?: string; undone?: boolean } | undefined
        : undefined;
      if (!current?.replayAvailable || current.attackAttemptId !== flags!.attackAttemptId
        || !currentResolution?.undone || currentResolution.attackAttemptId !== current.attackAttemptId) {
        throw new Error('Original attack action receipt is stale.');
      }
      await message!.update({ 'flags.srd35e.attackCard.replayStatus': 'processing' });
      await message!.update({
        'flags.srd35e.attackCard.attackAttemptId': foundry.utils.randomID(),
        'flags.srd35e.attackCard.replayAvailable': false,
        ...(current.ammoSpend ? { 'flags.srd35e.attackCard.ammoSpend.status': 'pending' } : {}),
      });
      await settleReplayAmmo();
      await message!.update({ 'flags.srd35e.attackCard.replayStatus': null });
    });
    await signalReplayProvocation();
    return;
  }
  const combat = spent?.combatUuid ? foundry.utils.fromUuidSync<CombatSrd35e>(spent.combatUuid) : null;
  const combatantId = spent?.combatantId;
  if (!spent || !combat || !combatantId) throw new Error('Original attack action receipt is unavailable.');
  const attemptId = foundry.utils.randomID();
  await runBonusRoundTask(combat, async () => {
    flags = message!.getFlag(SYSTEM_ID, 'attackCard') as AttackCardFlags | undefined;
    if (flags) authorizeTarget(flags);
    if (!flags?.replayAvailable || flags.attackAttemptId !== previous.attackAttemptId) {
      throw new Error('Original attack action receipt is stale.');
    }
    const combatant = combat.combatants.get(combatantId) as CombatantSrd35e | undefined;
    const turn = combat.turn;
    if (!combatant || !actor || turn === null || turn === undefined || combat.turns[turn]?.id !== combatant.id
      || combatant.actor?.uuid !== actor.uuid || !canUseHandAttack(combatant, spent.hand)) {
      throw new Error(game.i18n.localize('srd35e.COMBAT.NoActionAvailable'));
    }
    const economy = getActionEconomy(combatant);
    const charged = economy.used.chargedThisTurn;
    if (charged && economy.used.movedAfterAttack) throw new Error(game.i18n.localize('srd35e.COMBAT.NoActionAvailable'));
    await message.update({ 'flags.srd35e.attackCard.replayStatus': 'processing' });
    const actionSpent = charged ? { standardActionSpent: false } : await spendAttackAction(combatant);
    if (!actionSpent) throw new Error(game.i18n.localize('srd35e.COMBAT.NoActionAvailable'));
    const hand = spent.hand;
    const babSpent = charged ? actor.system.bab : 5;
    await spendHandBab(combatant, hand, babSpent);
    await syncMovementCardSpend(combatant);
    if (charged) await markMovedAfterAttack(combatant);
    await message.update({
      'flags.srd35e.attackCard.attackAttemptId': attemptId,
      'flags.srd35e.attackCard.replayAvailable': false,
      ...(flags.ammoSpend ? { 'flags.srd35e.attackCard.ammoSpend.status': 'pending' } : {}),
      'flags.srd35e.attackCard.actionEconomySpent': {
        ...actionSpent, hand, babSpent, combatUuid: combat.uuid, combatantId: combatant.id,
        turnSnapshot: getCombatTurnSnapshot(combat),
      },
    });
    await settleReplayAmmo();
    await message.update({ 'flags.srd35e.attackCard.replayStatus': null });
  });
  await signalReplayProvocation();
}

async function requestBonusAttackSettlement(message: ChatMessage): Promise<void> {
  if (!message.id || !game.user?.id) throw new Error('Cannot settle a bonus attack without a message and user ID.');
  if (game.user.isGM && game.users.activeGM?.id === game.user.id) {
    await settleBonusAttack(message.id, game.user.id);
  } else {
    await requestGm(BONUS_ATTACK_REQUEST, { messageId: message.id });
  }
}

async function requestAttackReplay(message: ChatMessage, targetUuid: string): Promise<void> {
  if (!message.id || !game.user?.id) throw new Error('Cannot replay an attack without a message and user ID.');
  if (game.user.isGM && game.users.activeGM?.id === game.user.id) {
    await replayAttack(message.id, game.user.id, targetUuid);
  } else {
    await requestGm(BONUS_ATTACK_REPLAY_REQUEST, { messageId: message.id, targetUuid });
  }
}

export {
  BONUS_ATTACK_REPLAY_REQUEST,
  BONUS_ATTACK_REQUEST,
  BONUS_ATTACK_RESERVATION_REQUEST,
  isBonusAttackReservation,
  replayAttack,
  requestAttackReplay,
  requestBonusAttackReservation,
  requestBonusAttackSettlement,
  reserveBonusAttack,
  settleBonusAttack,
};
