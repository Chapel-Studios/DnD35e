/**
 * Resolution chat card (poc.10 Story E, §10.7) — posted once `WeaponAttackDataModel#_continue()`
 * resolves an attack card target row's `'damage'` step: shows final hit/miss (+ confirmed
 * critical, concealment miss note), and on a hit, the rolled damage — computed but NOT yet
 * applied to the target's HP. Applying is a separate, explicit step: the GM/owner clicks the
 * card's own Apply Damage button (`onApplyDamage()`), mirroring the attack card's Apply/Reapply
 * convention, so there's a chance to review the roll before it lands. Carries the one Undo
 * button available for this exchange, reversing the exact HP delta (once applied) and
 * refunding the attacker's spent action economy.
 *
 * @module
 */
import type { ACTORS_SRD35E } from '@actors/actorTypes.mjs';
import { ActionLifeCycle } from '@actors/baseActor/events/ActionLifeCycle.mjs';
import type { ActorSrd35e } from '@actors/baseActor/index.mjs';
import type { Creature } from '@actors/creature/Creature.mjs';
import { HP_ADJUSTMENT_TYPE } from '@actors/creature/sheet/components/constants.mjs';
import type { ChatMessageSource } from '@common/documents/chat-message.mjs';
import { AOO_ACTION } from '@constants/actionEconomy.mjs';
import type { DamageType } from '@constants/attacks/damageTypes.mjs';
import type { WieldedHand } from '@constants/equipmentSlots.mjs';
import { getBonusAttackReceipt, setBonusAttackReceipt } from '@documents/combat/bonusAttackReceipt.mjs';
import { runBonusRoundTask } from '@documents/combat/bonusRoundStore.mjs';
import { getBonusRoundBudget } from '@documents/combat/combatant/bonusRoundBudget.mjs';
import type { AttackActionSpend } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import { refundAction, refundAttackAction, refundHandBab } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatantSrd35e } from '@documents/combat/combatant/CombatantSrd35e.mjs';
import type { CombatSrd35e } from '@documents/combat/CombatSrd35e.mjs';
import { isSameCombatTurn } from '@documents/combat/combatTurnSnapshot.mjs';
import { requestGm } from '@helpers/gmRequests.mjs';
import type { ActionParticipant } from '@items/baseItem/actions/logic/actionParticipant.mjs';
import { participantActor, participantToken } from '@items/baseItem/actions/logic/actionParticipant.mjs';
import { refundProjectileAmmo } from '@items/physical/ammo/logic/ammoExpenditure.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';
import type { CheckMode } from '@source/rollDialogs/RollDefenseDialog/types.mjs';

import type { DamageRoll } from '../../DamageRoll.mjs';
import type { RollModifier } from '../../types.mjs';
import type { AmmoSelection, AttackCardFlags } from '../attackRollCard/attackRollCard.mjs';
import { resolveVisibleActorName } from '../attackRollCard/attackRollCard.mjs';
import { buildDiceRollHtmlWithModifiers, buildRawBreakdownHtml } from '../modifierBreakdown/modifierBreakdown.mjs';
import { syncMovementCardSpend } from '../moveActionCard/moveActionCard.mjs';
import type { DefenseEvaluation } from './evaluateDefense.mjs';
import resolutionCardTemplateSource from './resolution-card.hbs?raw';

const resolutionCardTemplate = Handlebars.compile(resolutionCardTemplateSource, { preventIndent: true });
const pendingCorrections = new Map<string, Promise<void>>();

/** Data a caller (`WeaponAttackDataModel#continue()`) computes about the resolution — everything `buildResolutionCard()` needs beyond the actor/target themselves. */
interface ResolutionCardData extends DefenseEvaluation {
  attackName: string;
  checkMode: CheckMode;
  damageType: DamageType[];
  nonLethal: boolean;
  applyHalfDamage: boolean;
  actionEconomySpent: (AttackActionSpend & { hand: WieldedHand; babSpent: number }) | null;
  resourceSpent: boolean;
  attackMessageId?: string;
  attackAttemptId: string;
  selectedAmmo?: AmmoSelection;
  ammoSpend?: AttackCardFlags['ammoSpend'];
  targetDistance?: number;
  attackModifiers?: RollModifier[];
  warnings?: string[];
  /** Labeled breakdown (Str modifier, damage situational bonus) for the damage roll's dice tooltip — see `_buildDamageSnapshot()`. Empty on a miss. */
  damageModifierList: RollModifier[];
}

