import { AOO_ACTION, FULL_ROUND_ACTION, MOVE_ACTION, STANDARD_ACTION } from '@constants/actionEconomy.mjs';

const BONUS_ROUND_GRANTS = [FULL_ROUND_ACTION, STANDARD_ACTION, MOVE_ACTION, AOO_ACTION] as const;

type BonusRoundGrant = (typeof BONUS_ROUND_GRANTS)[number];
type BonusRoundStatus = 'pending' | 'active' | 'completed';
type BonusParticipantStatus = 'pending' | 'completed' | 'skipped';

interface BonusRoundParticipant {
  combatantId: string;
  grants: BonusRoundGrant[];
  status: BonusParticipantStatus;
}

interface BonusRound {
  id: string;
  status: BonusRoundStatus;
  participants: BonusRoundParticipant[];
  currentIndex: number | null;
}

interface BonusRoundParticipantInput {
  combatantId: string;
  grants: BonusRoundGrant[];
}

function createBonusRound(
  rounds: readonly BonusRound[],
  id: string,
  participants: readonly BonusRoundParticipantInput[]
): BonusRound[] {
  if (!id || rounds.some(round => round.id === id)) throw new Error('Invalid or duplicate bonus-round ID.');
  if (!participants.length) throw new Error('A bonus round requires at least one participant.');
  const ids = new Set<string>();
  const entries = participants.map(({ combatantId, grants }): BonusRoundParticipant => {
    if (!combatantId || ids.has(combatantId)) throw new Error('Invalid or duplicate bonus-round participant.');
    ids.add(combatantId);
    if (!grants.length || grants.some(grant => !BONUS_ROUND_GRANTS.includes(grant)) || new Set(grants).size !== grants.length) {
      throw new Error('Invalid or duplicate bonus-round grant.');
    }
    return { combatantId, grants: [...grants], status: 'pending' };
  });
  return [...rounds, { id, status: 'pending', participants: entries, currentIndex: null }];
}

function startBonusRound(rounds: readonly BonusRound[], id: string): BonusRound[] {
  if (rounds.some(round => round.status === 'active')) throw new Error('A bonus round is already active.');
  const selected = rounds.find(round => round.id === id);
  if (!selected || selected.status !== 'pending') throw new Error('Bonus round is not pending.');
  return rounds.map(round => round.id === id ? { ...round, status: 'active', currentIndex: 0 } : round);
}

function advanceBonusRound(rounds: readonly BonusRound[], id: string, skip: boolean): BonusRound[] {
  const selected = rounds.find(round => round.id === id);
  if (!selected || selected.status !== 'active' || selected.currentIndex === null || !selected.participants[selected.currentIndex]) {
    throw new Error('Bonus round has no active participant.');
  }
  const index = selected.currentIndex;
  const participants = selected.participants.map((participant, i): BonusRoundParticipant => (
    i === index ? { ...participant, status: skip ? 'skipped' : 'completed' } : participant
  ));
  const next = index + 1;
  return rounds.map(round => round.id === id
    ? { ...round, participants, status: next < participants.length ? 'active' : 'completed', currentIndex: next < participants.length ? next : null }
    : round);
}

function endBonusRound(rounds: readonly BonusRound[], id: string): BonusRound[] {
  const selected = rounds.find(round => round.id === id);
  if (!selected || selected.status !== 'active') throw new Error('Bonus round is not active.');
  const participants = selected.participants.map((participant): BonusRoundParticipant => (
    participant.status === 'pending' ? { ...participant, status: 'skipped' } : participant
  ));
  return rounds.map(round => round.id === id ? { ...round, status: 'completed', currentIndex: null, participants } : round);
}

export {
  advanceBonusRound,
  BONUS_ROUND_GRANTS,
  createBonusRound,
  endBonusRound,
  startBonusRound,
};

export type {
  BonusParticipantStatus,
  BonusRound,
  BonusRoundGrant,
  BonusRoundParticipant,
  BonusRoundParticipantInput,
  BonusRoundStatus,
};
