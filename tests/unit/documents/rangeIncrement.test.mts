import { getRangeIncrement, getRangeIncrementForDistance } from '@documents/token/logic/rangeIncrement.mjs';
import type { TokenSrd35e } from '@documents/token/TokenSrd35e.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@settings/index.mjs', () => ({
  useSettingsStore: () => ({ measurement: { convertToLocalizedDistance: (value: number) => value * 5 } }),
}));

const token = (bounds: [number, number, number, number], center = { x: 0, y: 0 }) =>
  Object.assign(Object.create(null) as TokenSrd35e, { bounds, center });

afterEach(() => vi.unstubAllGlobals());

describe('ranged increment measurement', () => {
  it.each([
    [30, 6, 0],
    [31, 6, 1],
    [60, 6, 1],
    [61, 6, 2],
    [10, 0, 0],
  ])('calculates the live range penalty increment at %i localized units for a %i-square range', (distance, stepSize, expected) => {
    expect(getRangeIncrementForDistance(distance, stepSize)).toBe(expected);
  });

  it('uses the closest corners of both footprints and the grid distance rule', () => {
    const measurePath = vi.fn(([a, b]: GridOffset[]) => {
      const di = Math.abs(a.i - b.i);
      const dj = Math.abs(a.j - b.j);
      return { distance: (Math.max(di, dj) + Math.floor(Math.min(di, dj) / 2)) * 5 };
    });
    vi.stubGlobal('canvas', { grid: { isSquare: true, getOffsetRange: (bounds: number[]) => bounds, measurePath } });
    const attacker = token([0, 0, 2, 2]);
    const target = token([2, 7, 4, 9]);
    expect(getRangeIncrement(attacker, target, 6)).toBe(0);
    expect(measurePath).toHaveBeenCalledWith([{ i: 1, j: 1 }, { i: 2, j: 7 }]);
    expect(getRangeIncrement(target, attacker, 6)).toBe(0);
  });

  it.each([
    [6, 0],
    [7, 1],
    [12, 1],
    [60, 9],
    [61, 10],
  ])('counts completed increments correctly at %i squares', (distance, expected) => {
    vi.stubGlobal('canvas', {
      grid: {
        isSquare: true,
        getOffsetRange: (bounds: number[]) => bounds,
        measurePath: ([a, b]: GridOffset[]) => ({ distance: Math.abs(a.j - b.j) * 5 }),
      },
    });
    expect(getRangeIncrement(token([0, 0, 1, 1]), token([0, distance, 1, distance + 1]), 6)).toBe(expected);
  });

  it('retains center-to-center measurement on non-square grids', () => {
    const measurePath = vi.fn(() => ({ distance: 35 }));
    vi.stubGlobal('canvas', { grid: { isSquare: false, measurePath } });
    const attacker = token([0, 0, 1, 1], { x: 10, y: 20 });
    const target = token([0, 0, 1, 1], { x: 30, y: 40 });
    expect(getRangeIncrement(attacker, target, 6)).toBe(1);
    expect(measurePath).toHaveBeenCalledWith([attacker.center, target.center]);
  });
});