/** Persisted in `message.flags.srd35e.resolutionCard` — everything needed to re-render the card and reverse it on Undo. */
interface ResolutionCardFlags extends ResolutionCardData {
  attackerHeaderLabel: string;
  attackerUuid: string;
  attackerTokenUuid: string | null;
  attackerImage: string;
  targetHeaderLabel: string;
  targetUuid: string;
  targetTokenUuid: string | null;
  targetImage: string;
  /** Rolled damage total before any Apply Half Damage halving, for display only — `null` on a miss. */
  damageTotal: number | null;
  /** Amount to be applied (post-halving) to the target's HP once Apply Damage is clicked — what Undo reverses. `0` on a miss. */
  appliedAmount: number;
  /** Whether `appliedAmount` has actually been written to the target's HP yet — decouples "damage was rolled" (`damageTotal`/`hasDamage`) from "damage was applied" so the GM/owner can review before committing. */
  applied: boolean;
  undone: boolean;
  damageChanges: { current: number; temp: number; nonlethal: number } | null;
  operationStatus: 'idle' | 'applying' | 'undoing' | 'completed';
  actionRefunded: boolean;
  recoveryHpBefore?: HpChangeSnapshot;
}

interface HpChangeSnapshot {
  current: number;
  temp: number;
  nonlethal: number;
}

const APPLY_DAMAGE_REQUEST = 'applyAttackResolutionDamage';
const UNDO_RESOLUTION_REQUEST = 'undoAttackResolution';

function captureHpChanges(
  before: { current: number; temp: number; nonlethal: number },
  after: { current: number; temp: number; nonlethal: number }
): HpChangeSnapshot {
  return {
    current: after.current - before.current,
    temp: after.temp - before.temp,
    nonlethal: after.nonlethal - before.nonlethal,
  };
}

function reverseHpChanges(
  current: { current: number; max: number; temp: number; nonlethal: number },
  changes: HpChangeSnapshot
): { current: number; temp: number; nonlethal: number } {
  return {
    current: Math.min(current.max, current.current - changes.current),
    temp: Math.max(0, current.temp - changes.temp),
    nonlethal: Math.max(0, current.nonlethal - changes.nonlethal),
  };
}

// const x: ResolutionCardFlags = {
//   attacke
// };

