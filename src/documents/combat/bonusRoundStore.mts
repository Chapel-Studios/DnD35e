import type User from '@client/documents/user.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';

import { getAoOProvocations, prepareAoORound } from './aoo/eligibility.mjs';
import { requireNoPendingBonusOperations } from './bonusRoundPending.mjs';
import type { BonusRound, BonusRoundParticipantInput } from './bonusRounds.mjs';
import { advanceBonusRound, createBonusRound, endBonusRound, rewindBonusRound, startBonusRound } from './bonusRounds.mjs';
import { initializeBonusRoundBudget } from './combatant/bonusRoundBudget.mjs';
import type { CombatantSrd35e } from './combatant/CombatantSrd35e.mjs';
import type { CombatSrd35e } from './CombatSrd35e.mjs';

const BONUS_ROUNDS_FLAG = 'bonusRounds';
const pendingUpdates = new WeakMap<CombatSrd35e, Promise<void>>();

class BonusRoundAlreadyActiveError extends Error {
  constructor() {
    super('A bonus round is already active.');
  }
}

function getBonusRounds(combat: CombatSrd35e): readonly BonusRound[] {
  const stored = combat.getFlag(SYSTEM_ID, BONUS_ROUNDS_FLAG);
  if (stored === undefined) return [];
  if (!Array.isArray(stored)) throw new Error('Invalid bonus-round state.');
  return stored as BonusRound[];
}

function getActiveBonusRound(combat: CombatSrd35e): BonusRound | undefined {
  const rounds = getBonusRounds(combat);
  const active = rounds.filter(round => round.status === 'active');
  if (active.length > 1) throw new Error('Multiple bonus rounds are active.');
  const suspended = rounds.filter(round => round.status === 'suspended');
  const visited = new Set<string>();
  let child = active[0];
  while (child?.parentId) {
    const parentId = child.parentId;
    const parent = suspended.find(round => round.id === parentId);
    if (!parent || visited.has(parent.id)) throw new Error('Invalid bonus-round suspension stack.');
    visited.add(parent.id);
    child = parent;
  }
  if (visited.size !== suspended.length) throw new Error('Invalid bonus-round suspension stack.');
  return active[0];
}

/** Undefined means normal combat; null means a bonus sequence is active but this combatant cannot act. */
function getActiveBonusBudgetId(combat: CombatSrd35e, combatantId: string): string | null | undefined {
  const round = getActiveBonusRound(combat);
  if (!round) return undefined;
  if (round.currentIndex === null || round.currentRound === null) return null;
  const participant = round.participants[round.currentIndex];
  const roundId = round.roundIds[round.currentRound];
  if (!participant || !roundId) throw new Error('Invalid active bonus-round position.');
  return participant.combatantId === combatantId ? roundId : null;
}

function requireBonusRoundAuthority(): void {
  if (!game.user?.isGM || game.users?.activeGM?.id !== game.user.id) {
    throw new Error('Only the active GM can manage bonus rounds.');
  }
}

function canEndOwnedBonusTurn(combat: CombatSrd35e, combatant: CombatantSrd35e, user: User): boolean {
  const turn = combat.turn;
  const change = turn !== null && turn >= 1 && turn <= combat.turns.length - 2 ? { turn: 0 } : { round: 0 };
  return !user.isGM && combatant.players.includes(user) && combat.canUserModify(user, 'update', change);
}

async function runBonusRoundTask<T>(combat: CombatSrd35e, task: () => Promise<T>): Promise<T> {
  requireBonusRoundAuthority();
  const previous = pendingUpdates.get(combat) ?? Promise.resolve();
  const operation = previous.then(async () => {
    requireBonusRoundAuthority();
    return task();
  });
  const completion = operation.then(() => {}, () => {});
  pendingUpdates.set(combat, completion);
  try {
    return await operation;
  } finally {
    if (pendingUpdates.get(combat) === completion) pendingUpdates.delete(combat);
  }
}

async function updateBonusRounds(
  combat: CombatSrd35e,
  update: (rounds: readonly BonusRound[]) => BonusRound[] | Promise<BonusRound[]>
): Promise<void> {
  await runBonusRoundTask(combat, () => persistBonusRounds(combat, update));
}

async function persistBonusRounds(
  combat: CombatSrd35e,
  update: (rounds: readonly BonusRound[]) => BonusRound[] | Promise<BonusRound[]>
): Promise<void> {
  const updated = await update(getBonusRounds(combat));
  requireBonusRoundAuthority();
  await combat.setFlag(SYSTEM_ID, BONUS_ROUNDS_FLAG, updated);
}

