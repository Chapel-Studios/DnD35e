import { ADJUST_HP_EVENT } from './events/adjustHp.mjs';
import { CreatureLifeCycle } from './events/CreatureLifeCycle.mjs';
import type { DamageTakenPayload } from './events/damageTaken.mjs';
import type { DeathPayload } from './events/death.mjs';
import type { DisabledViaHealthPayload } from './events/disabledViaHealth.mjs';
import type { DyingPayload } from './events/dying.mjs';
import type { HealingReceivedPayload } from './events/healingReceived.mjs';
import type { NonlethalTakenPayload } from './events/nonlethalTaken.mjs';
import type { StaggeredFromNonLethalPayload } from './events/staggeredFromNonLethal.mjs';
import type { TempHpChangedPayload } from './events/tempHpChanged.mjs';
import type { UnconsciousFromNonLethalPayload } from './events/unconsciousFromNonLethal.mjs';
import type { Creature } from './index.mjs';

const _debugCreature = (creature: Creature) => {
  creature.events.on(ADJUST_HP_EVENT, (payload) => {
    console.log('Creature adjustHp event fired', payload);
  });
  creature.events.on(CreatureLifeCycle.bloodied, (payload) => {
    console.log('Creature bloodied event fired', payload);
  });
  creature.events.on(CreatureLifeCycle.damageTaken, (payload: DamageTakenPayload) => {
    // TODO(alpha, phase not yet assigned): revisit damage reactions, including DR and retaliation.
    console.log('[srd35e] DAMAGE TAKEN', creature.name, payload);
  });
  creature.events.on(CreatureLifeCycle.healingReceived, (payload: HealingReceivedPayload) => {
    // TODO(alpha, phase not yet assigned): revisit healing reactions.
    console.log('[srd35e] HEALING RECEIVED', creature.name, payload);
  });
  creature.events.on(CreatureLifeCycle.nonlethalTaken, (payload: NonlethalTakenPayload) => {
    console.log('[srd35e] NONLETHAL TAKEN', creature.name, payload);
  });
  creature.events.on(CreatureLifeCycle.tempHpChanged, (payload: TempHpChangedPayload) => {
    console.log('[srd35e] TEMP HP CHANGED', creature.name, payload);
  });
  creature.events.on(CreatureLifeCycle.died, (payload: DeathPayload) => {
    // TODO(poc.11): automate the dead condition using the built-in condition system.
    console.log('[srd35e] DEATH', creature.name, payload.isDead ? 'ENTERED' : 'LEFT', payload);
  });
  creature.events.on(CreatureLifeCycle.dying, (payload: DyingPayload) => {
    // TODO(poc.11): automate the dying condition using the built-in condition system.
    console.log('[srd35e] DYING', creature.name, payload.isDying ? 'ENTERED' : 'LEFT', payload);
  });
  creature.events.on(CreatureLifeCycle.disabledViaHealth, (payload: DisabledViaHealthPayload) => {
    // TODO(poc.11): automate the disabled condition using the built-in condition system.
    console.log('[srd35e] DISABLED', creature.name, payload.isDisabled ? 'ENTERED' : 'LEFT', payload);
  });
  creature.events.on(CreatureLifeCycle.staggeredFromNonLethal, (payload: StaggeredFromNonLethalPayload) => {
    // TODO(poc.11): automate the staggered condition using the built-in condition system.
    console.log('[srd35e] STAGGERED (NL)', creature.name, payload.isStaggered ? 'ENTERED' : 'LEFT', payload);
  });
  creature.events.on(CreatureLifeCycle.unconsciousFromNonLethal, (payload: UnconsciousFromNonLethalPayload) => {
    // TODO(poc.11): automate the unconscious condition using the built-in condition system.
    console.log('[srd35e] UNCONSCIOUS (NL)', creature.name, payload.isUnconscious ? 'ENTERED' : 'LEFT', payload);
  });
};

const isCreatureDebugEnabled = false;

export { _debugCreature, isCreatureDebugEnabled };