/** Shared by the initial post and the Undo click handler's re-render. */
function buildResolutionCardContent(flags: ResolutionCardFlags, diceRollHtml: string): string {
  return resolutionCardTemplate({
    attackName: flags.attackName,
    attackerUuid: flags.attackerUuid,
    attackerImage: flags.attackerImage,
    targetUuid: flags.targetUuid,
    targetTokenUuid: flags.targetTokenUuid,
    targetImage: flags.targetImage,
    attackerHeaderLabel: game.i18n.localize('srd35e.ROLL.Attacker'),
    targetHeaderLabel: game.i18n.localize('srd35e.ROLL.Defender'),
    resultLabel: flags.hit ? game.i18n.localize('srd35e.ROLL.RESOLUTION_CARD.Hit') : game.i18n.localize('srd35e.ROLL.RESOLUTION_CARD.Miss'),
    hit: flags.hit,
    criticalHit: flags.criticalHit,
    criticalHitLabel: game.i18n.localize('srd35e.ROLL.RESOLUTION_CARD.CriticalHit'),
    concealmentMissed: flags.concealmentMissed,
    concealedLabel: game.i18n.localize('srd35e.ROLL.RESOLUTION_CARD.Concealed'),
    concealmentRolled: flags.concealmentRoll !== null,
    concealmentRoll: flags.concealmentRoll,
    concealmentPercent: flags.concealmentPercent,
    concealmentCheckLabel: game.i18n.localize('srd35e.ROLL.RESOLUTION_CARD.ConcealmentCheck'),
    concealmentRollLabel: game.i18n.localize('srd35e.ROLL.RESOLUTION_CARD.ConcealmentRoll'),
    concealmentTargetLabel: game.i18n.localize('srd35e.ROLL.RESOLUTION_CARD.ConcealmentTarget'),
    attackTotal: flags.attackTotal,
    attackTotalLabel: game.i18n.localize('srd35e.ROLL.RESOLUTION_CARD.AttackTotal'),
    effectiveAcLabel: game.i18n.localize('srd35e.ROLL.RESOLUTION_CARD.EffectiveAc'),
    effectiveAc: flags.effectiveAc,
    showEffectiveAc: flags.checkMode !== 'noCheck',
    acDetailsLabel: game.i18n.localize('srd35e.ROLL.RESOLUTION_CARD.AcDetails'),
    acBreakdownHtml: flags.acBreakdown.length > 0
      ? buildRawBreakdownHtml(flags.acBreakdown)
      : '',
    hasDamage: flags.damageTotal !== null,
    resultHeaderLabel: flags.nonLethal
      ? game.i18n.localize('srd35e.ROLL.RESOLUTION_CARD.NonLethalDamage')
      : game.i18n.localize('srd35e.ROLL.RESOLUTION_CARD.Damage'),
    appliedAmount: flags.appliedAmount,
    damageTotal: flags.damageTotal,
    showHalved: flags.applyHalfDamage,
    halfDamageLabel: game.i18n.localize('srd35e.ROLL.RESOLUTION_CARD.HalfDamage'),
    showApply: flags.hit && flags.damageTotal !== null && !flags.applied && !flags.undone && flags.operationStatus === 'idle',
    applied: flags.applied,
    applyDamageLabel: game.i18n.localize('srd35e.ROLL.RESOLUTION_CARD.ApplyDamage'),
    undoLabel: game.i18n.localize('srd35e.ROLL.RESOLUTION_CARD.Undo'),
    undoneLabel: game.i18n.localize('srd35e.ROLL.RESOLUTION_CARD.Undone'),
    showUndo: flags.operationStatus === 'idle' && !flags.undone && (flags.applied || (!flags.hit && flags.resourceSpent)),
    recoveryRequired: flags.operationStatus === 'applying' || flags.operationStatus === 'undoing',
    recoveryLabel: game.i18n.localize('srd35e.ROLL.RESOLUTION_CARD.RecoveryRequired'),
    undone: flags.undone,
    diceRollHtml,
  });
}

/**
 * Posts the Resolution card; damage is applied separately from the card. `damageRoll`
 * is `null` on a miss (nothing was rolled). `attacker`/`target` are already-resolved
 * `ActionParticipant`s (§10.7 token-preference policy) — their token UUIDs (if any) are read
 * directly off them rather than threaded through as separate params.
 */
async function buildResolutionCard(
  attacker: ActionParticipant,
  target: ActionParticipant,
  data: ResolutionCardData,
  damageRoll: DamageRoll | null
): Promise<ChatMessage | undefined> {
  const attackerActor = participantActor(attacker);
  const targetActor = participantActor(target);
  const attackerToken = participantToken(attacker);
  const targetToken = participantToken(target);
  const attackerTokenUuid = attackerToken?.document.uuid ?? null;
  const targetTokenUuid = targetToken?.document.uuid ?? null;

  let appliedAmount = 0;
  if (data.hit && damageRoll) {
    const rawTotal = damageRoll.total ?? 0;
    appliedAmount = data.applyHalfDamage ? Math.floor(rawTotal / 2) : rawTotal;
  }

  const flags: ResolutionCardFlags = {
    ...data,
    attackerHeaderLabel: game.i18n.localize('srd35e.ROLL.RESOLUTION_CARD.Attacker'),
    targetHeaderLabel: game.i18n.localize('srd35e.ROLL.RESOLUTION_CARD.Target'),
    attackerUuid: attackerActor.uuid,
    attackerTokenUuid,
    targetUuid: targetActor.uuid,
    targetTokenUuid,
    attackerImage: attackerToken?.document.texture.src ?? attackerActor.img,
    targetImage: targetToken?.document.texture.src ?? targetActor.img,
    damageTotal: damageRoll ? damageRoll.total ?? 0 : null,
    appliedAmount,
    applied: false,
    undone: false,
    damageChanges: null,
    operationStatus: 'idle',
    actionRefunded: false,
  };

  const diceRollHtml = damageRoll ? await buildDiceRollHtmlWithModifiers(damageRoll, data.damageModifierList) : '';
  const content = buildResolutionCardContent(flags, diceRollHtml);
  const messageData = {
    content,
    speaker: ChatMessage.getSpeaker({ actor: attackerActor }),
    flags: { srd35e: { resolutionCard: flags } },
  } as unknown as ChatMessageSource;

  // Same `roll.toMessage()` convention as the attack card (3D dice, blind/private handling) —
  // only meaningful when a roll actually happened (a miss has nothing to attach).
  const message = damageRoll
    ? await damageRoll.toMessage(messageData, { messageMode: game.settings.get('core', 'rollMode') as string })
    : await ChatMessage.create(messageData);

  return message ?? undefined;
}

