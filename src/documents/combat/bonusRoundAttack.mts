import { applyChargedAE, applyDefensiveFightingAE } from '@actors/creature/logic/combatConditionAEs.mjs';
import { BOTH_HANDS_EQUIP_SLOT, WIELD_HANDS } from '@constants/equipmentSlots.mjs';
import { getBonusRoundBudget } from '@documents/combat/combatant/bonusRoundBudget.mjs';
import { canUseAoO, canUseHandAttack, getActionEconomy, markMovedAfterAttack, setTwoWeaponFightingChoice, spendAoO, spendAttackAction, spendHandBab } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatDnd35e } from '@documents/combat/CombatDnd35e.mjs';
import type { TokenDocumentDnd35e } from '@documents/scene/tokenDocument/TokenDocumentDnd35e.mjs';
import { requestGm } from '@helpers/gmRequests.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';
import type { AttackCardFlags } from '@source/dice/chatCards/attackRollCard/attackRollCard.mjs';
import { syncMovementCardSpend } from '@source/dice/chatCards/moveActionCard/moveActionCard.mjs';

import { getDetectedAoOAttack, getIndexedAoOAction, hasAoOAttack, isSameAoOAttack } from './aoo/attack.mjs';
import { getBonusAttackReceipt, setBonusAttackReceipt } from './bonusAttackReceipt.mjs';
import { requireBonusTurnParticipant } from './bonusRoundActions.mjs';
import { getActiveBonusRound, runBonusRoundTask } from './bonusRoundStore.mjs';

const BONUS_ATTACK_REQUEST = 'settleBonusAttack';
const BONUS_ATTACK_RESERVATION_REQUEST = 'reserveBonusAttack';

interface BonusAttackReservation {
  messageId: string;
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
  const combat = game.combats.get(data.combatId) as CombatDnd35e | undefined;
  if (!combat) throw new Error('Bonus attack combat is unavailable.');
  await runBonusRoundTask(combat, async () => {
    const { combatant, actor, token, budgetId } = requireBonusTurnParticipant(
      combat, data.combatantId, data.roundId, data.revision, userId
    );
    const user = game.users.get(userId);
    const round = getActiveBonusRound(combat)!;
    const detected = round.aoo ? getDetectedAoOAttack(combat, round, combatant.id, data.actionChainId) : undefined;
    if (!user || (!user.isGM && data.isFree) || token.uuid !== data.tokenUuid || budgetId !== data.budgetId
      || data.aooProvocationId !== round.aoo?.provocationId
      || (round.aoo && (!data.isAoO || !detected || detected.target.uuid !== data.targetTokenUuid))) {
      throw new Error(game.i18n.localize('dnd35e.COMBAT.BONUS_ROUND.ActionNotAuthorized'));
    }
    if (data.isAoO) {
      const target = data.targetTokenUuid
        ? foundry.utils.fromUuidSync<TokenDocumentDnd35e>(data.targetTokenUuid)
        : null;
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
        throw new Error(game.i18n.localize('dnd35e.COMBAT.BONUS_ROUND.ActionNotAuthorized'));
      }
    }
    if (getBonusAttackReceipt(combat, data.messageId)) throw new Error('Duplicate bonus attack message ID.');
    await setBonusAttackReceipt(combat, data.messageId, {
      status: 'reserved', combatantId: combatant.id, budgetId, sequenceId: data.roundId,
      attackerTokenUuid: token.uuid, attackerActorUuid: actor.uuid, isAoO: data.isAoO,
      actionChainId: data.actionChainId, targetTokenUuid: data.targetTokenUuid, spent: null,
      ...(detected ? { aoo: detected.snapshot } : {}),
    });
  });
}

