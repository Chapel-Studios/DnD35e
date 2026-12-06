import { AOO_ACTION } from '@constants/actionEconomy.mjs';
import { registerGmRequest, requestGm } from '@helpers/gmRequests.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';
import { type AoOCardFlags, createAoOCard } from '@source/dice/chatCards/aooCard/aooCard.mjs';
import type { AttackCardFlags } from '@source/dice/chatCards/attackRollCard/attackRollCard.mjs';
import type { ProneToggleCardFlags } from '@source/dice/chatCards/proneToggleCard/proneToggleCard.mjs';
import type { ResolutionCardFlags } from '@source/dice/chatCards/resolutionCard/resolutionCard.mjs';

import { type BonusRoundParticipantInput,createBonusRound } from '../bonusRounds.mjs';
import { activateBonusRound, getBonusRounds, runBonusRoundTask } from '../bonusRoundStore.mjs';
import type { CombatSrd35e } from '../CombatSrd35e.mjs';
import { AOO_PROVOCATIONS_FLAG, getAoOProvocations, isAoOOpportunityAvailable, isAoOProvocationPending } from './eligibility.mjs';
import type { AoOProvocation } from './provocations.mjs';
import { registerAoOCardRefresh } from './refreshAoOCards.mjs';

const AOO_CARD_REQUEST = 'aooCard';

/** Called inside the combat queue so opportunity and pending-round identities persist together. */
async function persistAoOProvocations(combat: CombatSrd35e, records: readonly AoOProvocation[]): Promise<void> {
  let rounds = [...getBonusRounds(combat)];
  for (const record of records) {
    if (record.state !== 'pending' || rounds.some(round => round.aoo?.provocationId === record.id)) continue;
    const participants: BonusRoundParticipantInput[] = record.opportunities.filter(opportunity => isAoOOpportunityAvailable(combat, record, opportunity, records))
      .map(opportunity => ({ combatantId: opportunity.combatantId, grants: [AOO_ACTION] }));
    if (!participants.length) continue;
    const id = foundry.utils.randomID();
    rounds = createBonusRound(rounds, id, participants).map(round =>
      round.id === id ? { ...round, aoo: { provocationId: record.id, optedIn: [] } } : round);
  }
  await combat.update({
    [`flags.${SYSTEM_ID}.${AOO_PROVOCATIONS_FLAG}`]: records,
    [`flags.${SYSTEM_ID}.bonusRounds`]: rounds,
  });
  await ensureAoOCards(combat);
}

async function ensureAoOCards(combat: CombatSrd35e): Promise<void> {
  for (const round of getBonusRounds(combat)) {
    if (round.aoo && round.status === 'pending') await createAoOCard(combat, round);
  }
}

/** Called inside the combat queue, including recovery after a reload during Undo. */
async function reconcileStandingProvocations(combat: CombatSrd35e): Promise<void> {
  const records = getAoOProvocations(combat);
  const cancelled = records.map(record =>
    (
      record.kind === 'standUp'
      || record.kind === 'ranged'
    )
    && record.state === 'pending'
    && !isAoOProvocationPending(record) ? { ...record, state: 'cancelled' as const } : record);
  if (cancelled.some((record, index) => record !== records[index])) {
    await combat.setFlag(SYSTEM_ID, AOO_PROVOCATIONS_FLAG, cancelled);
  }
}

