import type User from '@client/documents/user.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';

import { requireNoPendingBonusOperations } from './bonusRoundPending.mjs';
import type { BonusRound, BonusRoundParticipantInput } from './bonusRounds.mjs';
import { advanceBonusRound, createBonusRound, endBonusRound, rewindBonusRound, startBonusRound } from './bonusRounds.mjs';
import { initializeBonusRoundBudget } from './combatant/bonusRoundBudget.mjs';
import type { CombatantDnd35e } from './combatant/CombatantDnd35e.mjs';
import type { CombatDnd35e } from './CombatDnd35e.mjs';

const BONUS_ROUNDS_FLAG = 'bonusRounds';
const pendingUpdates = new WeakMap<CombatDnd35e, Promise<void>>();

function getBonusRounds(combat: CombatDnd35e): readonly BonusRound[] {
  const stored = combat.getFlag(SYSTEM_ID, BONUS_ROUNDS_FLAG);
  if (stored === undefined) return [];
  if (!Array.isArray(stored)) throw new Error('Invalid bonus-round state.');
  return stored as BonusRound[];
}

function getActiveBonusRound(combat: CombatDnd35e): BonusRound | undefined {
  const active = getBonusRounds(combat).filter(round => round.status === 'active');
  if (active.length > 1) throw new Error('Multiple bonus rounds are active.');
  return active[0];
}

/** Undefined means normal combat; null means a bonus sequence is active but this combatant cannot act. */
function getActiveBonusBudgetId(combat: CombatDnd35e, combatantId: string): string | null | undefined {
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

function canEndOwnedBonusTurn(combat: CombatDnd35e, combatant: CombatantDnd35e, user: User): boolean {
  const turn = combat.turn;
  const change = turn !== null && turn >= 1 && turn <= combat.turns.length - 2 ? { turn: 0 } : { round: 0 };
  return !user.isGM && combatant.players.includes(user) && combat.canUserModify(user, 'update', change);
}

async function runBonusRoundTask<T>(combat: CombatDnd35e, task: () => Promise<T>): Promise<T> {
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
  combat: CombatDnd35e,
  update: (rounds: readonly BonusRound[]) => BonusRound[] | Promise<BonusRound[]>
): Promise<void> {
  await runBonusRoundTask(combat, async () => {
    const updated = await update(getBonusRounds(combat));
    requireBonusRoundAuthority();
    await combat.setFlag(SYSTEM_ID, BONUS_ROUNDS_FLAG, updated);
  });
}

async function createPendingBonusRound(
  combat: CombatDnd35e,
  participants: readonly BonusRoundParticipantInput[],
  numberOfRounds = 1
): Promise<string> {
  if (!Number.isSafeInteger(numberOfRounds) || numberOfRounds < 1 || numberOfRounds > 100) throw new Error('Invalid bonus-round count.');
  const id = foundry.utils.randomID();
  const roundIds = [id];
  for (let i = 1; i < numberOfRounds; i++) roundIds.push(foundry.utils.randomID());
  await updateBonusRounds(combat, rounds => {
    if (participants.some(participant => !combat.combatants.has(participant.combatantId))) {
      throw new Error('Bonus-round participant is no longer in combat.');
    }
    return createBonusRound(rounds, id, participants, roundIds);
  });
  return id;
}

async function discardPendingBonusRound(combat: CombatDnd35e, id: string): Promise<void> {
  await updateBonusRounds(combat, rounds => {
    const round = rounds.find(candidate => candidate.id === id);
    if (!round || round.status !== 'pending') throw new Error('Bonus round is not pending.');
    return rounds.filter(candidate => candidate.id !== id);
  });
}

async function activateBonusRound(combat: CombatDnd35e, id: string): Promise<void> {
  await updateBonusRounds(combat, async rounds => {
    const round = rounds.find(candidate => candidate.id === id);
    if (!combat.started) throw new Error('Combat must be started before a bonus round.');
    const updated = startBonusRound(rounds, id);
    if (!round) throw new Error('Bonus round is not pending.');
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

async function advanceActiveBonusRound(combat: CombatDnd35e, id: string, skip = false, skipRemaining = false): Promise<void> {
  await updateBonusRounds(combat, rounds => {
    const round = rounds.find(candidate => candidate.id === id);
    if (round) requireNoPendingBonusOperations(combat, round);
    return advanceBonusRound(rounds, id, skip, skipRemaining);
  });
}

async function skipActiveBonusTurn(combat: CombatDnd35e, id: string, revision: number): Promise<void> {
  await updateBonusRounds(combat, rounds => {
    const round = rounds.find(candidate => candidate.id === id && candidate.status === 'active');
    if (!round || round.revision !== revision || round.currentIndex === null) {
      throw new Error('The bonus turn has changed.');
    }
    requireNoPendingBonusOperations(combat, round);
    return advanceBonusRound(rounds, id, true);
  });
}

async function advanceOwnedBonusTurn(combat: CombatDnd35e, id: string, revision: number, userId: string): Promise<void> {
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

async function endActiveBonusRound(combat: CombatDnd35e, id: string): Promise<void> {
  await updateBonusRounds(combat, rounds => {
    const round = rounds.find(candidate => candidate.id === id);
    if (round) requireNoPendingBonusOperations(combat, round);
    return endBonusRound(rounds, id);
  });
}

async function rewindActiveBonusRound(combat: CombatDnd35e, id: string, previousRound = false): Promise<void> {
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
  canEndOwnedBonusTurn,
  createPendingBonusRound,
  discardPendingBonusRound,
  endActiveBonusRound,
  getActiveBonusBudgetId,
  getActiveBonusRound,
  getBonusRounds,
  rewindActiveBonusRound,
  runBonusRoundTask,
  skipActiveBonusTurn,
};
