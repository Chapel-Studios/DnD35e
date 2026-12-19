import { type Flanker, type FlankingToken, getFlankingPositions,isFlanking } from '@documents/token/logic/flanking.mjs';
import type { MeleeReach } from '@documents/token/logic/meleeThreat.mjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const medium: MeleeReach = { baseReach: 1, reachLength: 2, hasReach: false, threatensAdjacent: false };
const reachWeapon: MeleeReach = { ...medium, hasReach: true };
const square = (i: number, j: number) => [i, j, i + 1, j + 1] as const;
const target: FlankingToken = { tokenUuid: 'target', disposition: -1, footprint: square(0, 0) };
const flanker = (tokenUuid: string, footprint: Flanker['footprint'], reaches: readonly MeleeReach[] = [medium]): Flanker => ({
  tokenUuid, disposition: 1, footprint, reaches,
});

beforeEach(() => {
  vi.stubGlobal('CONST', { ...CONST, TOKEN_DISPOSITIONS: { FRIENDLY: 1, HOSTILE: -1, NEUTRAL: 0 } });
});
afterEach(() => vi.unstubAllGlobals());

describe('flanking eligibility', () => {
  it('accepts opposite borders and corners, but not adjacent sides', () => {
    const attacker = flanker('attacker', square(0, -1));
    expect(isFlanking(attacker, target, [flanker('ally', square(0, 1))])).toBe(true);
    expect(isFlanking(flanker('attacker', square(-1, -1)), target, [flanker('ally', square(1, 1))])).toBe(true);
    expect(isFlanking(attacker, target, [flanker('ally', square(1, 0))])).toBe(false);
  });

  it('requires a distinct ally who is opposed to the target, not a neutral or another enemy', () => {
    const attacker = flanker('attacker', square(0, -1));
    const opposite = flanker('ally', square(0, 1));
    expect(isFlanking(attacker, target, [])).toBe(false);
    expect(isFlanking(attacker, target, [{ ...opposite, tokenUuid: attacker.tokenUuid }])).toBe(false);
    expect(isFlanking(attacker, target, [{ ...opposite, tokenUuid: target.tokenUuid }])).toBe(false);
    expect(isFlanking(attacker, target, [{ ...opposite, disposition: 0 }])).toBe(false);
    expect(isFlanking(attacker, target, [{ ...opposite, disposition: -1 }])).toBe(false);
    expect(isFlanking({ ...attacker, disposition: 0 }, target, [opposite])).toBe(false);
    expect(isFlanking({ ...attacker, tokenUuid: target.tokenUuid }, target, [opposite])).toBe(false);
  });

  it('requires both flankers to threaten the target, including reach-weapon dead zones', () => {
    const attacker = flanker('attacker', square(0, -1));
    expect(isFlanking(attacker, target, [flanker('ally', square(0, 2))])).toBe(false);
    expect(isFlanking(attacker, target, [flanker('ally', square(0, 1), [])])).toBe(false);
    expect(isFlanking(attacker, target, [flanker('ally', square(0, 1), [reachWeapon])])).toBe(false);
    expect(isFlanking(attacker, target, [flanker('ally', square(0, 2), [reachWeapon])])).toBe(true);
    expect(isFlanking({ ...attacker, reaches: [reachWeapon] }, target, [flanker('ally', square(0, 1))])).toBe(false);
    expect(isFlanking({ ...attacker, reaches: [{ ...medium, baseReach: 0 }] }, target, [flanker('ally', square(0, 1))])).toBe(false);
  });

  it('uses occupied squares of a large flanker rather than only its center', () => {
    const attacker = flanker('attacker', [-4, -3, 0, 1], [{ ...medium, baseReach: 2 }]);
    expect(isFlanking(attacker, target, [flanker('ally', square(1, 0))])).toBe(true);
  });

  it('counts every occupied square once the whole footprint threatens, not just squares that individually re-pass reach', () => {
    // A large flanker's footprint as a whole is within reach of the target, but its farthest
    // occupied square alone would fail a per-square reach re-check — the SRD's "any square it
    // occupies counts for flanking" exception must still apply once the footprint threatens.
    const attacker = flanker('attacker', [-3, -2, -1, 0], [{ ...medium, baseReach: 2 }]);
    expect(isFlanking(attacker, target, [flanker('ally', [1, 1, 2, 2])])).toBe(true);
  });

  it('does not use a far occupied square to bypass a large reach weapon dead zone', () => {
    const attacker = flanker('attacker', [0, 0, 2, 2], [{ ...reachWeapon, baseReach: 2, reachLength: 4 }]);
    const diagonalTarget = { ...target, footprint: square(2, 2) };
    expect(isFlanking(attacker, diagonalTarget, [flanker('ally', square(3, 3))])).toBe(false);
  });

  it('checks opposite borders of a large target and excludes lines crossing adjacent borders', () => {
    const largeTarget = { ...target, footprint: [0, 0, 2, 2] as const };
    const attacker = flanker('attacker', square(0, -1));
    expect(isFlanking(attacker, largeTarget, [flanker('ally', square(1, 2))])).toBe(true);
    expect(isFlanking(attacker, largeTarget, [flanker('ally', square(2, 0))])).toBe(false);
  });

  it('rejects invalid footprints and invalid reach rather than treating them as no flank', () => {
    const attacker = flanker('attacker', square(0, -1));
    expect(() => isFlanking(attacker, { ...target, footprint: [0, 0, 0, 1] }, [])).toThrow(RangeError);
    expect(() => isFlanking({ ...attacker, reaches: [{ ...medium, baseReach: -1 }] }, target, [])).toThrow(RangeError);
  });
});

