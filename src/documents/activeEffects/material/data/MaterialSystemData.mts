import type { ActiveEffectSystemData, ActiveEffectSystemSourceSrd35e, EffectChangeDataSrd35e } from '@effects/baseActiveEffect/data/ActiveEffectSystemData.mjs';
import type { CurrencyData } from '@fields/currency/CurrencyData.mjs';
import type { Price, PriceSource } from '@settings/index.mjs';

import type { MaterialSubtype } from './materialTypes.mjs';

type MaterialSystemStats = {
  price: PriceSource;
  magicEquivalency: number;
  hardness: number;
  bonusHp: number;
  damageReductionTypes: string[];
  materialSubtype: MaterialSubtype;
}

interface MaterialEffectChangeData extends EffectChangeDataSrd35e {
  value: string | number | Price;
}

interface MaterialSystemSource extends MaterialSystemStats, ActiveEffectSystemSourceSrd35e {
  changes: MaterialEffectChangeData[];
}

interface MaterialSystemData extends MaterialSystemStats, ActiveEffectSystemData {
  price: CurrencyData;
}

export type {
  MaterialSystemData,
  MaterialSystemSource,
  MaterialSystemStats,
};
