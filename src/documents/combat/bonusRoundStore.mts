import { SYSTEM_ID } from '@settings/shared.mjs';

import type { BonusRound, BonusRoundParticipantInput } from './bonusRounds.mjs';
import { advanceBonusRound, createBonusRound, endBonusRound, startBonusRound } from './bonusRounds.mjs';
import { initializeBonusRoundBudget } from './combatant/bonusRoundBudget.mjs';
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
  update: (rounds: readonly BonusRound[]) => BonusRound[] | Promise<BonusRound[]>
): Promise<void> {
  requireBonusRoundAuthority();
  const previous = pendingUpdates.get(combat) ?? Promise.resolve();
  const operation = previous.then(async () => {
    requireBonusRoundAuthority();
    const updated = await update(getBonusRounds(combat));
    requireBonusRoundAuthority();
    await combat.setFlag(SYSTEM_ID, BONUS_ROUNDS_FLAG, updated);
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
      requireBonusRoundAuthority();
      await initializeBonusRoundBudget(combatant, id, participant.grants, baseAttackBonus, round);
    }
    return updated;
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