async function createPendingBonusRound(
  combat: CombatSrd35e,
  participants: readonly BonusRoundParticipantInput[],
  numberOfRounds = 1
): Promise<string> {
  return runBonusRoundTask(combat, () => createPendingBonusRoundUnlocked(combat, participants, numberOfRounds));
}

async function createPendingBonusRoundUnlocked(
  combat: CombatSrd35e,
  participants: readonly BonusRoundParticipantInput[],
  numberOfRounds = 1
): Promise<string> {
  if (!Number.isSafeInteger(numberOfRounds) || numberOfRounds < 1 || numberOfRounds > 100) throw new Error('Invalid bonus-round count.');
  const id = foundry.utils.randomID();
  const roundIds = [id];
  for (let i = 1; i < numberOfRounds; i++) roundIds.push(foundry.utils.randomID());
  await persistBonusRounds(combat, rounds => {
    if (participants.some(participant => !combat.combatants.has(participant.combatantId))) {
      throw new Error('Bonus-round participant is no longer in combat.');
    }
    return createBonusRound(rounds, id, participants, roundIds);
  });
  return id;
}

async function editPendingBonusRound(
  combat: CombatSrd35e,
  id: string,
  revision: number,
  participants: readonly BonusRoundParticipantInput[],
  numberOfRounds: number
): Promise<void> {
  await runBonusRoundTask(combat, () => editPendingBonusRoundUnlocked(combat, id, revision, participants, numberOfRounds));
}

async function editPendingBonusRoundUnlocked(
  combat: CombatSrd35e,
  id: string,
  revision: number,
  participants: readonly BonusRoundParticipantInput[],
  numberOfRounds: number
): Promise<void> {
  if (!Number.isSafeInteger(numberOfRounds) || numberOfRounds < 1 || numberOfRounds > 100) throw new Error('Invalid bonus-round count.');
  await persistBonusRounds(combat, rounds => {
    const round = rounds.find(candidate => candidate.id === id);
    if (!round || round.status !== 'pending' || round.revision !== revision) {
      throw new Error('The pending bonus round has changed.');
    }
    if (round.aoo) throw new Error('AoO participants must be selected through their opportunity card.');
    if (participants.some(participant => !combat.combatants.has(participant.combatantId))) {
      throw new Error('Bonus-round participant is no longer in combat.');
    }
    const roundIds = round.roundIds.slice(0, numberOfRounds);
    while (roundIds.length < numberOfRounds) roundIds.push(foundry.utils.randomID());
    const otherRounds = rounds.filter(candidate => candidate.id !== id);
    const updated = createBonusRound(otherRounds, id, participants, roundIds).at(-1)!;
    updated.revision = round.revision + 1;
    return rounds.map(candidate => candidate.id === id ? updated : candidate);
  });
}

async function discardPendingBonusRound(combat: CombatSrd35e, id: string): Promise<void> {
  await updateBonusRounds(combat, rounds => {
    const round = rounds.find(candidate => candidate.id === id);
    if (!round || round.status !== 'pending') throw new Error('Bonus round is not pending.');
    return rounds.filter(candidate => candidate.id !== id);
  });
}

async function activateBonusRound(combat: CombatSrd35e, id: string): Promise<void> {
  await runBonusRoundTask(combat, () => activateBonusRoundUnlocked(combat, id));
}

