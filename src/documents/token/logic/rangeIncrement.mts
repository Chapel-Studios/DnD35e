import { useSettingsStore } from '@settings/index.mjs';

import type { TokenDnd35e } from '../TokenDnd35e.mjs';

const getRangeIncrement = (
  attacker: TokenDnd35e,
  target: TokenDnd35e,
  stepSize: number
): number => {
  if (!attacker || !target || stepSize === 0) return 0;
  
  const { measurement: { convertToLocalizedDistance } } = useSettingsStore();
  const distance = canvas.grid.measurePath([attacker.center, target.center])
    .distance;
  const range = convertToLocalizedDistance(stepSize);
  
  return Math.floor(distance / range);
};

export { getRangeIncrement };
