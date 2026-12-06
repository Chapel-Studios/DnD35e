import { ActiveEffectSrd35e } from '@effects/baseActiveEffect/ActiveEffectSrd35e.mjs';
import type { GeneralEffectSystemData } from '@effects/general/data/index.mjs';

/**
 * General active effect document class — the standard effect type for srd35e.
 * No specialized behavior; delegates to ActiveEffectSrd35e base.
 */
class General extends ActiveEffectSrd35e {
  declare type: 'general';
  declare system: GeneralEffectSystemData;
}

export { General };
