import { SYSTEM_ID } from '@settings/shared.mjs';

import type { BonusRound, BonusRoundParticipantInput } from './bonusRounds.mjs';
import { advanceBonusRound, createBonusRound, endBonusRound, startBonusRound } from './bonusRounds.mjs';
import type { CombatDnd35e } from './CombatDnd35e.mjs';

const BONUS_ROUNDS_FLAG = 'bonusRounds';
const pendingUpdates = new WeakMap<CombatDnd35e, Promise<void>>();

function getBonusRounds(combat: CombatDnd35e): readonly BonusRound[] {
  const stored = combat.getFlag(SYSTEM_ID, BONUS_ROUNDS_FLAG);
  if (stored === undefined) return [];
  if (!Array.isArray(stored)) throw new Error('Invalid bonus-round state.');
  return stored as BonusRound[];
}

function requireBonusRoundAuthority(): void {
  if (!game.user?.isGM || game.users?.activeGM?.id !== game.user.id) {
    throw new Error('Only the active GM can manage bonus rounds.');
  }
}

async function updateBonusRounds(
  combat: CombatDnd35e,
  update: (rounds: readonly BonusRound[]) => BonusRound[]
): Promise<void> {
  requireBonusRoundAuthority();
  const previous = pendingUpdates.get(combat) ?? Promise.resolve();
  const operation = previous.then(async () => {
    requireBonusRoundAuthority();
    await combat.setFlag(SYSTEM_ID, BONUS_ROUNDS_FLAG, update(getBonusRounds(combat)));
  });
  const completion = operation.then(() => {}, () => {});
  pendingUpdates.set(combat, completion);
  try {
    await operation;
  } finally {
    if (pendingUpdates.get(combat) === completion) pendingUpdates.delete(combat);
  }
}

async function createPendingBonusRound(
  combat: CombatDnd35e,
  participants: readonly BonusRoundParticipantInput[]
): Promise<string> {
  const id = foundry.utils.randomID();
  await updateBonusRounds(combat, rounds => {
    if (participants.some(participant => !combat.combatants.has(participant.combatantId))) {
      throw new Error('Bonus-round participant is no longer in combat.');
    }
    return createBonusRound(rounds, id, participants);
  });
  return id;
}

async function activateBonusRound(combat: CombatDnd35e, id: string): Promise<void> {
  await updateBonusRounds(combat, rounds => {
    const round = rounds.find(candidate => candidate.id === id);
    if (!combat.started) throw new Error('Combat must be started before a bonus round.');
    if (round?.participants.some(participant => !combat.combatants.has(participant.combatantId))) {
      throw new Error('Bonus-round participant is no longer in combat.');
    }
    return startBonusRound(rounds, id);
  });
}

async function advanceActiveBonusRound(combat: CombatDnd35e, id: string, skip = false): Promise<void> {
  await updateBonusRounds(combat, rounds => advanceBonusRound(rounds, id, skip));
}

async function endActiveBonusRound(combat: CombatDnd35e, id: string): Promise<void> {
  await updateBonusRounds(combat, rounds => endBonusRound(rounds, id));
}

export {
  activateBonusRound,
  advanceActiveBonusRound,
  createPendingBonusRound,
  endActiveBonusRound,
  getBonusRounds,
};