async function respondToAoOCard(
  messageId: string,
  combatantId: string | null,
  optedIn: boolean,
  userId: string
): Promise<void> {
  const message = game.messages.get(messageId);
  const identity = message?.getFlag(SYSTEM_ID, 'aooCard') as AoOCardFlags | undefined;
  const combat = identity && game.combats.get(identity.combatId);
  const user = game.users.get(userId);
  if (!message?.author?.isGM || !identity || !combat || !user) throw new Error('Invalid AoO card.');
  if (combatantId === null) {
    if (!user.isGM) throw new Error('Only a GM can start an AoO round.');
    await activateBonusRound(combat, identity.roundId);
    return;
  }
  await runBonusRoundTask(combat, async () => {
    const rounds = getBonusRounds(combat);
    const round = rounds.find(round => round.id === identity.roundId);
    const invitation = round?.aoo;
    const combatant = combat.combatants.get(combatantId);
    const record = invitation && getAoOProvocations(combat).find(record => record.id === invitation.provocationId);
    const opportunity = record?.opportunities.find(opportunity => opportunity.combatantId === combatantId);
    if (!round || !invitation || round.status !== 'pending' || !combatant || !record || !opportunity
      || (!user.isGM && !combatant.testUserPermission(user, 'OWNER'))
      || !isAoOOpportunityAvailable(combat, record, opportunity)) {
      throw new Error('This combatant cannot respond to the AoO opportunity.');
    }
    const selected = new Set(invitation.optedIn);
    if (optedIn) selected.add(combatantId);
    else selected.delete(combatantId);
    if (selected.size === invitation.optedIn.length && invitation.optedIn.every(id => selected.has(id))) return;
    await combat.setFlag(SYSTEM_ID, 'bonusRounds', rounds.map(candidate => candidate.id === round.id
      ? { ...candidate, aoo: { ...invitation, optedIn: [...selected] }, revision: candidate.revision + 1 }
      : candidate));
  });
}

function requestAoOCard(messageId: string, combatantId: string | null, optedIn: boolean): Promise<void> {
  if (!game.user?.id) return Promise.reject(new Error('AoO responses require a user.'));
  if (game.user.isGM && game.users.activeGM?.id === game.user.id) {
    return respondToAoOCard(messageId, combatantId, optedIn, game.user.id);
  }
  return requestGm(AOO_CARD_REQUEST, { messageId, combatantId, optedIn });
}

function registerAoOCards(): void {
  registerAoOCardRefresh();
  registerGmRequest(AOO_CARD_REQUEST, async (payload, userId) => {
    if (!payload || typeof payload !== 'object') throw new Error('Invalid AoO response.');
    const data = payload as Record<string, unknown>;
    if (typeof data.messageId !== 'string' || (data.combatantId !== null && typeof data.combatantId !== 'string')
      || typeof data.optedIn !== 'boolean') throw new Error('Invalid AoO response.');
    await respondToAoOCard(data.messageId, data.combatantId, data.optedIn, userId);
  });
  Hooks.on('updateChatMessage', message => {
    if (!game.user?.isGM || game.users.activeGM?.id !== game.user.id) return;
    if (!(message instanceof ChatMessage)) throw new TypeError('Invalid standing-provocation message.');
    const standing = message.getFlag(SYSTEM_ID, 'proneToggleCard') as ProneToggleCardFlags | undefined;
    const resolution = message.getFlag(SYSTEM_ID, 'resolutionCard') as ResolutionCardFlags | undefined;
    const attack = message.getFlag(SYSTEM_ID, 'attackCard') as AttackCardFlags | undefined;
    const sourceId = resolution?.undone ? resolution.attackMessageId : attack?.replayAvailable ? message.id : undefined;
    const standingCombat = standing?.undone && standing.combatUuid
      ? fromUuidSync<CombatSrd35e>(standing.combatUuid)
      : null;
    const combats = [...game.combats].filter(combat =>
      combat === standingCombat || (!!sourceId && getAoOProvocations(combat).some(record => record.attackMessageId === sourceId)));
    for (const combat of combats) {
      void runBonusRoundTask(combat, () => reconcileStandingProvocations(combat)).catch(error => {
        console.error('srd35e | Could not reconcile provoking opportunities', error);
        ui.notifications.error('srd35e.COMBAT.AOO_CARD.Failed', { localize: true });
      });
    }
  });
  Hooks.once('ready', () => {
    if (!game.user?.isGM || game.users.activeGM?.id !== game.user.id) return;
    for (const combat of game.combats) {
      void runBonusRoundTask(combat, async () => {
        await reconcileStandingProvocations(combat);
        await ensureAoOCards(combat);
      }).catch(error => {
        console.error('srd35e | Could not restore AoO cards', error);
        ui.notifications.error('srd35e.COMBAT.AOO_CARD.Failed', { localize: true });
      });
    }
  });
}

export { persistAoOProvocations, reconcileStandingProvocations, registerAoOCards, requestAoOCard, respondToAoOCard };
