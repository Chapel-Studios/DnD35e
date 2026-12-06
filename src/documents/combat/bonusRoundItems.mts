import type { ActorSrd35e } from '@actors/baseActor/index.mjs';
import { ACTION_ECONOMY } from '@constants/actionEconomy.mjs';
import { spendAction } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatSrd35e } from '@documents/combat/CombatSrd35e.mjs';
import { requestGm } from '@helpers/gmRequests.mjs';
import { weaponItemType } from '@items/itemTypes.mjs';
import type { PhysicalItem } from '@items/physical/physicalItem/index.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';
import { buildActionEconomyWarningCard, buildItemActionSpentCard } from '@source/dice/index.mjs';

import { requireBonusTurnParticipant } from './bonusRoundActions.mjs';
import { getActiveBonusRound, runBonusRoundTask } from './bonusRoundStore.mjs';

const BONUS_ITEM_ACTION_REQUEST = 'settleBonusItemAction';
const BONUS_ITEM_RESERVATION_REQUEST = 'reserveBonusItemAction';

type BonusItemChange =
  | { kind: 'equip'; priorSlotIds: string[]; slotIds: string[] }
  | { kind: 'stow'; priorContainerUuid: string | null; containerUuid: string | null };

interface BonusItemRequest {
  actionId: string;
  combatId: string;
  combatantId: string;
  roundId: string;
  revision: number;
  itemUuid: string;
  change: BonusItemChange;
}

interface BonusItemReceipt extends BonusItemRequest {
  status: 'reserved' | 'processing' | 'settled';
  budgetId: string;
  actorUuid: string;
  userId: string;
}

function isBonusItemRequest(value: unknown): value is BonusItemRequest {
  if (!value || typeof value !== 'object') return false;
  const data = value as Record<string, unknown>;
  if (typeof data.actionId !== 'string' || !/^[a-zA-Z0-9]+$/.test(data.actionId)
    || typeof data.combatId !== 'string' || typeof data.combatantId !== 'string'
    || typeof data.roundId !== 'string' || !Number.isSafeInteger(data.revision)
    || typeof data.itemUuid !== 'string' || !data.change || typeof data.change !== 'object') return false;
  const change = data.change as Record<string, unknown>;
  if (change.kind === 'equip') {
    return Array.isArray(change.priorSlotIds) && change.priorSlotIds.every(slot => typeof slot === 'string')
      && Array.isArray(change.slotIds) && change.slotIds.every(slot => typeof slot === 'string');
  }
  return change.kind === 'stow'
    && (change.priorContainerUuid === null || typeof change.priorContainerUuid === 'string')
    && (change.containerUuid === null || typeof change.containerUuid === 'string');
}

async function reserveBonusItemAction(data: BonusItemRequest, userId: string): Promise<void> {
  const combat = game.combats.get(data.combatId) as CombatSrd35e | undefined;
  if (!combat) throw new Error('Bonus item action combat is unavailable.');
  await runBonusRoundTask(combat, async () => {
    const { actor, budgetId } = requireBonusTurnParticipant(
      combat, data.combatantId, data.roundId, data.revision, userId
    );
    const item = await foundry.utils.fromUuid(data.itemUuid) as PhysicalItem | null;
    if (!item || item.documentName !== 'Item' || item.actor?.uuid !== actor.uuid) {
      throw new Error('Bonus item does not belong to the current combatant.');
    }
    const change = data.change;
    if (change.kind === 'equip') {
      const slots = 'equippedSlotIds' in item.system ? item.system.equippedSlotIds : null;
      if (!Array.isArray(slots) || slots.length !== change.priorSlotIds.length
        || slots.some((slot, index) => slot !== change.priorSlotIds[index])) {
        throw new Error('The equipped item has changed before authorization.');
      }
    } else {
      if (item.system.containerUuid !== change.priorContainerUuid) throw new Error('The stowed item has changed before authorization.');
      for (const uuid of [change.priorContainerUuid, change.containerUuid]) {
        if (!uuid) continue;
        const container = await foundry.utils.fromUuid(uuid) as PhysicalItem | null;
        if (!container || container.actor?.uuid !== actor.uuid) throw new Error('The container does not belong to the current combatant.');
      }
    }
    const path = `bonusItemReceipts.${data.actionId}`;
    if (combat.getFlag(SYSTEM_ID, path)) throw new Error('Duplicate bonus item action ID.');
    const receipt: BonusItemReceipt = { ...data, status: 'reserved', budgetId, actorUuid: actor.uuid, userId };
    await combat.setFlag(SYSTEM_ID, path, receipt);
  });
}

