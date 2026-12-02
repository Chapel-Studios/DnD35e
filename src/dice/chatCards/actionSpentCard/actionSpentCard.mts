/**
 * Action Spent chat card for a successful equip/unequip/stow/retrieve action-economy spend
 * (see `equippableItem/events/equipped.mts` and `physicalItem/events/stowed.mts`) — the
 * announcement half of the same mechanic `actionWarningCard.mts` covers for the failure case.
 *
 * @module
 */
import type { ActorDnd35e } from '@actors/baseActor/index.mjs';
import type { ChatMessageSource } from '@common/documents/chat-message.mjs';
import type { ActionEconomyType } from '@constants/actionEconomy.mjs';
import { DOCUMENT_UPDATE_TYPES } from '@constants/documentUpdateTypes.mjs';
import { syncContainmentAe } from '@documents/activeEffects/containment/logic/containmentAe.mjs';
import { requestBonusCardUndo, runBonusCardUndo } from '@documents/combat/bonusRoundCardUndo.mjs';
import { getBonusRoundBudget } from '@documents/combat/combatant/bonusRoundBudget.mjs';
import { refundAction } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatantDnd35e } from '@documents/combat/combatant/CombatantDnd35e.mjs';
import type { CombatDnd35e } from '@documents/combat/CombatDnd35e.mjs';
import type { Container } from '@items/physical/container/index.mjs';
import type { EquippableItem } from '@items/physical/equippableItem/index.mjs';
import type { PhysicalItem } from '@items/physical/physicalItem/index.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';

import actionSpentCardTemplateSource from './action-spent-card.hbs?raw';

const actionSpentCardTemplate = Handlebars.compile(actionSpentCardTemplateSource, { preventIndent: true });

/** Localized labels for the action-economy tiers an item's automatic spend can consume — `standard`/`fullRound`/`aoo` aren't currently reachable by equip/stow, but are included so a future caller doesn't silently render the raw tier key. */
const ITEM_ACTION_TIER_LABEL_KEYS: Partial<Record<ActionEconomyType, string>> = {
  free: 'dnd35e.ROLL.ITEM_ACTION_SPENT_CARD.FreeAction',
  move: 'dnd35e.ROLL.ITEM_ACTION_SPENT_CARD.MoveAction',
  standard: 'dnd35e.ROLL.MOVE_ACTION_CARD.StandardAction',
};

/** Persisted in `message.flags.dnd35e.itemActionSpentCard` — everything needed to re-render the card, or revert the item's equip/stow state, after Undo. */
interface ItemActionSpentCardFlags {
  combatantId: string;
  /** Already-localized "Equipped {item}"/"Stowed {item}" etc. label — see ITEM_ACTION_TIER_LABEL_KEYS. */
  actionLabel: string;
  spent: ActionEconomyType[];
  itemUuid: string;
  bonusRoundId?: string;
  combatUuid: string;
  /** Which field to restore, and to what value, on Undo — distinct shapes since equip and stow touch different `system` fields. */
  revert: { kind: 'equip'; priorSlotIds: string[] } | { kind: 'stow'; priorContainerUuid: string | null };
  undone: boolean;
  undoPending?: boolean;
}

/** Shared by the initial post and the Undo click handler's re-render. */
function buildItemActionSpentCardContent(combatantName: string, flags: ItemActionSpentCardFlags): string {
  return actionSpentCardTemplate({
    combatantName,
    actionLabel: flags.actionLabel,
    spentLabels: flags.spent.map((tier) => game.i18n.localize(ITEM_ACTION_TIER_LABEL_KEYS[tier] ?? tier)),
    undone: flags.undone,
  });
}

/**
 * Posts the Action Spent card. Includes an Undo button that refunds the spent action(s) and
 * reverts the item's equip/stow state (see `revert` in `ItemActionSpentCardFlags`).
 */
async function buildItemActionSpentCard(
  combatant: CombatantDnd35e,
  actor: ActorDnd35e,
  actionLabel: string,
  spent: ActionEconomyType[],
  revertData: Pick<ItemActionSpentCardFlags, 'itemUuid' | 'revert' | 'bonusRoundId'>
): Promise<string | null> {
  const combatUuid = combatant.combat?.uuid;
  if (!combatUuid) throw new Error('Cannot create an item action card without a combat UUID.');
  const flags: ItemActionSpentCardFlags = {
    ...revertData,
    combatantId: combatant.id,
    combatUuid,
    actionLabel,
    spent,
    undone: false,
  };

  const message = await ChatMessage.create({
    content: buildItemActionSpentCardContent(combatant.name, flags),
    speaker: ChatMessage.getSpeaker({ actor }),
    flags: { dnd35e: { itemActionSpentCard: flags } },
  } as unknown as ChatMessageSource);
  return message?.id ?? null;
}

function haveSameSlots(current: readonly string[] | undefined, prior: readonly string[]): boolean {
  const currentSlots = current ?? [];
  return currentSlots.length === prior.length && currentSlots.every(slot => prior.includes(slot));
}

/**
 * Refunds the action-economy spend and reverts the item's own equip/stow state — tagged
 * `isUndo: true` so `equipped.mts`/`stowed.mts`'s listeners don't re-spend for this same
 * update (see `ItemActionSpentCardFlags.revert`). Routed through `syncContainmentAe()` for
 * the stow case (not a raw field update) so container weight/AE rollup stays consistent.
 */
