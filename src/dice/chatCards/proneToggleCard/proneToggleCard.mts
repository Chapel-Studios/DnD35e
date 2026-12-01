/**
 * Drop Prone / Stand Up chat card — a compact toggle announcement distinct from
 * `moveActionCard.mts`'s distance/budget card (neither toggle is real movement, so a
 * "cost / budget" line would be meaningless here). Stand Up spends a move action
 * (`TokenHudDnd35e#onMovementAction`) and shows it via `spentLabels`, same convention as
 * `actionSpentCard.mts`; Drop Prone is always free and renders no spent tiers.
 *
 * @module
 */
import type { ActorDnd35e } from '@actors/baseActor/index.mjs';
import type { ChatMessageSource } from '@common/documents/chat-message.mjs';
import type { ActionEconomyType } from '@constants/actionEconomy.mjs';
import { requestBonusCardUndo, runBonusCardUndo } from '@documents/combat/bonusRoundCardUndo.mjs';
import { getBonusRoundBudget } from '@documents/combat/combatant/bonusRoundBudget.mjs';
import { refundAction } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatantDnd35e } from '@documents/combat/combatant/CombatantDnd35e.mjs';
import type { CombatDnd35e } from '@documents/combat/CombatDnd35e.mjs';
import type { TokenDocumentDnd35e } from '@documents/scene/tokenDocument/TokenDocumentDnd35e.mjs';
import { applyProneToggle } from '@documents/token/logic/proneToggle.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';

import proneToggleCardTemplateSource from './prone-toggle-card.hbs?raw';

const proneToggleCardTemplate = Handlebars.compile(proneToggleCardTemplateSource, { preventIndent: true });

/** Localized labels for the action-economy tiers standing up can spend — mirrors `move-action-card.hbs`'s own tier labels (only `move`/`standard` are ever reachable here, `standard` only when `move` was already spent elsewhere this turn). */
const PRONE_TOGGLE_TIER_LABEL_KEYS: Partial<Record<ActionEconomyType, string>> = {
  move: 'dnd35e.ROLL.MOVE_ACTION_CARD.MoveAction',
  standard: 'dnd35e.ROLL.MOVE_ACTION_CARD.StandardAction',
};

/** Persisted in `message.flags.dnd35e.proneToggleCard` — everything needed to re-render the card, or revert the Prone condition, after the Undo button is clicked. */
interface ProneToggleCardFlags {
  combatantId: string;
  combatUuid: string;
  /** `true` for Drop Prone, `false` for Stand Up — determines the card's label. */
  droppedProne: boolean;
  /** Whether the actor had the Prone condition *before* this toggle — restored on Undo. */
  priorActive: boolean;
  /** Action-economy tiers spent for this toggle (see `spendAction`'s return value) — empty for Drop Prone (free) or a Stand Up performed outside combat. */
  spentTiers: ActionEconomyType[];
  /** Budget charged when the action was performed, independent of the current tracker position. */
  bonusRoundId?: string;
  undone: boolean;
  undoPending?: boolean;
}

/** Shared by the initial post and the Undo button's re-render. */
function buildProneToggleCardContent(combatantName: string, flags: ProneToggleCardFlags): string {
  return proneToggleCardTemplate({
    combatantName,
    label: game.i18n.localize(
      flags.droppedProne ? 'dnd35e.ROLL.PRONE_TOGGLE_CARD.DroppedProne' : 'dnd35e.ROLL.PRONE_TOGGLE_CARD.StoodUp'
    ),
    spentLabels: flags.spentTiers.map((tier) => game.i18n.localize(PRONE_TOGGLE_TIER_LABEL_KEYS[tier] ?? tier)),
    undone: flags.undone,
  });
}