async function settleBonusItemAction(combatId: string, actionId: string, userId: string): Promise<void> {
  if (!/^[a-zA-Z0-9]+$/.test(actionId)) throw new Error('Invalid bonus item action ID.');
  const combat = game.combats.get(combatId) as CombatSrd35e | undefined;
  if (!combat) throw new Error('Bonus item action combat is unavailable.');
  await runBonusRoundTask(combat, async () => {
    const path = `bonusItemReceipts.${actionId}`;
    const receipt = combat.getFlag(SYSTEM_ID, path) as BonusItemReceipt | undefined;
    if (!receipt || receipt.userId !== userId) throw new Error('Bonus item action is not authorized.');
    if (receipt.status === 'settled') return;
    if (receipt.status !== 'reserved') throw new Error('Bonus item action requires GM recovery.');
    const combatant = combat.combatants.get(receipt.combatantId);
    const actor = combatant?.actor;
    const user = game.users.get(userId);
    const item = await foundry.utils.fromUuid(receipt.itemUuid) as PhysicalItem | null;
    if (!combatant || !actor || actor.uuid !== receipt.actorUuid || !user
      || (!user.isGM && !combatant.token?.testUserPermission(user, 'OWNER'))
      || !item || item.actor?.uuid !== actor.uuid) throw new Error('Bonus item action is no longer authorized.');
    const { change, budgetId } = receipt;
    if (change.kind === 'equip') {
      const slots = 'equippedSlotIds' in item.system ? item.system.equippedSlotIds : null;
      if (!Array.isArray(slots) || slots.length !== change.slotIds.length
        || slots.some((slot, index) => slot !== change.slotIds[index])) {
        throw new Error('The equipped item has changed before settlement.');
      }
    } else if (item.system.containerUuid !== change.containerUuid) {
      throw new Error('The stowed item has changed before settlement.');
    }
    await combat.setFlag(SYSTEM_ID, path, { ...receipt, status: 'processing' });
    try {
      const bab = 'bab' in actor.system && typeof actor.system.bab === 'number' ? actor.system.bab : 0;
      const tier = change.kind === 'equip' && item.type === weaponItemType && bab >= 1
        ? ACTION_ECONOMY.FREE : ACTION_ECONOMY.MOVE;
      const spent = await spendAction(combatant, [tier], budgetId);
      const isApplying = change.kind === 'equip' ? change.slotIds.length > 0 : change.containerUuid !== null;
      if (!spent) {
        const action = change.kind === 'equip'
          ? (isApplying ? 'InsufficientMoveEquip' : 'InsufficientMoveUnequip')
          : (isApplying ? 'InsufficientMoveStow' : 'InsufficientMoveRetrieve');
        await buildActionEconomyWarningCard(combatant, actor as ActorSrd35e,
          game.i18n.format(`srd35e.ROLL.ACTION_WARNING_CARD.${action}`, { name: combatant.name, item: item.name }));
      } else {
        const action = change.kind === 'equip'
          ? (isApplying ? 'Equipped' : 'Unequipped')
          : (isApplying ? 'Stowed' : 'Retrieved');
        const revert = change.kind === 'equip'
          ? { kind: 'equip' as const, priorSlotIds: change.priorSlotIds }
          : { kind: 'stow' as const, priorContainerUuid: change.priorContainerUuid };
        await buildItemActionSpentCard(combatant, actor as ActorSrd35e,
          game.i18n.format(`srd35e.ROLL.ITEM_ACTION_SPENT_CARD.${action}`, { item: item.name }), spent,
          { itemUuid: item.uuid, revert, bonusRoundId: budgetId });
      }
      await combat.setFlag(SYSTEM_ID, path, { ...receipt, status: 'settled' });
    } catch (error) {
      ui.notifications.error(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.ItemActionRecoveryRequired'));
      throw error;
    }
  });
}

async function requestBonusItemReservation(combatantId: string, itemUuid: string, change: BonusItemChange): Promise<{ combatId: string; actionId: string }> {
  const combat = game.combat;
  const round = combat && getActiveBonusRound(combat);
  if (!combat?.id || !round || !game.user?.id) throw new Error('Bonus item action turn is unavailable.');
  const data: BonusItemRequest = {
    actionId: foundry.utils.randomID(), combatId: combat.id, combatantId, roundId: round.id,
    revision: round.revision, itemUuid, change,
  };
  if (game.user.isGM && game.users.activeGM?.id === game.user.id) await reserveBonusItemAction(data, game.user.id);
  else await requestGm(BONUS_ITEM_RESERVATION_REQUEST, data);
  return { combatId: data.combatId, actionId: data.actionId };
}

async function requestBonusItemSettlement(combatId: string, actionId: string): Promise<void> {
  if (!game.user?.id) throw new Error('Bonus item action user is unavailable.');
  try {
    if (game.user.isGM && game.users.activeGM?.id === game.user.id) await settleBonusItemAction(combatId, actionId, game.user.id);
    else await requestGm(BONUS_ITEM_ACTION_REQUEST, { combatId, actionId });
  } catch (error) {
    ui.notifications.error(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.ItemActionRecoveryRequired'));
    throw error;
  }
}

export {
  BONUS_ITEM_ACTION_REQUEST,
  BONUS_ITEM_RESERVATION_REQUEST,
  isBonusItemRequest,
  requestBonusItemReservation,
  requestBonusItemSettlement,
  reserveBonusItemAction,
  settleBonusItemAction,
};
export type { BonusItemChange };
