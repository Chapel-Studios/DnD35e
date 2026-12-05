import type { SheetTab } from '@documents/document/index.mjs';

import ItemEffects from './ItemEffects.vue';

const defaultEffectsTab: SheetTab = {
  id: 'effects',
  label: 'srd35e.EFFECT.Effects',
  component: ItemEffects,
  order: 100,
  icon: 'fas fa-bolt',
};

export {
  defaultEffectsTab,
  ItemEffects,
};
