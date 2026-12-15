import { getMeleeReachResult, type MeleeReach } from './meleeThreat.mjs';
import { type SquareFootprint, validateSquareFootprint } from './squareFootprint.mjs';
import { areOpposed } from './threatHighlights.mjs';

interface FlankingToken {
  tokenUuid: string;
  disposition: number | null;
  footprint: SquareFootprint;
}

interface Flanker extends FlankingToken {
  reaches: readonly MeleeReach[];
}

function crossesOppositeBorders(
  origin: number,
  delta: number,
  otherOrigin: number,
  otherDelta: number,
  firstBorder: number,
  secondBorder: number,
  otherMin: number,
  otherMax: number
): boolean {
  if (delta === 0) return false;
  const denominator = Math.abs(delta);
  return [firstBorder, secondBorder].every(border => {
    const numerator = (border - origin) * Math.sign(delta);
    const otherPosition = otherOrigin * denominator + otherDelta * numerator;
    return numerator >= 0 && numerator <= denominator
      && otherPosition >= otherMin * denominator && otherPosition <= otherMax * denominator;
  });
}

function squaresFlankTarget(
  firstI: number,
  firstJ: number,
  secondI: number,
  secondJ: number,
  target: SquareFootprint
): boolean {
  // Double coordinates so square centers and border intersections use integer arithmetic.
  const i = firstI * 2 + 1;
  const j = firstJ * 2 + 1;
  const di = (secondI - firstI) * 2;
  const dj = (secondJ - firstJ) * 2;
  return crossesOppositeBorders(i, di, j, dj, target[0] * 2, target[2] * 2, target[1] * 2, target[3] * 2)
    || crossesOppositeBorders(j, dj, i, di, target[1] * 2, target[3] * 2, target[0] * 2, target[2] * 2);
}

function threateningSquares(flanker: Flanker, target: SquareFootprint): GridOffset[] {
  const result: GridOffset[] = [];
  const reaches = flanker.reaches.filter(reach =>
    getMeleeReachResult(flanker.footprint, target, reach) === 'inReach'
    && (reach.hasReach ? reach.reachLength : reach.baseReach) > 0);
  for (let i = flanker.footprint[0]; i < flanker.footprint[2]; i++) {
    for (let j = flanker.footprint[1]; j < flanker.footprint[3]; j++) {
      const square: SquareFootprint = [i, j, i + 1, j + 1];
      if (reaches.some(reach => getMeleeReachResult(square, target, reach) === 'inReach')) {
        result.push({ i, j });
      }
    }
  }
  return result;
}

function isFlanking(attacker: Flanker, target: FlankingToken, allies: readonly Flanker[]): boolean {
  validateSquareFootprint(attacker.footprint);
  validateSquareFootprint(target.footprint);
  if (attacker.tokenUuid === target.tokenUuid || !areOpposed(attacker.disposition, target.disposition)) return false;

  const attackerSquares = threateningSquares(attacker, target.footprint);
  if (!attackerSquares.length) return false;
  return allies.some(ally => {
    validateSquareFootprint(ally.footprint);
    if (ally.tokenUuid === attacker.tokenUuid || ally.tokenUuid === target.tokenUuid
      || !areOpposed(ally.disposition, target.disposition)) return false;
    const allySquares = threateningSquares(ally, target.footprint);
    return attackerSquares.some(first => allySquares.some(second =>
      squaresFlankTarget(first.i, first.j, second.i, second.j, target.footprint)));
  });
}

export { isFlanking };
export type { Flanker, FlankingToken };
