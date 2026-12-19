import { getMeleeReachResult, type MeleeReach } from './meleeThreat.mjs';
import type { SquareFootprint } from './squareFootprint.mjs';
import { footprintsOverlap, validateSquareFootprint } from './squareFootprint.mjs';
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
  // Reach/dead-zone eligibility is a whole-footprint property (closest-point distance), not a
  // per-square one. Once any reach profile threatens the target as a whole, every square the
  // flanker occupies counts for flanking geometry — the SRD's "any square it occupies counts"
  // exception for creatures larger than one square. Re-testing reach on each individual square
  // would wrongly drop a large creature's farther squares even though it threatens the target.
  const threatens = flanker.reaches.some(reach =>
    getMeleeReachResult(flanker.footprint, target, reach) === 'inReach'
    && (reach.hasReach ? reach.reachLength : reach.baseReach) > 0);
  if (!threatens) return [];
  const result: GridOffset[] = [];
  for (let i = flanker.footprint[0]; i < flanker.footprint[2]; i++) {
    for (let j = flanker.footprint[1]; j < flanker.footprint[3]; j++) {
      result.push({ i, j });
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

/**
 * All grid squares where occupying a footprint matching `flanker`'s size would complete a
 * flank against `target`, given allies already in position and threatening it (Story R). This
 * never speculates about where an ally could move — `allies` must already be in position.
 * Reuses `isFlanking()` per candidate footprint rather than deriving new geometry: a bounded
 * brute-force search over the squares within melee range of `target`, the only region flanking
 * can matter in. `occupied` (excluding the flanker's own current footprint) rejects a whole
 * candidate if any part of it overlaps another occupied square — a multi-square candidate that's
 * only partially blocked is still not a real destination.
 */
function getFlankingPositions(
  flanker: Flanker,
  target: FlankingToken,
  allies: readonly Flanker[],
  occupied: readonly SquareFootprint[] = []
): GridOffset[] {
  validateSquareFootprint(flanker.footprint);
  validateSquareFootprint(target.footprint);
  const width = flanker.footprint[2] - flanker.footprint[0];
  const height = flanker.footprint[3] - flanker.footprint[1];
  const maxReach = Math.max(0, ...flanker.reaches.map(reach => reach.hasReach ? reach.reachLength : reach.baseReach));
  const radius = Math.ceil(maxReach) + Math.max(width, height);
  const squares = new Map<string, GridOffset>();
  for (let i = target.footprint[0] - radius; i < target.footprint[2] + radius; i++) {
    for (let j = target.footprint[1] - radius; j < target.footprint[3] + radius; j++) {
      const candidate: SquareFootprint = [i, j, i + width, j + height];
      if (occupied.some(footprint => footprintsOverlap(candidate, footprint))) continue;
      if (!isFlanking({ ...flanker, footprint: candidate }, target, allies)) continue;
      for (let ci = i; ci < i + width; ci++) {
        for (let cj = j; cj < j + height; cj++) {
          squares.set(`${ci},${cj}`, { i: ci, j: cj });
        }
      }
    }
  }
  return [...squares.values()];
}

export { getFlankingPositions, isFlanking };
export type { Flanker, FlankingToken };
