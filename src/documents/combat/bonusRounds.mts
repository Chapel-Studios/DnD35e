import { AOO_ACTION, FULL_ROUND_ACTION, MOVE_ACTION, STANDARD_ACTION } from '@constants/actionEconomy.mjs';

const BONUS_ROUND_GRANTS = [FULL_ROUND_ACTION, STANDARD_ACTION, MOVE_ACTION, AOO_ACTION] as const;

type BonusRoundGrant = (typeof BONUS_ROUND_GRANTS)[number];
type BonusRoundStatus = 'pending' | 'active' | 'suspended' | 'completed';
type BonusParticipantStatus = 'pending' | 'completed' | 'skipped';

interface BonusRoundParticipant {
  combatantId: string;
  grants: BonusRoundGrant[];
  statuses: BonusParticipantStatus[];
}

interface BonusRound {
  id: string;
  aoo?: { provocationId: string; optedIn: string[] };
  parentId?: string;
  status: BonusRoundStatus;
  participants: BonusRoundParticipant[];
  roundIds: string[];
  currentRound: number | null;
  currentIndex: number | null;
  revision: number;
}

interface BonusRoundParticipantInput {
  combatantId: string;
  grants: BonusRoundGrant[];
}

function createBonusRound(
  rounds: readonly BonusRound[],
  id: string,
  participants: readonly BonusRoundParticipantInput[],
  roundIds: readonly string[] = [id]
): BonusRound[] {
  if (!id || rounds.some(round => round.id === id)) throw new Error('Invalid or duplicate bonus-round ID.');
  const existingIds = new Set(rounds.flatMap(round => round.roundIds));
  if (!roundIds.length || roundIds.some(roundId => !/^[a-zA-Z0-9]+$/.test(roundId) || existingIds.has(roundId))
    || new Set(roundIds).size !== roundIds.length) {
    throw new Error('Invalid or duplicate bonus-turn budget ID.');
  }
  if (!participants.length) throw new Error('A bonus round requires at least one participant.');
  const ids = new Set<string>();
  const entries = participants.map(({ combatantId, grants }): BonusRoundParticipant => {
    if (!combatantId || ids.has(combatantId)) throw new Error('Invalid or duplicate bonus-round participant.');
    ids.add(combatantId);
    if (!grants.length || grants.some(grant => !BONUS_ROUND_GRANTS.includes(grant)) || new Set(grants).size !== grants.length) {
      throw new Error('Invalid or duplicate bonus-round grant.');
    }
    if (grants.includes(FULL_ROUND_ACTION) && (grants.includes(STANDARD_ACTION) || grants.includes(MOVE_ACTION))) {
      throw new Error('A full-round grant already includes a standard and move action.');
    }
    return { combatantId, grants: [...grants], statuses: roundIds.map(() => 'pending') };
  });
  return [...rounds, { id, status: 'pending', participants: entries, roundIds: [...roundIds], currentRound: null, currentIndex: null, revision: 0 }];
}

function startBonusRound(rounds: readonly BonusRound[], id: string): BonusRound[] {
  const selected = rounds.find(round => round.id === id);
  if (!selected || selected.status !== 'pending') throw new Error('Bonus round is not pending.');
  const active = rounds.filter(round => round.status === 'active');
  if (active.length > 1) throw new Error('Multiple bonus rounds are active.');
  const parent = active[0];
  if (parent && !selected.aoo) throw new Error('A bonus round is already active.');
  return rounds.map(round => {
    if (round.id === id) {
      return { ...round, status: 'active', currentRound: 0, currentIndex: 0, ...(parent ? { parentId: parent.id } : {}) };
    }
    if (round.id === parent?.id) return { ...round, status: 'suspended', revision: round.revision + 1 };
    return round;
  });
}

function advanceBonusRound(rounds: readonly BonusRound[], id: string, skip: boolean, skipRemaining = false): BonusRound[] {
  const selected = rounds.find(round => round.id === id);
  if (!selected || selected.status !== 'active' || selected.currentRound === null
    || selected.currentIndex === null || !selected.participants[selected.currentIndex]) {
    throw new Error('Bonus round has no active participant.');
  }
  const index = selected.currentIndex;
  const roundIndex = selected.currentRound;
  const participants = selected.participants.map((participant, i): BonusRoundParticipant => (
    i === index || (skipRemaining && i > index) ? {
      ...participant,
      statuses: participant.statuses.map((status, r) => {
        if (r !== roundIndex) return status;
        if (i === index) return skip && status !== 'completed' ? 'skipped' : 'completed';
        return status === 'pending' ? 'skipped' : status;
      }),
    } : participant
  ));
  const next = skipRemaining ? participants.length : index + 1;
  const nextRound = next === participants.length && roundIndex + 1 < selected.roundIds.length;
  return rounds.map(round => round.id === id
    ? { ...round, participants, currentRound: nextRound ? roundIndex + 1 : roundIndex, currentIndex: nextRound ? 0 : (next < participants.length ? next : null), revision: round.revision + 1 }
    : round);
}

function rewindBonusRound(rounds: readonly BonusRound[], id: string, previousRound = false): BonusRound[] {
  const selected = rounds.find(round => round.id === id);
  if (!selected || selected.status !== 'active' || selected.currentRound === null) {
    throw new Error('Bonus round is not active.');
  }
  let currentRound = selected.currentRound;
  let currentIndex = selected.currentIndex;
  if (previousRound) {
    if (currentRound === 0) throw new Error('Bonus round is already at its first round.');
    currentRound--;
    currentIndex = selected.participants.length - 1;
  } else if (currentIndex === null) currentIndex = selected.participants.length - 1;
  else if (currentIndex > 0) currentIndex--;
  else if (currentRound > 0) {
    currentRound--;
    currentIndex = selected.participants.length - 1;
  } else throw new Error('Bonus round is already at its first turn.');
  return rounds.map(round => round.id === id ? { ...round, currentRound, currentIndex, revision: round.revision + 1 } : round);
}

function endBonusRound(rounds: readonly BonusRound[], id: string): BonusRound[] {
  const selected = rounds.find(round => round.id === id);
  if (!selected || selected.status !== 'active') throw new Error('Bonus round is not active.');
  const parent = selected.parentId ? rounds.find(round => round.id === selected.parentId) : undefined;
  if (selected.parentId && parent?.status !== 'suspended') throw new Error('Reaction has no suspended parent.');
  const participants = selected.participants.map((participant): BonusRoundParticipant => (
    { ...participant, statuses: participant.statuses.map(status => status === 'pending' ? 'skipped' : status) }
  ));
  return rounds.map(round => {
    if (round.id === id) return { ...round, status: 'completed', currentIndex: null, participants, revision: round.revision + 1 };
    if (round.id === parent?.id) return { ...round, status: 'active', revision: round.revision + 1 };
    return round;
  });
}

export {
  advanceBonusRound,
  BONUS_ROUND_GRANTS,
  createBonusRound,
  endBonusRound,
  rewindBonusRound,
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
