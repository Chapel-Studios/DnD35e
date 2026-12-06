import { DocumentEventEmitter } from '@helpers/index.mjs';

import { CreatureLifeCycle } from './CreatureLifeCycle.mjs';

const registerCreatureEvents = () => {
  DocumentEventEmitter.registerEventType(CreatureLifeCycle.hpAdjusted, {
    label: 'srd35e.CREATURE.EVENTS.hpAdjusted.label',
    description: 'srd35e.CREATURE.EVENTS.hpAdjusted.description',
    appliesTo: ['Actor'],
  });
  DocumentEventEmitter.registerEventType(CreatureLifeCycle.damageTaken, {
    label: 'srd35e.CREATURE.EVENTS.damageTaken.label',
    description: 'srd35e.CREATURE.EVENTS.damageTaken.description',
    appliesTo: ['Actor'],
  });
  DocumentEventEmitter.registerEventType(CreatureLifeCycle.bloodied, {
    label: 'srd35e.CREATURE.EVENTS.bloodied.label',
    description: 'srd35e.CREATURE.EVENTS.bloodied.description',
    appliesTo: ['Actor'],
  });
  DocumentEventEmitter.registerEventType(CreatureLifeCycle.unbloodied, {
    label: 'srd35e.CREATURE.EVENTS.unbloodied.label',
    description: 'srd35e.CREATURE.EVENTS.unbloodied.description',
    appliesTo: ['Actor'],
  });
  DocumentEventEmitter.registerEventType(CreatureLifeCycle.healingReceived, {
    label: 'srd35e.CREATURE.EVENTS.healingReceived.label',
    description: 'srd35e.CREATURE.EVENTS.healingReceived.description',
    appliesTo: ['Actor'],
  });
  DocumentEventEmitter.registerEventType(CreatureLifeCycle.nonlethalTaken, {
    label: 'srd35e.CREATURE.EVENTS.nonlethalTaken.label',
    description: 'srd35e.CREATURE.EVENTS.nonlethalTaken.description',
    appliesTo: ['Actor'],
  });
  DocumentEventEmitter.registerEventType(CreatureLifeCycle.tempHpChanged, {
    label: 'srd35e.CREATURE.EVENTS.tempHpChanged.label',
    description: 'srd35e.CREATURE.EVENTS.tempHpChanged.description',
    appliesTo: ['Actor'],
  });
  DocumentEventEmitter.registerEventType(CreatureLifeCycle.disabledViaHealth, {
    label: 'srd35e.CREATURE.EVENTS.disabledViaHealth.label',
    description: 'srd35e.CREATURE.EVENTS.disabledViaHealth.description',
    appliesTo: ['Actor'],
  });
  DocumentEventEmitter.registerEventType(CreatureLifeCycle.recoveredFromDisabledViaHealth, {
    label: 'srd35e.CREATURE.EVENTS.recoveredFromDisabledViaHealth.label',
    description: 'srd35e.CREATURE.EVENTS.recoveredFromDisabledViaHealth.description',
    appliesTo: ['Actor'],
  });
  DocumentEventEmitter.registerEventType(CreatureLifeCycle.dying, {
    label: 'srd35e.CREATURE.EVENTS.dying.label',
    description: 'srd35e.CREATURE.EVENTS.dying.description',
    appliesTo: ['Actor'],
  });
  DocumentEventEmitter.registerEventType(CreatureLifeCycle.noLongerDying, {
    label: 'srd35e.CREATURE.EVENTS.noLongerDying.label',
    description: 'srd35e.CREATURE.EVENTS.noLongerDying.description',
    appliesTo: ['Actor'],
  });
  DocumentEventEmitter.registerEventType(CreatureLifeCycle.died, {
    label: 'srd35e.CREATURE.EVENTS.died.label',
    description: 'srd35e.CREATURE.EVENTS.died.description',
    appliesTo: ['Actor'],
  });
  DocumentEventEmitter.registerEventType(CreatureLifeCycle.noLongerDead, {
    label: 'srd35e.CREATURE.EVENTS.noLongerDead.label',
    description: 'srd35e.CREATURE.EVENTS.noLongerDead.description',
    appliesTo: ['Actor'],
  });
  DocumentEventEmitter.registerEventType(CreatureLifeCycle.staggeredFromNonLethal, {
    label: 'srd35e.CREATURE.EVENTS.staggeredFromNonLethal.label',
    description: 'srd35e.CREATURE.EVENTS.staggeredFromNonLethal.description',
    appliesTo: ['Actor'],
  });
  DocumentEventEmitter.registerEventType(CreatureLifeCycle.noLongerStaggeredFromNonLethal, {
    label: 'srd35e.CREATURE.EVENTS.noLongerStaggeredFromNonLethal.label',
    description: 'srd35e.CREATURE.EVENTS.noLongerStaggeredFromNonLethal.description',
    appliesTo: ['Actor'],
  });
  DocumentEventEmitter.registerEventType(CreatureLifeCycle.unconsciousFromNonLethal, {
    label: 'srd35e.CREATURE.EVENTS.unconsciousFromNonLethal.label',
    description: 'srd35e.CREATURE.EVENTS.unconsciousFromNonLethal.description',
    appliesTo: ['Actor'],
  });
  DocumentEventEmitter.registerEventType(CreatureLifeCycle.noLongerUnconsciousFromNonLethal, {
    label: 'srd35e.CREATURE.EVENTS.noLongerUnconsciousFromNonLethal.label',
    description: 'srd35e.CREATURE.EVENTS.noLongerUnconsciousFromNonLethal.description',
    appliesTo: ['Actor'],
  });
// DocumentEventEmitter.registerEventType(CreatureLifeCycle.revealSecret, {
//   label: 'srd35e.CREATURE.EVENTS.revealSecret.label',
//   description: 'srd35e.CREATURE.EVENTS.revealSecret.description',
//   appliesTo: ['Actor'],
// });
};

export { registerCreatureEvents };