async function activateBonusRoundUnlocked(combat: CombatSrd35e, id: string): Promise<void> {
  await persistBonusRounds(combat, async rounds => {
    const stored = rounds.find(candidate => candidate.id === id);
    if (!combat.started) throw new Error('Combat must be started before a bonus round.');
    if (!stored || stored.status !== 'pending') throw new Error('Bonus round is not pending.');
    const parent = getActiveBonusRound(combat);
    if (parent) {
      if (!stored.aoo) throw new BonusRoundAlreadyActiveError();
      const provocationId = stored.aoo.provocationId;
      const record = getAoOProvocations(combat).find(record => record.id === provocationId);
      const participant = parent.currentIndex === null ? undefined : parent.participants[parent.currentIndex];
      const budgetId = parent.currentRound === null ? undefined : parent.roundIds[parent.currentRound];
      if (!record || record.bonusBudgetId !== budgetId || record.provokerCombatantId !== participant?.combatantId) {
        throw new Error(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.UnrelatedReaction'));
      }
      requireNoPendingBonusOperations(combat, parent);
    }
    const round = prepareAoORound(combat, stored);
    const updated = startBonusRound(rounds.map(candidate => candidate.id === id ? round : candidate), id);
    const participants = round.participants.map(participant => {
      const combatant = combat.combatants.get(participant.combatantId);
      if (!combatant) throw new Error('Bonus-round participant is no longer in combat.');
      const system = combatant.actor?.system;
      if (!system || !('bab' in system) || typeof system.bab !== 'number' || !Number.isFinite(system.bab)) {
        throw new Error('Bonus-round participant has no valid base attack bonus.');
      }
      return { combatant, participant, baseAttackBonus: system.bab };
    });
    for (const { combatant, participant, baseAttackBonus } of participants) {
      // The round is still pending, so a previous failed activation cannot have spent this budget.
      for (const roundId of round.roundIds) {
        requireBonusRoundAuthority();
        await initializeBonusRoundBudget(combatant, roundId, participant.grants, baseAttackBonus, round);
      }
    }
    return updated;
  });
}

async function saveAndStartBonusRound(
  combat: CombatSrd35e,
  participants: readonly BonusRoundParticipantInput[],
  numberOfRounds: number,
  existing?: Pick<BonusRound, 'id' | 'revision'>
): Promise<{ id: string; started: true } | { id: string; started: false; error: unknown }> {
  return runBonusRoundTask(combat, async () => {
    if (getActiveBonusRound(combat)) throw new BonusRoundAlreadyActiveError();
    const id = existing
      ? existing.id
      : await createPendingBonusRoundUnlocked(combat, participants, numberOfRounds);
    if (existing) await editPendingBonusRoundUnlocked(combat, id, existing.revision, participants, numberOfRounds);
    try {
      await activateBonusRoundUnlocked(combat, id);
    } catch (error) {
      return { id, started: false, error };
    }
    return { id, started: true };
  });
}

async function advanceActiveBonusRound(combat: CombatSrd35e, id: string, skip = false, skipRemaining = false): Promise<void> {
  await updateBonusRounds(combat, rounds => {
    const round = rounds.find(candidate => candidate.id === id);
    if (round) requireNoPendingBonusOperations(combat, round);
    return advanceBonusRound(rounds, id, skip, skipRemaining);
  });
}

async function skipActiveBonusTurn(combat: CombatSrd35e, id: string, revision: number): Promise<void> {
  await updateBonusRounds(combat, rounds => {
    const round = rounds.find(candidate => candidate.id === id && candidate.status === 'active');
    if (!round || round.revision !== revision || round.currentIndex === null) {
      throw new Error('The bonus turn has changed.');
    }
    requireNoPendingBonusOperations(combat, round);
    return advanceBonusRound(rounds, id, true);
  });
}

async function advanceOwnedBonusTurn(combat: CombatSrd35e, id: string, revision: number, userId: string): Promise<void> {
  await updateBonusRounds(combat, rounds => {
    const round = rounds.find(candidate => candidate.id === id && candidate.status === 'active');
    if (!round || round.revision !== revision || round.currentIndex === null) {
      throw new Error('The bonus turn has changed.');
    }
    requireNoPendingBonusOperations(combat, round);
    const participant = round.participants[round.currentIndex];
    const combatant = participant && combat.combatants.get(participant.combatantId);
    const user = game.users.get(userId);
    if (!combatant || !user || !canEndOwnedBonusTurn(combat, combatant, user)) {
      throw new Error('User cannot end this bonus turn.');
    }
    return advanceBonusRound(rounds, id, false);
  });
}

async function endActiveBonusRound(combat: CombatSrd35e, id: string, revision?: number): Promise<void> {
  await updateBonusRounds(combat, rounds => {
    const round = rounds.find(candidate => candidate.id === id);
    if (!round || round.status !== 'active' || (revision !== undefined && round.revision !== revision)) {
      throw new Error(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.ActionTurnChanged'));
    }
    requireNoPendingBonusOperations(combat, round);
    return endBonusRound(rounds, id);
  });
}

async function rewindActiveBonusRound(combat: CombatSrd35e, id: string, previousRound = false): Promise<void> {
  await updateBonusRounds(combat, rounds => {
    const round = rounds.find(candidate => candidate.id === id);
    if (round) requireNoPendingBonusOperations(combat, round);
    return rewindBonusRound(rounds, id, previousRound);
  });
}

export {
  activateBonusRound,
  advanceActiveBonusRound,
  advanceOwnedBonusTurn,
  BonusRoundAlreadyActiveError,
  canEndOwnedBonusTurn,
  createPendingBonusRound,
  discardPendingBonusRound,
  editPendingBonusRound,
  endActiveBonusRound,
  getActiveBonusBudgetId,
  getActiveBonusRound,
  getBonusRounds,
  rewindActiveBonusRound,
  runBonusRoundTask,
  saveAndStartBonusRound,
  skipActiveBonusTurn,
};