async function requestBonusAttackReservation(messageId: string, flags: AttackCardFlags): Promise<void> {
  const bonus = flags.bonusSettlement;
  const combat = bonus && foundry.utils.fromUuidSync<CombatDnd35e>(bonus.combatUuid);
  if (!bonus || !combat?.id || !flags.attackerTokenUuid || !game.user?.id) {
    throw new Error('Bonus attack reservation is unavailable.');
  }
  const data: BonusAttackReservation = {
    messageId, combatId: combat.id, combatantId: bonus.combatantId, roundId: bonus.sequenceId,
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
  const combat = settlement?.combatUuid ? foundry.utils.fromUuidSync<CombatDnd35e>(settlement.combatUuid) : null;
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
      throw new Error(game.i18n.localize('dnd35e.COMBAT.BONUS_ROUND.ActionNotAuthorized'));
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
      || current.status !== 'pending'
      || flags.actionEconomySpent
    ) {
      throw new Error(game.i18n.localize('dnd35e.COMBAT.BONUS_ROUND.AttackRecoveryRequired'));
    }
    const round = getActiveBonusRound(combat)!;
    const detected = round.aoo ? getDetectedAoOAttack(combat, round, combatant.id, flags.actionChainId) : undefined;
    if (flags.aooProvocationId !== round.aoo?.provocationId
      || !isSameAoOAttack(receipt.aoo, detected?.snapshot)
      || (round.aoo && (!current.isAoO || !detected || detected.target.uuid !== receipt.targetTokenUuid))) {
      throw new Error(game.i18n.localize('dnd35e.COMBAT.BONUS_ROUND.AoOUnavailable'));
    }
    if (current.isAoO) {
      const targetTokenUuid = flags.targets.length === 1 ? flags.targets[0].tokenUuid : null;
      const target = targetTokenUuid
        ? foundry.utils.fromUuidSync<TokenDocumentDnd35e>(targetTokenUuid)
        : null;
      if (
        current.isFree
        || current.charge
        || current.twoWeaponFighting
        || !getBonusRoundBudget(combatant, budgetId).aooAvailable
        || !canUseAoO(combatant)
        || !getIndexedAoOAction(actor, flags.actionChainId)
        || !receipt.targetTokenUuid
        || receipt.targetTokenUuid !== targetTokenUuid
        || !target
        || target.uuid !== targetTokenUuid
        || !target.actor
        || target.actor.uuid !== flags.targets[0].actorUuid
        || target.uuid === token.uuid
      ) {
        throw new Error(game.i18n.localize('dnd35e.COMBAT.BONUS_ROUND.ActionNotAuthorized'));
      }
    }
    const system = actor.system;
    if (!('bab' in system) || typeof system.bab !== 'number' || !Number.isFinite(system.bab)) {
      throw new Error('Bonus attack has no valid base attack bonus.');
    }
    if (!current.isAoO && !current.isFree && !canUseHandAttack(combatant, flags.hand, budgetId)) {
      throw new Error(game.i18n.localize('dnd35e.COMBAT.NoActionAvailable'));
    }
    try {
      const newReceipt = { ...receipt, status: 'settling' as const };
      await setBonusAttackReceipt(combat, messageId, newReceipt);
      await message.update({ 'flags.dnd35e.attackCard.bonusSettlement.status': 'processing' });
      if (current.isAoO) {
        if (current.defensiveFighting) await applyDefensiveFightingAE(actor);
        if (!await spendAoO(combatant)) throw new Error(game.i18n.localize('dnd35e.COMBAT.NoActionAvailable'));
        await setBonusAttackReceipt(combat, messageId, { ...newReceipt, status: 'settled', spent: null });
        await message.update({
          'flags.dnd35e.attackCard.actionEconomySpent': null,
          'flags.dnd35e.attackCard.bonusSettlement.status': 'settled',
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
        if (charged && economy.used.movedAfterAttack) throw new Error(game.i18n.localize('dnd35e.COMBAT.NoActionAvailable'));
        const actionSpent = charged ? { standardActionSpent: false } : await spendAttackAction(combatant, budgetId);
        if (!actionSpent) throw new Error(game.i18n.localize('dnd35e.COMBAT.NoActionAvailable'));
        await syncMovementCardSpend(combatant, budgetId);
        const hand = charged || !current.twoWeaponFighting ? BOTH_HANDS_EQUIP_SLOT : flags.hand;
        const babSpent = charged ? system.bab : 5;
        await spendHandBab(combatant, hand, babSpent, budgetId);
        actionEconomySpent = { ...actionSpent, hand, babSpent, bonusRoundId: budgetId, combatUuid: current.combatUuid, combatantId: combatant.id };
        if (charged) await markMovedAfterAttack(combatant, budgetId);
      }
      await setBonusAttackReceipt(combat, messageId, { ...newReceipt, status: 'settled', spent: actionEconomySpent });
      await message.update({
        'flags.dnd35e.attackCard.actionEconomySpent': actionEconomySpent,
        'flags.dnd35e.attackCard.bonusSettlement.status': 'settled',
      });
    } catch (error) {
      ui.notifications.error(game.i18n.localize('dnd35e.COMBAT.BONUS_ROUND.AttackRecoveryRequired'));
      throw error;
    }
  });
}

async function requestBonusAttackSettlement(message: ChatMessage): Promise<void> {
  if (!message.id || !game.user?.id) throw new Error('Cannot settle a bonus attack without a message and user ID.');
  if (game.user.isGM && game.users.activeGM?.id === game.user.id) {
    await settleBonusAttack(message.id, game.user.id);
  } else {
    await requestGm(BONUS_ATTACK_REQUEST, { messageId: message.id });
  }
}

export {
  BONUS_ATTACK_REQUEST,
  BONUS_ATTACK_RESERVATION_REQUEST,
  isBonusAttackReservation,
  requestBonusAttackReservation,
  requestBonusAttackSettlement,
  reserveBonusAttack,
  settleBonusAttack,
};