/**
 * Applies damage once and persists the actual HP delta so Undo can reverse temp HP,
 * lethal HP, or nonlethal damage without treating rolled damage as actual damage.
 */
async function onApplyDamage(message: ChatMessage, flags: ResolutionCardFlags): Promise<void> {
  const target = foundry.utils.fromUuidSync(flags.targetUuid) as ACTORS_SRD35E | null;
  if (!target) throw new Error('Attack damage target no longer exists.');
  if (flags.applied || flags.undone || flags.operationStatus !== 'idle') throw new Error('Attack damage is no longer available.');
  const attackerActor = foundry.utils.fromUuidSync(flags.attackerUuid) as ACTORS_SRD35E | null;
  const original = { ...flags };
  const start = { ...target.system.hp };
  const processing: ResolutionCardFlags = { ...flags, operationStatus: 'applying', recoveryHpBefore: {
    current: start.current, temp: start.temp, nonlethal: start.nonlethal,
  } };
  await updateResolutionFlags(message, processing);
  if (flags.appliedAmount > 0) {
    const adjustmentType = flags.nonLethal ? HP_ADJUSTMENT_TYPE.NONLETHAL_ADJUSTMENT : HP_ADJUSTMENT_TYPE.DAMAGE_ADJUSTMENT;
    // HpUpdateMetadata/the dealDamage event are generic to any actor damage, not weapon-specific
    // — their damageType stays a single joined string; only the weapon-attack flow itself
    // (AttackCardFlags/ResolutionCardData) carries the full type list.
    const updateSucceeded = await target.updateHP(
      flags.appliedAmount, adjustmentType, { attackerId: attackerActor?.id, damageType: flags.damageType.join(', ') }
    );
    if (!updateSucceeded) {
      await updateResolutionFlags(message, original);
      throw new Error('Attack damage update was not accepted.');
    }
  }
  const end = { ...target.system.hp };
  if (flags.appliedAmount > 0) {
    await target.events.emit(ActionLifeCycle.dealDamage, {
      amount: flags.appliedAmount, damageType: flags.damageType.join(', '), target,
    });
  }
  await updateResolutionFlags(message, {
    ...processing,
    applied: true,
    operationStatus: 'idle',
    damageChanges: captureHpChanges(start, end),
  });
}

async function updateResolutionFlags(message: ChatMessage, flags: ResolutionCardFlags): Promise<void> {
  const roll = message.rolls[0] as DamageRoll | undefined;
  const diceRollHtml = roll ? await buildDiceRollHtmlWithModifiers(roll, flags.damageModifierList) : '';
  await message.update({
    content: buildResolutionCardContent(flags, diceRollHtml),
    'flags.srd35e.resolutionCard': flags,
  });
}

/**
 * Reverse this resolution's measured HP changes and refund its resource only if the
 * original combat turn is still active. The combat queue serializes this with settlement.
 */