async function onUndoItemActionSpent(message: ChatMessage, flags: ItemActionSpentCardFlags, combatant: CombatantDnd35e): Promise<void> {
  if (flags.undone) return;

  if (flags.bonusRoundId !== undefined) getBonusRoundBudget(combatant, flags.bonusRoundId);
  const item = await foundry.utils.fromUuid(flags.itemUuid) as (EquippableItem | PhysicalItem) | null;
  if (!item) throw new Error('Cannot undo an item action without the original item.');
  if (flags.bonusRoundId !== undefined && (!item.actor || item.actor.uuid !== combatant.actor?.uuid)) {
    throw new Error('The original item does not belong to this bonus combatant.');
  }
  if (flags.revert.kind === 'equip') {
    const priorSlotIds = flags.revert.priorSlotIds;
    const restored = await item.update(
      { 'system.equippedSlotIds': priorSlotIds },
      { updateMetadata: { updateType: DOCUMENT_UPDATE_TYPES.EQUIP_STATUS_UPDATE, isUndo: true } }
    );
    // Foundry resolves both cancelled and no-op updates to undefined; only a no-op is a successful restore.
    if (!restored && !haveSameSlots((item as EquippableItem).system.equippedSlotIds, priorSlotIds)) {
      throw new Error('Could not restore the item\'s prior equipment slots.');
    }
  }
  else {
    const priorContainer = flags.revert.priorContainerUuid
      ? await foundry.utils.fromUuid(flags.revert.priorContainerUuid) as Container | null
      : null;
    if (flags.revert.priorContainerUuid && !priorContainer) throw new Error('Cannot undo an item action without the original container.');
    if (flags.bonusRoundId !== undefined) {
      const currentContainerUuid = item.system.containerUuid;
      const currentContainer = currentContainerUuid ? await foundry.utils.fromUuid(currentContainerUuid) as Container | null : null;
      if ((currentContainerUuid && !currentContainer)
        || (currentContainer && currentContainer.actor?.uuid !== item.actor?.uuid)
        || (priorContainer && priorContainer.actor?.uuid !== item.actor?.uuid)) {
        throw new Error('Bonus item Undo requires containers owned by the original combatant.');
      }
    }
    if (!await syncContainmentAe(item as PhysicalItem, priorContainer, true)) {
      throw new Error('Could not restore the item to its prior container.');
    }
  }
  await refundAction(combatant, flags.spent, flags.bonusRoundId);

  const updatedFlags: ItemActionSpentCardFlags = { ...flags, undone: true, ...(flags.bonusRoundId ? { undoPending: false } : {}) };
  await message.update({
    content: buildItemActionSpentCardContent(combatant.name, updatedFlags),
    'flags.dnd35e.itemActionSpentCard': updatedFlags,
  });
}

async function undoBonusItemAction(messageId: string, userId: string): Promise<void> {
  await runBonusCardUndo<ItemActionSpentCardFlags>(messageId, 'itemActionSpentCard', userId, onUndoItemActionSpent);
}

/** Wires the "Undo" button, gated to GM/combatant-owner — see registerChatCardActions.mts. */
function wireItemActionSpentCardButton(message: ChatMessage, html: HTMLElement): void {
  const undoItemActionButton = html.querySelector<HTMLElement>('[data-action="undo-item-action-spent"]');
  if (!undoItemActionButton) return;

  const flags = message.getFlag(SYSTEM_ID, 'itemActionSpentCard') as ItemActionSpentCardFlags | undefined;
  const combat = flags?.combatUuid ? foundry.utils.fromUuidSync<CombatDnd35e>(flags.combatUuid) : null;
  const combatant = flags ? combat?.combatants.get(flags.combatantId) as CombatantDnd35e | undefined : undefined;
  if (!flags || !combatant || !(game.user?.isGM || combatant.isOwner)) {
    undoItemActionButton.remove();
    return;
  }
  let pending = false;
  undoItemActionButton.addEventListener('click', () => {
    if (pending) return;
    const current = message.getFlag(SYSTEM_ID, 'itemActionSpentCard') as ItemActionSpentCardFlags | undefined;
    if (!current || current.undone) return;
    const currentCombat = current.combatUuid ? foundry.utils.fromUuidSync<CombatDnd35e>(current.combatUuid) : null;
    const currentCombatant = currentCombat?.combatants.get(current.combatantId) as CombatantDnd35e | undefined;
    if (!currentCombatant || !(game.user?.isGM || currentCombatant.isOwner)) {
      ui.notifications.error('dnd35e.COMBAT.BONUS_ROUND.ItemUndoUnavailable', { localize: true });
      return;
    }
    if (current.bonusRoundId !== undefined && !message.author?.isGM) {
      ui.notifications.warn('dnd35e.COMBAT.BONUS_ROUND.ItemUndoNeedsAuthority', { localize: true });
      return;
    }
    pending = true;
    const operation = current.bonusRoundId !== undefined
      ? requestBonusCardUndo('item', message, undoBonusItemAction)
      : onUndoItemActionSpent(message, current, currentCombatant);
    void operation.catch((error: unknown) => {
      console.error('dnd35e | Could not undo item action', error);
      ui.notifications.error('dnd35e.COMBAT.BONUS_ROUND.ItemUndoUnavailable', { localize: true });
    }).finally(() => { pending = false; });
  });
}

export { buildItemActionSpentCard, buildItemActionSpentCardContent, undoBonusItemAction, wireItemActionSpentCardButton };
export type { ItemActionSpentCardFlags };
