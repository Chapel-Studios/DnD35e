import { type Size,SIZE_REACH } from '@constants/sizes.mjs';
import { MELEE_WEAPON_PROPERTY } from '@items/physical/weapon/actions/MeleeAttack/constants.mjs';
import type { MeleeAttackData } from '@items/physical/weapon/actions/MeleeAttack/MeleeAttackSourceData.mjs';

import { getClosestSquareOffsets, type SquareFootprint, validateSquareFootprint } from './squareFootprint.mjs';

interface MeleeReach {
  baseReach: number;
  reachLength: number;
  hasReach: boolean;
  threatensAdjacent: boolean;
}

type MeleeReachResult = 'inReach' | 'reachDeadZone' | 'outOfReach';

function getMeleeReach(size: Size, action: Pick<MeleeAttackData, 'reachLength' | 'properties'>): MeleeReach {
  return {
    baseReach: SIZE_REACH[size],
    reachLength: action.reachLength,
    hasReach: action.properties.has(MELEE_WEAPON_PROPERTY.REACH),
    threatensAdjacent: action.properties.has(MELEE_WEAPON_PROPERTY.THREATENS_ADJACENT),
  };
}

function validateReach(reach: MeleeReach): void {
  if (!Number.isFinite(reach.baseReach) || reach.baseReach < 0
    || !Number.isFinite(reach.reachLength) || reach.reachLength < 0) {
    throw new RangeError('Melee reach must be a finite non-negative number of squares.');
  }
}

function squareReachResult(footprint: SquareFootprint, i: number, j: number, reach: MeleeReach): MeleeReachResult {
  const [source, target] = getClosestSquareOffsets(footprint, [i, j, i + 1, j + 1]);
  const di = Math.abs(source.i - target.i);
  const dj = Math.abs(source.j - target.j);
  const diagonal = Math.min(di, dj);
  const distance = Math.max(di, dj) + Math.floor(diagonal / 2);
  const effectiveReach = reach.hasReach ? reach.reachLength : reach.baseReach;

  // Small and Medium reach weapons also threaten the second diagonal square.
  const reachWeaponDiagonal = reach.hasReach && reach.baseReach === 1
    && reach.reachLength >= 2 && di === 2 && dj === 2;
  if (distance > effectiveReach && !reachWeaponDiagonal) return 'outOfReach';
  if (reach.hasReach && !reach.threatensAdjacent && distance <= reach.baseReach) return 'reachDeadZone';
  return 'inReach';
}

function getMeleeReachResult(
  attacker: SquareFootprint,
  target: SquareFootprint,
  reach: MeleeReach
): MeleeReachResult {
  validateSquareFootprint(attacker);
  validateSquareFootprint(target);
  validateReach(reach);
  let hasDeadZone = false;
  for (let i = target[0]; i < target[2]; i++) {
    for (let j = target[1]; j < target[3]; j++) {
      const result = squareReachResult(attacker, i, j, reach);
      if (result === 'inReach') return result;
      if (result === 'reachDeadZone') hasDeadZone = true;
    }
  }
  return hasDeadZone ? 'reachDeadZone' : 'outOfReach';
}

function getThreatenedSquares(
  footprint: SquareFootprint,
  reaches: readonly MeleeReach[]
): GridOffset[] {
  validateSquareFootprint(footprint);
  for (const reach of reaches) validateReach(reach);
  if (!reaches.length) return [];

  const radius = Math.ceil(Math.max(...reaches.map(reach => reach.hasReach ? reach.reachLength : reach.baseReach)));
  const squares: GridOffset[] = [];
  for (let i = footprint[0] - radius; i < footprint[2] + radius; i++) {
    for (let j = footprint[1] - radius; j < footprint[3] + radius; j++) {
      if (reaches.some(reach => squareReachResult(footprint, i, j, reach) === 'inReach')) {
        squares.push({ i, j });
      }
    }
  }
  return squares;
}

export { getMeleeReach, getMeleeReachResult, getThreatenedSquares };
export type { MeleeReach, MeleeReachResult, SquareFootprint };
