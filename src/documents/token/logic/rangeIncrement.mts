import { useSettingsStore } from '@settings/index.mjs';

import type { TokenSrd35e } from '../TokenSrd35e.mjs';
import { getClosestSquareOffsets } from './squareFootprint.mjs';

const getRangeIncrement = (
  attacker: TokenSrd35e,
  target: TokenSrd35e,
  stepSize: number
): number => {
  if (!attacker || !target || stepSize === 0) return 0;
  
  const { measurement: { convertToLocalizedDistance } } = useSettingsStore();
  const points = canvas.grid.isSquare
    ? getClosestSquareOffsets(canvas.grid.getOffsetRange(attacker.bounds), canvas.grid.getOffsetRange(target.bounds))
    : [attacker.center, target.center];
  const distance = canvas.grid.measurePath(points)
    .distance;
  const range = convertToLocalizedDistance(stepSize);
  
  return Math.max(0, Math.ceil(distance / range) - 1);
};

export { getRangeIncrement };
