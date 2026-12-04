import type { CombatSrd35e } from './CombatSrd35e.mjs';

interface CombatTurnSnapshot {
  round: number | null;
  turn: number | null;
  activeCombatantId: string | null;
}

function getCombatTurnSnapshot(combat: CombatSrd35e): CombatTurnSnapshot {
  const turn = combat.turn;
  return {
    round: combat.round ?? null,
    turn: turn ?? null,
    activeCombatantId: turn === null || turn === undefined ? null : combat.turns[turn]?.id ?? null,
  };
}

function isSameCombatTurn(combat: CombatSrd35e, snapshot: CombatTurnSnapshot | undefined): boolean {
  if (!snapshot || snapshot.round === null || snapshot.turn === null || snapshot.activeCombatantId === null) return false;
  const current = getCombatTurnSnapshot(combat);
  return current.round === snapshot.round
    && current.turn === snapshot.turn
    && current.activeCombatantId === snapshot.activeCombatantId;
}

export { getCombatTurnSnapshot, isSameCombatTurn };
export type { CombatTurnSnapshot };
