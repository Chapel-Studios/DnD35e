import type { ActorSrd35e } from '@actors/baseActor/index.mjs';
import { ACTION_ECONOMY } from '@constants/actionEconomy.mjs';
import { requestBonusItemSettlement } from '@documents/combat/bonusRoundItems.mjs';
import { spendAction } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { DocumentEvent, EventChecker, EventCheckResult } from '@helpers/documentEvents/types.mjs';
import { containerItemType } from '@items/itemTypes.mjs';
import type { Container } from '@items/physical/container/Container.mjs';
import { CONTAINER_TYPE } from '@items/physical/container/data/constants.mjs';
import { buildActionEconomyWarningCard, buildItemActionSpentCard } from '@source/dice/index.mjs';

import type { PhysicalItem, PhysicalItemSystemData } from '../index.mjs';
import { getItemActionBudget } from './itemActionBudget.mjs';

const ITEM_STOWED_EVENT = 'itemStowed';
const ITEM_RETRIEVED_EVENT = 'itemRetrieved';

function isQuickDrawRetrieval (item: PhysicalItem, priorContainerUuid: string | null): boolean {
  if (!priorContainerUuid || !item.actor) return false;
  const container = item.actor.items.find(candidate =>
    candidate.uuid === priorContainerUuid && candidate.type === containerItemType
  ) as Container | undefined;
  return container?.system.containerType === CONTAINER_TYPE.QUIVER;
}

interface StowedItemPayload {
  item: PhysicalItem;
  containerUuid: string | null;
  /** `system.containerUuid` immediately before this update — lets Undo restore the exact prior container (or null). */
  priorContainerUuid: string | null;
  /** Set when this update is itself an Undo-button revert — the action-economy listener below no-ops on this to avoid re-spending. */
  isUndo?: boolean;
  /** Retrieval from a quiver is quick-draw and does not spend a stowing/retrieval action. */
  isQuickDraw?: boolean;
  bonusItemAction?: { combatId: string; actionId: string };
  sourceMsg?: string;
  sourceActorId?: string;
}

interface StowedItemEvent extends DocumentEvent {
  type: typeof ITEM_STOWED_EVENT | typeof ITEM_RETRIEVED_EVENT;
  payload: StowedItemPayload;
}

interface CheckForStowedItemEventParams {
  parent: PhysicalItem;
  updateData: Record<string, unknown>;
  sourceMsg?: string;
  sourceActorId?: string;
  isUndo?: boolean;
  containerDestroyed?: boolean;
}

// this is for an item to see if it has been stowed in or retrieved from a container, and to fire the appropriate event
const checkForStowedItemEvent: EventChecker<StowedItemPayload> = (
  { parent, updateData, ...payloadMetaData }: CheckForStowedItemEventParams
) => {
  const result: EventCheckResult<StowedItemPayload> = {
    documentId: parent.id,
    event: ITEM_STOWED_EVENT,
    result: false,
    args: [],
  };

  const updateSystem = updateData.system as Partial<PhysicalItemSystemData> | undefined;
  if (payloadMetaData.containerDestroyed || !updateSystem || !('containerUuid' in updateSystem)) {
    return result;
  }

  const containerUuid = updateSystem.containerUuid ?? null;
  const eventType = containerUuid ? ITEM_STOWED_EVENT : ITEM_RETRIEVED_EVENT;

  result.event = eventType;
  result.result = true;
  const priorContainerUuid = parent.system.containerUuid ?? null;
  result.payload = {
    item: parent,
    containerUuid,
    // `parent` still reflects pre-update state here — this checker runs from `_preUpdate`,
    // before `updateData` is applied to the document.
    priorContainerUuid,
    isUndo: payloadMetaData.isUndo,
    isQuickDraw: !containerUuid && isQuickDrawRetrieval(parent, priorContainerUuid),
    sourceMsg: payloadMetaData.sourceMsg,
    sourceActorId: payloadMetaData.sourceActorId,
  };

  return result;
};

export type {
  CheckForStowedItemEventParams,
  StowedItemEvent,
  StowedItemPayload,
};

export {
  checkForStowedItemEvent,
  ITEM_RETRIEVED_EVENT,
  ITEM_STOWED_EVENT,
  registerStowActionEconomyListener,
};

/**
 * Spends a move action whenever a physical item is stowed in or retrieved from a
 * container mid-combat (SRD "Manipulate an Item"), except retrieval from a quiver,
 * which is quick-draw. Quick-draw retrieval itself is free; equipping the item still
 * uses the normal equip cost. No-ops outside an active combat, or if the item's parent
 * actor has no combatant in the current encounter.
 */
async function spendStowMoveAction (item: PhysicalItem, isStowing: boolean, priorContainerUuid: string | null): Promise<void> {
  if (!game.combat?.started) return;
  const actor = item.actor;
  if (!actor) return;
  const scope = getItemActionBudget(actor as ActorSrd35e);
  if (!scope) return;
  const { combatant, bonusRoundId } = scope;
  if (bonusRoundId !== undefined) throw new Error('Bonus item change has no authorized reservation.');

  const spent = await spendAction(combatant, [ACTION_ECONOMY.MOVE], bonusRoundId);
  if (!spent) {
    const messageKey = isStowing
      ? 'srd35e.ROLL.ACTION_WARNING_CARD.InsufficientMoveStow'
      : 'srd35e.ROLL.ACTION_WARNING_CARD.InsufficientMoveRetrieve';
    await buildActionEconomyWarningCard(combatant, actor as ActorSrd35e, game.i18n.format(messageKey, { name: combatant.name, item: item.name }));
    return;
  }

  const actionLabelKey = isStowing
    ? 'srd35e.ROLL.ITEM_ACTION_SPENT_CARD.Stowed'
    : 'srd35e.ROLL.ITEM_ACTION_SPENT_CARD.Retrieved';
  await buildItemActionSpentCard(combatant, actor as ActorSrd35e, game.i18n.format(actionLabelKey, { item: item.name }), spent, {
    itemUuid: item.uuid,
    revert: { kind: 'stow', priorContainerUuid },
    ...(bonusRoundId === undefined ? {} : { bonusRoundId }),
  });
}

/** Subscribes the item to its own stow/retrieve lifecycle events (see `spendStowMoveAction`). */
function registerStowActionEconomyListener (item: PhysicalItem): void {
  item.events.on<StowedItemEvent>(ITEM_STOWED_EVENT, (event) => {
    if (event.payload.isUndo || event.userId !== game.user?.id) return;
    const receipt = event.payload.bonusItemAction;
    return receipt
      ? requestBonusItemSettlement(receipt.combatId, receipt.actionId)
      : spendStowMoveAction(item, true, event.payload.priorContainerUuid);
  });
  item.events.on<StowedItemEvent>(ITEM_RETRIEVED_EVENT, (event) => {
    if (event.payload.isUndo || event.payload.isQuickDraw || event.userId !== game.user?.id) return;
    const receipt = event.payload.bonusItemAction;
    return receipt
      ? requestBonusItemSettlement(receipt.combatId, receipt.actionId)
      : spendStowMoveAction(item, false, event.payload.priorContainerUuid);
  });
}
