import type { ActorSrd35e } from '@actors/baseActor/ActorSrd35e.mjs';
import type { ActiveEffectSrd35e } from '@effects/index.mjs';
import type { ItemSrd35e } from '@items/baseItem/index.mjs';

type ParentDoc = ItemSrd35e | ActorSrd35e | null;

type Srd35eDocType = ItemSrd35e | ActorSrd35e | ActiveEffectSrd35e;

type DocumentStoreType = 'Actor' | 'Item' | 'ActiveEffect';

export type {
  DocumentStoreType,
  ParentDoc,
  Srd35eDocType,
};
