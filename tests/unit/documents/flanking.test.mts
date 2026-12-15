import { type Flanker, type FlankingToken,isFlanking } from '@documents/token/logic/flanking.mjs';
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
