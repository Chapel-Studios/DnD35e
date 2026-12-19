type SquareFootprint = readonly [number, number, number, number];

function validateSquareFootprint(footprint: SquareFootprint): void {
  if (!footprint.every(Number.isSafeInteger) || footprint[2] <= footprint[0] || footprint[3] <= footprint[1]) {
    throw new RangeError('A square-grid footprint must contain at least one square.');
  }
}

function containsSquare(footprint: SquareFootprint, i: number, j: number): boolean {
  return i >= footprint[0]
    && j >= footprint[1]
    && i < footprint[2]
    && j < footprint[3];
}

function footprintsOverlap(first: SquareFootprint, second: SquareFootprint): boolean {
  return first[0] < second[2]
    && second[0] < first[2]
    && first[1] < second[3]
    && second[1] < first[3];
}

function getClosestSquareOffsets(
  first: SquareFootprint,
  second: SquareFootprint
): [GridOffset, GridOffset] {
  validateSquareFootprint(first);
  validateSquareFootprint(second);
  const closest = (a0: number, a1: number, b0: number, b1: number): [number, number] => {
    if (a1 <= b0) return [a1 - 1, b0];
    if (b1 <= a0) return [a0, b1 - 1];
    const shared = Math.max(a0, b0);
    return [shared, shared];
  };
  const [i1, i2] = closest(first[0], first[2], second[0], second[2]);
  const [j1, j2] = closest(first[1], first[3], second[1], second[3]);
  return [{ i: i1, j: j1 }, { i: i2, j: j2 }];
}

export {
  containsSquare,
  footprintsOverlap,
  getClosestSquareOffsets,
  validateSquareFootprint,
};
export type { SquareFootprint };
