import { DocumentEventEmitter } from '@helpers/documentEvents/DocumentEventEmitter.mjs';

import { PhysicalItemLifeCycle } from './PhysicalItemLifeCycle.mjs';

const registerPhysicalItemEvents = () => {
  DocumentEventEmitter.registerEventType(PhysicalItemLifeCycle.hpAdjusted, {
    label: 'srd35e.PHYSICAL_ITEM.EVENTS.hpAdjusted.label',
    description: 'srd35e.PHYSICAL_ITEM.EVENTS.hpAdjusted.description',
    appliesTo: ['Item'],
  });
  DocumentEventEmitter.registerEventType(PhysicalItemLifeCycle.damageTaken, {
    label: 'srd35e.PHYSICAL_ITEM.EVENTS.damageTaken.label',
    description: 'srd35e.PHYSICAL_ITEM.EVENTS.damageTaken.description',
    appliesTo: ['Item'],
  });
  DocumentEventEmitter.registerEventType(PhysicalItemLifeCycle.damageMended, {
    label: 'srd35e.PHYSICAL_ITEM.EVENTS.damageMended.label',
    description: 'srd35e.PHYSICAL_ITEM.EVENTS.damageMended.description',
    appliesTo: ['Item'],
  });
  DocumentEventEmitter.registerEventType(PhysicalItemLifeCycle.itemBroken, {
    label: 'srd35e.PHYSICAL_ITEM.EVENTS.itemBroken.label',
    description: 'srd35e.PHYSICAL_ITEM.EVENTS.itemBroken.description',
    appliesTo: ['Item'],
  });
  DocumentEventEmitter.registerEventType(PhysicalItemLifeCycle.itemRepaired, {
    label: 'srd35e.PHYSICAL_ITEM.EVENTS.itemRepaired.label',
    description: 'srd35e.PHYSICAL_ITEM.EVENTS.itemRepaired.description',
    appliesTo: ['Item'],
  });
  DocumentEventEmitter.registerEventType(PhysicalItemLifeCycle.itemStowed, {
    label: 'srd35e.PHYSICAL_ITEM.EVENTS.itemStowed.label',
    description: 'srd35e.PHYSICAL_ITEM.EVENTS.itemStowed.description',
    appliesTo: ['Item'],
  });
  DocumentEventEmitter.registerEventType(PhysicalItemLifeCycle.itemRetrieved, {
    label: 'srd35e.PHYSICAL_ITEM.EVENTS.itemRetrieved.label',
    description: 'srd35e.PHYSICAL_ITEM.EVENTS.itemRetrieved.description',
    appliesTo: ['Item'],
  });
};

export { registerPhysicalItemEvents };
