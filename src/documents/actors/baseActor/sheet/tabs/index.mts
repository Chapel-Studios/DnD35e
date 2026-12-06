import type { SheetTab } from '@documents/document/index.mjs';

import ActorDescriptionTab from './ActorDescriptionTab.vue';
import ActorEffectsTab from './ActorEffectsTab.vue';
import ActorInventoryTab from './ActorInventoryTab.vue';

const actorDescriptionTab: SheetTab = {
  id: 'notes',
  label: 'srd35e.ACTOR.tab.Notes',
  tooltip: 'srd35e.ACTOR.tab.Notes',
  component: ActorDescriptionTab,
  order: 80,
  icon: 'fas fa-book-open',
};

const actorEffectsTab: SheetTab = {
  id: 'effects',
  label: 'srd35e.ACTOR.tab.Effects',
  tooltip: 'srd35e.ACTOR.tab.Effects',
  component: ActorEffectsTab,
  order: 40,
  icon: 'fas fa-bolt',
};

const actorInventoryTab: SheetTab = {
  id: 'inventory',
  label: 'srd35e.ACTOR.tab.Inventory',
  tooltip: 'srd35e.ACTOR.tab.Inventory',
  component: ActorInventoryTab,
  order: 30,
  icon: 'fas fa-backpack',
};

export {
  actorDescriptionTab,
  actorEffectsTab,
  actorInventoryTab,
};
