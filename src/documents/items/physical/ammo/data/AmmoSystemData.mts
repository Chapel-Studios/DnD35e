import type { ItemSystemData } from '@items/baseItem/index.mjs';
import type { PhysicalItemSystemData } from '@items/physical/physicalItem/data/index.mjs';

interface AmmoSystemSource {
  isBaseAmmoType: boolean;
  ammoType: string;
  recoveryChance: number;
}

type AmmoSystemData = AmmoSystemSource
  & ItemSystemData
  & PhysicalItemSystemData;

export type {
  AmmoSystemData,
  AmmoSystemSource,
};
