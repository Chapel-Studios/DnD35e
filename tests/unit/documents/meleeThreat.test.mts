import { getMeleeReach, getMeleeReachResult, getThreatenedSquares, type MeleeReach } from '@documents/token/logic/meleeThreat.mjs';
import { MELEE_WEAPON_PROPERTY } from '@items/physical/weapon/actions/MeleeAttack/constants.mjs';
import { describe, expect, it } from 'vitest';

const medium: MeleeReach = { baseReach: 1, reachLength: 2, hasReach: false, threatensAdjacent: false };
const reachWeapon: MeleeReach = { ...medium, hasReach: true };
const square = (i: number, j: number) => [i, j, i + 1, j + 1] as const;
const contains = (squares: GridOffset[], i: number, j: number) =>
  squares.some(square => square.i === i && square.j === j);

describe('square-grid melee threat', () => {
  it('uses the action authored reach and weapon properties', () => {
    const properties = new Set([MELEE_WEAPON_PROPERTY.REACH, MELEE_WEAPON_PROPERTY.THREATENS_ADJACENT]);
    expect(getMeleeReach('large', { reachLength: 5, properties })).toEqual({
      baseReach: 2, reachLength: 5, hasReach: true, threatensAdjacent: true,
    });
  });

  it('uses the 5-10 diagonal rule and the reach-weapon second-diagonal exception', () => {
    const ordinary = getThreatenedSquares(square(0, 0), [medium]);
    const reach = getThreatenedSquares(square(0, 0), [reachWeapon]);
    const naturalTenFootReach = getThreatenedSquares(square(0, 0), [{ ...medium, baseReach: 2 }]);
    expect(contains(ordinary, 1, 1)).toBe(true);
    expect(contains(ordinary, 2, 0)).toBe(false);
    expect(contains(reach, 1, 1)).toBe(false);
    expect(contains(reach, 2, 2)).toBe(true);
    expect(contains(reach, 3, 0)).toBe(false);
    expect(contains(naturalTenFootReach, 2, 2)).toBe(false);
  });

  it('combines multiple weapons, including an adjacent-capable reach weapon', () => {
    const polearmAndSword = getThreatenedSquares(square(0, 0), [reachWeapon, medium]);
    const chain = getThreatenedSquares(square(0, 0), [{ ...reachWeapon, threatensAdjacent: true }]);
    expect(contains(polearmAndSword, 1, 0)).toBe(true);
    expect(contains(polearmAndSword, 2, 2)).toBe(true);
    expect(contains(chain, 1, 0)).toBe(true);
    expect(contains(chain, 2, 2)).toBe(true);
    expect(new Set(polearmAndSword.map(({ i, j }) => `${i},${j}`)).size).toBe(polearmAndSword.length);
    expect(getThreatenedSquares(square(0, 0), [])).toEqual([]);
  });

  it('measures from all occupied squares and allows a large target spanning the dead zone', () => {
    const large = [0, 0, 2, 2] as const;
    expect(getMeleeReachResult(large, square(0, 3), medium)).toBe('outOfReach');
    expect(getMeleeReachResult(large, square(0, 2), medium)).toBe('inReach');
    expect(getMeleeReachResult(large, [2, 2, 4, 4], medium)).toBe('inReach');
    expect(getMeleeReachResult([2, 2, 4, 4], large, medium)).toBe('inReach');
    expect(contains(getThreatenedSquares(large, [medium]), 2, 2)).toBe(true);
    expect(getMeleeReachResult(square(0, 0), [0, 1, 1, 3], reachWeapon)).toBe('inReach');
    expect(getMeleeReachResult(square(0, 0), square(0, 1), reachWeapon)).toBe('reachDeadZone');
  });

  it('handles zero reach and longer homebrew reach without widening the diagonal exception', () => {
    const tiny = { ...medium, baseReach: 0 };
    const longWeapon = { ...reachWeapon, reachLength: 3 };
    expect(getMeleeReachResult(square(0, 0), square(0, 0), tiny)).toBe('inReach');
    expect(getMeleeReachResult(square(0, 0), square(0, 1), tiny)).toBe('outOfReach');
    expect(getMeleeReachResult(square(0, 0), square(0, 3), longWeapon)).toBe('inReach');
    expect(getMeleeReachResult(square(0, 0), square(3, 3), longWeapon)).toBe('outOfReach');
  });

  it('rejects invalid reach values instead of generating incomplete geometry', () => {
    expect(() => getThreatenedSquares(square(0, 0), [{ ...medium, reachLength: Infinity }])).toThrow(RangeError);
    expect(() => getMeleeReachResult([0, 0, 0, 1], square(0, 0), medium)).toThrow(RangeError);
  });
});
