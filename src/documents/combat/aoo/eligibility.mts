import { Creature } from '@actors/creature/Creature.mjs';
import { AOO_ACTION } from '@constants/actionEconomy.mjs';
import { TOTAL_DEFENSE_CONDITION_ID } from '@constants/conditions.mjs';
import { areOpposed } from '@documents/token/logic/threatHighlights.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';
import type { AttackCardFlags } from '@source/dice/chatCards/attackRollCard/attackRollCard.mjs';
import type { ProneToggleCardFlags } from '@source/dice/chatCards/proneToggleCard/proneToggleCard.mjs';
import type { ResolutionCardFlags } from '@source/dice/chatCards/resolutionCard/resolutionCard.mjs';

import type { BonusAttackReceipt } from '../bonusAttackReceipt.mjs';
import type { BonusRound, BonusRoundParticipant } from '../bonusRounds.mjs';
import { canUseAoO } from '../combatant/combatantActionEconomy.mjs';
import type { CombatSrd35e } from '../CombatSrd35e.mjs';
import type { AoOOpportunity, AoOProvocation } from './provocations.mjs';

const AOO_PROVOCATIONS_FLAG = 'aooProvocations';

function getAoOProvocations(combat: CombatSrd35e): readonly AoOProvocation[] {
  const stored = combat.getFlag(SYSTEM_ID, AOO_PROVOCATIONS_FLAG);
  if (stored === undefined) return [];
  if (!Array.isArray(stored)) throw new Error('Invalid AoO provocation state.');
  return stored as AoOProvocation[];
}

function isAoOProvocationPending(record: AoOProvocation): boolean {
  if (record.state !== 'pending') return false;
  if (record.kind === 'ranged' && record.attackMessageId && record.attackAttemptId) {
    const attack = game.messages.get(record.attackMessageId)?.getFlag(SYSTEM_ID, 'attackCard') as AttackCardFlags | undefined;
    if (!attack) return true;
    if (attack.attackAttemptId !== record.attackAttemptId || attack.replayAvailable) return false;
    const resolution = attack.lastResolutionMessageId
      ? game.messages.get(attack.lastResolutionMessageId)?.getFlag(SYSTEM_ID, 'resolutionCard') as ResolutionCardFlags | undefined
      : undefined;
    return resolution?.attackAttemptId !== record.attackAttemptId
      || (!resolution.undone && resolution.operationStatus !== 'undoing');
  }
  if (record.kind !== 'standUp') return true;
  const flags = game.messages.get(record.id)?.getFlag(SYSTEM_ID, 'proneToggleCard') as ProneToggleCardFlags | undefined;
  // Deleting an announcement alone does not undo the action.
  return flags?.undone !== true;
}

function isAoOOpportunityAvailable(
  combat: CombatSrd35e,
  record: AoOProvocation,
  opportunity: AoOOpportunity,
  records: readonly AoOProvocation[] = getAoOProvocations(combat)
): boolean {
  if (record.kind === 'movement') {
    const index = records.findIndex(candidate => candidate.id === record.id);
    const prior = index < 0 ? records : records.slice(0, index);
    const receipts = combat.getFlag(SYSTEM_ID, 'bonusAttackReceipts') as Record<string, BonusAttackReceipt> | undefined;
    if (prior.some(candidate =>
      candidate.kind === 'movement'
      && candidate.round === record.round
      && candidate.provokerTokenUuid === record.provokerTokenUuid
      && (
        (
          candidate.state === 'pending'
          && candidate.opportunities.some(previous => previous.combatantId === opportunity.combatantId)
        )
        || Object.values(receipts ?? {}).some(receipt =>
          receipt.isAoO
          && receipt.combatantId === opportunity.combatantId
          && receipt.aoo?.provocationId === candidate.id
          && ['settling', 'settled', 'refunding', 'unrefunded'].includes(receipt.status)
        )
      )
    )) {
      return false;
    }
  }
  const provoker = combat.combatants.get(record.provokerCombatantId)?.token;
  const combatant = combat.combatants.get(opportunity.combatantId);
  const token = combatant?.token;
  const actor = combatant?.actor;
  return !!(combatant && combat.started && isAoOProvocationPending(record)
    && provoker?.uuid === record.provokerTokenUuid && token?.uuid === opportunity.tokenUuid
    && token.parent?.id === provoker.parent?.id && (!combat.scene || combat.scene.id === token.parent?.id)
    && areOpposed(provoker.disposition, token.disposition)
    && actor instanceof Creature && actor.system.aooCount > 0
    && !actor.statuses.has(TOTAL_DEFENSE_CONDITION_ID) && canUseAoO(combatant)
    && Object.values(actor.system.actions).some(action => action.isTopLevel && action.canBeUsedAsAoO));
}

function prepareAoORound(combat: CombatSrd35e, round: BonusRound): BonusRound {
  const invitation = round.aoo;
  if (!invitation) return round;
  const record = getAoOProvocations(combat).find(record => record.id === invitation.provocationId);
  if (!record || !isAoOProvocationPending(record)) throw new Error('The provoking action is no longer available.');
  const participants: BonusRoundParticipant[] = record.opportunities.filter(opportunity =>
    invitation.optedIn.includes(opportunity.combatantId) && isAoOOpportunityAvailable(combat, record, opportunity))
    .map(opportunity => ({
      combatantId: opportunity.combatantId, grants: [AOO_ACTION], statuses: ['pending'],
    }));
  if (!participants.length) throw new Error('No opted-in combatants have an attack of opportunity available.');
  return { ...round, participants };
}

export { AOO_PROVOCATIONS_FLAG, getAoOProvocations, isAoOOpportunityAvailable, isAoOProvocationPending, prepareAoORound };
