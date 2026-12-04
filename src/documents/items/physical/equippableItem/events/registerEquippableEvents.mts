import { DocumentEventEmitter } from '@helpers/documentEvents/DocumentEventEmitter.mjs';

import { EquippableItemLifeCycle } from './EquippableItemLifeCycle.mjs';

const registerEquippableEvents = () => {
  DocumentEventEmitter.registerEventType(EquippableItemLifeCycle.equipped, {
    label: 'srd35e.EQUIPPABLE.EVENTS.itemEquipped.label',
    description: 'srd35e.EQUIPPABLE.EVENTS.itemEquipped.description',
    appliesTo: ['Item'],
  });
  DocumentEventEmitter.registerEventType(EquippableItemLifeCycle.unequipped, {
    label: 'srd35e.EQUIPPABLE.EVENTS.itemUnequipped.label',
    description: 'srd35e.EQUIPPABLE.EVENTS.itemUnequipped.description',
    appliesTo: ['Item'],
  });
};

export {
  registerEquippableEvents,
};