/** Posts the compact Drop Prone/Stand Up card. */
async function buildProneToggleCard(
  combatant: CombatantDnd35e,
  actor: ActorDnd35e,
  droppedProne: boolean,
  priorActive: boolean,
  spentTiers: ActionEconomyType[] = [],
  bonusRoundId?: string
): Promise<string | null> {
  const combatUuid = combatant.combat?.uuid;
  if (!combatUuid) throw new Error('Cannot create a prone action card without a combat UUID.');
  const flags: ProneToggleCardFlags = {
    combatantId: combatant.id,
    combatUuid,
    droppedProne,
    priorActive,
    spentTiers,
    ...(bonusRoundId === undefined ? {} : { bonusRoundId }),
    undone: false,
  };

  const message = await ChatMessage.create({
    content: buildProneToggleCardContent(combatant.name, flags),
    speaker: ChatMessage.getSpeaker({ actor }),
    flags: { dnd35e: { proneToggleCard: flags } },
  } as unknown as ChatMessageSource);
  return message?.id ?? null;
}

/** Reverts the Prone condition/movement action directly (no movement operation to undo anymore), refunds any action economy the original toggle spent, and marks the card undone in place. */
async function onUndoProneToggle(message: ChatMessage, flags: ProneToggleCardFlags, combatant: CombatantDnd35e): Promise<void> {
  if (flags.undone) return;

  const actor = combatant.actor as ActorDnd35e | null;
  const token = combatant.token as TokenDocumentDnd35e | null;
  if (!actor || !token) throw new Error('Cannot undo a prone action without its original actor and token.');
  if (flags.bonusRoundId !== undefined) getBonusRoundBudget(combatant, flags.bonusRoundId);
  await applyProneToggle(actor, token, flags.priorActive);
  if (flags.spentTiers.length > 0) await refundAction(combatant, flags.spentTiers, flags.bonusRoundId);

  const updatedFlags: ProneToggleCardFlags = { ...flags, undone: true, ...(flags.bonusRoundId ? { undoPending: false } : {}) };
  await message.update({
    content: buildProneToggleCardContent(combatant.name, updatedFlags),
    'flags.dnd35e.proneToggleCard': updatedFlags,
  });
}

async function undoBonusProneToggle(messageId: string, userId: string): Promise<void> {
  await runBonusCardUndo<ProneToggleCardFlags>(messageId, 'proneToggleCard', userId, onUndoProneToggle);
}

/** Wires the "Undo" button, gated to GM/combatant-owner — see registerChatCardActions.mts. */
function wireProneToggleCardButton(message: ChatMessage, html: HTMLElement): void {
  const undoProneButton = html.querySelector<HTMLElement>('[data-action="undo-prone-toggle"]');
  if (!undoProneButton) return;

  const flags = message.getFlag(SYSTEM_ID, 'proneToggleCard') as ProneToggleCardFlags | undefined;
  const combat = flags?.combatUuid ? foundry.utils.fromUuidSync<CombatDnd35e>(flags.combatUuid) : null;
  const combatant = flags ? (combat?.combatants.get(flags.combatantId) as CombatantDnd35e | undefined) : undefined;
  if (!flags || !combatant || !(game.user?.isGM || combatant.isOwner)) {
    undoProneButton.remove();
    return;
  }
  let pending = false;
  undoProneButton.addEventListener('click', () => {
    if (pending) return;
    const current = message.getFlag(SYSTEM_ID, 'proneToggleCard') as ProneToggleCardFlags | undefined;
    if (!current || current.undone) return;
    const currentCombat = current.combatUuid ? foundry.utils.fromUuidSync<CombatDnd35e>(current.combatUuid) : null;
    const currentCombatant = currentCombat?.combatants.get(current.combatantId) as CombatantDnd35e | undefined;
    if (!currentCombatant || !(game.user?.isGM || currentCombatant.isOwner)) {
      ui.notifications.error('dnd35e.COMBAT.BONUS_ROUND.UndoBudgetUnavailable', { localize: true });
      return;
    }
    pending = true;
    const operation = current.bonusRoundId !== undefined
      ? requestBonusCardUndo('prone', message, undoBonusProneToggle)
      : onUndoProneToggle(message, current, currentCombatant);
    void operation.catch((error: unknown) => {
      console.error('dnd35e | Could not undo prone action', error);
      ui.notifications.error('dnd35e.COMBAT.BONUS_ROUND.UndoBudgetUnavailable', { localize: true });
    }).finally(() => { pending = false; });
  });
}

export { buildProneToggleCard, buildProneToggleCardContent, undoBonusProneToggle, wireProneToggleCardButton };
export type { ProneToggleCardFlags };
