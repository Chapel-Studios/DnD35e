import ActorDescriptionTab from '@actors/baseActor/sheet/tabs/ActorDescriptionTab.vue';
import { actorEffectsTab, actorInventoryTab } from '@actors/baseActor/sheet/tabs/index.mjs';
import type { SheetTab } from '@documents/document/index.mjs';

import ActionsTab from './ActionsTab.vue';
import AttributesTab from './AttributesTab.vue';
import CreatureDescriptionTab from './CreatureDescriptionTab.vue';
import CreatureInventoryTab from './CreatureInventoryTab.vue';
import FeaturesTab from './FeaturesTab.vue';
import SettingsTab from './SettingsTab.vue';
import SkillsTab from './SkillsTab.vue';
import SpellsTab from './SpellsTab.vue';

const attributesTab: SheetTab = {
  id: 'attributes',
  label: 'srd35e.ACTOR.tab.Attributes',
  tooltip: 'srd35e.ACTOR.tab.Attributes',
  component: AttributesTab,
  order: 10,
  icon: 'fas fa-address-card',
};

const creatureInventoryTab: SheetTab = {
  ...actorInventoryTab,
  order: 15,
  component: CreatureInventoryTab,
};

const actionsTab: SheetTab = {
  id: 'actions',
  label: 'srd35e.ACTOR.tab.Actions',
  tooltip: 'srd35e.ACTOR.tab.Actions',
  component: ActionsTab,
  order: 20,
  icon: 'fas fa-hand-fist',
};

const featuresTab: SheetTab = {
  id: 'features',
  label: 'srd35e.ACTOR.tab.Features',
  tooltip: 'srd35e.ACTOR.tab.Features',
  component: FeaturesTab,
  order: 40,
  icon: 'fas fa-star',
};

const skillsTab: SheetTab = {
  id: 'skills',
  label: 'srd35e.ACTOR.tab.Skills',
  tooltip: 'srd35e.ACTOR.tab.Skills',
  component: SkillsTab,
  order: 50,
  icon: 'fas fa-scroll',
};

const effectsTab: SheetTab = {
  ...actorEffectsTab,
  order: 60,
};

const spellsTab: SheetTab = {
  id: 'spells',
  label: 'srd35e.ACTOR.tab.Spells',
  tooltip: 'srd35e.ACTOR.tab.Spells',
  component: SpellsTab,
  order: 70,
  icon: 'fas fa-hat-wizard',
};

const creatureNotesTab: SheetTab = {
  ...ActorDescriptionTab,
  id: 'notes',
  label: 'srd35e.ACTOR.tab.Notes',
  tooltip: 'srd35e.ACTOR.tab.Notes',
  component: CreatureDescriptionTab,
  order: 80,
  icon: 'fas fa-book-open',
};

// const bioTab: SheetTab = {
//   id: 'bio',
//   label: 'srd35e.ACTOR.tab.Bio',
//   tooltip: 'srd35e.ACTOR.tab.Bio',
//   component: BioTab,
//   order: 90,
//   icon: 'fas fa-user',
// };

const settingsTab: SheetTab = {
  id: 'settings',
  label: 'srd35e.ACTOR.tab.Settings',
  tooltip: 'srd35e.ACTOR.tab.Settings',
  component: SettingsTab,
  order: 90,
  icon: 'fas fa-cog',
};

export {
  actionsTab,
  attributesTab,
  creatureInventoryTab,
  creatureNotesTab,
  effectsTab,
  featuresTab,
  settingsTab,
  skillsTab,
  spellsTab,
};

