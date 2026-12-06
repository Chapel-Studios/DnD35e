import type { ACTORS_SRD35E } from '@actors/actorTypes.mjs';
import type { ACTIVE_EFFECTS_SRD35E } from '@effects/effectTypes.mjs';
import type { ITEMS_SRD35E } from '@items/itemTypes.mjs';

type EffectParent = ACTORS_SRD35E | ITEMS_SRD35E | null;
type AllSrd35eDocuments = ACTORS_SRD35E | ITEMS_SRD35E | ACTIVE_EFFECTS_SRD35E;

export type {
  AllSrd35eDocuments,
  EffectParent,
};