import type { BonusRound } from './bonusRounds.mjs';
import type { BonusRoundBudget } from './combatant/bonusRoundBudget.mjs';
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
    resumesParent: !!bonus.parentId,
    revision: bonus.revision,
    round: round + 1,
    total: bonus.roundIds.length,
    awaitingEnd: bonus.currentIndex === null,
    participants,
  };
}

function prepareBonusRoundTurns(
  bonus: BonusRound,
  view: CombatTrackerBonusRound,
  turns: readonly CombatTrackerTurn[],
  getBudget: (combatantId: string, budgetId: string) => { budget: BonusRoundBudget; sharedAoO: number } | null
): CombatTrackerTurn[] {
  if (bonus.currentRound === null || !bonus.roundIds[bonus.currentRound]) throw new Error('Active bonus round has no budget.');
  const budgetId = bonus.roundIds[bonus.currentRound];
  return view.participants.map(participant => {
    const turn = turns.find(candidate => candidate.id === participant.id);
    const budget = getBudget(participant.id, budgetId);
    const css = (turn?.css ?? '').split(/\s+/).filter(name => name && name !== 'active');
    if (participant.active) css.push('active');
    return {
      id: participant.id,
      name: turn?.name ?? participant.name ?? game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.UnavailableCombatant'),
      img: turn?.img ?? '',
      css: css.join(' '),
      hidden: turn?.hidden ?? false,
      isDefeated: turn?.isDefeated ?? false,
      isOwner: turn?.isOwner ?? false,
      canPing: turn?.canPing ?? false,
      initiative: turn?.initiative ?? null,
      resource: turn?.resource ?? null,
      effects: turn?.effects ?? { icons: [], tooltip: '' },
      actionEconomy: budget ? {
        ...budget.budget.economy,
        actions: {
          ...budget.budget.economy.actions,
          aoo: budget.budget.aooAvailable && budget.sharedAoO > 0 ? 1 : 0,
        },
      } : null,
      bonus: { id: bonus.id, revision: bonus.revision, budgetId, grants: participant.grants },
    };
  });
}

export { prepareBonusRoundTracker, prepareBonusRoundTurns };