describe('candidate flanking positions', () => {
  it('finds a known-good position and excludes a known-bad one relative to a positioned ally', () => {
    const ally = flanker('ally', square(0, 1));
    const positions = getFlankingPositions(flanker('candidate', square(0, 0)), target, [ally]);
    expect(positions.some(({ i, j }) => i === 0 && j === -1)).toBe(true);
    expect(positions.some(({ i, j }) => i === 1 && j === 0)).toBe(false);
  });

  it('returns no positions without an ally already in place', () => {
    expect(getFlankingPositions(flanker('candidate', square(0, 0)), target, [])).toEqual([]);
  });

  it('rejects a candidate position that would overlap an already-occupied square', () => {
    const ally = flanker('ally', square(0, 1));
    const positions = getFlankingPositions(flanker('candidate', square(0, 0)), target, [ally], [square(0, -1)]);
    expect(positions.some(({ i, j }) => i === 0 && j === -1)).toBe(false);
  });

  it('rejects a whole multi-square candidate when only part of its footprint overlaps an occupied square', () => {
    const ally = flanker('ally', square(0, 1));
    const large = flanker('candidate', [0, 0, 2, 2], [{ ...medium, baseReach: 2 }]);
    // Occupies a region overlapping the known-valid candidate footprint [-1, -2, 1, 0] (see the
    // "includes every occupied square..." test below) along with its near alternates — none of
    // those 4 cells may survive via a different placement, while an unrelated candidate further
    // away still does.
    const occupied = [[-2, -3, 1, 0]] as const;
    const positions = getFlankingPositions(large, target, [ally], occupied);
    for (const [i, j] of [[-1, -2], [-1, -1], [0, -2], [0, -1]]) {
      expect(positions.some(square => square.i === i && square.j === j)).toBe(false);
    }
    expect(positions.some(square => square.i === 2 && square.j === -1)).toBe(true);
  });

  it('includes every occupied square of a qualifying large-footprint candidate', () => {
    const ally = flanker('ally', square(0, 1));
    const large = flanker('candidate', [0, 0, 2, 2], [{ ...medium, baseReach: 2 }]);
    const positions = getFlankingPositions(large, target, [ally]);
    for (const [i, j] of [[-1, -2], [-1, -1], [0, -2], [0, -1]]) {
      expect(positions.some(square => square.i === i && square.j === j)).toBe(true);
    }
  });

  it('rejects invalid footprints rather than silently returning no positions', () => {
    expect(() => getFlankingPositions(flanker('candidate', [0, 0, 0, 1]), target, [])).toThrow(RangeError);
  });
});
