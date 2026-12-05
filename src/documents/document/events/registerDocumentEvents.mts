import { DocumentEventEmitter } from '@helpers/documentEvents/DocumentEventEmitter.mjs';

import { DocumentLifeCycle } from './DocumentLifeCycle.mjs';

const registerDocumentEvents = () => {
  DocumentEventEmitter.registerEventType(DocumentLifeCycle.preCreate, {
    label: 'srd35e.DOCUMENT.EVENTS.preCreate.label',
    description: 'srd35e.DOCUMENT.EVENTS.preCreate.hint',
    appliesTo: ['Actor'],
  });
  DocumentEventEmitter.registerEventType(DocumentLifeCycle.created, {
    label: 'srd35e.DOCUMENT.EVENTS.created.label',
    description: 'srd35e.DOCUMENT.EVENTS.created.hint',
    appliesTo: ['Actor'],
  });
  DocumentEventEmitter.registerEventType(DocumentLifeCycle.preUpdate, {
    label: 'srd35e.DOCUMENT.EVENTS.preUpdate.label',
    description: 'srd35e.DOCUMENT.EVENTS.preUpdate.hint',
    appliesTo: ['Actor'],
  });
  DocumentEventEmitter.registerEventType(DocumentLifeCycle.updated, {
    label: 'srd35e.DOCUMENT.EVENTS.updated.label',
    description: 'srd35e.DOCUMENT.EVENTS.updated.hint',
    appliesTo: ['Actor'],
  });
  DocumentEventEmitter.registerEventType(DocumentLifeCycle.preDestroy, {
    label: 'srd35e.DOCUMENT.EVENTS.preDelete.label',
    description: 'srd35e.DOCUMENT.EVENTS.preDelete.hint',
    appliesTo: ['Actor'],
  });
  DocumentEventEmitter.registerEventType(DocumentLifeCycle.destroyed, {
    label: 'srd35e.DOCUMENT.EVENTS.deleted.label',
    description: 'srd35e.DOCUMENT.EVENTS.deleted.hint',
    appliesTo: ['Actor'],
  });
};

export { registerDocumentEvents };
