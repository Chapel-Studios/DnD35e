/**
 * isWithinReach — target validation for attack actions (see phase-10-basic-combat.md §10.5).
 *
 * @module
 */
import { useSettingsStore } from '@settings/index.mjs';

import type { TokenSrd35e } from '../TokenSrd35e.mjs';
import { getMeleeReachResult, type MeleeReach, type MeleeReachResult } from './meleeThreat.mjs';

/**
 * `canvas.grid.measurePath().distance` is expressed in the scene's configured grid distance
 * units (ft or m), not squares, so `reachSquares` is converted the same way
 * `TokenRulerSrd35e#getLocalizedBudget()` converts a stored square count before comparison.
 */
function isWithinReach(attacker: TokenSrd35e, target: TokenSrd35e, reachSquares: number): boolean {
  const { measurement: { convertToLocalizedDistance } } = useSettingsStore();
  const distance = canvas.grid.measurePath([attacker.center, target.center])
    .distance;
  return distance <= convertToLocalizedDistance(reachSquares);
}

function getMeleeTokenReachResult(
  attacker: TokenSrd35e,
  target: TokenSrd35e,
  reach: MeleeReach
): MeleeReachResult {
  if (canvas.grid.isSquare) {
    return getMeleeReachResult(
      canvas.grid.getOffsetRange(attacker.bounds),
      canvas.grid.getOffsetRange(target.bounds),
      reach
    );
  }

  const effectiveReach = reach.hasReach ? reach.reachLength : reach.baseReach;
  if (!isWithinReach(attacker, target, effectiveReach)) return 'outOfReach';
  if (reach.hasReach && !reach.threatensAdjacent && isWithinReach(attacker, target, reach.baseReach)) return 'reachDeadZone';
  return 'inReach';
}

function areTokensEngagedInMelee(
  firstToken: TokenSrd35e,
  firstReaches: readonly MeleeReach[],
  secondToken: TokenSrd35e,
  secondReaches: readonly MeleeReach[]
): boolean {
  return firstReaches.some(reach => getMeleeTokenReachResult(firstToken, secondToken, reach) === 'inReach')
    || secondReaches.some(reach => getMeleeTokenReachResult(secondToken, firstToken, reach) === 'inReach');
}

export { areTokensEngagedInMelee, getMeleeTokenReachResult, isWithinReach };