async function onUndoResolution(message: ChatMessage, flags: ResolutionCardFlags): Promise<void> {
  if (flags.undone) return;
  if (flags.operationStatus !== 'idle') throw new Error('Attack resolution requires recovery.');
  const target = foundry.utils.fromUuidSync(flags.targetUuid) as ACTORS_SRD35E | null;
  if (!target) throw new Error('Attack damage target no longer exists.');
  const spent = flags.actionEconomySpent;
  const attacker = foundry.utils.fromUuidSync(flags.attackerUuid) as Creature | null;
  const original = { ...flags };
  const hpBefore = flags.applied ? target.system.hp : undefined;
  const processing: ResolutionCardFlags = {
    ...flags, operationStatus: 'undoing',
    ...(hpBefore ? { recoveryHpBefore: { current: hpBefore.current, temp: hpBefore.temp, nonlethal: hpBefore.nonlethal } } : {}),
  };
  await updateResolutionFlags(message, processing);

  if (flags.applied && flags.damageChanges) {
    const hp = target.system.hp;
    const restored = reverseHpChanges(hp, flags.damageChanges);
    const update: Record<string, number> = {};
    if (flags.damageChanges.current !== 0) update['system.hp.current'] = restored.current;
    if (flags.damageChanges.temp !== 0) update['system.hp.temp'] = restored.temp;
    if (flags.damageChanges.nonlethal !== 0) update['system.hp.nonlethal'] = restored.nonlethal;
    if (Object.keys(update).length) {
      const updated = await target.update(update);
      if (!updated) {
        await updateResolutionFlags(message, original);
        throw new Error('Attack damage undo update was not accepted.');
      }
      await target.events.emit(ActionLifeCycle.undoDealDamage, {
        amount: flags.appliedAmount, damageType: flags.damageType.join(', '), target,
      });
    }
  }

  let actionRefunded = false;
  const attackMessage = flags.attackMessageId ? game.messages.get(flags.attackMessageId) : undefined;
  const attack = attackMessage?.getFlag(SYSTEM_ID, 'attackCard') as AttackCardFlags | undefined;
  if (attackMessage && attack?.attackAttemptId === flags.attackAttemptId) await refundProjectileAmmo(attackMessage);
  const combatUuid = spent?.combatUuid ?? attack?.bonusSettlement?.combatUuid;
  const combat = combatUuid ? foundry.utils.fromUuidSync<CombatSrd35e>(combatUuid) : null;
  const isBonus = !!attack?.bonusSettlement;
  if (spent || attack?.bonusSettlement) {
    if (!combat) {
      ui.notifications.warn(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.UndoBudgetUnavailable'));
    } else {
      const combatantId = spent?.combatantId ?? attack?.bonusSettlement?.combatantId;
      const combatant = combatantId ? combat.combatants.get(combatantId) as CombatantSrd35e | undefined : undefined;
      const receipt = flags.attackMessageId ? getBonusAttackReceipt(combat, flags.attackMessageId) : undefined;
      const sourceIsCurrent = !!attack && attack.attackAttemptId === flags.attackAttemptId
        && (!isBonus || (!!receipt && ['settled', 'refunding'].includes(receipt.status) && receipt.attemptId === flags.attackAttemptId));
      const sameTurn = isBonus
        ? !!receipt && isSameCombatTurn(combat, receipt.turnSnapshot)
        : !!spent?.turnSnapshot && isSameCombatTurn(combat, spent.turnSnapshot);
      if (sameTurn && sourceIsCurrent && combatant && attacker) {
        if (isBonus && receipt?.isAoO && !receipt.spent) {
          await refundAction(combatant, [AOO_ACTION]);
          actionRefunded = true;
        } else if (spent && (spent.bonusRoundId === undefined || combat.getFlag(SYSTEM_ID, `bonusRoundBudgets.${combatant.id}.${spent.bonusRoundId}`))) {
          if (spent.bonusRoundId !== undefined) getBonusRoundBudget(combatant, spent.bonusRoundId);
          await refundAttackAction(combatant, spent, spent.bonusRoundId);
          await syncMovementCardSpend(combatant, spent.bonusRoundId);
          await refundHandBab(combatant, spent.hand, spent.babSpent, attacker, spent.bonusRoundId);
          actionRefunded = true;
        }
      }
      if (!sameTurn) {
        ui.notifications.info(game.i18n.localize('srd35e.ROLL.RESOLUTION_CARD.UndoDamageOnly'));
      } else if (!sourceIsCurrent || !combatant || !attacker) {
        ui.notifications.warn(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.UndoBudgetUnavailable'));
      }
      if (isBonus && receipt && actionRefunded) {
        await setBonusAttackReceipt(combat, flags.attackMessageId!, { ...receipt, status: 'refunded' });
        await attackMessage?.update({ 'flags.srd35e.attackCard.bonusRefundStatus': 'completed' });
      }
    }
  }
  if (attackMessage && attack?.attackAttemptId === flags.attackAttemptId) {
    await attackMessage.update({ 'flags.srd35e.attackCard.replayAvailable': true });
  }
  await updateResolutionFlags(message, {
    ...processing, undone: true, operationStatus: 'completed', actionRefunded,
  });
}

function requireCorrectionAuthority(userId: string, flags: ResolutionCardFlags): void {
  const user = game.users.get(userId);
  const target = foundry.utils.fromUuidSync(flags.targetUuid) as ActorSrd35e | null;
  if (!user || !target || (!user.isGM && !target.testUserPermission(user, 'OWNER'))) {
    throw new Error(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.ActionNotAuthorized'));
  }
}

async function runCorrectionTask<T>(messageId: string, combat: CombatSrd35e | null, task: () => Promise<T>): Promise<T> {
  if (combat) return runBonusRoundTask(combat, task);
  const previous = pendingCorrections.get(messageId) ?? Promise.resolve();
  const operation = previous.then(async () => {
    if (!game.user?.isGM || game.users.activeGM?.id !== game.user.id) throw new Error('Only the active GM can correct attack damage.');
    return task();
  });
  const completion = operation.then(() => {}, () => {});
  pendingCorrections.set(messageId, completion);
  try {
    return await operation;
  } finally {
    if (pendingCorrections.get(messageId) === completion) pendingCorrections.delete(messageId);
  }
}

async function resolveCorrectionCombat(flags: ResolutionCardFlags): Promise<CombatSrd35e | null> {
  const attack = flags.attackMessageId ? game.messages.get(flags.attackMessageId) : undefined;
  const source = attack?.getFlag(SYSTEM_ID, 'attackCard') as AttackCardFlags | undefined;
  const uuid = flags.actionEconomySpent?.combatUuid ?? source?.bonusSettlement?.combatUuid;
  return uuid ? foundry.utils.fromUuidSync<CombatSrd35e>(uuid) : null;
}

function matchesSpend(
  first: (AttackActionSpend & { hand: WieldedHand; babSpent: number }) | null,
  second: (AttackActionSpend & { hand: WieldedHand; babSpent: number }) | null
): boolean {
  if (!first || !second) return first === second;
  return first.standardActionSpent === second.standardActionSpent
    && first.moveActionSpent === second.moveActionSpent
    && first.attackSequence === second.attackSequence
    && first.hand === second.hand
    && first.babSpent === second.babSpent
    && first.bonusRoundId === second.bonusRoundId
    && first.combatUuid === second.combatUuid
    && first.combatantId === second.combatantId
    && JSON.stringify(first.turnSnapshot) === JSON.stringify(second.turnSnapshot);
}

function assertAttackSourceCurrent(messageId: string, flags: ResolutionCardFlags): {
  attack: AttackCardFlags;
  combat: CombatSrd35e | null;
  receipt: ReturnType<typeof getBonusAttackReceipt>;
} {
  if (!flags.attackMessageId) throw new Error('Original attack card is unavailable.');
  const attackMessage = game.messages.get(flags.attackMessageId);
  const attack = attackMessage?.getFlag(SYSTEM_ID, 'attackCard') as AttackCardFlags | undefined;
  if (!attack || attack.attackAttemptId !== flags.attackAttemptId
    || !attack.targets.some(row => row.actorUuid === flags.targetUuid && row.resolutionMessageId === messageId)) {
    throw new Error('Original attack receipt is stale.');
  }
  const combatUuid = flags.actionEconomySpent?.combatUuid ?? attack.bonusSettlement?.combatUuid;
  const combat = combatUuid ? foundry.utils.fromUuidSync<CombatSrd35e>(combatUuid) : null;
  if (attack.bonusSettlement) {
    const receipt = combat ? getBonusAttackReceipt(combat, flags.attackMessageId) : undefined;
    if (!receipt || receipt.status !== 'settled' || receipt.attemptId !== flags.attackAttemptId
      || !matchesSpend(flags.actionEconomySpent, receipt.spent)) {
      throw new Error('Original bonus attack receipt is stale.');
    }
    return { attack, combat, receipt };
  }
  if (!matchesSpend(flags.actionEconomySpent, attack.actionEconomySpent)) {
    throw new Error('Original attack action receipt is stale.');
  }
  return { attack, combat, receipt: undefined };
}

async function applyAttackResolutionDamage(messageId: string, userId: string): Promise<void> {
  const message = game.messages.get(messageId);
  const initial = message?.getFlag(SYSTEM_ID, 'resolutionCard') as ResolutionCardFlags | undefined;
  if (!message || !initial) throw new Error('Attack resolution no longer exists.');
  const combat = await resolveCorrectionCombat(initial);
  await runCorrectionTask(messageId, combat, async () => {
    const flags = message.getFlag(SYSTEM_ID, 'resolutionCard') as ResolutionCardFlags | undefined;
    if (!flags) throw new Error('Attack resolution flags are unavailable.');
    requireCorrectionAuthority(userId, flags);
    assertAttackSourceCurrent(messageId, flags);
    await onApplyDamage(message, flags);
  });
}

async function undoBonusAttackResolution(messageId: string, userId: string): Promise<void> {
  const message = game.messages.get(messageId);
  const initial = message?.getFlag(SYSTEM_ID, 'resolutionCard') as ResolutionCardFlags | undefined;
  if (!message || !initial) throw new Error('Attack resolution no longer exists.');
  const combat = await resolveCorrectionCombat(initial);
  await runCorrectionTask(messageId, combat, async () => {
    const flags = message.getFlag(SYSTEM_ID, 'resolutionCard') as ResolutionCardFlags | undefined;
    if (!flags || flags.attackAttemptId !== initial.attackAttemptId || flags.targetUuid !== initial.targetUuid) {
      throw new Error('Attack resolution has changed.');
    }
    requireCorrectionAuthority(userId, flags);
    if (flags.undone) return;
    const { attack, combat: combatForReceipt, receipt } = assertAttackSourceCurrent(messageId, flags);
    if (attack.resolutionClaim) throw new Error('Attack resolution is in progress or requires recovery.');
    if (attack.targets.filter(row => row.resolved).length > 1) {
      throw new Error(game.i18n.localize('srd35e.ROLL.RESOLUTION_CARD.MultiTargetManual'));
    }
    const attackMessage = game.messages.get(flags.attackMessageId!);
    if (attack?.bonusSettlement && receipt && combatForReceipt && flags.attackMessageId) {
      await setBonusAttackReceipt(combatForReceipt, flags.attackMessageId, { ...receipt, status: 'refunding' });
      await attackMessage?.update({ 'flags.srd35e.attackCard.bonusRefundStatus': 'processing' });
    }
    try {
      await onUndoResolution(message, flags);
    } catch (error) {
      const current = message.getFlag(SYSTEM_ID, 'resolutionCard') as ResolutionCardFlags | undefined;
      if (current?.operationStatus === 'idle' && attack?.bonusSettlement && receipt && combatForReceipt && flags.attackMessageId) {
        await setBonusAttackReceipt(combatForReceipt, flags.attackMessageId, receipt);
        await attackMessage?.update({ 'flags.srd35e.attackCard.bonusRefundStatus': null });
      }
      throw error;
    }
    if (attack?.bonusSettlement && receipt && combatForReceipt && flags.attackMessageId) {
      const completed = message.getFlag(SYSTEM_ID, 'resolutionCard') as ResolutionCardFlags | undefined;
      if (!completed?.actionRefunded) {
        await setBonusAttackReceipt(combatForReceipt, flags.attackMessageId, {
          ...receipt, status: receipt.isAoO ? 'unrefunded' : 'settled',
        });
      }
      await attackMessage?.update({ 'flags.srd35e.attackCard.bonusRefundStatus': 'completed' });
    }
  });
}

async function requestResolutionCorrection(message: ChatMessage, action: 'apply' | 'undo'): Promise<void> {
  if (!message.id || !game.user?.id) throw new Error('Cannot correct an attack resolution without a message and user ID.');
  const type = action === 'apply' ? APPLY_DAMAGE_REQUEST : UNDO_RESOLUTION_REQUEST;
  if (game.user.isGM && game.users.activeGM?.id === game.user.id) {
    if (action === 'apply') await applyAttackResolutionDamage(message.id, game.user.id);
    else await undoBonusAttackResolution(message.id, game.user.id);
  } else await requestGm(type, { messageId: message.id });
}

function onExpandAc(html: HTMLElement): void {
  const acDetails = html.querySelector<HTMLElement>('.ac-breakdown');
  if (acDetails) {
    acDetails.classList.toggle('expanded');
  }
}

/** Wires the "Undo" button, gated to GM/target-owner — see registerChatCardActions.mts. */
function wireResolutionCardButton(message: ChatMessage, html: HTMLElement): void {
  const flags = message.getFlag(SYSTEM_ID, 'resolutionCard') as ResolutionCardFlags | undefined;
  if (!flags) return;

  const setName = (el: HTMLElement | null, uuid: string | undefined, tokenUuid?: string | null): void => {
    if (!el || !uuid) return;
    el.textContent = resolveVisibleActorName(uuid, game.user, tokenUuid);
  };
  setName(html.querySelector<HTMLElement>('[data-attacker-uuid]'), flags.attackerUuid, flags.attackerTokenUuid);
  setName(html.querySelector<HTMLElement>('[data-target-uuid]'), flags.targetUuid, flags.targetTokenUuid);

  const undoButton = html.querySelector<HTMLElement>('[data-action="undo-resolution"]');
  if (undoButton) {
    const target = foundry.utils.fromUuidSync(flags.targetUuid) as ActorSrd35e | null;
    if (!target || !(game.user?.isGM || target.isOwner)) {
      undoButton.remove();
      return;
    }
    let pending = false;
    undoButton.addEventListener('click', () => {
      if (pending) return;
      const current = message.getFlag(SYSTEM_ID, 'resolutionCard') as ResolutionCardFlags | undefined;
      if (!current || current.undone) return;
      const source = current.attackMessageId
        ? game.messages.get(current.attackMessageId)?.getFlag(SYSTEM_ID, 'attackCard') as AttackCardFlags | undefined
        : undefined;
      if (source && source.targets.filter(row => row.resolved).length > 1) {
        ui.notifications.warn(game.i18n.localize('srd35e.ROLL.RESOLUTION_CARD.MultiTargetManual'));
        return;
      }
      pending = true;
      void requestResolutionCorrection(message, 'undo').catch((error: unknown) => {
        console.error('srd35e | Could not undo attack resolution', error);
        ui.notifications.error('srd35e.COMBAT.BONUS_ROUND.UndoBudgetUnavailable', { localize: true });
      }).finally(() => { pending = false; });
    });
  }

  const applyButton = html.querySelector<HTMLElement>('[data-action="apply-damage"]');
  if (applyButton) {
    const target = foundry.utils.fromUuidSync(flags.targetUuid) as ActorSrd35e | null;
    if (!target || !(game.user?.isGM || target.isOwner)) {
      applyButton.remove();
    } else {
      let pending = false;
      applyButton.addEventListener('click', () => {
        if (pending) return;
        pending = true;
        void requestResolutionCorrection(message, 'apply').catch((error: unknown) => {
          console.error('srd35e | Could not apply attack damage', error);
          ui.notifications.error('srd35e.COMBAT.BONUS_ROUND.UndoBudgetUnavailable', { localize: true });
        }).finally(() => { pending = false; });
      });
    }
  }

  const expandAcButton = html.querySelector<HTMLElement>('[data-action="expandAc"]');
  if (expandAcButton) {
    expandAcButton.addEventListener('click', () => { onExpandAc(html); });
  }
}

export {
  APPLY_DAMAGE_REQUEST,
  applyAttackResolutionDamage,
  buildResolutionCard,
  captureHpChanges,
  reverseHpChanges,
  UNDO_RESOLUTION_REQUEST,
  undoBonusAttackResolution,
  wireResolutionCardButton,
};
export type { ResolutionCardData, ResolutionCardFlags };
