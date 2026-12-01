import type { BonusRound } from './bonusRounds.mjs';
import type { CombatTrackerBonusRound, CombatTrackerTurn } from './combatTrackerTypes.mjs';

function prepareBonusRoundTracker(
  bonus: BonusRound,
  turns: readonly Pick<CombatTrackerTurn, 'id' | 'name' | 'hidden'>[],
  isGM: boolean
): CombatTrackerBonusRound {
  if (bonus.currentRound === null) throw new Error('Active bonus round has no current round.');
  const round = bonus.currentRound;
  const participants = bonus.participants.flatMap((participant, index) => {
    const turn = turns.find(candidate => candidate.id === participant.combatantId);
    if ((!turn || turn.hidden) && !isGM) return [];
    const status = participant.statuses[round];
    if (!status) throw new Error('Bonus participant has no status for the current round.');
    return [{
      id: participant.combatantId,
      name: turn?.name ?? null,
      grants: participant.grants,
      status,
      active: index === bonus.currentIndex,
    }];
  });
  return {
    id: bonus.id,
    revision: bonus.revision,
    round: round + 1,
    total: bonus.roundIds.length,
    awaitingEnd: bonus.currentIndex === null,
    participants,
  };
}

export { prepareBonusRoundTracker };
