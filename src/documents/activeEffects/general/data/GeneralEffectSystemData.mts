import type { ActiveEffectSystemData, ActiveEffectSystemSourceSrd35e } from '@effects/baseActiveEffect/data/ActiveEffectSystemData.mjs';

/**
 * General active effect system data — the standard effect data type for srd35e.
 * No additional fields; pure base AE schema.
 */
interface GeneralEffectSystemSource extends ActiveEffectSystemSourceSrd35e {
}

interface GeneralEffectSystemData extends ActiveEffectSystemData {
}

export type {
  GeneralEffectSystemData,
  GeneralEffectSystemSource,
};
